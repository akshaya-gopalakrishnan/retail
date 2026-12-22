import unittest
from unittest.mock import Mock, patch

import frappe
from retail.api import barcode_price as api


class TestBarcodePriceAPI(unittest.TestCase):
    def setUp(self):
        flags = patch.object(frappe.local, 'flags', frappe._dict(in_test=False), create=True)
        flags.start()
        self.addCleanup(flags.stop)
        settings = patch.object(frappe, 'get_system_settings', return_value="Banker's Rounding")
        settings.start()
        self.addCleanup(settings.stop)
        date = patch.object(api, 'today', return_value='2026-12-22')
        date.start()
        self.addCleanup(date.stop)
        self.item = frappe._dict(name='ITEM', item_name='Test', stock_uom='Nos',
            custom_sales_net_rate=9, custom_purchase_net_rate=7)

    def row(self, **kwargs):
        return frappe._dict(name='PRICE', uom='Nos', currency='AED', price_list_rate=10,
            **kwargs)

    def rate(self, rows, uom='Nos', packing=None):
        with patch.object(frappe, 'get_list', return_value=rows), \
                patch.object(frappe, 'get_doc', return_value=Mock()):
            return api._rate(self.item, uom, packing, 'selling', 'Standard Selling', 'AED')

    def test_zero_price_is_available(self):
        row = self.row()
        row.price_list_rate = 0
        self.assertEqual(self.rate([row]), (0, 'Standard Selling'))

    def test_expired_future_and_party_prices_are_excluded(self):
        rows = [self.row(valid_upto='2000-01-01'), self.row(valid_from='2999-01-01'),
                self.row(customer='CUSTOMER'), self.row(supplier='SUPPLIER'),
                self.row(batch_no='BATCH'), self.row(packing_unit=12)]
        self.assertEqual(self.rate(rows), (9, 'Item Master'))

    def test_stock_price_is_not_returned_for_box(self):
        self.assertEqual(self.rate([self.row()], uom='Box'), (None, None))

    def test_packing_fallback_keeps_zero(self):
        self.assertEqual(self.rate([], uom='Box', packing=frappe._dict(selling_net_rate=0)),
                         (0, 'Retail Packing Detail'))

    def test_duplicate_barcode_is_rejected(self):
        with patch.object(frappe, 'get_all', side_effect=[
            [frappe._dict(name='A', stock_uom='Nos'), frappe._dict(name='B', stock_uom='Nos')],
            [], []]), patch.object(frappe, 'throw', side_effect=ValueError):
            with self.assertRaises(ValueError):
                api._resolve('123')

    def test_guest_is_rejected_before_lookup(self):
        with patch.object(frappe, 'session', frappe._dict(user='Guest')), \
                patch.object(frappe, 'throw', side_effect=frappe.AuthenticationError), \
                patch.object(api, '_resolve') as resolve:
            with self.assertRaises(frappe.AuthenticationError):
                api.get_prices('123')
        resolve.assert_not_called()

    def test_supplier_uses_matching_company_and_identity(self):
        self.item.item_defaults = [
            frappe._dict(company='Other', default_supplier='OTHER'),
            frappe._dict(company='Company', default_supplier='SUP-1')]
        supplier = frappe._dict(name='SUP-1', supplier_name='Supplier One', tax_id='123',
            check_permission=Mock(), apply_fieldlevel_read_permissions=Mock())
        with patch.object(frappe, 'get_doc', return_value=supplier) as get_doc:
            result = api._default_supplier(self.item, 'Company')
        get_doc.assert_called_once_with('Supplier', 'SUP-1')
        supplier.check_permission.assert_called_once_with('read')
        supplier.apply_fieldlevel_read_permissions.assert_called_once_with()
        self.assertEqual(result, dict(supplier_id='SUP-1', supplier_name='Supplier One', tax_id='123'))

    def test_missing_company_supplier_returns_null(self):
        self.item.item_defaults = [frappe._dict(company='Other', default_supplier='OTHER')]
        with patch.object(frappe, 'get_doc') as get_doc:
            self.assertIsNone(api._default_supplier(self.item, 'Company'))
        get_doc.assert_not_called()

    def test_supplier_permissions_are_enforced(self):
        self.item.item_defaults = [frappe._dict(company='Company', default_supplier='SUP-1')]
        supplier = Mock()
        supplier.check_permission.side_effect = frappe.PermissionError
        with patch.object(frappe, 'get_doc', return_value=supplier):
            with self.assertRaises(frappe.PermissionError):
                api._default_supplier(self.item, 'Company')
        supplier.apply_fieldlevel_read_permissions.assert_not_called()

    def test_four_rates_use_separate_vat(self):
        with patch.object(frappe, 'session', frappe._dict(user='app@example.com')), \
                patch('retail.mobile_app_settings.require_workspace'), \
                patch.object(frappe, 'has_permission'), \
                patch.object(api, '_resolve', return_value=(self.item, 'Nos', 1, None)), \
                patch.object(api, '_rate', side_effect=[(10, 'Standard Selling'), (8, 'Standard Buying')]), \
                patch.object(frappe.defaults, 'get_user_default', return_value='Company'), \
                patch.object(frappe, 'get_doc', return_value=Mock()), \
                patch.object(frappe, 'db', Mock(get_value=Mock(return_value='AED'))), \
                patch('retail.domains.transactions.vat.get_transaction_item_vat_rate', side_effect=[5, 0]):
            result = api.get_prices('123')
        self.assertEqual(result['selling']['inclusive_rate'], 10.5)
        self.assertEqual(result['purchase']['inclusive_rate'], 8)
        self.assertIsNone(result['default_supplier'])

