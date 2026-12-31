import unittest
from unittest.mock import Mock, patch

import frappe

from retail.retail_app.report.supplier_stock import supplier_stock as report


class TestSupplierStock(unittest.TestCase):
	def run_report(self, filters=None):
		rows = [
			frappe._dict(item_code="SHARED", warehouse="Stores", current_stock=100, sold_qty=20, rank=1),
			frappe._dict(item_code="SINGLE", warehouse="Stores", current_stock=10, sold_qty=3, rank=2),
			frappe._dict(item_code="UNKNOWN", warehouse="Stores", current_stock=7, sold_qty=1, rank=3),
		]
		with patch.object(report, "execute_slow_moving", return_value=(
			[{"fieldname": "rank"}, {"fieldname": "item_code"}, {"fieldname": "supplier", "fieldtype": "Link", "options": "Supplier"}], rows
		)) as base, patch.object(report, "get_purchase_supplier_map", return_value={
			("SHARED", "Stores"): {"A", "B"}, ("SINGLE", "Stores"): {"A"},
			("SINGLE", "Other Warehouse"): {"OTHER"},
		}), patch.object(report, "get_supplier_labels", return_value={"A": "Supplier Alpha (A)", "B": "Supplier Beta (B)"}), patch.object(report, "_", side_effect=lambda text: text):
			result = report.execute(filters)
			self.assertIsNone(base.call_args.args[0].supplier)
			self.assertEqual(base.call_args.args[0].limit, 0)
			return result

	def test_shared_stock_is_once_and_sales_are_blank(self):
		columns, rows = self.run_report()
		self.assertEqual(sum(row.current_stock for row in rows), 117)
		self.assertEqual(rows[0].supplier, "Shared Supplier")
		self.assertEqual(rows[0].shared_suppliers, "Supplier Alpha (A), Supplier Beta (B)")
		self.assertIsNone(rows[0].sold_qty)
		self.assertEqual(rows[1].supplier, "Supplier Alpha (A)")
		self.assertEqual(rows[1].sold_qty, 3)
		self.assertEqual(rows[2].supplier, "")
		self.assertEqual([column["fieldname"] for column in columns], ["rank", "supplier", "shared_suppliers", "item_code"])

	def test_supplier_filter_includes_shared_items(self):
		_, rows = self.run_report({"supplier": "B"})
		self.assertEqual([row.item_code for row in rows], ["SHARED"])
		self.assertEqual(rows[0].current_stock, 100)

	def test_item_filter_precedes_limit(self):
		_, rows = self.run_report({"item_code": "SINGLE", "limit": 1})
		self.assertEqual([row.item_code for row in rows], ["SINGLE"])
		self.assertEqual(rows[0].rank, 1)

	def test_shared_only_filter(self):
		_, rows = self.run_report({"only_shared_suppliers": 1})
		self.assertEqual([row.item_code for row in rows], ["SHARED"])

	def test_supplier_in_another_warehouse_does_not_match(self):
		_, rows = self.run_report({"supplier": "OTHER", "warehouse": "Stores"})
		self.assertEqual(rows, [])

	def test_supplier_map_deduplicates_receipt_and_invoice(self):
		with patch.object(frappe, "db", Mock()) as db:
			db.sql.return_value = [frappe._dict(item_code="X", warehouse="Stores", supplier=s) for s in ("A", "A", "B")]
			self.assertEqual(report.get_purchase_supplier_map(["X"], "Company", "Stores"), {("X", "Stores"): {"A", "B"}})
			self.assertEqual(db.sql.call_args.args[1]["company"], "Company")
			self.assertEqual(db.sql.call_args.args[1]["warehouse"], "Stores")
			db.sql.reset_mock()
			self.assertEqual(report.get_purchase_supplier_map([]), {})
			db.sql.assert_not_called()
