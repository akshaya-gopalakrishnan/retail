from __future__ import annotations

import re

import frappe
from frappe import _
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from frappe.utils import cint, flt
from retail.retail_app.doctype.retail_settings.retail_settings import barcode_generation_enabled


DEFAULT_SCALE_PREFIX = "99"
DEFAULT_SCALE_FORMAT = "Prefix 99 - 2-5-5"
LEGACY_SCALE_BARCODE_SCRIPT = "generate unique scale barcode"
VISIBLE_SCALE_TYPE_OPTIONS = "\nPrice\nWeight\nQuantity\nWeight+UPrice\nWeight+TotPrice"


def is_scale_item(doc) -> bool:
	if doc.get("custom_scale_item") is not None:
		return bool(cint(doc.get("custom_scale_item")))
	return bool(cint(doc.get("is_scale_item")))


def ensure_item_barcode(doc, method=None):
	"""Honor automation switches while validating manual and generated values."""
	automatic = barcode_generation_enabled()
	barcode = (doc.get("custom_barcode") or "").strip()
	# A fast type toggle may send the previous mode's generated preview.
	# Reallocate previews in the current mode; manual values remain authoritative.
	requested = bool(barcode and barcode in (
		doc.get("__retail_scale_barcode_preview"), doc.get("__retail_normal_barcode_preview")))
	if requested:
		barcode = ""
		doc.__retail_scale_barcode_preview = None
		doc.__retail_normal_barcode_preview = None
	previous = doc.get_doc_before_save()
	if automatic and previous and is_scale_item(previous) != is_scale_item(doc):
		if barcode == (previous.get("custom_barcode") or "").strip():
			barcode = ""

	if barcode:
		if is_scale_item(doc) and not re.fullmatch(r"[0-9]{7}", barcode):
			frappe.throw(_("Scale Item Barcode must contain exactly 7 digits."))
		validate_unique_item_barcodes(doc, barcode)
		doc.custom_barcode = barcode
		return

	if not automatic and not requested:
		frappe.throw(_("Enter a Barcode or click Generate Barcode before saving."))

	reserved = [row.get("barcode") for row in doc.get("custom_retail_packing_detail") or []
		if row.get("barcode") and row.get("barcode") != row.get("__retail_packing_barcode_preview")]
	doc.custom_barcode = (get_next_normal_barcode(reserved) if reserved and not is_scale_item(doc)
		else get_unique_item_barcode(doc.get("name"), scale_item=is_scale_item(doc)))
	validate_unique_item_barcodes(doc, doc.custom_barcode)


def validate_unique_item_barcodes(doc, barcode):
	"""Each master or packing identity must have its own barcode."""
	# Use the allocation lock for manual entries too. Current reads below see
	# the preceding save even when this transaction already has a snapshot.
	frappe.db.sql("select name from `tabDocType` where name = 'Item' for update")
	barcodes = {barcode} if barcode else set()
	for row in doc.get("custom_retail_packing_detail") or []:
		value = (row.get("barcode") or "").strip()
		if value and value != row.get("__retail_packing_barcode_preview"):
			if value in barcodes:
				frappe.throw(_("Barcode {0} is repeated in this item. Use a unique barcode for the master and each packing row.").format(value))
			row.barcode = value
			barcodes.add(value)
	for value in sorted(barcodes):
		for table, field, owner in (
			("tabItem", "custom_barcode", "name"),
			("tabItem Barcode", "barcode", "parent"),
			("tabRetail Packing Detail", "barcode", "parent"),
		):
			existing = frappe.db.sql(
				f"select `{owner}` from `{table}` where `{field}` = %s "
				f"and `{owner}` != %s limit 1 for update",
				(value, doc.get("name") or ""),
			)
			if existing:
				frappe.throw(_("Barcode {0} is already used by item {1}.").format(value, existing[0][0]))


def get_unique_item_barcode(exclude_name=None, scale_item=False):
	if scale_item:
		return get_next_scale_barcode()

	return get_next_normal_barcode()


def normal_barcode(number):
	body = f"200{number:09d}"
	checksum = (-sum(int(digit) * (1 if index % 2 == 0 else 3)
		for index, digit in enumerate(body))) % 10
	return body + str(checksum)


def get_next_normal_barcode(excluded=None):
	"""Fill the first unused EAN-13 sequence; serialize until commit/rollback."""
	frappe.db.sql("select name from `tabDocType` where name = 'Item' for update")
	used = set()
	for barcode in excluded or []:
		if re.fullmatch(r"200[0-9]{10}", barcode or "") and barcode == normal_barcode(int(barcode[3:12])):
			used.add(int(barcode[3:12]))
	for table, field in (("tabItem", "custom_barcode"), ("tabItem Barcode", "barcode"), ("tabRetail Packing Detail", "barcode")):
		rows = frappe.db.sql(
			f"select `{field}` from `{table}` "
			f"where `{field}` like '200%' and char_length(`{field}`) = 13 for update"
		)
		for (barcode,) in rows:
			if re.fullmatch(r"200[0-9]{10}", barcode or ""):
				number = int(barcode[3:12])
				if number and barcode == normal_barcode(number):
					used.add(number)
	number = 1
	for allocated in sorted(used):
		if allocated != number:
			break
		number += 1
	if number > 999999999:
		raise frappe.ValidationError("All normal barcode sequence numbers are in use.")
	return normal_barcode(number)


def get_next_scale_barcode():
	"""Allocate the lowest unused scale number, holding the lock until commit/rollback."""
	# A stable database row serializes allocations across workers. Locking reads
	# below see committed barcodes even if this transaction already has a snapshot.
	frappe.db.sql("select name from `tabDocType` where name = 'Item' for update")
	used = set()
	for table, field in (("tabItem", "custom_barcode"), ("tabItem Barcode", "barcode"), ("tabRetail Packing Detail", "barcode")):
		rows = frappe.db.sql(
			f"select `{field}` from `{table}` "
			f"where `{field}` like '99%' and char_length(`{field}`) = 7 for update"
		)
		used.update(row[0] for row in rows)
	for number in range(1, 100000):
		barcode = f"99{number:05d}"
		if barcode not in used:
			return barcode
	raise frappe.ValidationError("All scale barcode numbers from 9900001 to 9999999 are in use.")


def validate_scale_item(doc, method=None):
	if not is_scale_item(doc):
		doc.is_scale_item = 0
		doc.scale_enabled = 0
		doc.custom_scale_barcode_type = None
		doc.scale_barcode_type = None
		return

	barcode_type = doc.get("custom_scale_barcode_type") or doc.get("scale_barcode_type") or "Weight+TotPrice"
	doc.scale_barcode_type = normalize_barcode_type(barcode_type)
	doc.custom_scale_barcode_type = display_barcode_type(barcode_type)

	if doc.scale_barcode_type not in ("WEIGHT", "PRICE", "QUANTITY"):
		frappe.throw(_("Scale Barcode Type must be Price, Weight, Quantity, Weight+UPrice or Weight+TotPrice."))
	doc.is_scale_item = 1
	doc.scale_enabled = 1


def validate_unique_enabled_plu(doc):
	if not cint(doc.get("scale_enabled")):
		return

	duplicate = frappe.db.get_value(
		"Item",
		{
			"name": ["!=", doc.name],
			"scale_plu_number": doc.scale_plu_number,
			"scale_enabled": 1,
			"disabled": 0,
		},
		"name",
	)
	if duplicate:
		frappe.throw(_("PLU {0} is already used by scale item {1}.").format(doc.scale_plu_number, duplicate))


def validate_static_barcode_not_dynamic(doc):
	barcode = (doc.get("custom_barcode") or "").strip()
	if not barcode or not doc.get("scale_prefix"):
		return

	scale_format = frappe.db.get_value("Scale Barcode Format", doc.scale_format, ["total_length"], as_dict=True)
	if scale_format and len(barcode) == cint(scale_format.total_length) and barcode.startswith(doc.scale_prefix):
		frappe.throw(
			_("Do not save printed scale barcodes in the normal Barcode field. Use PLU and Scale Prefix instead.")
		)


def clean_digits(value, label):
	value = str(value or "").strip()
	if not re.fullmatch(r"\d+", value):
		frappe.throw(_("{0} must contain digits only.").format(_(label)))
	return value


def normalize_barcode_type(value):
	value = (value or "").strip().upper().replace(" ", "_")
	if value in ("WEIGHT+UNIT_PRICE", "WEIGHT+UNITPRICE", "WEIGHT+UPRICE", "WEIGHT+TOTPRICE"):
		return "WEIGHT"
	return value


def display_barcode_type(value):
	value = (value or "").strip().upper().replace(" ", "_")
	return {
		"PRICE": "Price", "WEIGHT": "Weight", "QUANTITY": "Quantity",
		"WEIGHT+UNIT_PRICE": "Weight+UPrice", "WEIGHT+UNITPRICE": "Weight+UPrice",
		"WEIGHT+UPRICE": "Weight+UPrice", "WEIGHT+TOTPRICE": "Weight+TotPrice",
	}.get(value, value)


def ensure_scale_item_setup():
	ensure_visible_scale_fields()
	ensure_scale_item_fields()
	disable_legacy_scale_barcode_script()


def ensure_visible_scale_fields():
	if frappe.db.exists("Custom Field", "Item-custom_scale_item"):
		frappe.db.set_value("Custom Field", "Item-custom_scale_item", "hidden", 0, update_modified=False)
	if frappe.db.exists("Custom Field", "Item-custom_scale_barcode_type"):
		frappe.db.set_value(
			"Custom Field",
			"Item-custom_scale_barcode_type",
			{
				"hidden": 0,
				"options": VISIBLE_SCALE_TYPE_OPTIONS,
				"depends_on": "eval:doc.custom_scale_item == 1",
			},
			update_modified=False,
		)


def ensure_scale_item_fields():
	scale_format_field = {
		"fieldname": "scale_format",
		"label": "Scale Format",
		"fieldtype": "Link",
		"options": "Scale Barcode Format",
		"default": DEFAULT_SCALE_FORMAT,
		"insert_after": "scale_expiry_days",
		"hidden": 1,
	}
	existing_scale_format_type = frappe.db.get_value("Custom Field", "Item-scale_format", "fieldtype")
	if existing_scale_format_type == "Data":
		scale_format_field.pop("options")
		scale_format_field["fieldtype"] = "Data"

	create_custom_fields(
		{
			"Item": [
				{
					"fieldname": "is_scale_item",
					"label": "Is Scale Item",
					"fieldtype": "Check",
					"insert_after": "custom_scale_barcode_type",
					"hidden": 1,
				},
				{
					"fieldname": "scale_enabled",
					"label": "Scale Enabled",
					"fieldtype": "Check",
					"default": "1",
					"insert_after": "is_scale_item",
					"hidden": 1,
				},
				{
					"fieldname": "scale_plu_number",
					"label": "PLU Number",
					"fieldtype": "Data",
					"insert_after": "scale_enabled",
					"hidden": 1,
					"in_standard_filter": 0,
				},
				{
					"fieldname": "scale_prefix",
					"label": "Scale Prefix",
					"fieldtype": "Data",
					"default": DEFAULT_SCALE_PREFIX,
					"insert_after": "scale_plu_number",
					"hidden": 1,
				},
				{
					"fieldname": "scale_barcode_type",
					"label": "Scale Barcode Type",
					"fieldtype": "Select",
					"options": "\nWEIGHT\nPRICE\nQUANTITY",
					"default": "WEIGHT",
					"insert_after": "scale_prefix",
					"hidden": 1,
				},
				{
					"fieldname": "scale_uom",
					"label": "Scale UOM",
					"fieldtype": "Link",
					"options": "UOM",
					"insert_after": "scale_barcode_type",
					"hidden": 1,
				},
				{
					"fieldname": "scale_expiry_days",
					"label": "Scale Expiry Days",
					"fieldtype": "Int",
					"insert_after": "scale_uom",
					"hidden": 1,
				},
				scale_format_field,
				{
					"fieldname": "scale_unit_code",
					"label": "Scale Unit Code",
					"fieldtype": "Data",
					"default": "1",
					"insert_after": "scale_format",
					"hidden": 1,
				},
			],
		},
		update=True,
	)


def disable_legacy_scale_barcode_script():
	if frappe.db.exists("Client Script", LEGACY_SCALE_BARCODE_SCRIPT):
		frappe.db.set_value(
			"Client Script",
			LEGACY_SCALE_BARCODE_SCRIPT,
			"enabled",
			0,
			update_modified=False,
		)
		frappe.clear_cache(doctype="Item")


def ensure_packing_barcodes(doc, method=None):
	"""Allocate only on save; editable previews never consume sequence numbers."""
	automatic = barcode_generation_enabled(packing=True)
	rows = doc.get("custom_retail_packing_detail") or []
	reserved = {doc.get("custom_barcode")}
	reserved.update(row.get("barcode") for row in doc.get("barcodes") or [])
	reserved.update(row.get("barcode") for row in rows
		if row.get("barcode") != row.get("__retail_packing_barcode_preview"))
	for row in rows:
		if not (row.get("packing_uom") or row.get("uom")) or flt(row.get("conversion_factor")) <= 0:
			continue
		requested = bool(row.get("__retail_packing_barcode_preview")
			and row.get("barcode") == row.get("__retail_packing_barcode_preview"))
		if (automatic and not row.get("barcode")) or requested:
			row.barcode = get_next_normal_barcode(reserved)
			row.__retail_packing_barcode_preview = None
			reserved.add(row.barcode)
	validate_unique_item_barcodes(doc, doc.get("custom_barcode") or "")
