"""Payment placement must follow Is Paid's column, independent of stock layout."""
import unittest
from types import SimpleNamespace
from retail.purchase_invoice_layout import payment_header_order, PAYMENT_FIELDS


def fields(*specs):
    return [SimpleNamespace(fieldname=name, fieldtype=kind) for name, kind in specs]


class TestPaymentHeaderLayout(unittest.TestCase):
    def test_three_column_header_with_stock_options_in_items(self):
        meta = fields(('header','Section Break'),('supplier','Link'),('date_column','Column Break'),
            ('posting_date','Date'),('paid_column','Column Break'),('is_paid','Check'),
            ('is_return','Check'),('apply_tds','Check'),('supplier_invoice','Section Break'),
            ('bill_no','Data'),('items_section','Section Break'),('set_warehouse','Link'),
            ('stock_column','Column Break'),('is_subcontracted','Check'),
            ('mode_of_payment','Link'),('cash_bank_account','Link'),('paid_amount','Currency'))
        order = payment_header_order(meta)
        self.assertEqual(order[order.index('apply_tds')+1:order.index('supplier_invoice')], list(PAYMENT_FIELDS))
        self.assertEqual(len(order), len(set(order)))
        self.assertGreater(order.index('is_subcontracted'), order.index('items_section'))

    def test_four_column_header_retains_checkbox_order(self):
        meta = fields(('header','Section Break'),('is_paid','Check'),('is_return','Check'),
            ('apply_tds','Check'),('is_subcontracted','Check'),('warehouse_column','Column Break'),
            ('update_stock','Check'),('items_section','Section Break'),
            ('mode_of_payment','Link'),('cash_bank_account','Link'),('paid_amount','Currency'))
        order = payment_header_order(meta)
        self.assertEqual(order[:5], ['header','is_paid','is_return','apply_tds','is_subcontracted'])
        self.assertEqual(order[5:8], list(PAYMENT_FIELDS))
        self.assertEqual(order[8], 'warehouse_column')
        by_name = {f.fieldname:f for f in meta}
        self.assertEqual(order, payment_header_order([by_name[n] for n in order]))
