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
                    patch.object(frappe,'get_doc',return_value=item), patch.object(frappe,'new_doc',return_value=doc), \
                    patch.object(frappe,'throw',side_effect=frappe.ValidationError):
                with self.assertRaises(frappe.ValidationError):
                    api.create_batch(data=dict(batch_id='B1',**{'item':'ITEM',**fields}))
                doc.insert.assert_not_called()
