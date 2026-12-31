"""Run with an initialized retail-test.localhost connection; writes roll back."""

import unittest
from unittest.mock import patch

import frappe
from frappe.utils import add_to_date, now_datetime

from retail.api import pos_sync
from retail import pos_deleted_items as deleted


class TestDeletedItemSync(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.savepoint = "deleted_item_sync_test"
		frappe.db.savepoint(self.savepoint)
		self.code = "SYNC-DELETE-" + frappe.generate_hash(length=10)

	def tearDown(self):
		frappe.db.rollback(save_point=self.savepoint)

	def make_item(self, sales=1):
		return frappe.get_doc({"doctype": "Item", "item_code": self.code,
			"item_name": self.code, "is_sales_item": sales,
			"item_group": frappe.db.get_value("Item Group", {"is_group": 0}, "name"),
			"stock_uom": frappe.db.get_value("UOM", {}, "name"),
			"is_stock_item": 0}).insert(ignore_permissions=True, set_name=self.code)

	def matching(self, rows):
		return [row for row in rows if row["item_code"] == self.code]

	def test_native_delete_full_incremental_and_recreation(self):
		doc = self.make_item()
		self.code = doc.name
		before = now_datetime()
		frappe.delete_doc("Item", doc.name, ignore_permissions=True)
		self.assertTrue(frappe.db.exists(deleted.DOCTYPE, doc.name))
		for cursor in (None, before):
			result = pos_sync._catalog_master_data(None, cursor)
			rows = self.matching(result["items"])
			self.assertEqual(len(rows), 1)
			row = rows[0]
			self.assertEqual(row.disabled, 1)
			self.assertEqual(row.item_name, doc.item_name)
			self.assertEqual(row.stock_uom, doc.stock_uom)
			self.assertGreaterEqual(row.modified, before)
			self.assertEqual(row.modified, row.modified_on)
			self.assertEqual(row.serial_numbers, [])
			self.assertEqual(row.batches, [])
			self.assertNotIn("description", row)
		self.assertFalse(self.matching(deleted.deleted_master_items(None, add_to_date(now_datetime(), seconds=1))))
		self.make_item()
		self.assertFalse(self.matching(deleted.deleted_master_items(None)))
		self.assertEqual(self.matching(pos_sync._catalog_master_data(None)["items"])[0].disabled, 0)

	def test_non_sales_deletion_is_not_exported(self):
		doc = self.make_item(sales=0)
		frappe.delete_doc("Item", doc.name, ignore_permissions=True)
		self.assertFalse(frappe.db.exists(deleted.DOCTYPE, doc.name))

	def test_rolled_back_delete_restores_item_and_removes_sync_record(self):
		doc = self.make_item()
		frappe.db.savepoint("before_item_delete")
		frappe.delete_doc("Item", doc.name, ignore_permissions=True)
		self.assertTrue(frappe.db.exists(deleted.DOCTYPE, doc.name))
		frappe.db.rollback(save_point="before_item_delete")
		self.assertTrue(frappe.db.exists("Item", doc.name))
		self.assertFalse(frappe.db.exists(deleted.DOCTYPE, doc.name))

	def test_snapshot_packings_whitelist_and_cursor(self):
		when = now_datetime()
		snapshot = {"name": self.code, "item_code": self.code, "item_name": "Deleted product",
			"is_sales_item": 1, "stock_uom": "Nos", "custom_barcode": "DELETE-SCAN",
			"description": "PRIVATE", "custom_sales_gross_rate": 12,
			"custom_retail_packing_detail": [{"name": "packing-" + self.code,
				"parent": self.code, "packing_name": "Deleted product - Box x6", "uom": "Box",
				"conversion_factor": 6, "barcode": "DELETE-PACK", "selling_gross_rate": 72,
				"private_field": "PRIVATE"}]}
		deleted._save_snapshot(snapshot, when)
		for warehouse in (None, frappe.db.get_value("Warehouse", {"is_group": 0}, "name")):
			rows = self.matching(deleted.deleted_master_items(warehouse))
			self.assertEqual(len(rows), 1)
			row = rows[0]
			self.assertEqual(row.barcode, "DELETE-SCAN")
			self.assertEqual(row.selling_rate, 12)
			self.assertNotIn("description", row)
			self.assertEqual(row.packings[0].disabled, 1)
			self.assertEqual(row.packings[0].barcode, "DELETE-PACK")
			self.assertEqual(row.packings[0].conversion_factor, 6)
			self.assertEqual(row.packings[0].modified, when)
			self.assertNotIn("private_field", row.packings[0])
		catalog = pos_sync._catalog_master_data(None)
		self.assertTrue(any(row.barcode == "DELETE-PACK" and row.disabled == 1 for row in catalog["packing_details"]))
		response = pos_sync.get_pos_master_data()
		self.assertEqual(self.matching(response["items"])[0].disabled, 1)
		self.assertEqual(self.matching(response["items"])[0].packings[0].disabled, 1)

	def test_backfill_preserves_latest_deletion_and_is_idempotent(self):
		old = add_to_date(now_datetime(), days=-1)
		new = now_datetime()
		rows = [frappe._dict(deleted_name=self.code, creation=when,
			data=frappe.as_json({"name": self.code, "is_sales_item": 1, "item_name": label}))
			for when, label in ((old, "Old"), (new, "Latest"))]
		get_all = frappe.get_all
		def query(doctype, *args, **kwargs):
			return rows if doctype == "Deleted Document" else get_all(doctype, *args, **kwargs)
		with patch.object(frappe, "get_all", side_effect=query):
			deleted.backfill()
			deleted.backfill()
		row = frappe.get_doc(deleted.DOCTYPE, self.code)
		self.assertEqual(row.deleted_on, new)
		self.assertEqual(frappe.parse_json(row.snapshot)["item_name"], "Latest")


def run():
    from retail.tests import test_pos_deleted_items, test_pos_catalog_item_codes, test_pos_master_optional_context, test_pos_master_compatibility
    suite = unittest.TestSuite(unittest.defaultTestLoader.loadTestsFromModule(module) for module in (
        test_pos_deleted_items, test_pos_catalog_item_codes, test_pos_master_optional_context, test_pos_master_compatibility))
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    frappe.db.rollback()
    if not result.wasSuccessful():
        raise AssertionError("Deleted-item sync validation failed")
    return {"passed": result.testsRun, "site": frappe.local.site, "test_writes": "rolled back"}
