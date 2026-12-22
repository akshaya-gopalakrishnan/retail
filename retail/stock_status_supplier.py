"""Company-specific Item supplier displayed in the native Bin list."""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def install():
	create_custom_fields({"Bin": [{
		"fieldname": "custom_default_supplier",
		"label": "Default Supplier",
		"fieldtype": "Link",
		"options": "Supplier",
		"insert_after": "warehouse",
		"read_only": 1,
		"in_list_view": 1,
		"in_standard_filter": 1,
		"description": "From Item Defaults for the warehouse company.",
	}]})
	sync_bins()


def sync_bins(item_code=None, warehouse=None):
	conditions = []
	values = {}
	if item_code:
		conditions.append("b.item_code = %(item_code)s")
		values["item_code"] = item_code
	if warehouse:
		conditions.append("b.warehouse = %(warehouse)s")
		values["warehouse"] = warehouse
	where = " AND " + " AND ".join(conditions) if conditions else ""
	# Keep stock balances, valuation and transaction timestamps untouched.
	frappe.db.sql("""
		UPDATE `tabBin` b
		INNER JOIN `tabWarehouse` w ON w.name = b.warehouse
		LEFT JOIN `tabItem Default` d ON d.parent = b.item_code
			AND d.parenttype = 'Item' AND d.parentfield = 'item_defaults'
			AND d.company = w.company
		SET b.custom_default_supplier = NULLIF(d.default_supplier, '')
		WHERE COALESCE(b.custom_default_supplier, '') != COALESCE(d.default_supplier, '')
	""" + where, values)


def item_updated(doc, method=None):
	sync_bins(item_code=doc.name)


def warehouse_updated(doc, method=None):
	if doc.has_value_changed("company"):
		sync_bins(warehouse=doc.name)


def set_supplier(doc, method=None):
	company = frappe.get_cached_value("Warehouse", doc.warehouse, "company")
	doc.custom_default_supplier = frappe.db.get_value("Item Default", {
		"parent": doc.item_code, "parenttype": "Item", "parentfield": "item_defaults",
		"company": company,
	}, "default_supplier") or None
