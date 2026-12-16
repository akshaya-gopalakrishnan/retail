"""Batch query counts, child isolation and exact status memo equivalence."""
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import frappe
from retail.retail_app.report import profitability as p
from retail.tests.test_profitability_vat_memo import invoice


class TestProfitabilityBatchLoading(unittest.TestCase):
    def test_batches_preserve_permission_selection_order_and_child_scope(self):
        names = ['B', 'A', 'C']
        def get_all(kind, **kwargs):
            scope = kwargs['filters']
            if kind == 'POS Invoice':
                return [frappe._dict(name=n) for n in reversed(scope['name'][1])]
            self.assertEqual(scope['parenttype'], 'POS Invoice')
            self.assertEqual(scope['parentfield'], 'items' if kind == 'Item Rows' else 'taxes')
            return [frappe._dict(parent=n, name=n+'-child', idx=1) for n in scope['parent'][1]]
        meta = SimpleNamespace(get_field=lambda f: SimpleNamespace(options='Item Rows' if f == 'items' else 'Tax Rows'),
            has_field=lambda f: True)
        def make_doc(data):
            data["flags"] = frappe._dict()
            return data
        with patch.object(frappe, 'get_meta', return_value=meta), patch.object(
                frappe, 'db', SimpleNamespace(get_table_columns=lambda dt: ['name','parent','idx','parenttype','parentfield'])), patch.object(
                frappe, 'get_all', side_effect=get_all) as reads, patch.object(
                frappe, 'get_doc', side_effect=make_doc):
            result = list(p.iter_report_invoices('POS Invoice', names, batch_size=2))
            self.assertEqual(reads.call_count, 6)
            self.assertEqual([r.name for r in result], names)
            self.assertEqual([r['items'][0].parent for r in result], names)
            self.assertEqual([r['taxes'][0].parent for r in result], names)
            self.assertTrue(all(r.doctype == 'POS Invoice' for r in result))
            reads.reset_mock()
            self.assertEqual(list(p.iter_report_invoices('POS Invoice', [])), [])
            reads.assert_not_called()

    def test_status_cache_exact_equality_and_freshness(self):
        doc = invoice()
        doc.doctype = 'POS Invoice'
        doc.consolidated_invoice = 'SI'
        values = frappe._dict(revenue_status='Recorded', tax_status='Recorded', cost_status='Posted')
        with patch.object(frappe, 'db', SimpleNamespace(exists=lambda *a, **k: True,
                sql=lambda *a, **k: [frappe._dict(name='REPOST', status='Failed', item_code='SKU', warehouse='WH', base_item=None, base_warehouse=None)])), patch.object(
                frappe, 'get_all', return_value=['ITEM']) as links:
            expected = p.source_status(doc, values)
            links.reset_mock()
            memo = {}
            self.assertEqual(p.source_status(doc, values, memo=memo), expected)
            self.assertEqual(p.source_status(doc, values, memo=memo), expected)
            self.assertEqual(links.call_count, 1)
            self.assertEqual(p.source_status(doc, values, memo={}), expected)
            self.assertEqual(links.call_count, 2)
            doc.items[0].name = 'UNMATCHED'
            self.assertIn('Stale or unmatched', p.source_status(doc, values, memo=memo))

    def test_repost_pair_index_cross_products_duplicates_and_company_isolation(self):
        entries = [
            frappe._dict(name='R1', status='Queued', item_code='A', warehouse='W1', base_item='B', base_warehouse='W2'),
            frappe._dict(name='R1', status='Queued', item_code='A', warehouse='W1', base_item='B', base_warehouse='W2'),
            frappe._dict(name='R2', status='Failed', item_code=None, warehouse=None, base_item='B', base_warehouse='W2'),
            frappe._dict(name='R3', status='In Progress', item_code='A', warehouse='W2', base_item=None, base_warehouse=None),
        ]
        memo = {}
        with patch.object(frappe, 'db', SimpleNamespace(sql=lambda *a, **k: entries)):
            rows = p.matching_report_reposts('C', ('A','B'), ('W1','W2'), memo)
            self.assertEqual([r.name for r in rows], ['R1','R2','R3'])
            self.assertEqual([r.name for r in p.matching_report_reposts('C', ('B',), ('W2',), memo)], ['R1','R2'])
            self.assertEqual(p.matching_report_reposts('C', ('Z',), ('W1',), memo), [])
            p.matching_report_reposts('OTHER', ('A',), ('W1',), memo)
            self.assertEqual(len(memo), 2)

    def test_cost_queries_are_per_batch_and_flags_keep_zero_and_missing(self):
        docs = [SimpleNamespace(doctype='POS Invoice', name=str(i), flags={},
            items=[frappe._dict(name='ROW-'+str(i))], get=lambda field: None) for i in range(501)]
        def costs(batch):
            return {doc.items[0].name: (0 if int(doc.name) % 2 else None) for doc in batch}
        with patch.object(p, 'bulk_posted_costs', side_effect=costs) as query, patch.object(
                p, 'prime_status_memo') as statuses:
            result = list(p.iter_report_inputs(iter(docs), {}, batch_size=250))
            self.assertEqual(result, docs)
            self.assertEqual([len(c.args[0]) for c in query.call_args_list], [250, 250, 1])
            self.assertEqual(statuses.call_count, 3)
        self.assertEqual(p.posted_costs(docs[0]), {'ROW-0': None})
        self.assertEqual(p.posted_costs(docs[1]), {'ROW-1': 0})

    def test_projection_keeps_financial_inputs_and_omits_unrelated_columns(self):
        columns = 'name company currency conversion_rate base_net_total custom_pos_completed_payload return_against parent idx stock_qty base_net_amount distributed_discount_amount pos_invoice_item delivery_note dn_detail account_head item_wise_tax_detail base_tax_amount_after_discount_amount _comments description'.split()
        with patch.object(frappe,'db',SimpleNamespace(get_table_columns=lambda dt: columns)):
            header=p.report_input_fields('POS Invoice','header')
            items=p.report_input_fields('POS Invoice Item','items')
            taxes=p.report_input_fields('Sales Taxes and Charges','taxes')
        self.assertTrue({'company','currency','conversion_rate','base_net_total','custom_pos_completed_payload','return_against'} <= set(header))
        self.assertTrue({'parent','idx','stock_qty','base_net_amount','distributed_discount_amount','pos_invoice_item','delivery_note','dn_detail'} <= set(items))
        self.assertTrue({'account_head','item_wise_tax_detail','base_tax_amount_after_discount_amount'} <= set(taxes))
        for fields in (header,items,taxes):
            self.assertNotIn('*',fields)
            self.assertNotIn('_comments',fields)
            self.assertNotIn('description',fields)

    def test_projection_filters_optional_site_fields(self):
        with patch.object(frappe,'db',SimpleNamespace(get_table_columns=lambda dt: ['name','company'])):
            fields=p.report_input_fields('Sales Invoice','header')
        self.assertIn('name',fields)
        self.assertIn('company',fields)
        self.assertNotIn('pos_branch',fields)
        self.assertNotIn('custom_van',fields)

    def test_projection_keeps_legacy_physical_columns_used_by_calculations(self):
        with patch.object(frappe,'db',SimpleNamespace(get_table_columns=lambda dt: ['name','branch','pos_terminal_id'])), patch.object(
                frappe,'get_meta',side_effect=AssertionError('DocField metadata must not remove existing values')):
            fields=p.report_input_fields('Sales Invoice','header')
        self.assertEqual(fields,['name','branch','pos_terminal_id'])
