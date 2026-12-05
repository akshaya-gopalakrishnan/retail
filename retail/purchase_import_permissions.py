"""Editable native permissions for purchase data imports."""

import frappe
from frappe.permissions import setup_custom_perms


PURCHASE_ROLES = ("Purchase User", "Purchase Manager")
PURCHASE_DOCTYPES = ("Purchase Invoice", "Purchase Receipt", "Purchase Order")


def install():
	"""Upgrade existing rows without replacing a site's other permissions."""
	for doctype in (*PURCHASE_DOCTYPES, "Data Import"):
		setup_custom_perms(doctype)
		for role in PURCHASE_ROLES:
			filters = {"parent": doctype, "role": role, "permlevel": 0, "if_owner": 0}
			values = {"read": 1, "create": 1, "write": 1} if doctype == "Data Import" else {"import": 1}
			name = frappe.db.get_value("Custom DocPerm", filters, "name")
			if name:
				frappe.db.set_value("Custom DocPerm", name, values)
			else:
				frappe.get_doc({
					"doctype": "Custom DocPerm", "parenttype": "DocType",
					"parentfield": "permissions", **filters, "read": 1, **values,
				}).insert(ignore_permissions=True)
		frappe.clear_cache(doctype=doctype)
	# User boot/can_read caches also need to include Data Import.
	for user in set(frappe.get_all("Has Role", filters={
		"role": ["in", PURCHASE_ROLES], "parenttype": "User",
	}, pluck="parent")):
		frappe.clear_cache(user=user)
