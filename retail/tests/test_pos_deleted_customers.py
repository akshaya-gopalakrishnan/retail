"""Native customer deletion and existing master-envelope compatibility."""

import unittest
from unittest.mock import patch

import frappe
from frappe.utils import add_to_date, now_datetime

from retail.api import pos_sync
from retail import pos_deleted_customers as deleted


class TestDeletedCustomerSync(unittest.TestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.savepoint = "deleted_customer_sync_test"
		frappe.db.savepoint(self.savepoint)
		self.code = "SYNC-CUSTOMER-" + frappe.generate_hash(length=10)
		self.company = frappe.db.get_value("Company", {}, "name")

	def tearDown(self):
		frappe.db.rollback(save_point=self.savepoint)

	def make_customer(self, disabled=0):
		return frappe.get_doc({"doctype": "Customer", "customer_name": self.code,
			"customer_type": "Individual", "disabled": disabled,
			"customer_group": frappe.db.get_value("Customer Group", {"is_group": 0}, "name"),
			"territory": frappe.db.get_value("Territory", {"is_group": 0}, "name")
		}).insert(ignore_permissions=True, set_name=self.code)

	def matching(self, rows):
		return [row for row in rows if row["name"] == self.code]

	def test_disabled_customers_are_returned_in_full_and_delta(self):
		before = now_datetime()
		doc = self.make_customer()
		doc.disabled = 1
		doc.save(ignore_permissions=True)
		for filters in ([], [["modified", ">", before]]):
			for company in (None, self.company):
				row = self.matching(pos_sync._customer_master_rows(company, filters))[0]
				self.assertEqual(row.disabled, 1)
				self.assertEqual(row.customer_name, doc.customer_name)
				if company:
					self.assertIn("unused_credit_notes", row)
					self.assertIn("loyalty_balances", row)
		self.assertEqual(self.matching(pos_sync.get_pos_master_data()["customers"])[0].disabled, 1)

	def test_native_delete_returns_same_disabled_flag_and_recreation_wins(self):
		doc = self.make_customer()
		before = now_datetime()
		frappe.delete_doc("Customer", doc.name, ignore_permissions=True)
		self.assertTrue(frappe.db.exists(deleted.DOCTYPE, doc.name))
		for filters in ([], [["modified", ">", before]]):
			for company in (None, self.company):
				rows = self.matching(pos_sync._customer_master_rows(company, filters))
				self.assertEqual(len(rows), 1)
				row = rows[0]
				self.assertEqual(row.disabled, 1)
				self.assertEqual(row.customer_name, doc.customer_name)
				self.assertGreaterEqual(row.modified, before)
				self.assertNotIn("doctype", row)
				if company:
					self.assertEqual(row.available_credit, 0)
					self.assertEqual(row.is_credit_customer, 0)
					self.assertEqual(row.gift_vouchers, [])
					self.assertEqual(row.loyalty_balances, [])
		self.assertEqual(self.matching(pos_sync.get_pos_master_data()["customers"])[0].disabled, 1)
		future = [["modified", ">", add_to_date(now_datetime(), seconds=1)]]
		self.assertFalse(self.matching(deleted.deleted_master_customers(None, future)))
		self.make_customer()
		self.assertFalse(self.matching(deleted.deleted_master_customers()))
		self.assertEqual(self.matching(pos_sync._customer_master_rows())[0].disabled, 0)

	def test_deletion_rollback_removes_tombstone(self):
		doc = self.make_customer()
		frappe.db.savepoint("before_customer_delete")
		frappe.delete_doc("Customer", doc.name, ignore_permissions=True)
		self.assertTrue(frappe.db.exists(deleted.DOCTYPE, doc.name))
		frappe.db.rollback(save_point="before_customer_delete")
		self.assertTrue(frappe.db.exists("Customer", doc.name))
		self.assertFalse(frappe.db.exists(deleted.DOCTYPE, doc.name))

	def test_historical_deletions_are_idempotent_and_only_public_fields_exported(self):
		old, new = add_to_date(now_datetime(), days=-2), now_datetime()
		rows = [frappe._dict(deleted_name=self.code, creation=when,
			data=frappe.as_json({"name": self.code, "customer_name": label, "tax_id": "PRIVATE"}))
			for when, label in ((old, "Old customer"), (new, "Latest customer"))]
		get_all = frappe.get_all
		def query(doctype, *args, **kwargs):
			return rows if doctype == "Deleted Document" else get_all(doctype, *args, **kwargs)
		with patch.object(frappe, "get_all", side_effect=query):
			deleted.backfill()
			deleted.backfill()
		row = self.matching(deleted.deleted_master_customers())[0]
		self.assertEqual(row.customer_name, "Latest customer")
		self.assertEqual(row.modified, new)
		self.assertNotIn("tax_id", row)
		self.assertEqual(frappe.db.count(deleted.DOCTYPE, {"name": self.code}), 1)

	def test_empty_live_list_still_returns_deleted_customer(self):
		deleted._save_snapshot({"name": self.code, "customer_name": "Old customer"}, now_datetime())
		get_all = frappe.get_all
		def query(doctype, *args, **kwargs):
			if doctype == "Customer":
				return []
			return get_all(doctype, *args, **kwargs)
		with patch.object(frappe, "get_all", side_effect=query):
			self.assertEqual(self.matching(pos_sync._customer_master_rows(self.company))[0].disabled, 1)


def run():
	from retail.tests import (
		test_pos_deleted_customers, test_pos_deleted_items, test_pos_master_optional_context,
		test_pos_master_performance, test_pos_master_compatibility, test_pos_catalog_item_codes,
	)
	modules = (test_pos_deleted_customers, test_pos_deleted_items, test_pos_master_optional_context,
		test_pos_master_performance, test_pos_master_compatibility, test_pos_catalog_item_codes)
	suite = unittest.TestSuite(unittest.defaultTestLoader.loadTestsFromModule(module) for module in modules)
	try:
		result = unittest.TextTestRunner(verbosity=2).run(suite)
	finally:
		frappe.db.rollback()
	if not result.wasSuccessful():
		raise AssertionError("Customer master sync verification failed")
	return {"passed": result.testsRun, "site": frappe.local.site, "test_writes": "rolled back"}
