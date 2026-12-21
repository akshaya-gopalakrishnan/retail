import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
import frappe
from retail.api import van_sales as api
from retail import module_access


class TestBatchCreateAPI(unittest.TestCase):
    def setUp(self):
        frappe.local.flags = frappe._dict(in_test=False)
        frappe.local.session = frappe._dict(user='purchase@example.com')

    def test_general_http_route_skips_van_gate(self):
        frappe.local.form_dict = frappe._dict()
        with patch.object(frappe.local, 'request', SimpleNamespace(path='/api/method/retail.api.van_sales.create_batch'), create=True), \
                patch.object(module_access, 'require') as require:
            module_access.guard_request()
            require.assert_not_called()

    def test_guest_and_batch_permission_checks(self):
        with patch.object(frappe, 'has_permission') as permission:
            api._require_batch_create()
            permission.assert_called_once_with('Batch', 'create', throw=True)
        frappe.local.session.user = 'Guest'
        with patch.object(frappe, 'throw', side_effect=frappe.AuthenticationError):
            with self.assertRaises(frappe.AuthenticationError):
                api._require_batch_create()

    def test_invalid_dates_wrong_uom_and_untracked_item_do_not_insert(self):
        item = frappe._dict(name='ITEM', disabled=0, has_batch_no=1, stock_uom='Kg', check_permission=Mock())
        for fields in ({'expiry_date':'11-12-2027'}, {'manufacturing_date':'2026-12-11','expiry_date':'2026-12-10'}, {'stock_uom':'Nos'}, {'item':'UNTRACKED'}):
            item.has_batch_no = 0 if fields.get('item') == 'UNTRACKED' else 1
            doc = frappe._dict(manufacturing_date=None, expiry_date=None, insert=Mock())
            doc.set = lambda key, value: doc.update({key:value})
            with self.subTest(fields=fields), patch.object(api,'_post',side_effect=lambda op,p,handler,**kw:handler()), \
                    patch.object(frappe,'get_doc',return_value=item), patch.object(frappe,'new_doc',return_value=doc), patch.object(frappe.db,'exists',return_value=False), \
                    patch.object(frappe,'throw',side_effect=frappe.ValidationError):
                with self.assertRaises(frappe.ValidationError):
                    api.create_batch(data=dict(batch_id='B1',**{'item':'ITEM',**fields}))
                doc.insert.assert_not_called()

    def test_upsert_preserves_identity_and_omitted_dates(self):
        item = frappe._dict(name='ITEM', disabled=0, has_batch_no=1, stock_uom='Kg', check_permission=Mock())
        for fields, expected_mfd, expected_expiry in (
            ({'manufacturing_date': '2026-12-17'}, '2026-12-17', '2027-12-17'),
            ({'expiry_date': '2028-01-01'}, '2026-01-01', '2028-01-01'),
            ({'manufacturing_date': '2027-12-17'}, '2027-12-17', '2027-12-17'),
            ({'manufacturing_date': None}, None, '2027-12-17'),
        ):
            doc = frappe._dict(name='B1', batch_id='B1', item='ITEM', stock_uom='Kg',
                manufacturing_date='2026-01-01', expiry_date='2027-12-17',
                check_permission=Mock(), save=Mock(), insert=Mock())
            doc.set = lambda key, value: doc.update({key:value})
            with self.subTest(fields=fields), patch.object(api, '_post', side_effect=lambda op,p,handler,**kw:handler()), \
                    patch.object(frappe.db, 'exists', return_value=True), \
                    patch.object(frappe, 'get_doc', side_effect=[item, doc]):
                result = api.create_batch(data=dict(batch_id='B1', item='ITEM', **fields))
            self.assertEqual(result['action'], 'Updated')
            self.assertEqual(result['batch_no'], 'B1')
            self.assertEqual(doc.manufacturing_date, expected_mfd)
            self.assertEqual(doc.expiry_date, expected_expiry)
            doc.check_permission.assert_called_once_with('write')
            doc.save.assert_called_once_with()
            doc.insert.assert_not_called()

    def test_upsert_rejects_wrong_item_and_invalid_effective_dates(self):
        item = frappe._dict(name='ITEM', disabled=0, has_batch_no=1, stock_uom='Kg', check_permission=Mock())
        for batch_item, fields in (('OTHER', {}), ('ITEM', {'manufacturing_date':'2028-01-01'}),
                                   ('ITEM', {'expiry_date':'2025-01-01'})):
            doc = frappe._dict(name='B1', item=batch_item, manufacturing_date='2026-01-01',
                expiry_date='2027-01-01', check_permission=Mock(), save=Mock())
            doc.set = lambda key, value: doc.update({key:value})
            with self.subTest(fields=fields, batch_item=batch_item), \
                    patch.object(api, '_post', side_effect=lambda op,p,handler,**kw:handler()), \
                    patch.object(frappe.db, 'exists', return_value=True), \
                    patch.object(frappe, 'get_doc', side_effect=[item, doc]), \
                    patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
                with self.assertRaises(frappe.ValidationError):
                    api.create_batch(data=dict(batch_id='B1', item='ITEM', **fields))
            doc.save.assert_not_called()
