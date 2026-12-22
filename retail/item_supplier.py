"""Convenient Item supplier editor backed by the native Item Defaults table."""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_field
from unittest.mock import patch


def install():
	# HTML has no database column. Suppress the generic Custom Field schema
	# refresh so this editor can be installed on a busy site without ALTER TABLE.
	definition = {
		"fieldname": "custom_default_supplier_editor",
		"label": "Default Supplier",
		"fieldtype": "HTML",
		"insert_after": "custom_inventory_type",
	}
	previous = frappe.flags.in_create_custom_fields
	frappe.flags.in_create_custom_fields = True
	try:
		with patch.object(frappe.db, "updatedb", side_effect=RuntimeError("Unexpected Item schema change blocked")):
			existing = frappe.db.get_value("Custom Field", {"dt": "Item", "fieldname": definition["fieldname"]})
			if existing:
				field = frappe.get_doc("Custom Field", existing)
				if field.fieldtype != "HTML":
					frappe.throw("Default Supplier editor must be an HTML field")
				if any(field.get(key) != value for key, value in definition.items()):
					field.update(definition)
					field.save()
			else:
				create_custom_field("Item", definition)
	finally:
		frappe.flags.in_create_custom_fields = previous
	frappe.clear_cache(doctype="Item")


@frappe.whitelist()
def get_context():
	frappe.has_permission("Item", "read", throw=True)
	companies = frappe.get_list("Company", pluck="name", order_by="name", limit_page_length=0)
	preferred = frappe.defaults.get_user_default("Company") or frappe.db.get_single_value(
		"Global Defaults", "default_company"
	)
	return {"companies": companies, "company": preferred if preferred in companies else (
		companies[0] if len(companies) == 1 else None
	)}


@frappe.whitelist()
@frappe.validate_and_sanitize_search_inputs
def supplier_query(doctype, txt, searchfield, start, page_len, filters=None):
	return frappe.get_list(
		"Supplier", fields=["name", "supplier_name", "tax_id"],
		filters={"disabled": 0},
		or_filters={field: ["like", f"%{txt}%"] for field in ("name", "supplier_name", "tax_id")},
		order_by="supplier_name, name", start=start, page_length=page_len, as_list=True,
	)
