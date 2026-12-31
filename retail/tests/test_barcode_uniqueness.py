"""Exercise barcode uniqueness through real Item insert/save hooks."""

import frappe
from frappe.tests.utils import FrappeTestCase


class TestBarcodeUniqueness(FrappeTestCase):
	def item(self):
		code = "BARCODE-UNIQUE-" + frappe.generate_hash(length=10)
		return frappe.get_doc({
			"doctype": "Item", "item_code": code, "item_name": code,
			"item_group": frappe.db.get_value("Item Group", {"is_group": 0}, "name"),
			"stock_uom": "Nos", "is_stock_item": 0, "custom_barcode": code,
		})

	def packing(self, item, barcode, factor=1):
		item.append("custom_retail_packing_detail", {
			"packing_uom": "Nos", "conversion_factor": factor, "barcode": barcode,
		})

	def test_master_cannot_be_reused_by_own_packing(self):
		item = self.item().insert(ignore_permissions=True)
		self.packing(item, item.custom_barcode)
		with self.assertRaisesRegex(frappe.ValidationError, "repeated in this item"):
			item.save(ignore_permissions=True)
		self.assertFalse(frappe.db.exists("Retail Packing Detail", {"parent": item.name}))

	def test_packing_cannot_be_reused_by_own_master(self):
		item = self.item()
		self.packing(item, item.custom_barcode + "-PACK")
		item.insert(ignore_permissions=True)
		item.custom_barcode = item.custom_retail_packing_detail[0].barcode
		with self.assertRaisesRegex(frappe.ValidationError, "repeated in this item"):
			item.save(ignore_permissions=True)

	def test_packing_rows_require_distinct_barcodes(self):
		for factor in (1, 2):
			item = self.item()
			self.packing(item, item.custom_barcode + "-PACK")
			self.packing(item, item.custom_barcode + "-PACK", factor)
			with self.assertRaisesRegex(frappe.ValidationError, "repeated in this item"):
				item.insert(ignore_permissions=True)

	def test_cross_item_master_and_packing_conflicts_and_unchanged_save(self):
		original = self.item()
		self.packing(original, original.custom_barcode + "-PACK")
		original.insert(ignore_permissions=True)
		original.save(ignore_permissions=True)
		for barcode in (original.custom_barcode, original.custom_retail_packing_detail[0].barcode):
			for as_packing in (False, True):
				item = self.item()
				if as_packing:
					self.packing(item, barcode)
				else:
					item.custom_barcode = barcode
				with self.assertRaisesRegex(frappe.ValidationError, "already used by item"):
					item.insert(ignore_permissions=True)
