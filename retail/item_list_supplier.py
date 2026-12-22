"""Searchable Item list supplier backed by native company defaults."""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def install():
	create_custom_fields({"Item": [{
		"fieldname": "custom_default_supplier",
		"label": "Default Supplier",
		"fieldtype": "Link",
		"options": "Supplier",
		"insert_after": "custom_default_supplier_editor",
		"read_only": 1,
		"hidden": 1,
		"in_list_view": 1,
		"in_standard_filter": 1,
		"description": "Supplier from the sole Item Defaults row, otherwise the system default company.",
	}]})
	sync_items()


def set_supplier(doc, method=None):
	rows = doc.get("item_defaults") or []
	company = frappe.db.get_single_value("Global Defaults", "default_company")
	row = rows[0] if len(rows) == 1 else next((r for r in rows if r.company == company), None)
	doc.custom_default_supplier = row.default_supplier if row and row.default_supplier else None


def sync_items(doc=None, method=None):
	company = frappe.db.get_single_value("Global Defaults", "default_company")
	frappe.db.sql("""
		UPDATE `tabItem` i
		LEFT JOIN (
			SELECT parent, COUNT(*) AS defaults_count,
				MAX(default_supplier) AS sole_supplier,
				MAX(CASE WHEN company = %(company)s THEN default_supplier END) AS company_supplier
			FROM `tabItem Default`
			WHERE parenttype = 'Item' AND parentfield = 'item_defaults'
			GROUP BY parent
		) d ON d.parent = i.name
		SET i.custom_default_supplier = NULLIF(
			CASE WHEN d.defaults_count = 1 THEN d.sole_supplier ELSE d.company_supplier END, '')
		WHERE COALESCE(i.custom_default_supplier, '') != COALESCE(
			CASE WHEN d.defaults_count = 1 THEN d.sole_supplier ELSE d.company_supplier END, '')
	""", {"company": company})
