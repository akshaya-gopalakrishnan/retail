"""Boundary checks for the general, draft-only Purchase Invoice API."""
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import frappe
from retail.api import purchase_invoice as api


class TestPurchaseInvoiceAPI(unittest.TestCase):
    def setUp(self):
        frappe.local.flags = frappe._dict(in_test=False)
        frappe.local.session = frappe._dict(user='purchase@example.com')

    def test_guest_and_missing_create_permission_are_rejected(self):
        frappe.local.session.user = 'Guest'
        with patch.object(frappe, 'throw', side_effect=frappe.AuthenticationError), \
                patch.object(frappe, 'has_permission') as permission:
            with self.assertRaises(frappe.AuthenticationError):
                api._require()
            permission.assert_not_called()
        frappe.local.session.user = 'purchase@example.com'
        with patch.object(frappe, 'has_permission', side_effect=frappe.PermissionError):
            with self.assertRaises(frappe.PermissionError):
                api._require()

    def test_submit_and_top_level_creation_switches_are_rejected(self):
        with patch.object(api, '_require'), \
                patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
            for fields in ({'action': 'submit'}, {'docstatus': 1}, {'create_if_missing': True}):
                with self.subTest(fields=fields), self.assertRaises(frappe.ValidationError):
                    api.save_purchase_invoice(data=dict(requestid='test', **fields))

    def test_supplier_must_be_an_existing_id_not_creation_object(self):
        with patch.object(frappe, 'throw', side_effect=frappe.ValidationError), \
                patch.object(frappe, 'get_doc') as get_doc:
            with self.assertRaises(frappe.ValidationError):
                api._existing('Supplier', {'supplier_name': 'New', 'create_if_missing': True})
            get_doc.assert_not_called()

    def test_disabled_or_nonpurchase_items_are_rejected(self):
        for item in (frappe._dict(disabled=1, is_purchase_item=1),
                     frappe._dict(disabled=0, is_purchase_item=0)):
            item.check_permission = Mock()
            with patch.object(frappe, 'get_doc', return_value=item), \
                    patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
                with self.assertRaises(frappe.ValidationError):
                    api._existing('Item', 'SKU')
                item.check_permission.assert_called_once_with('read')

    def test_invalid_quantities_and_nonfinite_rates_are_rejected(self):
        with patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
            for value in (None, '', 'NaN', float('inf'), -1):
                with self.subTest(value=value), self.assertRaises(frappe.ValidationError):
                    api._number(value, 'rate')
            with self.assertRaises(frappe.ValidationError):
                api._number(0, 'qty', positive=True)
        self.assertEqual(api._number(0, 'rate'), 0)

    def test_existing_item_is_reused_without_applying_master_changes(self):
        existing = Mock(name='existing_item')
        with patch.object(frappe.db, 'exists', return_value=True), \
                patch.object(api, '_existing', return_value=existing), patch.object(frappe, 'new_doc') as new_doc:
            self.assertIs(api._item(dict(item_code='SKU', create_if_missing=True,
                item_master={'item_name': 'Do not overwrite'})), existing)
            new_doc.assert_not_called()

    def test_creation_is_explicit_and_native_create_permission_is_required(self):
        with patch.object(frappe.db, 'exists', return_value=False), \
                patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
            with self.assertRaises(frappe.ValidationError):
                api._item(dict(item_code='NEW'))
        doc = Mock()
        doc.check_permission.side_effect = frappe.PermissionError
        with patch.object(frappe.db, 'exists', return_value=False), \
                patch.object(frappe, 'new_doc', return_value=doc):
            with self.assertRaises(frappe.PermissionError):
                api._item(dict(item_code='NEW', create_if_missing=True,
                    item_master=dict(item_name='New',item_group='Products',stock_uom='Nos')))
            doc.insert.assert_not_called()

    def test_existing_supplier_accepts_blank_external_id(self):
        existing = Mock()
        with patch.object(api, '_existing', return_value=existing) as lookup, \
                patch.object(frappe.db, 'get_value') as mapping:
            for external in ('', '   ', None):
                self.assertIs(api._supplier(dict(supplier_id='S-6', external_id=external,
                    create_if_missing=False)), existing)
            lookup.assert_called_with('Supplier', 'S-6')
            mapping.assert_not_called()

    def test_new_supplier_rejects_blank_external_id(self):
        with patch.object(frappe, 'throw', side_effect=frappe.ValidationError), \
                patch.object(frappe, 'new_doc') as new_doc:
            for external in ('', '   '):
                with self.subTest(external=external), self.assertRaises(frappe.ValidationError):
                    api._supplier(dict(external_id=external, create_if_missing=True,
                        supplier_name='New supplier'))
            new_doc.assert_not_called()

    def test_supplier_explicit_id_and_external_id_cannot_conflict(self):
        with patch.object(frappe.db, 'get_value', return_value='S-OTHER'), \
                patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
            with self.assertRaises(frappe.ValidationError):
                api._supplier(dict(supplier_id='S-1',external_id='APP-SUP-1'))

    def test_batch_selection_checks_item_and_does_not_modify_existing_dates(self):
        item = frappe._dict(name='SKU', has_batch_no=1)
        batch = frappe._dict(name='B1', item='OTHER', disabled=0, check_permission=Mock())
        with patch.object(frappe.db, 'exists', return_value=True), \
                patch.object(frappe, 'get_doc', return_value=batch), \
                patch.object(frappe, 'new_doc') as create, \
                patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
            with self.assertRaises(frappe.ValidationError):
                api._batch({'batch_no':'B1'},item)
            batch.item='SKU'
            self.assertEqual(api._batch({'batch':{'batch_id':'B1','create_if_missing':False,'expiry_date':'2040-01-01'}},item),'B1')
            create.assert_not_called()

    def test_batch_upsert_updates_dates_without_batch_permissions(self):
        item = frappe._dict(name='SKU', has_batch_no=1)
        batch = frappe._dict(name='B1', item='SKU', disabled=0,
            manufacturing_date='2026-12-01', expiry_date='2027-01-01',
            check_permission=Mock(), save=Mock())
        batch.set = lambda key, value: batch.update({key: value})
        with patch.object(frappe.db, 'exists', return_value=True), \
                patch.object(frappe, 'get_doc', return_value=batch), \
                patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
            values = {'batch': {'batch_id': 'B1', 'create_if_missing': True,
                'expiry_date': '2027-02-01'}}
            self.assertEqual(api._batch(values, item), 'B1')
            self.assertEqual(batch.manufacturing_date, '2026-12-01')
            self.assertEqual(batch.expiry_date, '2027-02-01')
            batch.check_permission.assert_not_called()
            batch.save.assert_called_once_with(ignore_permissions=True)
            batch.save.reset_mock()
            for invalid in ('bad-date', '2026-11-01'):
                values['batch']['expiry_date'] = invalid
                with self.assertRaises(frappe.ValidationError):
                    api._batch(values, item)
            batch.save.assert_not_called()
    def test_batch_creation_requires_explicit_flag_without_batch_permissions(self):
        item = frappe._dict(name='SKU', has_batch_no=1, stock_uom='Nos')
        with patch.object(frappe.db, 'exists', return_value=False), \
                patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
            with self.assertRaises(frappe.ValidationError):
                api._batch({'batch_no':'NEW'},item)
        doc = frappe._dict(name='NEW', manufacturing_date=None, expiry_date=None,
            check_permission=Mock(side_effect=frappe.PermissionError), insert=Mock())
        with patch.object(frappe.db, 'exists', return_value=False), \
                patch.object(frappe, 'new_doc', return_value=doc):
            self.assertEqual(api._batch({'batch': {'batch_id': 'NEW',
                'create_if_missing': True}}, item), 'NEW')
            doc.check_permission.assert_not_called()
            doc.insert.assert_called_once_with(ignore_permissions=True)

    def test_conflicting_batch_identity_is_rejected(self):
        with patch.object(frappe,'throw',side_effect=frappe.ValidationError):
            with self.assertRaises(frappe.ValidationError):
                api._batch({'batch_no':'B1','batch':{'batch_id':'B2'}},frappe._dict(name='SKU',has_batch_no=1))


class TestMyPurchaseInvoices(unittest.TestCase):
    def setUp(self):
        frappe.local.flags = frappe._dict(in_test=False)
        frappe.local.session = frappe._dict(user='purchase@example.com')
        permission = patch.object(frappe, 'has_permission')
        self.permission = permission.start()
        self.addCleanup(permission.stop)
        mobile = patch('retail.mobile_app_settings.require_workspace')
        self.mobile = mobile.start()
        self.addCleanup(mobile.stop)
        item_loader = patch.object(api, '_purchase_invoice_items',
            side_effect=lambda invoices: {invoice['name']: [] for invoice in invoices})
        item_loader.start()
        self.addCleanup(item_loader.stop)
        actions = patch.object(api, '_draft_actions', return_value={'can_edit': True, 'can_delete': False})
        actions.start()
        self.addCleanup(actions.stop)
        throwing = patch.object(frappe, 'throw', side_effect=frappe.ValidationError)
        throwing.start()
        self.addCleanup(throwing.stop)

    def test_all_creators_status_search_and_count_use_permission_checked_queries(self):
        rows = [frappe._dict(name='PINV-1', docstatus=0, status='Draft')]
        with patch.object(frappe, 'get_list', side_effect=[rows, [{'total_count': 3}]]) as query:
            result = api.get_my_purchase_invoices(status='Draft', search='ABC', start='1', page_length='1')
        self.assertEqual(result, {'invoices': [dict(name='PINV-1', docstatus=0,
            document_status='Draft', payment_status='Draft', bill_no=None, bill_date=None, items=[], can_edit=True, can_delete=False)], 'total_count': 3, 'has_more': True})
        self.permission.assert_called_once_with('Purchase Invoice', 'read', throw=True)
        self.mobile.assert_called_once_with('mobile:inventory.purchase_invoice')
        for call in query.call_args_list:
            self.assertEqual(call.kwargs['filters'], {'docstatus': 0})
            self.assertEqual(call.kwargs['or_filters']['supplier_name'], ['like', '%ABC%'])
        self.assertEqual(query.call_args_list[0].kwargs['start'], 1)
        self.assertEqual(query.call_args_list[0].kwargs['page_length'], 1)

    def test_all_states_and_pagination_limits(self):
        rows = [frappe._dict(name='PINV-' + str(i), docstatus=i, status=label) for i, label in
                ((0, 'Draft'), (1, 'Unpaid'), (2, 'Cancelled'))]
        with patch.object(frappe, 'get_list', side_effect=[rows, [{'total_count': 3}]]) as query:
            result = api.get_my_purchase_invoices(start=-10, page_length=1000)
        self.assertEqual(query.call_args_list[0].kwargs['filters'], {})
        self.assertEqual(query.call_args_list[0].kwargs['page_length'], 100)
        self.assertEqual(query.call_args_list[0].kwargs['start'], 0)
        self.assertEqual([x['document_status'] for x in result['invoices']], ['Draft', 'Submitted', 'Cancelled'])
        self.assertEqual(result['invoices'][1]['payment_status'], 'Unpaid')
        self.assertFalse(result['has_more'])

    def test_supplier_bill_fields_are_selected_in_order_and_blanks_are_null(self):
        rows = [frappe._dict(name='PI-1', docstatus=0, status='Draft',
                    bill_no='SUP-42', bill_date='2026-12-17'),
                frappe._dict(name='PI-2', docstatus=0, status='Draft',
                    bill_no='', bill_date=None)]
        with patch.object(frappe, 'get_list', side_effect=[rows, [{'total_count': 2}]]) as query:
            result = api.get_my_purchase_invoices()
        fields = query.call_args_list[0].kwargs['fields']
        index = fields.index('supplier_name')
        self.assertEqual(fields[index + 1:index + 3], ['bill_no', 'bill_date'])
        self.assertEqual(result['invoices'][0]['bill_no'], 'SUP-42')
        self.assertEqual(result['invoices'][0]['bill_date'], '2026-12-17')
        self.assertIsNone(result['invoices'][1]['bill_no'])
        self.assertIsNone(result['invoices'][1]['bill_date'])

    def test_empty_results(self):
        with patch.object(frappe, 'get_list', side_effect=[[], [{'total_count': 0}]]):
            self.assertEqual(api.get_my_purchase_invoices(),
                             {'invoices': [], 'total_count': 0, 'has_more': False})

    def test_guest_read_denial_and_mobile_denial_do_not_query(self):
        with patch.object(frappe, 'get_list') as query:
            frappe.local.session.user = 'Guest'
            with self.assertRaises(frappe.ValidationError):
                api.get_my_purchase_invoices()
            self.permission.assert_not_called()
            frappe.local.session.user = 'purchase@example.com'
            self.permission.side_effect = frappe.PermissionError
            with self.assertRaises(frappe.PermissionError):
                api.get_my_purchase_invoices()
            self.permission.side_effect = None
            self.mobile.side_effect = frappe.PermissionError
            with self.assertRaises(frappe.PermissionError):
                api.get_my_purchase_invoices()
            query.assert_not_called()

    def test_invalid_status_is_rejected_before_querying(self):
        with patch.object(frappe, 'get_list') as query:
            with self.assertRaises(frappe.ValidationError):
                api.get_my_purchase_invoices(status='Paid')
            query.assert_not_called()


class TestDeleteMyPurchaseInvoice(unittest.TestCase):
    def setUp(self):
        frappe.local.flags = frappe._dict(in_test=False)
        frappe.local.session = frappe._dict(user='purchase@example.com')
        self.doc = frappe._dict(name='PINV-DRAFT', owner='purchase@example.com',
                                docstatus=0, check_permission=Mock())
        def throw_error(message, exc=frappe.ValidationError):
            raise exc(message)

        for target, options, attribute in [
            ('frappe.get_doc', {'return_value': self.doc}, 'get_doc'),
            ('frappe.delete_doc', {}, 'delete'),
            ('retail.mobile_app_settings.require_workspace', {}, 'mobile'),
            ('frappe.throw', {'side_effect': throw_error}, 'throw'),
        ]:
            patched = patch(target, **options)
            setattr(self, attribute, patched.start())
            self.addCleanup(patched.stop)

    def test_deletes_own_draft_with_native_permission_and_link_checks(self):
        self.assertEqual(api.delete_my_purchase_invoice('PINV-DRAFT'),
            {'status': 'Success', 'name': 'PINV-DRAFT', 'action': 'Deleted'})
        self.mobile.assert_called_once_with('mobile:inventory.purchase_invoice')
        self.get_doc.assert_called_once_with('Purchase Invoice', 'PINV-DRAFT', for_update=True)
        self.assertEqual(self.doc.check_permission.call_args_list, [unittest.mock.call('read'), unittest.mock.call('delete')])
        self.delete.assert_called_once_with('Purchase Invoice', 'PINV-DRAFT', ignore_missing=False)

    def test_other_creator_draft_is_deletable_with_native_permissions(self):
        self.doc.owner = 'other@example.com'
        result = api.delete_my_purchase_invoice('PINV-DRAFT')
        self.assertEqual(result['action'], 'Deleted')
        self.delete.assert_called_once_with('Purchase Invoice', 'PINV-DRAFT', ignore_missing=False)

    def test_submitted_and_cancelled_are_rejected(self):
        for state in (1, 2):
            self.doc.docstatus = state
            with self.assertRaises(frappe.ValidationError):
                api.delete_my_purchase_invoice('PINV-DRAFT')
        self.delete.assert_not_called()

    def test_native_permission_and_link_errors_propagate(self):
        self.doc.check_permission.side_effect = frappe.PermissionError
        with self.assertRaises(frappe.PermissionError):
            api.delete_my_purchase_invoice('PINV-DRAFT')
        self.delete.assert_not_called()
        self.doc.check_permission.side_effect = None
        self.delete.side_effect = frappe.LinkExistsError
        with self.assertRaises(frappe.LinkExistsError):
            api.delete_my_purchase_invoice('PINV-DRAFT')

    def test_guest_mobile_denial_and_invalid_name_do_not_load_invoice(self):
        frappe.local.session.user = 'Guest'
        with self.assertRaises(frappe.AuthenticationError):
            api.delete_my_purchase_invoice('PINV-DRAFT')
        frappe.local.session.user = 'purchase@example.com'
        for name in ('', '   ', None, []):
            with self.assertRaises(frappe.ValidationError):
                api.delete_my_purchase_invoice(name)
        self.mobile.side_effect = frappe.PermissionError
        with self.assertRaises(frappe.PermissionError):
            api.delete_my_purchase_invoice('PINV-DRAFT')
        self.get_doc.assert_not_called()

    def test_missing_invoice_does_not_report_success(self):
        self.get_doc.side_effect = frappe.DoesNotExistError
        with self.assertRaises(frappe.DoesNotExistError):
            api.delete_my_purchase_invoice('MISSING')
        self.delete.assert_not_called()


class TestPurchaseReturnAPI(unittest.TestCase):
    def setUp(self):
        frappe.local.flags = frappe._dict(in_test=False)
        frappe.local.session = frappe._dict(user='purchase@example.com')
        def throw_error(message, exc=frappe.ValidationError):
            raise exc(message)
        for target, options, attribute in [
            ('frappe.throw', {'side_effect': throw_error}, 'throw'),
            ('retail.mobile_app_settings.require_workspace', {}, 'mobile'),
            ('retail.api.purchase_invoice._used_return_serials', {'return_value': {}}, 'used_serials'),
        ]:
            patched = patch(target, **options)
            setattr(self, attribute, patched.start())
            self.addCleanup(patched.stop)

    def test_return_source_requires_submitted_nonreturn_and_read_across_creators(self):
        source = frappe._dict(name='PINV-1', owner='purchase@example.com',
                              docstatus=1, is_return=0, check_permission=Mock())
        with patch.object(frappe, 'get_doc', return_value=source) as get_doc:
            self.assertIs(api._return_source('PINV-1', lock=True), source)
            get_doc.assert_called_with('Purchase Invoice', 'PINV-1', for_update=True)
            source.check_permission.assert_called_with('read')
            source.owner = 'other@example.com'
            self.assertIs(api._return_source('PINV-1'), source)
            source.owner = 'purchase@example.com'
            for state, is_return in ((0, 0), (2, 0), (1, 1)):
                source.docstatus, source.is_return = state, is_return
                with self.assertRaises(frappe.ValidationError):
                    api._return_source('PINV-1')

    def test_quantities_keep_drafts_and_submitted_returns_separate(self):
        rows = [frappe._dict(purchase_invoice_item='ROW-A', qty=-3, docstatus=1),
                frappe._dict(purchase_invoice_item='ROW-A', qty=-2, docstatus=0),
                frappe._dict(purchase_invoice_item='ROW-C', qty=-2, docstatus=0)]
        with patch.object(frappe, 'get_all', return_value=rows) as query:
            totals = api._return_quantities(frappe._dict(name='PINV-1'))
        self.assertEqual(totals['ROW-A'], {'returned_qty': 3, 'draft_return_qty': 2})
        self.assertEqual(totals['ROW-C']['draft_return_qty'], 2)
        self.assertEqual(query.call_args.kwargs['filters']['docstatus'], ['in', [0, 1]])

    def test_preview_contains_barcode_row_id_and_remaining_qty(self):
        source = SimpleNamespace(name='PINV-1', supplier='S-1', supplier_name='Supplier',
            company='Company', currency='AED', update_stock=0,
            items=[frappe._dict(name='ROW-A', item_code='A', item_name='Item A',
                custom_item_barcode='6290001', qty=10, rate=25, uom='Nos', stock_uom='Nos',
                conversion_factor=1, warehouse=None)])
        with patch.object(api, '_return_source', return_value=source), \
                patch.object(api, '_return_quantities', return_value={'ROW-A': {'returned_qty': 3, 'draft_return_qty': 2}}), \
                patch.object(frappe, 'get_list', return_value=[]):
            result = api.get_purchase_return_data('PINV-1')
        row = result['items'][0]
        self.assertEqual((row['purchase_invoice_item'], row['barcode'], row['returnable_qty']), ('ROW-A', '6290001', 5))

    def test_return_posting_fields_are_preserved_before_native_insert(self):
        source = SimpleNamespace(name='PINV-1', items=[frappe._dict(name='A', qty=10)])
        for fields in ({'posting_date': '2026-12-15', 'posting_time': '15:02:04', 'set_posting_time': 1, 'due_date': '2026-12-15'},
                       {'posting_date': '2026-12-15'}, {'set_posting_time': 0}):
            doc = Mock()
            doc.items = [frappe._dict(purchase_invoice_item='A')]
            with patch.object(api, '_return_quantities', return_value={}), \
                    patch.object(api, '_set_return_row'), patch.object(api, '_apply_edit_price'), patch.object(api, '_response'), \
                    patch('erpnext.controllers.sales_and_purchase_return.make_return_doc', return_value=doc):
                api._save_purchase_return(source, dict(items=[{'purchase_invoice_item': 'A', 'qty': 2}], **fields), 'key', 'digest')
            for field, value in fields.items():
                doc.set.assert_any_call(field, value)
            for field in {'posting_date', 'posting_time', 'set_posting_time'} - fields.keys():
                self.assertFalse(any(call.args[0] == field for call in doc.set.call_args_list))
            doc.insert.assert_called_once_with()

    def test_return_row_fallback_matches_both_identifiers(self):
        rows = {row.name: row for row in [
            frappe._dict(name='A', item_code='I-79', custom_item_barcode='9900004'),
            frappe._dict(name='B', item_code='OTHER', custom_item_barcode='9900004')]}
        for missing in (None, ''):
            self.assertEqual(api._resolve_purchase_return_row(dict(
                purchase_invoice_item=missing, item_code='I-79', barcode='9900004'), rows), 'A')
        with patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
            for values in ({'item_code': 'I-79'}, {'barcode': '9900004'},
                           {'item_code': 'I-79', 'barcode': 'wrong'},
                           {'purchase_invoice_item': 'invalid', 'item_code': 'I-79', 'barcode': '9900004'},
                           {'purchase_invoice_item': 'A', 'item_code': 'OTHER'},
                           {'purchase_invoice_item': 'A', 'barcode': 'wrong'}):
                with self.subTest(values=values), self.assertRaises(frappe.ValidationError):
                    api._resolve_purchase_return_row(values, rows)
            rows['C'] = frappe._dict(name='C', item_code='I-79', custom_item_barcode='9900004')
            with self.assertRaises(frappe.ValidationError):
                api._resolve_purchase_return_row({'item_code': 'I-79', 'barcode': '9900004'}, rows)
        self.assertEqual(api._resolve_purchase_return_row({'purchase_invoice_item': 'A'}, rows), 'A')
        self.assertEqual(api._resolve_purchase_return_row({'name': 'A'}, rows), 'A')
        self.assertEqual(api._resolve_purchase_return_row(
            {'name': 'A', 'item_code': 'I-79', 'barcode': None, 'purchase_invoice_item': None}, rows), 'A')
        self.assertEqual(api._resolve_purchase_return_row(
            {'name': 'A', 'item_code': 'I-79', 'barcode': ''}, rows), 'A')
        self.assertEqual(api._resolve_purchase_return_row(
            {'name': None, 'purchase_invoice_item': None, 'item_code': 'I-79', 'barcode': '9900004'},
            {key: rows[key] for key in ('A', 'B')}), 'A')
        self.assertEqual(api._resolve_purchase_return_row({'name': 'A', 'purchase_invoice_item': 'A'}, rows), 'A')
        with patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
            for values in ({'name': 'invalid'}, {'name': 'A', 'purchase_invoice_item': 'B'},
                           {'name': 'A', 'item_code': 'OTHER'}, {'name': 'A', 'barcode': 'wrong'}):
                with self.subTest(values=values), self.assertRaises(frappe.ValidationError):
                    api._resolve_purchase_return_row(values, rows)

    def test_return_creation_accepts_display_warehouse_uom_and_rate(self):
        source = SimpleNamespace(name='PINV-1', items=[frappe._dict(name='A', qty=10, uom='Nos')])
        values = dict(purchase_invoice_item='A', qty=1, item_name='Adler pos',
                      uom='Nos', warehouse='Stores - N', rate=1904.76)
        row = Mock(purchase_invoice_item='A')
        doc = Mock(items=[row])
        with patch.object(api, '_return_quantities', return_value={}), \
                patch.object(api, '_used_return_serials', return_value={}), \
                patch.object(api, '_set_return_row'), patch.object(api, '_response'), \
                patch.object(api, '_apply_edit_price') as price, \
                patch('erpnext.controllers.sales_and_purchase_return.make_return_doc', return_value=doc):
            api._save_purchase_return(source, {'items': [values]}, 'key', 'digest')
        row.set.assert_any_call('item_name', 'Adler pos')
        row.set.assert_any_call('warehouse', 'Stores - N')
        price.assert_called_once_with(doc, row, values)
        doc.insert.assert_called_once_with()

    def test_invalid_duplicate_unknown_or_excess_lines_never_map(self):
        source = SimpleNamespace(name='PINV-1', items=[frappe._dict(name='ROW-A', qty=10)])
        valid = {'purchase_invoice_item': 'ROW-A', 'qty': 5}
        with patch.object(api, '_return_quantities', return_value={'ROW-A': {'returned_qty': 3, 'draft_return_qty': 2}}), \
                patch('erpnext.controllers.sales_and_purchase_return.make_return_doc') as mapper:
            for items in ([], [valid, valid], [{'purchase_invoice_item': 'OTHER', 'qty': 1}],
                          [{**valid, 'qty': 6}], [{**valid, 'qty': -2}], [{**valid, 'unsupported_field': 1}]):
                with self.subTest(items=items), self.assertRaises(frappe.ValidationError):
                    api._save_purchase_return(source, {'items': items}, 'key', 'digest')
            mapper.assert_not_called()


class TestPurchaseInvoiceListItems(unittest.TestCase):
    def setUp(self):
        meta = patch.object(frappe, 'get_meta')
        self.meta = meta.start()
        self.meta.return_value.get_field.return_value.permlevel = 0
        self.meta.return_value.get_permlevel_access.return_value = [0]
        self.addCleanup(meta.stop)

    def test_bulk_items_preserve_row_ids_barcodes_and_negative_return_quantities(self):
        fields = [*api.INVOICE_LIST_ITEM_FIELDS, 'custom_item_barcode', 'barcode', 'items']
        rows = [frappe._dict(parent='PINV-1', name='ROW-A', item_code='A', qty=10,
                            custom_item_barcode='629001', rate=25, amount=250, is_free_item=0),
                frappe._dict(parent='PINV-RETURN', name='RETURN-A', purchase_invoice_item='ROW-A',
                            item_code='A', qty=-5, stock_qty=-5, barcode='629001', rate=25, amount=-125)]
        with patch('frappe.model.get_permitted_fields', return_value=fields), \
                patch.object(frappe, 'get_all', return_value=rows) as query:
            result = api._purchase_invoice_items([{'name': 'PINV-1'}, {'name': 'PINV-RETURN'}])
        self.assertEqual(result['PINV-1'][0]['barcode'], '629001')
        self.assertEqual(result['PINV-RETURN'][0]['purchase_invoice_item'], 'ROW-A')
        self.assertEqual(result['PINV-RETURN'][0]['qty'], -5)
        self.assertEqual(result['PINV-RETURN'][0]['amount'], -125)
        self.assertFalse(result['PINV-1'][0]['is_free_item'])
        self.assertEqual(query.call_count, 1)
        self.assertEqual(query.call_args.kwargs['filters']['parent'], ['in', ['PINV-1', 'PINV-RETURN']])
        self.assertEqual(query.call_args.kwargs['order_by'], 'parent asc, idx asc')

    def test_empty_page_does_not_query_items(self):
        with patch.object(frappe, 'get_all') as query:
            self.assertEqual(api._purchase_invoice_items([]), {})
            query.assert_not_called()

    def test_restricted_fields_are_not_queried_or_exposed(self):
        with patch('frappe.model.get_permitted_fields', return_value=['name', 'item_code']), \
                patch.object(frappe, 'get_all', return_value=[{'parent': 'PINV-1', 'name': 'ROW', 'item_code': 'A'}]) as query:
            result = api._purchase_invoice_items([{'name': 'PINV-1'}])
        self.assertNotIn('rate', query.call_args.kwargs['fields'])
        self.assertNotIn('custom_item_barcode', query.call_args.kwargs['fields'])
        self.assertIsNone(result['PINV-1'][0]['rate'])
        self.assertEqual(result['PINV-1'][0]['barcode'], '')

    def test_restricted_items_table_is_not_queried(self):
        self.meta.return_value.get_permlevel_access.return_value = []
        with patch('frappe.model.get_permitted_fields', return_value=['name']), \
                patch.object(frappe, 'get_all') as query:
            self.assertEqual(api._purchase_invoice_items([{'name': 'PINV-1'}]), {'PINV-1': []})
            query.assert_not_called()


class TestUpdatePurchaseInvoice(unittest.TestCase):
    def setUp(self):
        frappe.local.flags = frappe._dict(in_test=False)
        frappe.local.session = frappe._dict(user='editor@example.com')
        self.version = '2026-12-14 12:00:00.000001'
        self.doc = Mock(doctype='Purchase Invoice', docstatus=0, is_return=0,
                        owner='another@example.com', modified=self.version)
        self.doc.name = 'PI-DRAFT'
        self.db = Mock()
        def throw_error(message, exc=frappe.ValidationError):
            raise exc(message)
        for target, options, attribute in [
            ('frappe.db', {'new': self.db}, 'database'),
            ('frappe.get_doc', {'return_value': self.doc}, 'get_doc'),
            ('frappe.throw', {'side_effect': throw_error}, 'throw'),
            ('retail.mobile_app_settings.require_workspace', {}, 'mobile'),
            ('retail.api.purchase_invoice._response', {'return_value': {'status': 'Success', 'name': 'PI-DRAFT'}}, 'response'),
        ]:
            patched = patch(target, **options)
            setattr(self, attribute, patched.start())
            self.addCleanup(patched.stop)

    def test_update_other_creator_uses_native_permissions_and_preserves_identity(self):
        result = api.update_purchase_invoice('PI-DRAFT', data={'modified': self.version, 'remarks': 'Edited'})
        self.get_doc.assert_called_once_with('Purchase Invoice', 'PI-DRAFT', for_update=True)
        self.assertEqual(self.doc.check_permission.call_args_list, [unittest.mock.call('read'), unittest.mock.call('write')])
        self.doc.update.assert_called_once_with({'remarks': 'Edited'})
        self.doc.save.assert_called_once_with()
        self.assertEqual(self.doc.owner, 'another@example.com')
        self.assertEqual(result['action'], 'Updated')

    def test_submitted_cancelled_stale_and_permission_denied_never_save(self):
        for state in (1, 2):
            self.doc.docstatus = state
            with self.assertRaises(frappe.ValidationError):
                api.update_purchase_invoice('PI-DRAFT', data={'modified': self.version})
        self.doc.docstatus = 0
        with self.assertRaises(frappe.TimestampMismatchError):
            api.update_purchase_invoice('PI-DRAFT', data={'modified': '2026-12-13 12:00:00'})
        self.doc.check_permission.side_effect = frappe.PermissionError
        with self.assertRaises(frappe.PermissionError):
            api.update_purchase_invoice('PI-DRAFT', data={'modified': self.version})
        self.doc.save.assert_not_called()
        self.assertTrue(self.db.rollback.called)

    def test_missing_version_and_protected_fields_are_rejected(self):
        for fields in ({'remarks': 'No version'}, {'modified': self.version, 'owner': 'changed'},
                       {'modified': self.version, 'docstatus': 1}):
            with self.assertRaises(frappe.ValidationError):
                api.update_purchase_invoice('PI-DRAFT', data=fields)
        self.get_doc.assert_not_called()

    def test_item_updates_and_return_updates_use_their_validators(self):
        rows = [{'name': 'ROW', 'qty': 2, 'rate': 25}]
        with patch.object(api, '_update_invoice_items') as update_items:
            api.update_purchase_invoice('PI-DRAFT', data={'modified': self.version, 'items': rows})
            update_items.assert_called_once_with(self.doc, rows)
        self.doc.is_return = 1
        with patch.object(api, '_update_return_draft') as update_return:
            data = {'modified': self.version, 'remarks': 'Return'}
            api.update_purchase_invoice('PI-DRAFT', data=data)
            update_return.assert_called_once_with(self.doc, data)

    def test_native_save_failure_rolls_back(self):
        self.doc.save.side_effect = frappe.ValidationError
        with self.assertRaises(frappe.ValidationError):
            api.update_purchase_invoice('PI-DRAFT', data={'modified': self.version})
        self.db.rollback.assert_called_once_with(save_point='purchase_invoice_api_update')

    def test_action_flags_respect_state_and_native_permissions(self):
        with patch.object(frappe, 'has_permission', side_effect=[True, False]) as permission:
            self.assertEqual(api._draft_actions({'name': 'PI-DRAFT', 'docstatus': 0}),
                             {'can_edit': True, 'can_delete': False})
            self.assertEqual([call.args[1] for call in permission.call_args_list], ['write', 'delete'])
        with patch.object(frappe, 'has_permission') as permission:
            for state in (1, 2):
                self.assertEqual(api._draft_actions({'name': 'PI-DRAFT', 'docstatus': state}),
                                 {'can_edit': False, 'can_delete': False})
            permission.assert_not_called()


class TestPurchaseInvoiceResponseBarcode(unittest.TestCase):
    def test_explicit_barcode_uses_permission_filtered_saved_rows(self):
        doc = Mock(docstatus=0)
        doc.name = 'PI-1'
        doc.as_dict.return_value = {'items': [
            {'custom_item_barcode': '629001'}, {'barcode': '629002'}, {}]}
        result = api._response(doc)
        doc.apply_fieldlevel_read_permissions.assert_called_once_with()
        self.assertEqual([row['barcode'] for row in result['invoice']['items']], ['629001', '629002', ''])

    def test_mismatched_request_barcode_is_rejected_before_mapping(self):
        source = SimpleNamespace(name='PI-1', items=[frappe._dict(name='ROW', qty=10, custom_item_barcode='629001')])
        def throw_error(message, exc=frappe.ValidationError):
            raise exc(message)
        with patch.object(api, '_return_quantities', return_value={}), \
                patch.object(api, '_used_return_serials', return_value={}), \
                patch.object(frappe, 'throw', side_effect=throw_error), \
                patch('erpnext.controllers.sales_and_purchase_return.make_return_doc') as mapper:
            with self.assertRaises(frappe.ValidationError):
                api._save_purchase_return(source, {'items': [
                    {'purchase_invoice_item': 'ROW', 'qty': 2, 'barcode': 'WRONG'}]}, 'key', 'digest')
            mapper.assert_not_called()


class TestPositiveReturnEditQuantity(unittest.TestCase):
    def setUp(self):
        self.row = frappe._dict(name='RETURN-ROW', purchase_invoice_item='SOURCE-ROW', qty=-5, rate=25)
        self.doc = SimpleNamespace(name='RETURN-1', return_against='PI-1', items=[self.row])
        self.doc.set = lambda field, value: setattr(self.doc, field, value)
        self.source = SimpleNamespace(name='PI-1', company='Company', currency='AED', conversion_rate=1,
            update_stock=0, supplier='S-1', items=[frappe._dict(name='SOURCE-ROW', qty=10, item_code='A',
                uom='Nos', custom_item_barcode='629001')])
        self.source.get = lambda key: getattr(self.source, key, None)
        self.doc.update = lambda values: [setattr(self.doc, key, value) for key, value in values.items()]
        def throw_error(message, exc=frappe.ValidationError):
            raise exc(message)
        def prepare(row, original, tracking, qty, serials):
            row.qty = -qty
        for target, options in [
            ('retail.api.purchase_invoice._return_source', {'return_value': self.source}),
            ('retail.api.purchase_invoice._return_quantities', {'return_value': {}}),
            ('retail.api.purchase_invoice._used_return_serials', {'return_value': {}}),
            ('retail.api.purchase_invoice._set_return_row', {'side_effect': prepare}),
            ('frappe.throw', {'side_effect': throw_error}),
        ]:
            patched = patch(target, **options)
            patched.start()
            self.addCleanup(patched.stop)

    def test_return_accepts_shared_header_barcode_and_item_fields(self):
        with patch.object(api, '_supplier', return_value=frappe._dict(name='S-1')):
            api._update_return_draft(self.doc, {
                'company': 'Company', 'supplier': {'supplier_id': 'S-1'}, 'currency': 'AED',
                'conversion_rate': 1.0, 'update_stock': 0, 'remarks': 'Updated',
                'items': [{'name': 'RETURN-ROW', 'purchase_invoice_item': 'SOURCE-ROW',
                    'item_code': 'A', 'uom': 'Nos', 'barcode': '629001',
                    'description': 'Updated line', 'warehouse': 'Warehouse', 'qty': 3}]})
        self.assertEqual(self.row.qty, -3)
        self.assertEqual(self.row.description, 'Updated line')
        self.assertEqual(self.row.barcode, '629001')
        self.assertEqual(self.row.custom_item_barcode, '629001')
        self.assertEqual(self.doc.remarks, 'Updated')

    def test_return_rejects_source_company_and_identity_changes(self):
        for data in ({'company': 'Other'}, {'purchase_invoice': 'OTHER'},
                     {'items': [{'name':'RETURN-ROW','item_code':'OTHER'}]},
                     {'items': [{'name':'RETURN-ROW','uom':'Box'}]},
                     {'items': [{'name':'RETURN-ROW','barcode':'WRONG'}]}):
            with self.subTest(data=data), self.assertRaises(frappe.ValidationError):
                api._update_return_draft(self.doc, data)

    def test_positive_quantity_becomes_negative_and_omission_preserves_it(self):
        api._update_return_draft(self.doc, {'items': [{'name': 'RETURN-ROW', 'qty': 3}]})
        self.assertEqual(self.row.qty, -3)
        api._update_return_draft(self.doc, {'items': [{'name': 'RETURN-ROW'}]})
        self.assertEqual(self.row.qty, -3)

    def test_negative_zero_nonfinite_and_excess_quantities_are_rejected(self):
        for qty in (-3, 0, None, 'NaN', float('inf'), 11):
            with self.subTest(qty=qty), self.assertRaises(frappe.ValidationError):
                api._update_return_draft(self.doc, {'items': [{'name': 'RETURN-ROW', 'qty': qty}]})


class TestEditRateAndAmount(unittest.TestCase):
    def setUp(self):
        rounding = patch.object(frappe, 'get_system_settings', return_value="Banker's Rounding (legacy)")
        rounding.start()
        self.addCleanup(rounding.stop)
        def throw_error(message, exc=frappe.ValidationError):
            raise exc(message)
        throwing = patch.object(frappe, 'throw', side_effect=throw_error)
        throwing.start()
        self.addCleanup(throwing.stop)

    def test_matching_rate_and_amount_for_invoice_and_return(self):
        for qty in (3, -3):
            row = frappe._dict(qty=qty, rate=25)
            api._apply_edit_amount(row, {'rate': 30, 'amount': 90})
            self.assertEqual(row.rate, 30)
            self.assertEqual(row.amount, qty * 30)

    def test_amount_only_derives_rate_and_zero_is_preserved(self):
        row = frappe._dict(qty=-3, rate=25)
        api._apply_edit_amount(row, {'amount': 60})
        self.assertEqual((row.rate, row.amount), (20, -60))
        api._apply_edit_amount(row, {'amount': 0})
        self.assertEqual((row.rate, row.amount, row.custom_rate_including_vat), (0, 0, 0))

    def test_inconsistent_negative_and_nonfinite_values_are_rejected(self):
        for values in ({'rate':30,'amount':80}, {'amount':-90}, {'rate':-1},
                       {'rate':'NaN'}, {'amount':float('inf')}):
            with self.subTest(values=values), self.assertRaises(frappe.ValidationError):
                api._apply_edit_amount(frappe._dict(qty=-3, rate=25), values)


class TestEditBarcode(unittest.TestCase):
    def test_public_barcode_maps_to_saved_custom_barcode(self):
        row = frappe._dict()
        api._apply_edit_barcode(row, {'barcode': '629001'})
        self.assertEqual(row.custom_item_barcode, '629001')
        api._apply_edit_barcode(row, {'custom_item_barcode': '629002'})
        self.assertEqual(row.custom_item_barcode, '629002')

    def test_conflicting_aliases_and_invalid_types_are_rejected(self):
        def throw_error(message, exc=frappe.ValidationError):
            raise exc(message)
        with patch.object(frappe, 'throw', side_effect=throw_error):
            for values in ({'barcode':'A','custom_item_barcode':'B'}, {'barcode':123}):
                with self.assertRaises(frappe.ValidationError):
                    api._apply_edit_barcode(frappe._dict(), values)
