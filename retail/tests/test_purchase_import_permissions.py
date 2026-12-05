import frappe
from frappe.core.doctype.data_import.data_import import DataImport
from frappe.tests.utils import FrappeTestCase

from retail.purchase_import_permissions import PURCHASE_DOCTYPES, PURCHASE_ROLES, install


class TestPurchaseImportPermissions(FrappeTestCase):
	def test_upgrade_preserves_permissions_and_is_idempotent(self):
		from frappe.permissions import setup_custom_perms

		for doctype in (*PURCHASE_DOCTYPES, "Data Import"):
			setup_custom_perms(doctype)
		# Reproduce both old sites with disabled flags and missing role rows.
		frappe.db.set_value("Custom DocPerm", {
			"parent": "Purchase Order", "role": "Purchase User", "permlevel": 0,
		}, "import", 0)
		frappe.db.delete("Custom DocPerm", {
			"parent": "Purchase Invoice", "role": "Purchase Manager", "permlevel": 0,
		})
		before = self.permission_rows()
		install()
		after = self.permission_rows()
		for name, row in before.items():
			current = after[name]
			changed_fields = {"modified", "modified_by"}
			if row.role in PURCHASE_ROLES and row.permlevel == 0 and not row.if_owner:
				changed_fields |= {"import"} if row.parent in PURCHASE_DOCTYPES else {"read", "create", "write"}
			self.assertEqual(
				{k: v for k, v in row.items() if k not in changed_fields},
				{k: v for k, v in current.items() if k not in changed_fields},
			)
		install()
		self.assertEqual(set(after), set(self.permission_rows()))
		for doctype in PURCHASE_DOCTYPES:
			for role in PURCHASE_ROLES:
				self.assertEqual(frappe.db.get_value("Custom DocPerm", {
					"parent": doctype, "role": role, "permlevel": 0, "if_owner": 0,
				}, "import"), 1)

	def test_purchase_roles_pass_native_import_gate_without_system_manager(self):
		install()
		for role in PURCHASE_ROLES:
			email = "_test_purchase_import_" + role.lower().replace(" ", "_") + "@example.com"
			user = frappe.get_doc({
				"doctype": "User", "email": email, "first_name": "Purchase Import Test",
				"send_welcome_email": 0, "roles": [{"role": role}],
			}).insert(ignore_permissions=True)
			try:
				frappe.set_user(user.name)
				self.assertNotIn("System Manager", frappe.get_roles())
				for action in ("read", "create", "write"):
					self.assertTrue(frappe.has_permission("Data Import", action))
				for doctype in PURCHASE_DOCTYPES:
					DataImport({"doctype": "Data Import", "reference_doctype": doctype}).validate_doctype()
				# Import must not silently grant accounting entry or submission.
				self.assertFalse(frappe.has_permission("Purchase Invoice", "create"))
				self.assertFalse(frappe.has_permission("Purchase Invoice", "write"))
				self.assertFalse(frappe.has_permission("Purchase Invoice", "submit"))
			finally:
				frappe.set_user("Administrator")

	def permission_rows(self):
		return {row.name: row for row in frappe.get_all("Custom DocPerm", filters={
			"parent": ["in", (*PURCHASE_DOCTYPES, "Data Import")],
		}, fields=["*"])}
