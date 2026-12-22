import frappe

from retail.domains.item.scale_barcode_parser import parse_scale_barcode
from retail.domains.item.scale_export_service import export_scale_items


@frappe.whitelist()
def preview_scale_barcode(scale_item=1, excluded=None):
	if not (frappe.has_permission("Item", "create") or frappe.has_permission("Item", "write")):
		raise frappe.PermissionError
	from frappe.utils import cint
	from retail.domains.item.scale_item_validation import get_next_scale_barcode, get_next_normal_barcode

	excluded = frappe.parse_json(excluded) if isinstance(excluded, str) else excluded
	return get_next_scale_barcode() if cint(scale_item) else get_next_normal_barcode(excluded or [])


@frappe.whitelist()
def parse_barcode(barcode, price_list=None, currency=None):
	result = parse_scale_barcode(barcode, price_list=price_list, currency=currency)
	return result.__dict__ if result else None


@frappe.whitelist()
def export_scale_items_file(template=None, price_list=None):
	content = export_scale_items(template=template, price_list=price_list)
	frappe.local.response.filename = "weighing.txt"
	frappe.local.response.filecontent = content
	frappe.local.response.type = "download"


@frappe.whitelist()
def preview_packing_barcode(excluded=None):
	if not (frappe.has_permission("Item", "create") or frappe.has_permission("Item", "write")):
		raise frappe.PermissionError
	from retail.domains.item.scale_item_validation import get_next_normal_barcode
	excluded = frappe.parse_json(excluded) if isinstance(excluded, str) else excluded
	return get_next_normal_barcode(excluded or [])
