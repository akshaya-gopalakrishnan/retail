import unittest
from contextlib import ExitStack
from unittest.mock import patch

import frappe
from retail.api import pos_sync


class TestOptionalMasterContext(unittest.TestCase):
    def setUp(self):
        frappe.local.flags = frappe._dict(in_test=False)

    def test_optional_parameters_do_not_select_counter(self):
        for branch, counter in [(None, None), ('BRANCH', None), (None, 'C001')]:
            with self.subTest(branch=branch, counter=counter), ExitStack() as stack:
                stack.enter_context(patch.object(pos_sync, '_assert_pos_user'))
                stack.enter_context(patch.object(pos_sync, '_as_dict', return_value=frappe._dict(
                    branch=branch, counter_code=counter, modified_after='CURSOR')))
                resolve = stack.enter_context(patch.object(pos_sync, '_counter'))
                general = stack.enter_context(patch.object(pos_sync, '_general_pos_master_data', return_value={'status': 'Success'}))
                self.assertEqual(pos_sync.get_pos_master_data(branch, counter), {'status': 'Success'})
                resolve.assert_not_called()
                general.assert_called_once_with(branch, counter, 'CURSOR')

    def test_general_master_has_no_terminal_stock_or_promotions(self):
        item = frappe._dict(item_code='ITEM', current_stock=0, packings=[{'current_stock': 0}])
        with ExitStack() as stack:
            stack.enter_context(patch.object(pos_sync, '_catalog_master_data', return_value={'items': [item], 'packing_details': []}))
            stack.enter_context(patch.object(pos_sync, '_supplier_master_rows', return_value=[{'name': 'SUP'}]))
            stack.enter_context(patch.object(pos_sync, '_warehouse_master_rows', return_value=[{'name': 'WH', 'company': 'CO'}]))
            stack.enter_context(patch.object(pos_sync, '_batch_master_rows', return_value=[{'name': 'B1', 'item_code': 'ITEM'}]))
            stack.enter_context(patch.object(pos_sync, '_pos_payment_modes', return_value=[]))
            stack.enter_context(patch.object(pos_sync, 'get_system_timezone', return_value='Asia/Dubai'))
            stack.enter_context(patch.object(pos_sync, 'now_datetime', return_value='2026-11-28 12:00:00'))
            stack.enter_context(patch.object(pos_sync, 'with_item_identity', side_effect=lambda payload, *a, **kw: payload))
            stack.enter_context(patch.object(pos_sync, '_stock_transaction_master_data', return_value={
                'stock_entry_types': [{'name': 'Damage', 'purpose': 'Material Issue'}],
                'stock_reconciliation_purposes': ['Opening Stock', 'Stock Reconciliation']}))
            stack.enter_context(patch.object(frappe, 'get_all', return_value=[]))
            stack.enter_context(patch.object(frappe, 'get_roles', return_value=['System Manager']))
            result = pos_sync._general_pos_master_data()
        self.assertIsNone(result['counter'])
        self.assertIsNone(item.current_stock)
        self.assertIsNone(item.packings[0]['current_stock'])
        self.assertEqual(result['suppliers'], [{'name': 'SUP'}])
        self.assertEqual(result['promo_prices'], [])
        self.assertEqual(result['warehouses'], [{'name': 'WH', 'company': 'CO'}])
        self.assertEqual(list(result)[-3:], ['counters', 'stock_entry_types', 'stock_reconciliation_purposes'])
        self.assertEqual(result['stock_entry_types'], [{'name': 'Damage', 'purpose': 'Material Issue'}])
        self.assertEqual(result['stock_reconciliation_purposes'], ['Opening Stock', 'Stock Reconciliation'])
        self.assertEqual(result['batches'], [{'name': 'B1', 'item_code': 'ITEM'}])

    def test_suppliers_include_disabled_changes_for_incremental_sync(self):
        with patch.object(frappe, 'get_all', return_value=[]) as query:
            pos_sync._supplier_master_rows([['modified', '>', 'CURSOR']])
        self.assertEqual(query.call_args.kwargs['filters'], [['modified', '>', 'CURSOR']])
        self.assertIn('disabled', query.call_args.kwargs['fields'])

    def test_purchase_masters_sync_independent_changes_and_disabled_rows(self):
        for helper, doctype, fields in (
            (pos_sync._warehouse_master_rows, 'Warehouse', ('company', 'is_group', 'disabled')),
            (pos_sync._batch_master_rows, 'Batch', ('item as item_code', 'manufacturing_date', 'expiry_date', 'disabled')),
        ):
            for cursor in ([], [['modified', '>', 'CURSOR']]):
                with self.subTest(doctype=doctype, cursor=cursor), patch.object(frappe, 'get_all', return_value=[]) as query:
                    helper(cursor)
                    self.assertEqual(query.call_args.args[0], doctype)
                    self.assertEqual(query.call_args.kwargs['filters'], cursor)
                    self.assertEqual(query.call_args.kwargs['limit_page_length'], 0)
                    for field in fields:
                        self.assertIn(field, query.call_args.kwargs['fields'])

    def test_counter_master_includes_purchase_masters_without_changing_counter(self):
        counter = frappe._dict(warehouse='WH', company='CO')
        counter.as_dict = lambda: {'warehouse': 'WH', 'company': 'CO'}
        with ExitStack() as stack:
            for name, result in (
                ('_assert_pos_user', None), ('_counter', counter),
                ('_catalog_master_data', {'items': []}), ('_pos_tax_config', {'rate': 5}),
                ('_company_bill_format', {}), ('_get_pos_promo_prices', {'promotions': []}),
                ('get_pos_buy_x_get_y_promotions', {'promotions': []}),
                ('_customer_master_rows', []), ('_supplier_master_rows', []),
                ('_warehouse_master_rows', [{'name': 'WH', 'company': 'CO'}]),
                ('_batch_master_rows', [{'name': 'B1', 'item_code': 'ITEM'}]),
                ('_operator_master_rows', []), ('_pos_payment_modes', []),
                ('get_system_timezone', 'Asia/Dubai'), ('now_datetime', '2026-12-11 12:00:00'),
            ):
                stack.enter_context(patch.object(pos_sync, name, return_value=result))
            stack.enter_context(patch('retail.api.gift_vouchers.get_gift_voucher_promotions', return_value={'promotions': []}))
            stack.enter_context(patch.object(pos_sync, 'with_item_identity', side_effect=lambda payload, *a, **kw: payload))
            stack.enter_context(patch.object(pos_sync, '_as_dict', return_value=frappe._dict(branch='BRANCH', counter_code='C001', modified_after=None)))
            stack.enter_context(patch.object(pos_sync, '_stock_transaction_master_data', return_value={
                'stock_entry_types': [{'name': 'Damage', 'purpose': 'Material Issue'}],
                'stock_reconciliation_purposes': ['Opening Stock', 'Stock Reconciliation']}))
            stack.enter_context(patch.object(frappe, 'get_all', return_value=[]))
            result = pos_sync.get_pos_master_data('BRANCH', 'C001')
        self.assertEqual(result['counter']['warehouse'], 'WH')
        self.assertEqual(result['tax_config'], {'rate': 5})
        self.assertEqual(result['warehouses'][0]['name'], 'WH')
        self.assertEqual(list(result)[-3:], ['counters', 'stock_entry_types', 'stock_reconciliation_purposes'])
        self.assertEqual(result['stock_entry_types'], [{'name': 'Damage', 'purpose': 'Material Issue'}])
        self.assertEqual(result['stock_reconciliation_purposes'], ['Opening Stock', 'Stock Reconciliation'])
        self.assertEqual(result['batches'][0]['item_code'], 'ITEM')
