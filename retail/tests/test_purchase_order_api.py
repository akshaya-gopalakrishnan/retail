import unittest
from unittest.mock import Mock, patch

import frappe
from retail.api import purchase_order as api


class TestPurchaseOrderDetail(unittest.TestCase):
    def setUp(self):
        frappe.local.flags = frappe._dict(in_test=False)
        frappe.local.session = frappe._dict(user='purchase@example.com')
        self.row = frappe._dict(name='row-1', item_code='A', qty=100,
            received_qty=10, amount=1000, billed_amt=100, uom='Box', stock_uom='Nos')
        self.doc = frappe._dict(name='PO-24', check_permission=Mock())
        self.doc.items = [self.row]
        self.item = frappe._dict(has_batch_no=1, has_serial_no=0,
            custom_barcode='STOCK', barcodes=[frappe._dict(uom='Box', barcode='BOX')])
        self.patches = [
            patch.object(frappe, 'has_permission'),
            patch('retail.mobile_app_settings.require_workspace'),
            patch.object(frappe, 'get_doc', return_value=self.doc),
            patch.object(frappe, 'get_cached_doc', return_value=self.item),
        ]
        self.mocks = [p.start() for p in self.patches]
        for p in self.patches:
            self.addCleanup(p.stop)

    def test_row_identity_balances_and_uom_barcode(self):
        result = api.get_purchase_order('PO-24')
        row = result['items'][0]
        self.assertEqual(result['name'], 'PO-24')
        self.assertEqual(row['po_detail'], 'row-1')
        self.assertEqual(row['remaining_to_receive_qty'], 90)
        self.assertEqual(row['remaining_to_bill_amount'], 900)
        self.assertEqual(row['barcode'], 'BOX')
        self.assertEqual(row['has_batch_no'], 1)
        self.doc.check_permission.assert_called_once_with('read')
        self.mocks[1].assert_called_once_with('mobile:inventory.purchase_invoice')

    def test_over_processed_balances_and_barcode_fallback(self):
        self.row.received_qty = 110
        self.row.billed_amt = 1100
        self.row.uom = 'Unknown'
        row = api.get_purchase_order('PO-24')['items'][0]
        self.assertEqual(row['remaining_to_receive_qty'], 0)
        self.assertEqual(row['remaining_to_bill_amount'], 0)
        self.assertEqual(row['barcode'], '')
        self.row.uom = 'Nos'
        self.assertEqual(api.get_purchase_order('PO-24')['items'][0]['barcode'], 'STOCK')
        self.row.custom_item_barcode = 'SAVED'
        self.assertEqual(api.get_purchase_order('PO-24')['items'][0]['barcode'], 'SAVED')

    def test_guest_invalid_name_and_document_permission(self):
        with patch.object(frappe, 'throw', side_effect=frappe.ValidationError), self.assertRaises(frappe.ValidationError):
            api.get_purchase_order(' ')
        self.mocks[2].assert_not_called()
        self.doc.check_permission.side_effect = frappe.PermissionError
        with self.assertRaises(frappe.PermissionError):
            api.get_purchase_order('PO-24')
        self.mocks[3].assert_not_called()
        frappe.local.session.user = 'Guest'
        with patch.object(frappe, 'throw', side_effect=frappe.AuthenticationError), self.assertRaises(frappe.AuthenticationError):
            api.get_purchase_order('PO-24')
