"""Sales final-quantity pricing may include current VAT structure in one response."""
import copy
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import frappe
from retail.domains.sales import invoice_item_panel as panel


class TestSalesPanelVatBundle(unittest.TestCase):
	def setUp(self):
		self.item = frappe._dict(name="ITEM", stock_uom="Nos", sales_uom="Nos", disabled=0,
			is_sales_item=1, has_variants=0)
		for target in [
			patch.object(frappe, "local", SimpleNamespace(flags=frappe._dict(in_test=False))),
			patch.object(frappe, "has_permission", return_value=True),
			patch.object(frappe, "db", SimpleNamespace(get_value=Mock(return_value=self.item))),
			patch.object(panel, "get_item_details", return_value={"item_code": "ITEM", "uom": "Nos", "item_tax_template": "VAT5"}),
			patch.object(panel, "get_transaction_item_vat_rate", return_value=5),
		]:
			target.start()
			self.addCleanup(target.stop)
		self.vat_patch = patch.object(panel, "_vat_tax", return_value={"tax_rows": [], "item_tax_rates": {"row": "{}"}})
		self.vat = self.vat_patch.start()
		self.addCleanup(self.vat_patch.stop)

	def document(self, doctype="Sales Invoice"):
		return {"doctype": doctype, "__islocal": 1, "customer": "CUSTOMER", "party_name": "CUSTOMER",
			"company": "COMPANY", "items": [{"name": "row", "doctype": doctype + " Item"}]}

	def test_preview_contract_and_workload_are_unchanged(self):
		doc = self.document()
		before = copy.deepcopy(doc)
		result = panel.fill_line(doc, item_code="ITEM", child_name="row")
		self.vat.assert_not_called()
		self.assertNotIn("vat_tax", result)
		self.assertEqual(doc, before)

	def test_bundle_uses_final_quantity_and_child_identity_for_each_sales_form(self):
		for doctype in ("Sales Invoice", "Sales Order", "Quotation"):
			with self.subTest(doctype=doctype):
				self.vat.reset_mock()
				result = panel.fill_line(self.document(doctype), item_code="ITEM", child_name="row", qty=6, bundle_vat=1)
				resolved = self.vat.call_args.args[0]["items"][0]
				self.assertEqual(resolved["qty"], 6)
				self.assertEqual(resolved["item_tax_template"], "VAT5")
				self.assertEqual(result["vat_items"], [["row", "ITEM", "VAT5"]])
				self.assertEqual(result["vat_tax"], self.vat.return_value)

	def test_special_vat_contexts_keep_the_original_lookup(self):
		for flag in ("is_consolidated", "return_against", "custom_trading_vat_disabled"):
			with self.subTest(flag=flag):
				doc = self.document()
				doc[flag] = 1
				result = panel.fill_line(doc, item_code="ITEM", bundle_vat=1)
				self.assertNotIn("vat_tax", result)
		self.vat.assert_not_called()

	def test_unavailable_bundle_keeps_priced_line_available_for_normal_vat_fallback(self):
		self.vat.return_value = None
		result = panel.fill_line(self.document(), item_code="ITEM", child_name="row", bundle_vat=1)
		self.assertEqual(result["item_code"], "ITEM")
		self.assertIsNone(result["vat_tax"])
