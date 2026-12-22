"""Cancellation integration tests, isolated by the fixture's database savepoint."""
import frappe

from retail.domains.item import rate_audit
from retail.domains.purchase import master_rate_cancellation as cancellation, selling_price
from retail.tests import test_purchase_master_packings_database as fixtures


class TestPurchaseMasterCancellation(fixtures.TestPurchaseMasterPackingsDatabase):
    def apply(self, doctype="Purchase Invoice", purchase=5, selling=7.62):
        doc = self.source(doctype)
        doc.items[0].base_net_rate = purchase
        doc.items[0].custom_new_sell_rate = selling
        selling_price.update_selected_selling_prices(doc)
        return doc

    def cancel(self, doc):
        frappe.db.set_value(doc.doctype, doc.name, "docstatus", 2)
        doc.docstatus = 2
        cancellation.cancel_rates(doc)

    def assert_restored(self, before):
        after = cancellation.capture(self.item.name)
        for key, value in before.items():
            if key.startswith("price:"):
                self.assertIn(key, after)
                for field in ("price_list_rate", "currency", "uom", "price_list"):
                    self.assertEqual(after[key]["values"].get(field), value["values"].get(field), (key, field))
            else:
                self.assertEqual(after[key], value, key)
        self.assertEqual(set(before), set(after))

    def test_pr_reverses_masters_packings_and_prices(self):
        before = cancellation.capture(self.item.name)
        doc = self.apply("Purchase Receipt")
        self.cancel(doc)
        self.assert_restored(before)

    def test_pi_reverses_masters_packings_and_prices(self):
        before = cancellation.capture(self.item.name)
        doc = self.apply()
        self.cancel(doc)
        self.assert_restored(before)

    def test_later_manual_master_edit_survives(self):
        doc = self.apply()
        rate_audit.apply_manual_item_rate_update(self.item.name, "Purchase", 15)
        self.cancel(doc)
        self.assertEqual(frappe.db.get_value("Item", self.item.name, "custom_purchase_net_rate"), 15)
        self.assertEqual(frappe.db.get_value("Item", self.item.name, "custom_sales_net_rate"), 4.76)

    def test_out_of_order_cancellation_skips_cancelled_predecessor(self):
        before = cancellation.capture(self.item.name)
        first = self.apply("Purchase Receipt")
        second = self.apply("Purchase Invoice", purchase=8, selling=12)
        self.cancel(first)
        self.assertEqual(frappe.db.get_value("Item", self.item.name, "custom_purchase_net_rate"), 8)
        self.cancel(second)
        self.assert_restored(before)

    def test_native_pr_submit_and_cancel(self):
        before = cancellation.capture(self.item.name)
        self.check_native_submit("Purchase Receipt")
        name = frappe.db.get_value("Purchase Receipt Item", {"item_code": self.item.name}, "parent")
        doc = frappe.get_doc("Purchase Receipt", name)
        doc.cancel()
        self.assert_restored(before)
        self.assertFalse(frappe.db.exists("GL Entry", {"voucher_no": name, "is_cancelled": 0}))
        self.assertFalse(frappe.db.exists("Stock Ledger Entry", {"voucher_no": name, "is_cancelled": 0}))
        for qty in frappe.get_all("Bin", filters={"item_code": self.item.name}, pluck="actual_qty"):
            self.assertEqual(qty, 0)

    def test_native_pi_submit_and_cancel(self):
        before = cancellation.capture(self.item.name)
        self.check_native_submit("Purchase Invoice")
        name = frappe.db.get_value("Purchase Invoice Item", {"item_code": self.item.name}, "parent")
        doc = frappe.get_doc("Purchase Invoice", name)
        doc.cancel()
        self.assert_restored(before)
        self.assertFalse(frappe.db.exists("GL Entry", {"voucher_no": name, "is_cancelled": 0}))
        self.assertFalse(frappe.db.exists("Stock Ledger Entry", {"voucher_no": name, "is_cancelled": 0}))
        for qty in frappe.get_all("Bin", filters={"item_code": self.item.name}, pluck="actual_qty"):
            self.assertEqual(qty, 0)

    def test_later_direct_buying_price_survives(self):
        doc = self.apply("Purchase Receipt")
        price = frappe.get_doc("Item Price", {"item_code": self.item.name,
            "price_list": "Standard Buying", "uom": "Kg"})
        price.price_list_rate = 19
        price.save()
        self.cancel(doc)
        price.reload()
        self.assertEqual(price.price_list_rate, 19)

    def test_later_packing_edit_survives(self):
        doc = self.apply()
        row = self.item.custom_retail_packing_detail[1]
        from retail.domains.purchase.price_history import sync_selling_state
        sync_selling_state(self.item.name, row.uom, 9)
        self.cancel(doc)
        self.assertEqual(frappe.db.get_value("Retail Packing Detail", row.name, "selling_net_rate"), 9)

    def test_same_rate_after_intervening_manual_change_is_preserved(self):
        doc = self.apply()
        rate_audit.apply_manual_item_rate_update(self.item.name, "Purchase", 15)
        rate_audit.apply_manual_item_rate_update(self.item.name, "Purchase", 5)
        self.cancel(doc)
        self.assertEqual(frappe.db.get_value("Item", self.item.name, "custom_purchase_net_rate"), 5)

    def test_cancellation_is_idempotent(self):
        doc = self.apply()
        self.cancel(doc)
        before = cancellation.capture(self.item.name)
        self.cancel(doc)
        self.assert_restored(before)

    def test_legacy_entry_requires_review(self):
        doc = self.apply()
        frappe.db.set_value("Retail Item Rate Audit", {"source_doctype": doc.doctype,
            "source_name": doc.name}, {"cancellation_before": None, "cancellation_after": None})
        from unittest.mock import patch
        with patch.object(frappe, "msgprint") as message:
            self.cancel(doc)
        self.assertTrue(message.called)
        self.assertIn("older entry", message.call_args.args[0])
        self.assertEqual(frappe.db.get_value("Item", self.item.name, "custom_purchase_net_rate"), 5)

    def test_same_rate_successor_cancellation_restores_original(self):
        before = cancellation.capture(self.item.name)
        first = self.apply("Purchase Receipt")
        second = self.apply("Purchase Invoice")
        self.cancel(first)
        self.cancel(second)
        self.assert_restored(before)

    def test_prices_created_by_purchase_are_removed(self):
        frappe.db.delete("Item Price", {"item_code": self.item.name})
        before = cancellation.capture(self.item.name)
        doc = self.apply()
        self.cancel(doc)
        self.assert_restored(before)

    def test_later_direct_selling_price_survives(self):
        doc = self.apply()
        price = frappe.get_doc("Item Price", {"item_code": self.item.name,
            "price_list": "Standard Selling", "uom": "Kg"})
        price.price_list_rate = 25
        price.save()
        self.cancel(doc)
        price.reload()
        self.assertEqual(price.price_list_rate, 25)

    def test_changed_tax_configuration_requires_review(self):
        doc = self.apply()
        frappe.db.set_value("Item", self.item.name, "custom_purchase_tax_template", None)
        from unittest.mock import patch
        with patch.object(frappe, "msgprint") as message:
            self.cancel(doc)
        self.assertTrue(message.called)
        self.assertEqual(frappe.db.get_value("Item", self.item.name, "custom_purchase_net_rate"), 5)

    def test_post_submit_master_rate_button_is_reversed(self):
        doc = self.source("Purchase Invoice", master=False)
        rate_audit.apply_purchase_document_rate_updates(doc.doctype, doc.name)
        self.assertEqual(frappe.db.get_value("Item", self.item.name, "custom_purchase_net_rate"), 5)
        self.cancel(doc)
        self.assertEqual(frappe.db.get_value("Item", self.item.name, "custom_purchase_net_rate"), 3.46)

    def test_unknown_legacy_predecessor_requires_review(self):
        first = self.apply("Purchase Receipt")
        frappe.db.set_value("Retail Item Rate Audit", {"source_doctype": first.doctype,
            "source_name": first.name}, {"cancellation_before": None, "cancellation_after": None})
        second = self.apply("Purchase Invoice", purchase=8, selling=12)
        self.cancel(first)
        from unittest.mock import patch
        with patch.object(frappe, "msgprint") as message:
            self.cancel(second)
        self.assertTrue(message.called)
        self.assertIn("older cancelled entry", message.call_args.args[0])
        self.assertEqual(frappe.db.get_value("Item", self.item.name, "custom_purchase_net_rate"), 8)

    def test_reversal_audits_cover_both_directions(self):
        doc = self.apply()
        self.cancel(doc)
        directions = frappe.get_all("Retail Item Rate Audit", filters={
            "source_doctype": doc.doctype, "source_name": doc.name, "action": "Reverse"}, pluck="direction")
        self.assertEqual(set(directions), {"Purchase", "Selling"})
        original = frappe.db.get_value("Retail Item Rate Audit", {
            "source_doctype": doc.doctype, "source_name": doc.name,
            "direction": "Selling", "action": "Update"}, "name")
        from unittest.mock import patch
        with patch.object(frappe, "throw", side_effect=ValueError):
            with self.assertRaises(ValueError):
                rate_audit.reverse_rate_audit(original)
