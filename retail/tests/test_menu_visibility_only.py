"""Saved menu choices must not deny ordinary ERPNext document operations."""
import json
import unittest
from unittest.mock import Mock, patch

import frappe
from retail import sidebar_permissions as access


class TestMenuVisibilityOnly(unittest.TestCase):
    def setUp(self):
        for name, value in {
            "session": frappe._dict(user="staff@example.test"),
            "flags": frappe._dict(retail_sidebar_documents={("Purchase Invoice", "PINV-1")},
                                  retail_sidebar_list_doctype="Purchase Invoice"),
            "form_dict": frappe._dict(cmd="frappe.desk.form.load.getdoc", doctype="Purchase Invoice", name="PINV-1"),
            "request": frappe._dict(path="/api/method/frappe.desk.form.load.getdoc", method="GET"),
        }.items():
            context = patch.object(frappe.local, name, value, create=True)
            context.start()
            self.addCleanup(context.stop)
        for obj, name, value in (
            (frappe, "get_cached_doc", Mock(return_value=frappe._dict({access.FIELD: json.dumps({"version": 1, "allowed": []})}))),
            (access, "is_super_admin", Mock(return_value=False)),
            (access, "deny", Mock(side_effect=AssertionError("Menu choice blocked a document"))),
        ):
            context = patch.object(obj, name, value)
            context.start()
            self.addCleanup(context.stop)

    def test_empty_menu_selection_does_not_deny_forms_or_dependencies(self):
        self.assertEqual(access.selection(navigation=True), set())
        for command in ("frappe.desk.form.load.getdoc", "frappe.desk.form.save.savedocs",
                        "erpnext.accounts.doctype.accounting_dimension.accounting_dimension.get_dimensions"):
            frappe.form_dict.cmd = command
            access.guard_request()
        self.assertTrue(access.target_allowed("doctype", "Purchase Invoice"))
        access.require_document(frappe._dict(doctype="Purchase Invoice", name="PINV-1"))
        self.assertIsNone(access.has_permission(frappe._dict(doctype="Purchase Invoice", name="PINV-1")))
        self.assertEqual(access.query_conditions(doctype="Purchase Invoice"), "")

    def test_menu_selection_still_controls_navigation(self):
        self.assertFalse(access.enabled("workspace:purchase_invoices"))
        self.assertEqual(access.filter_sidebar([{"name": "Purchase Invoices"}]), [])

    def test_boot_disables_browser_target_gate(self):
        boot = frappe._dict()
        access.boot(boot)
        self.assertTrue(boot.retail_sidebar_unrestricted_targets)
        self.assertEqual(boot.retail_sidebar_selection, [])
        self.assertIn("Purchase Invoice", boot.retail_sidebar_targets["doctype"])
