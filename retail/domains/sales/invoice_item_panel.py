"""Read-only item preview for the sales document entry panel."""

import frappe
from frappe.utils import cint

from retail.domains.item.packing_scan import get_item_details, scan_barcode
from retail.domains.purchase.line_fill import _apply_to_child, _detail_args, _plain_row, _vat_tax
from retail.domains.transactions.vat import get_transaction_item_vat_rate


@frappe.whitelist()
def fill_line(doc, item_code=None, barcode=None, uom=None, search_value=None, child_name=None, qty=1, bundle_vat=0):
	document = frappe.parse_json(doc) or {}
	parent = document.get("doctype")
	if parent not in ("Sales Invoice", "Sales Order", "Quotation") or cint(document.get("docstatus")) != 0:
		frappe.throw("Item preview requires a draft Sales Invoice, Sales Order or Quotation")
	child_doctype = parent + " Item"
	if (document.get("is_return") and parent != "Sales Invoice") or document.get("is_pos") or document.get("is_internal_customer"):
		frappe.throw("Use standard item entry for this invoice")
	name = document.get("name")
	if name and not document.get("__islocal") and not name.startswith("new-"):
		frappe.get_doc(parent, name).check_permission("write")
	else:
		frappe.has_permission(parent, "create", throw=True)
	party = document.get("party_name") if parent == "Quotation" else document.get("customer")
	if not party:
		frappe.throw("Select the Customer or Quotation party first")

	resolved = {}
	if not item_code and (search_value or barcode):
		resolved = scan_barcode(search_value or barcode) or {}
		if resolved.get("scale_barcode_type") or not resolved.get("item_code"):
			return resolved
		item_code = resolved.get("item_code")
		uom = uom or resolved.get("uom")
		barcode = resolved.get("barcode") or barcode or search_value
	if not item_code:
		return {}
	if not frappe.has_permission("Item", "read", item_code):
		frappe.throw("Not permitted to read this Item", frappe.PermissionError)
	item = frappe.db.get_value("Item", item_code, [
		"name", "item_name", "stock_uom", "sales_uom", "has_serial_no", "has_batch_no",
		"disabled", "is_sales_item", "has_variants",
	], as_dict=True)
	if not item or item.disabled or not item.is_sales_item or item.has_variants:
		return {}
	uom = uom or item.sales_uom or item.stock_uom
	args = _detail_args(document, item, item_code, barcode, uom, child_name, child_doctype, qty)
	args.update(customer=party, quotation_to=document.get("quotation_to"), price_list=document.get("selling_price_list"),
		is_internal_customer=document.get("is_internal_customer"), posting_date=document.get("posting_date"),
		transaction_date=document.get("transaction_date") or document.get("posting_date"),
		delivery_date=document.get("delivery_date"), pos_profile=document.get("pos_profile"),
		warehouse=document.get("custom_van_warehouse") or document.get("set_warehouse"))
	details = _plain_row(get_item_details(args, document))
	if parent == "Sales Order" and not details.get("delivery_date"):
		details["delivery_date"] = document.get("delivery_date")
	vat = get_transaction_item_vat_rate(item_code, child_doctype=child_doctype,
		parent_doctype=parent, item_tax_template=details.get("item_tax_template"),
		company=document.get("company"), custom_trading_vat_disabled=document.get("custom_trading_vat_disabled") or 0)
	if document.get("custom_trading_vat_disabled"):
		vat = 0
	result = {
		"item_code": item_code, "uom": details.get("uom") or uom,
		"barcode": barcode or details.get("barcode") or "", "details": details, "item": item,
		"batch_no": resolved.get("batch_no"), "serial_no": resolved.get("serial_no"),
		# The shared display helper uses this key for the transaction's VAT rate.
		"purchase_vat_rate": vat,
	}

	# The committing panel can fetch VAT structure in the same fresh pricing
	# request. Preview-only callers retain their original response/workload.
	if (
		cint(bundle_vat)
		and not document.get("is_consolidated")
		and not document.get("return_against")
		and not document.get("custom_trading_vat_disabled")
	):
		_apply_to_child(document, child_name, child_doctype, {**details, "item_code": item_code}, qty)
		result["vat_tax"] = _vat_tax(document)
		result["vat_items"] = [[row.get("name"), row.get("item_code"), row.get("item_tax_template") or ""]
			for row in document.get("items", [])]
	return result
