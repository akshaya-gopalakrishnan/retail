"""Retain deleted sales items for the existing disabled-item POS sync flow."""

import frappe
from frappe.utils import cint, flt, now_datetime

DOCTYPE = "POS Deleted Item"


def item_deleted(doc, method=None):
	"""Runs after deletion, in the same transaction; never commits independently."""
	if cint(doc.get("is_sales_item")):
		_save_snapshot(doc.as_dict(), now_datetime())


def _save_snapshot(snapshot, deleted_on):
	name = snapshot.get("name")
	values = {"deleted_on": deleted_on, "snapshot": frappe.as_json(snapshot)}
	if frappe.db.exists(DOCTYPE, name):
		frappe.db.set_value(DOCTYPE, name, values)
	else:
		frappe.get_doc({"doctype": DOCTYPE, "name": name, **values}).insert(ignore_permissions=True)


def backfill():
	"""Recover past deletions while Frappe's original snapshots are available."""
	for row in frappe.get_all("Deleted Document", filters={"deleted_doctype": "Item"},
		fields=["deleted_name", "data", "creation"], order_by="creation asc", limit_page_length=0):
		snapshot = frappe.parse_json(row.data)
		if not isinstance(snapshot, dict) or not cint(snapshot.get("is_sales_item")):
			continue
		snapshot["name"] = row.deleted_name
		existing = frappe.db.get_value(DOCTYPE, row.deleted_name, "deleted_on")
		if not existing or frappe.utils.get_datetime(existing) < frappe.utils.get_datetime(row.creation):
			_save_snapshot(snapshot, row.creation)


def _project(snapshot, fields):
	"""Use only the API's public field whitelist, never export raw document JSON."""
	row = frappe._dict()
	for field in fields:
		source, _, alias = field.partition(" as ")
		row[alias or source] = snapshot.get(source)
	return row


def deleted_master_items(warehouse, modified_after=None):
	from retail.api.pos_sync import (
		_apply_item_tax_fields, _apply_packing_tax_fields,
		_master_item_fields, _master_packing_fields,
	)

	filters = [["deleted_on", ">", modified_after]] if modified_after else []
	rows = frappe.get_all(DOCTYPE, filters=filters,
		fields=["name", "deleted_on", "snapshot"], limit_page_length=0)
	if not rows:
		return []
	# Any live Item wins, including a recreated item that is no longer a sales item.
	live = set(frappe.get_all("Item", filters={"name": ["in", [row.name for row in rows]]}, pluck="name"))
	company = frappe.db.get_value("Warehouse", warehouse, "company") if warehouse else None
	company = company or frappe.db.get_single_value("Global Defaults", "default_company")
	item_fields, packing_fields = _master_item_fields(), _master_packing_fields()
	items = []
	for deleted in rows:
		if deleted.name in live:
			continue
		snapshot = frappe.parse_json(deleted.snapshot)
		item = _project(snapshot, item_fields)
		item.update(name=deleted.name, item_code=item.item_code or deleted.name,
			disabled=1, modified=deleted.deleted_on, modified_on=deleted.deleted_on,
			current_stock=0 if warehouse else None, serial_no="", serial_numbers=[], batches=[])
		defaults = snapshot.get("item_defaults") or []
		default = next((row for row in defaults if row.get("company") == company), {})
		if not warehouse and len(defaults) == 1:
			default = defaults[0]
		item["default_supplier"] = default.get("default_supplier") or None
		_apply_item_tax_fields([item])
		item.update(selling_rate=flt(item.selling_gross_rate), rate_includes_vat=1)
		item["packings"] = []
		for raw in snapshot.get("custom_retail_packing_detail") or []:
			packing = _project(raw, packing_fields)
			packing.update(item_code=item.item_code, disabled=1, modified=deleted.deleted_on,
				packing_group=item.item_group, current_stock=0 if warehouse else None)
			_apply_packing_tax_fields(packing, {item.item_code: item})
			item["packings"].append(packing)
		# Same warehouse stock keys as live rows, with no remaining availability.
		for stock_row in [item, *item["packings"]]:
			stock_row.update(actual_qty=0 if warehouse else None,
				reserved_qty=0 if warehouse else None, projected_qty=0 if warehouse else None,
				stock_value=0 if warehouse else None, stock_modified=None)
		items.append(item)
	return items
