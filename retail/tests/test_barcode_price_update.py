import unittest
from unittest.mock import Mock, patch

import frappe
from retail.domains.item import barcode_price_update as api


class TestBarcodePriceUpdate(unittest.TestCase):
    def setUp(self):
        flags = patch.object(frappe.local, 'flags', frappe._dict(in_test=False), create=True)
        flags.start()
        self.addCleanup(flags.stop)
        for target, value in (
            ('throw', Mock(side_effect=ValueError)),
            ('get_system_settings', Mock(return_value="Banker's Rounding")),
        ):
            p = patch.object(frappe, target, value)
            p.start()
            self.addCleanup(p.stop)

    def test_requires_id_barcode_and_one_side(self):
        for args in [('', '123', None, None), ('id', 123, None, None), ('id', '123', None, None)]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                api._payload(*args)

    def test_rejects_invalid_rates_and_flags(self):
        for rate in [-1, True, '10', float('nan'), float('inf'), 1e100]:
            with self.subTest(rate=rate), self.assertRaises(ValueError):
                api._payload('id', '123', dict(rate=rate, includes_vat=True), None)
        with self.assertRaises(ValueError):
            api._payload('id', '123', dict(rate=10, includes_vat='false'), None)
        with self.assertRaises(ValueError):
            api._payload('id', '123', dict(rate=10, includes_vat=True, vat_percent=0), None)

    def test_partial_update_and_zero_are_preserved(self):
        result = api._payload(' id ', '00123', None, dict(rate=0, includes_vat=False))
        self.assertNotIn('selling', result)
        self.assertEqual(result['purchase']['rate'], 0)
        self.assertEqual(result['barcode'], '00123')

    def test_inclusive_and_exclusive_calculation(self):
        self.assertEqual(api._state(dict(rate=21, includes_vat=True), 5),
                         dict(net=20, gross=21, vat=1))
        self.assertEqual(api._state(dict(rate=10, includes_vat=False), 5),
                         dict(net=10, gross=10.5, vat=0.5))

    def test_duplicate_and_specialized_prices_are_rejected(self):
        for rows in ([frappe._dict(), frappe._dict()], [frappe._dict(name='P', customer='C')]):
            with patch.object(frappe, 'get_all', return_value=rows), \
                    patch.object(frappe, 'get_doc', return_value=Mock()), self.assertRaises(ValueError):
                api._check_price('ITEM', 'Standard Selling', 'Nos')

    def test_write_and_create_permissions_are_checked(self):
        doc = Mock()
        with patch.object(frappe, 'get_all', return_value=[frappe._dict(name='P')]), \
                patch.object(frappe, 'get_doc', return_value=doc):
            api._check_price('ITEM', 'Standard Selling', 'Nos')
        doc.check_permission.assert_called_once_with('write')
        with patch.object(frappe, 'get_all', return_value=[]), \
                patch.object(frappe, 'has_permission') as permission:
            api._check_price('ITEM', 'Standard Selling', 'Nos')
        permission.assert_called_once_with('Item Price', 'create', throw=True)

    def test_price_role_is_checked_before_lookup(self):
        with patch.object(frappe, 'session', frappe._dict(user='app@example.com')), \
                patch.object(api.rate_audit, '_require_price_manager', side_effect=frappe.PermissionError), \
                patch.object(api.lookup, 'get_prices') as lookup:
            with self.assertRaises(frappe.PermissionError):
                api.update('id', '123', selling=dict(rate=10, includes_vat=False))
        lookup.assert_not_called()

    def test_master_only_reverse_cannot_desynchronize_api_prices(self):
        audit = frappe._dict(source_doctype=api.RECEIPT)
        with patch.object(api.rate_audit, '_require_price_manager'), \
                patch.object(api.rate_audit, '_', side_effect=lambda message: message), \
                patch.object(frappe, 'get_doc', return_value=audit), \
                patch.object(api.rate_audit, '_apply_item_rate_update') as apply:
            with self.assertRaises(ValueError):
                api.rate_audit.reverse_rate_audit('AUDIT')
        apply.assert_not_called()

    def test_unchecked_mobile_action_denies_before_price_writes(self):
        with patch.object(frappe, 'session', frappe._dict(user='app@example.com')), \
                patch.object(api.rate_audit, '_require_price_manager'), \
                patch('retail.mobile_app_settings.require_workspace', side_effect=frappe.PermissionError) as permission, \
                patch.object(api.lookup, 'get_prices') as lookup, \
                patch.object(api, '_write') as write:
            with self.assertRaises(frappe.PermissionError):
                api.update('id', '123', selling=dict(rate=10, includes_vat=False))
        permission.assert_called_once_with('mobile:stock_lookup.update_price')
        lookup.assert_not_called()
        write.assert_not_called()
