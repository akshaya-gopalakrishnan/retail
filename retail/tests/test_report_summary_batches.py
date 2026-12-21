import copy
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import frappe
from retail import pos_settlements as s
from retail.retail_app.report import profitability as p


class TestSummaryBatchReads(unittest.TestCase):
    def test_identical_status_text_is_split_once_per_aggregation(self):
        class CountedStatus(str):
            splits = 0

            def split(self, *args, **kwargs):
                type(self).splits += 1
                return super().split(*args, **kwargs)

        rows = [frappe._dict(source_status=CountedStatus(
            'Stock repost Queued: A; Stock repost Failed: B')) for _ in range(1000)]
        self.assertEqual(p.combined_source_status(rows),
            'Stock repost Failed: B; Stock repost Queued: A')
        self.assertEqual(CountedStatus.splits, 1)

    def test_distinct_warnings_are_not_multiplied_by_grouping(self):
        rows=[frappe._dict(source_status='Stock repost Queued: A; No active GL for X'),
              frappe._dict(source_status='Stock repost Queued: A; Stock repost Failed: B'),
              frappe._dict(source_status='Recorded / Posted')]*1000
        status=p.combined_source_status(rows)
        self.assertEqual(status, 'No active GL for X; Stock repost Failed: B; Stock repost Queued: A')
        self.assertEqual(p.combined_source_status([frappe._dict(source_status=status)]*10),status)
        self.assertEqual(p.combined_source_status([]),'Recorded / Posted')

    def test_settlements_once_per_bill_and_balances_once_per_customer(self):
        rows=[frappe._dict(invoice_no='B1',customer='C'),
              frappe._dict(invoice_no='B1',customer='C'),
              frappe._dict(invoice_no='B2',customer='C'),
              frappe._dict(invoice_no='MISSING',customer='C')]
        allocations=[
            frappe._dict(transaction='T1',settlement_type='Credit Sale',requested_amount=100,status='Applied'),
            frappe._dict(transaction='T1',settlement_type='Credit Note Redeemed',requested_amount=20,
                         applied_amount=15,unresolved_amount=5,status='Pending'),
            frappe._dict(transaction='T1',settlement_type='Credit Sale',requested_amount=999,status='Cancelled'),
            frappe._dict(transaction='T2',settlement_type='Credit Note Issued',requested_amount=35,status='Applied'),
        ]
        def get_all(dt,**kw):
            if dt=='POS Accepted Transaction':
                return [frappe._dict(name='T1',pos_invoice='B1'),frappe._dict(name='T2',pos_invoice='B2')]
            self.assertEqual(dt,'POS Settlement Allocation')
            return allocations
        with patch.object(frappe,'get_all',side_effect=get_all) as reads, patch.object(
                frappe,'db',SimpleNamespace(get_value=lambda *a,**kw: self.fail('per-bill lookup'))):
            s.add_report_summaries(rows)
            self.assertEqual(reads.call_count,2)
        self.assertEqual(rows[0].credit_sales,100)
        self.assertEqual(rows[0].credit_notes_redeemed,20)
        self.assertEqual(rows[0].credit_notes_applied,15)
        self.assertEqual(rows[0].credit_notes_unresolved,5)
        self.assertEqual(rows[0].pending_credit_allocations,1)
        self.assertEqual(rows[1].credit_sales,0)
        self.assertEqual(rows[2].credit_notes_issued,35)
        self.assertNotIn('pending_credit_allocations',rows[3])

    def test_duplicate_links_keep_native_selection(self):
        rows=[frappe._dict(invoice_no='B')]
        def get_all(dt,**kw):
            if dt=='POS Accepted Transaction':
                return [frappe._dict(name=n,pos_invoice='B') for n in ('OTHER','SELECTED')]
            self.assertEqual(kw['filters']['transaction'][1],['SELECTED'])
            return []
        with patch.object(frappe,'get_all',side_effect=get_all), patch.object(
                frappe,'db',SimpleNamespace(get_value=lambda *a,**kw: frappe._dict(name='SELECTED'))):
            s.add_report_summaries(rows)
        self.assertEqual(rows[0].credit_sales,0)

    def test_invoice_reads_are_bounded_and_empty_does_not_query(self):
        rows=[frappe._dict(invoice_no=str(i)) for i in range(1001)]
        with patch.object(frappe,'get_all',return_value=[]) as reads:
            s.add_report_summaries(rows)
            self.assertEqual([len(c.kwargs['filters']['pos_invoice'][1]) for c in reads.call_args_list],[500,500,1])
            reads.reset_mock()
            s.add_report_summaries([])
            reads.assert_not_called()
