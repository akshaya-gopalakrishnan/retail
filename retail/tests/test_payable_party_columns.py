import copy
import unittest
from unittest.mock import patch

import frappe
from retail.payable_party_columns import add_supplier_columns


class TestPayablePartyColumns(unittest.TestCase):
    def setUp(self):
        translation = patch("retail.payable_party_columns._", side_effect=lambda text: text)
        translation.start()
        self.addCleanup(translation.stop)

    def result(self, existing_name=None):
        columns = [dict(fieldname="party_type"), dict(fieldname="party"), dict(fieldname="outstanding")]
        if existing_name:
            columns.append(dict(fieldname=existing_name, hidden=1))
        return dict(columns=columns, result=[dict(party_type="Supplier", party="S-1", outstanding=123.45),
                                             dict(outstanding=123.45)])

    def enrich(self, name, result, allowed=True):
        with patch("retail.payable_party_columns.frappe.has_permission", return_value=allowed), \
             patch("retail.payable_party_columns.frappe.get_list", return_value=[frappe._dict(name="S-1", supplier_name="Supplier One", tax_id="001234")]) as query:
            add_supplier_columns(name, result)
            return query

    def test_both_reports_default_order_under_both_naming_settings(self):
        for name in ("Accounts Payable", "Accounts Payable Summary"):
            for existing in (None, "supplier_name", "party_name"):
                with self.subTest(name=name, existing=existing):
                    result = self.result(existing)
                    original = copy.deepcopy(result["result"])
                    self.enrich(name, result)
                    self.assertEqual([c["fieldname"] for c in result["columns"]],
                                     ["party_type", "party", "supplier_name", "tax_id", "outstanding"])
                    self.assertEqual(result["result"][0]["supplier_name"], "Supplier One")
                    self.assertEqual(result["result"][0]["tax_id"], "001234")
                    self.assertEqual(result["result"][1]["tax_id"], "")
                    for before, after in zip(original, result["result"]):
                        for key, value in before.items():
                            self.assertEqual(after[key], value)
                    self.assertTrue(all(not c.get("hidden") for c in result["columns"] if c["fieldname"] in ("supplier_name", "tax_id")))

    def test_idempotent_and_receivable_untouched(self):
        result = self.result("party_name")
        self.enrich("Accounts Payable Summary", result)
        first = copy.deepcopy(result)
        self.enrich("Accounts Payable Summary", result)
        self.assertEqual(result, first)
        result = self.result()
        before = copy.deepcopy(result)
        query = self.enrich("Accounts Receivable", result)
        self.assertEqual(result, before)
        query.assert_not_called()

    def test_permission_filter_missing_supplier_and_other_party_type(self):
        result = self.result()
        result["result"].append(dict(party_type="Employee", party="S-1", outstanding=2))
        query = self.enrich("Accounts Payable", result, allowed=False)
        query.assert_not_called()
        for row in result["result"]:
            self.assertEqual(row["tax_id"], "")
        self.assertEqual(result["result"][-1]["supplier_name"], "")

    def test_unique_party_lookup_is_bounded(self):
        result = self.result()
        result["result"] = [dict(party_type="Supplier", party=f"S-{i}", outstanding=i) for i in range(401)] * 2
        with patch("retail.payable_party_columns.frappe.has_permission", return_value=True), \
             patch("retail.payable_party_columns.frappe.get_list", return_value=[]) as query:
            add_supplier_columns("Accounts Payable", result)
        self.assertEqual(query.call_count, 3)
        self.assertEqual([len(call.kwargs["filters"]["name"][1]) for call in query.call_args_list], [200, 200, 1])

    def test_requested_detail_order_preserves_column_definitions_and_optional_fields(self):
        fields = ["posting_date", "party_type", "party", "party_account", "cost_center", "project",
                  "voucher_type", "voucher_no", "due_date", "bill_no", "bill_date", "payment_term",
                  "invoiced", "paid", "credit_note", "outstanding", "age", "range1", "range2",
                  "range3", "currency", "remarks"]
        result = self.result()
        result["columns"] = [dict(fieldname=field, fieldtype="Data", width=123) for field in fields]
        original = copy.deepcopy(result["columns"])
        self.enrich("Accounts Payable", result)
        self.assertEqual([column["fieldname"] for column in result["columns"]], [
            "posting_date", "party_type", "party", "supplier_name", "tax_id", "invoiced", "paid",
            "credit_note", "outstanding", "voucher_type", "voucher_no", "age", "range1", "range2",
            "range3", "bill_no", "bill_date", "cost_center", "project", "party_account", "due_date",
            "payment_term", "currency", "remarks"])
        for column in original:
            self.assertEqual(next(c for c in result["columns"] if c["fieldname"] == column["fieldname"]), column)

    def test_summary_order_uses_existing_fields_without_inventing_voucher_details(self):
        fields = ["party_type", "party", "advance", "invoiced", "paid", "credit_note", "outstanding",
                  "gl_balance", "diff", "range1", "range2", "total_due", "currency"]
        result = self.result()
        result["columns"] = [dict(fieldname=field) for field in fields]
        self.enrich("Accounts Payable Summary", result)
        self.assertEqual([c["fieldname"] for c in result["columns"]], [
            "party_type", "party", "supplier_name", "tax_id", "invoiced", "paid", "credit_note",
            "outstanding", "range1", "range2", "advance", "gl_balance", "diff", "total_due", "currency"])
