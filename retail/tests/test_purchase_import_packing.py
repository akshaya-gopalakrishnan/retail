import unittest
from unittest.mock import Mock, patch

import frappe
from erpnext.controllers.buying_controller import BuyingController
from erpnext.utilities.transaction_base import validate_uom_is_integer
from retail.domains.purchase.import_packing import resolve_import_packing


class TestPurchaseImportPacking(unittest.TestCase):
    def setUp(self):
        self.old_import = frappe.flags.in_import
        frappe.flags.in_import = True
        self.item = frappe._dict(stock_uom="Nos", uoms=[
            frappe._dict(uom="Nos", conversion_factor=1),
            frappe._dict(uom="Box-16", conversion_factor=16)],
            custom_retail_packing_detail=[frappe._dict(
                packing_uom="Box", uom="Box-16", conversion_factor=16,
                barcode="PACK16", disabled=0)])
        self.row = frappe._dict(idx=3, item_code="I-1105", uom="Box", qty=0.5,
                                conversion_factor=1, rate=95)
        self.doc = frappe._dict(doctype="Purchase Invoice", items=[self.row])
        self.doc.is_new = lambda: True
        self.item_patch = patch.object(frappe, "get_cached_doc", return_value=self.item)
        self.item_patch.start()

    def tearDown(self):
        self.item_patch.stop()
        frappe.flags.in_import = self.old_import

    def test_half_box_becomes_eight_nos_and_preserves_price(self):
        resolve_import_packing(self.doc)
        # Exercise native quantity calculation and both native UOM validations.
        self.row.meta = Mock()
        self.row.precision = lambda field: 6
        self.doc.get_all_children = lambda **kwargs: [self.row]
        with patch.object(frappe.db, "get_single_value", return_value=0):
            BuyingController.set_qty_as_per_stock_uom(self.doc)
        with patch.object(frappe.db, "get_values", return_value=[("Nos",)]):
            validate_uom_is_integer(self.doc, "uom", "qty")
            validate_uom_is_integer(self.doc, "stock_uom", "stock_qty")
        self.assertEqual(self.row.stock_qty, 8)
        self.assertEqual(self.row.uom, "Box")
        self.assertEqual(self.row.rate, 95)
        self.assertEqual(self.row.qty * self.row.rate, 47.5)

    def test_ambiguous_boxes_require_barcode(self):
        self.item.custom_retail_packing_detail.append(frappe._dict(
            packing_uom="Box", uom="Box-12", conversion_factor=12, barcode="PACK12"))
        with patch.object(frappe, "throw", side_effect=frappe.ValidationError):
            with self.assertRaises(frappe.ValidationError):
                resolve_import_packing(self.doc)
        self.row.barcode = "PACK16"
        resolve_import_packing(self.doc)
        self.assertEqual(self.row.conversion_factor, 16)

    def test_invalid_conversion_is_rejected(self):
        self.item.uoms[1].conversion_factor = 12
        with patch.object(frappe, "throw", side_effect=frappe.ValidationError):
            with self.assertRaises(frappe.ValidationError):
                resolve_import_packing(self.doc)

    def test_normal_entry_existing_documents_and_native_uoms_unchanged(self):
        for imported, new, uom in [(False, True, "Box"), (True, False, "Box"),
                                   (True, True, "Nos"), (True, True, "Box-16")]:
            with self.subTest(imported=imported, new=new, uom=uom):
                frappe.flags.in_import = imported
                self.doc.is_new = lambda: new
                self.row.uom = uom
                self.row.conversion_factor = 7
                resolve_import_packing(self.doc)
                self.assertEqual(self.row.conversion_factor, 7)

    def test_disabled_packing_is_not_used(self):
        self.item.custom_retail_packing_detail[0].disabled = 1
        resolve_import_packing(self.doc)
        self.assertEqual(self.row.conversion_factor, 1)
