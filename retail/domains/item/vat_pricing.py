"""Item-master VAT price conversion with net rates as the accounting base."""

from __future__ import annotations

import json

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from frappe.custom.doctype.property_setter.property_setter import make_property_setter
from frappe.utils import flt


VAT_PRICE_FIELDS = {
	"sales": {
		"template": "custom_tax",
		"entry": "custom_sales_rate_entry",
		"inclusive": "custom_sales_rate_includes_vat",
		"net": "custom_sales_net_rate",
		"vat": "custom_sales_vat_amount",
		"gross": "custom_sales_gross_rate",
		"base": "standard_rate",
	},
	"purchase": {
		"template": "custom_purchase_tax_template",
		"entry": "custom_purchase_rate_entry",
		"inclusive": "custom_purchase_rate_includes_vat",
		"net": "custom_purchase_net_rate",
		"vat": "custom_purchase_vat_amount",
		"gross": "custom_purchase_gross_rate",
		"base": "custom_default_purchase_rate",
	},
}

PACKING_VAT_FIELDS = {
	"purchase": {
		"entry": "purchase_rate",
		"mode": "purchase_vat_mode",
		"rate": "purchase_vat_rate",
		"confirmed": "purchase_vat_confirmed",
		"net": "purchase_net_rate",
		"vat": "purchase_vat_amount",
		"gross": "purchase_gross_rate",
		"status": "purchase_vat_status",
		"template": "custom_purchase_tax_template",
	},
	"selling": {
		"entry": "selling_rate",
		"mode": "selling_vat_mode",
		"rate": "selling_vat_rate",
		"confirmed": "selling_vat_confirmed",
		"net": "selling_net_rate",
		"vat": "selling_vat_amount",
		"gross": "selling_gross_rate",
		"status": "selling_vat_status",
		"template": "custom_tax",
	},
}

ITEM_PRICING_LAYOUT_FIELDS = [
	"custom_pricing_summary_section",
	"last_purchase_rate",
	"custom_pricing_row_1_column",
	"custom_average_purchase_rate",
	"custom_pricing_row_2",
	"custom_purchase_rate_entry",
	"custom_pricing_row_2_column",
	"custom_sales_rate_entry",
	"custom_pricing_row_3",
	"custom_purchase_tax_template",
	"custom_pricing_row_3_column",
	"custom_tax",
	"custom_pricing_row_4",
	"custom_purchase_rate_includes_vat",
	"custom_pricing_row_4_column",
	"custom_sales_rate_includes_vat",
	"custom_pricing_row_5",
	"custom_purchase_net_rate",
	"custom_pricing_row_5_column",
	"custom_sales_net_rate",
	"custom_pricing_row_6",
	"custom_purchase_vat_amount",
	"custom_pricing_row_6_column",
	"custom_sales_vat_amount",
	"custom_pricing_row_7",
	"custom_purchase_gross_rate",
	"custom_pricing_row_7_column",
	"custom_sales_gross_rate",
	"custom_pricing_row_8",
	"valuation_rate",
	"custom_pricing_row_8_column",
	"custom_b2b",
	"custom_pricing_row_8_column_2",
	"custom_margin",
	"custom_pricing_row_8_column_3",
	"custom_margin_",
	"custom_default_purchase_rate",
	"standard_rate",
]

OBSOLETE_ITEM_PRICING_FIELDS = (
	"custom_pricing_summary_column",
	"custom_pricing_summary_column_2",
	"custom_pricing_summary_column_3",
	"custom_vat_purchase_column",
	"custom_pricing_summary_metrics_section",
	"custom_price_metrics_section",
	"custom_price_metrics_column_1",
	"custom_price_metrics_column_2",
	"custom_price_metrics_column_3",
	"custom_pricing_row_9",
	"custom_pricing_row_9_column",
	"custom_column_break_kcr7n",
)

DEFAULT_VAT_RATE = 5


def ensure_item_vat_pricing_fields():
	"""Add the reusable Sales/Purchase VAT pricing controls to Item."""
	create_custom_fields(
		{
			"Item": [
				{
					"fieldname": "custom_pricing_summary_section",
					"label": "Pricing Summary",
					"fieldtype": "Section Break",
					"insert_after": "custom_pricing__tax",
				},
				{
					"fieldname": "custom_pricing_row_1_column",
					"fieldtype": "Column Break",
					"insert_after": "last_purchase_rate",
				},
				{
					"fieldname": "custom_pricing_row_2",
					"fieldtype": "Section Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_2_column",
					"fieldtype": "Column Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_3",
					"fieldtype": "Section Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_3_column",
					"fieldtype": "Column Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_4",
					"fieldtype": "Section Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_4_column",
					"fieldtype": "Column Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_5",
					"fieldtype": "Section Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_5_column",
					"fieldtype": "Column Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_6",
					"fieldtype": "Section Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_6_column",
					"fieldtype": "Column Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_7",
					"fieldtype": "Section Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_7_column",
					"fieldtype": "Column Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_8",
					"fieldtype": "Section Break",
					"insert_after": "custom_pricing_summary_section",
				},
				{
					"fieldname": "custom_pricing_row_8_column",
					"fieldtype": "Column Break",
					"insert_after": "valuation_rate",
				},
				{
					"fieldname": "custom_pricing_row_8_column_2",
					"fieldtype": "Column Break",
					"insert_after": "custom_b2b",
				},
				{
					"fieldname": "custom_pricing_row_8_column_3",
					"fieldtype": "Column Break",
					"insert_after": "custom_margin",
				},
				{
					"fieldname": "custom_vat_pricing_section",
					"label": "VAT Pricing",
					"fieldtype": "Section Break",
					"insert_after": "custom_margin_",
				},
				{
					"fieldname": "custom_sales_rate_entry",
					"label": "Selling Rate Entered",
					"fieldtype": "Currency",
					"insert_after": "custom_tax",
				},
				{
					"fieldname": "custom_sales_rate_includes_vat",
					"label": "Selling Rate Includes VAT",
					"fieldtype": "Check",
					"default": "1",
					"insert_after": "custom_sales_rate_entry",
				},
				{
					"fieldname": "custom_sales_net_rate",
					"label": "Selling Net Rate",
					"fieldtype": "Currency",
					"read_only": 1,
					"insert_after": "custom_sales_rate_includes_vat",
				},
				{
					"fieldname": "custom_sales_vat_amount",
					"label": "Selling VAT Amount",
					"fieldtype": "Currency",
					"read_only": 1,
					"insert_after": "custom_sales_net_rate",
				},
				{
					"fieldname": "custom_sales_gross_rate",
					"label": "Selling Rate Including VAT",
					"fieldtype": "Currency",
					"read_only": 1,
					"insert_after": "custom_sales_vat_amount",
				},
				{
					"fieldname": "custom_purchase_tax_template",
					"label": "Purchase VAT Template",
					"fieldtype": "Link",
					"options": "Item Tax Template",
					"reqd": 1,
					"insert_after": "custom_vat_pricing_section",
				},
				{
					"fieldname": "custom_purchase_rate_entry",
					"label": "Purchase Rate Entered",
					"fieldtype": "Currency",
					"insert_after": "custom_purchase_tax_template",
				},
				{
					"fieldname": "custom_purchase_rate_includes_vat",
					"label": "Purchase Rate Includes VAT",
					"fieldtype": "Check",
					"default": "1",
					"insert_after": "custom_purchase_rate_entry",
				},
				{
					"fieldname": "custom_purchase_net_rate",
					"label": "Purchase Net Rate",
					"fieldtype": "Currency",
					"read_only": 1,
					"insert_after": "custom_purchase_rate_includes_vat",
				},
				{
					"fieldname": "custom_purchase_vat_amount",
					"label": "Purchase VAT Amount",
					"fieldtype": "Currency",
					"read_only": 1,
					"insert_after": "custom_purchase_net_rate",
				},
				{
					"fieldname": "custom_purchase_gross_rate",
					"label": "Purchase Rate Including VAT",
					"fieldtype": "Currency",
					"read_only": 1,
					"insert_after": "custom_purchase_vat_amount",
				},
			]
		},
		ignore_validate=True,
	)
	frappe.db.updatedb("Item")
	ensure_company_item_vat_defaults()
	_set_field_property("custom_tax", "label", "Sales VAT Template", "Data")
	_set_field_property("custom_pricing_summary_section", "label", "Pricing Summary", "Data")
	_set_field_property("custom_vat_pricing_section", "label", "Purchase & Sales VAT Pricing", "Data")
	_set_field_property("custom_vat_pricing_section", "hidden", "1", "Check")
	_set_field_property("custom_b2b", "label", "B2B Price", "Data")
	_set_field_property("custom_margin", "label", "Margin", "Data")
	_set_field_property("custom_margin_", "label", "Margin %", "Data")
	_set_field_property("standard_rate", "hidden", "1", "Check")
	_set_field_property("last_purchase_rate", "read_only", "1", "Check")
	_set_field_property("custom_default_purchase_rate", "hidden", "1", "Check")
	_delete_obsolete_item_pricing_fields()
	arrange_item_vat_pricing_layout()
	ensure_item_pricing_list_view()
	frappe.clear_cache(doctype="Item")


def ensure_packing_vat_pricing_fields():
	"""Add VAT confirmation and breakdown fields to Retail Packing Detail rows."""
	create_custom_fields(
		{
			"Retail Packing Detail": [
				{
					"fieldname": "purchase_vat_status",
					"label": "P VAT",
					"fieldtype": "Data",
					"read_only": 1,
					"in_list_view": 1,
					"columns": 1,
					"insert_after": "purchase_rate",
				},
				{
					"fieldname": "selling_vat_status",
					"label": "S VAT",
					"fieldtype": "Data",
					"read_only": 1,
					"in_list_view": 1,
					"columns": 1,
					"insert_after": "selling_rate",
				},
				{
					"fieldname": "packing_vat_section",
					"label": "VAT Breakdown",
					"fieldtype": "Section Break",
					"insert_after": "selling_vat_status",
				},
				{
					"fieldname": "purchase_vat_mode",
					"label": "Purchase VAT Mode",
					"fieldtype": "Select",
					"options": "Excluding VAT\nIncluding VAT",
					"default": "Excluding VAT",
					"insert_after": "packing_vat_section",
				},
				{
					"fieldname": "purchase_vat_rate",
					"label": "Purchase VAT %",
					"fieldtype": "Percent",
					"insert_after": "purchase_vat_mode",
				},
				{
					"fieldname": "purchase_vat_confirmed",
					"label": "Purchase VAT Confirmed",
					"fieldtype": "Check",
					"default": "0",
					"insert_after": "purchase_vat_rate",
				},
				{
					"fieldname": "purchase_net_rate",
					"label": "Purchase Rate Excl. VAT",
					"fieldtype": "Currency",
					"read_only": 0,
					"insert_after": "purchase_vat_confirmed",
				},
				{
					"fieldname": "purchase_vat_amount",
					"label": "Purchase VAT Amount",
					"fieldtype": "Currency",
					"read_only": 1,
					"insert_after": "purchase_net_rate",
				},
				{
					"fieldname": "purchase_gross_rate",
					"label": "Purchase Rate Incl. VAT",
					"fieldtype": "Currency",
					"read_only": 0,
					"insert_after": "purchase_vat_amount",
				},
				{
					"fieldname": "packing_vat_column",
					"fieldtype": "Column Break",
					"insert_after": "purchase_gross_rate",
				},
				{
					"fieldname": "selling_vat_mode",
					"label": "Selling VAT Mode",
					"fieldtype": "Select",
					"options": "Excluding VAT\nIncluding VAT",
					"default": "Excluding VAT",
					"insert_after": "packing_vat_column",
				},
				{
					"fieldname": "selling_vat_rate",
					"label": "Selling VAT %",
					"fieldtype": "Percent",
					"insert_after": "selling_vat_mode",
				},
				{
					"fieldname": "selling_vat_confirmed",
					"label": "Selling VAT Confirmed",
					"fieldtype": "Check",
					"default": "0",
					"insert_after": "selling_vat_rate",
				},
				{
					"fieldname": "selling_net_rate",
					"label": "Selling Rate Excl. VAT",
					"fieldtype": "Currency",
					"read_only": 0,
					"insert_after": "selling_vat_confirmed",
				},
				{
					"fieldname": "selling_vat_amount",
					"label": "Selling VAT Amount",
					"fieldtype": "Currency",
					"read_only": 1,
					"insert_after": "selling_net_rate",
				},
				{
					"fieldname": "selling_gross_rate",
					"label": "Selling Rate Incl. VAT",
					"fieldtype": "Currency",
					"read_only": 0,
					"insert_after": "selling_vat_amount",
				},
				{
					"fieldname": "packing_margin",
					"label": "Margin Excl. VAT",
					"fieldtype": "Currency",
					"read_only": 1,
					"insert_after": "selling_gross_rate",
				},
			],
		},
		ignore_validate=True,
	)
	frappe.db.updatedb("Retail Packing Detail")
	for fieldname in ("purchase_net_rate", "purchase_gross_rate", "selling_net_rate", "selling_gross_rate"):
		_set_custom_field_value("Retail Packing Detail", fieldname, "read_only", 0)
	frappe.clear_cache(doctype="Retail Packing Detail")


def get_default_vat_template():
	"""Return the current default VAT template, falling back to the default VAT rate."""
	current_template = _get_current_default_vat_template()
	if current_template:
		return current_template

	rows = frappe.db.sql(
		"""
		select template.name
		from `tabItem Tax Template` template
		inner join `tabItem Tax Template Detail` detail
			on detail.parent = template.name
		where ifnull(template.disabled, 0) = 0
			and detail.tax_rate = %s
		order by template.company asc, template.name asc
		limit 1
		""",
		DEFAULT_VAT_RATE,
	)
	return rows[0][0] if rows else None


def _get_current_default_vat_template():
	for fieldname in ("custom_tax", "custom_purchase_tax_template"):
		template = frappe.db.get_value(
			"Property Setter",
			{
				"doc_type": "Item",
				"field_name": fieldname,
				"property": "default",
			},
			"value",
		)
		if (
			template
			and frappe.db.get_value("Item Tax Template", template, "disabled") == 0
			and flt(get_item_tax_rate(template)) == DEFAULT_VAT_RATE
		):
			return template
	return None


COMPANY_VAT_FIELDS = {
	"custom_purchase_tax_template": "custom_default_purchase_vat_template",
	"custom_tax": "custom_default_sales_vat_template",
}


COMPANY_VAT_INCLUSIVE_FIELDS = {
	"custom_purchase_rate_includes_vat": "custom_default_purchase_rate_includes_vat",
	"custom_sales_rate_includes_vat": "custom_default_sales_rate_includes_vat",
}


def ensure_company_item_vat_defaults():
	"""Introduce company defaults once, retaining intentional blanks thereafter."""
	patch = "retail.company_item_vat_defaults.v1"
	seed = not frappe.db.exists("Patch Log", {"patch": patch})
	create_custom_fields({"Company": [
		{"fieldname": "custom_item_vat_defaults_initialized", "label": "Item VAT Defaults Initialized",
		 "fieldtype": "Check", "default": "0", "hidden": 1, "read_only": 1, "no_copy": 1,
		 "insert_after": "buying_and_selling_tab"},
		{"fieldname": "custom_item_vat_defaults", "label": "Item VAT Defaults",
		 "fieldtype": "Section Break", "insert_after": "buying_and_selling_tab"},
		{"fieldname": COMPANY_VAT_FIELDS["custom_purchase_tax_template"],
		 "label": "Default Purchase VAT Template", "fieldtype": "Link",
		 "options": "Item Tax Template", "insert_after": "custom_item_vat_defaults",
		 "description": ""},
		{"fieldname": COMPANY_VAT_INCLUSIVE_FIELDS["custom_purchase_rate_includes_vat"],
		 "label": "Purchase Rate Includes VAT", "fieldtype": "Check", "default": "1",
		 "insert_after": COMPANY_VAT_FIELDS["custom_purchase_tax_template"]},
		{"fieldname": "custom_item_vat_defaults_column", "fieldtype": "Column Break",
		 "insert_after": COMPANY_VAT_INCLUSIVE_FIELDS["custom_purchase_rate_includes_vat"]},
		{"fieldname": COMPANY_VAT_FIELDS["custom_tax"],
		 "label": "Default Sales VAT Template", "fieldtype": "Link",
		 "options": "Item Tax Template", "insert_after": "custom_item_vat_defaults_column",
		 "description": ""},
		{"fieldname": COMPANY_VAT_INCLUSIVE_FIELDS["custom_sales_rate_includes_vat"],
		 "label": "Selling Rate Includes VAT", "fieldtype": "Check", "default": "1",
		 "insert_after": COMPANY_VAT_FIELDS["custom_tax"]},
	]}, ignore_validate=True)
	adoption_patch = "retail.company_item_vat_defaults.company_initialization.v2"
	if not seed and not frappe.db.exists("Patch Log", {"patch": adoption_patch}):
		# Existing users may already have deliberately cleared these settings.
		for company in frappe.get_all("Company", pluck="name"):
			frappe.db.set_value("Company", company, "custom_item_vat_defaults_initialized", 1, update_modified=False)
	if not frappe.db.exists("Patch Log", {"patch": adoption_patch}):
		frappe.get_doc({"doctype": "Patch Log", "patch": adoption_patch}).insert(ignore_permissions=True)
	for company in frappe.get_all("Company", pluck="name"):
		initialize_company_item_vat_defaults(company=company)
	if seed:
		frappe.get_doc({"doctype": "Patch Log", "patch": patch}).insert(ignore_permissions=True)
	# Company settings own creation defaults. Clear legacy metadata every time this
	# installer runs, including standalone Company layout/description updates.
	for field in COMPANY_VAT_FIELDS:
		_set_field_property(field, "reqd", "0", "Check")
		_set_field_property(field, "default", "", "Data")
		_set_custom_field_value("Item", field, "default", "")
	for field in COMPANY_VAT_INCLUSIVE_FIELDS:
		_set_field_property(field, "default", "0", "Check")
	frappe.clear_cache(doctype="Item")


def initialize_company_item_vat_defaults(doc=None, method=None, *, company=None):
	"""Seed company-owned 5% templates once; never refill a user's cleared setting."""
	company = company or (doc.name if doc and doc.doctype == "Company" else doc.get("company") if doc else None)
	if not company or not frappe.get_meta("Company").has_field("custom_item_vat_defaults_initialized"):
		return
	company_doc = frappe.get_doc("Company", company)
	if company_doc.get("custom_item_vat_defaults_initialized"):
		return
	template_name = None
	for name in frappe.get_all("Item Tax Template", filters={"company": company, "disabled": 0}, pluck="name", order_by="name"):
		template = frappe.get_doc("Item Tax Template", name)
		if template.taxes and sum(flt(row.tax_rate) for row in template.taxes) == DEFAULT_VAT_RATE:
			template_name = name
			break
	if not template_name:
		return  # Company setup can create the tax template later.
	values = {field: template_name for field in COMPANY_VAT_FIELDS.values() if not company_doc.get(field)}
	values["custom_item_vat_defaults_initialized"] = 1
	frappe.db.set_value("Company", company, values, update_modified=False)
	if doc and doc.doctype == "Company":
		doc.update(values)


@frappe.whitelist()
def get_company_item_vat_defaults():
	"""Items are shared; creation uses the user's default company."""
	frappe.has_permission("Item", "create", throw=True)
	company = frappe.defaults.get_user_default("Company") or frappe.db.get_single_value("Global Defaults", "default_company")
	if not company:
		return {}
	company_doc = frappe.get_doc("Company", company)
	company_doc.check_permission("read")
	values = {item_field: company_doc.get(company_field) or "" for item_field, company_field in COMPANY_VAT_FIELDS.items()}
	values.update({item_field: int(bool(company_doc.get(company_field))) for item_field, company_field in COMPANY_VAT_INCLUSIVE_FIELDS.items()})
	return values


def apply_new_item_vat_defaults(doc, method=None):
	"""Supply creation defaults without replacing values mapped by Data Import."""
	if not doc.is_new():
		return
	import_fields = None
	reference = doc.flags.get("updater_reference") or {}
	if reference.get("doctype") == "Data Import":
		import_fields = get_item_import_fields(reference["docname"])
	defaults = get_company_item_vat_defaults()
	for field, value in defaults.items():
		if not doc.meta.has_field(field):
			continue
		if import_fields is not None:
			# Check fields already contain metadata's zero before insert. The
			# mapped columns distinguish an omitted flag from an explicit zero.
			if field not in import_fields:
				doc.set(field, value)
		elif doc.get(field) in (None, ""):
			doc.set(field, value)


def get_item_import_fields(import_name):
	"""Use Frappe's resolved mapping, including renamed and ignored columns."""
	from frappe.core.doctype.data_import.importer import ImportFile

	cache = frappe.flags.setdefault("retail_item_import_vat_fields", {})
	if import_name not in cache:
		data_import = frappe.get_doc("Data Import", import_name)
		import_file = ImportFile(
			"Item", data_import.google_sheets_url or data_import.import_file,
			frappe.parse_json(data_import.template_options or "{}"), data_import.import_type,
		)
		cache[import_name] = {
			column.df.fieldname for column in import_file.columns
			if column.df and column.df.parent == "Item" and not column.skip_import
		}
	return cache[import_name]


def arrange_item_vat_pricing_layout():
	"""Arrange Item pricing into clean paired rows: left field and right field."""
	insert_after = {
		"custom_pricing_summary_section": "custom_pricing__tax",

		# Row 1: purchase history side by side
		"last_purchase_rate": "custom_pricing_summary_section",
		"custom_pricing_row_1_column": "last_purchase_rate",
		"custom_average_purchase_rate": "custom_pricing_row_1_column",

		# Row 2: purchase rate / sales rate
		"custom_pricing_row_2": "custom_average_purchase_rate",
		"custom_purchase_rate_entry": "custom_pricing_row_2",
		"custom_pricing_row_2_column": "custom_purchase_rate_entry",
		"custom_sales_rate_entry": "custom_pricing_row_2_column",

		# Row 3: VAT templates
		"custom_pricing_row_3": "custom_sales_rate_entry",
		"custom_purchase_tax_template": "custom_pricing_row_3",
		"custom_pricing_row_3_column": "custom_purchase_tax_template",
		"custom_tax": "custom_pricing_row_3_column",

		# Row 4: VAT include checkboxes
		"custom_pricing_row_4": "custom_tax",
		"custom_purchase_rate_includes_vat": "custom_pricing_row_4",
		"custom_pricing_row_4_column": "custom_purchase_rate_includes_vat",
		"custom_sales_rate_includes_vat": "custom_pricing_row_4_column",

		# Row 5: net rates
		"custom_pricing_row_5": "custom_sales_rate_includes_vat",
		"custom_purchase_net_rate": "custom_pricing_row_5",
		"custom_pricing_row_5_column": "custom_purchase_net_rate",
		"custom_sales_net_rate": "custom_pricing_row_5_column",

		# Row 6: VAT amounts
		"custom_pricing_row_6": "custom_sales_net_rate",
		"custom_purchase_vat_amount": "custom_pricing_row_6",
		"custom_pricing_row_6_column": "custom_purchase_vat_amount",
		"custom_sales_vat_amount": "custom_pricing_row_6_column",

		# Row 7: gross rates
		"custom_pricing_row_7": "custom_sales_vat_amount",
		"custom_purchase_gross_rate": "custom_pricing_row_7",
		"custom_pricing_row_7_column": "custom_purchase_gross_rate",
		"custom_sales_gross_rate": "custom_pricing_row_7_column",

		# Row 8: valuation / B2B / margin / margin percent in one line
		"custom_pricing_row_8": "custom_sales_gross_rate",
		"valuation_rate": "custom_pricing_row_8",
		"custom_pricing_row_8_column": "valuation_rate",
		"custom_b2b": "custom_pricing_row_8_column",
		"custom_pricing_row_8_column_2": "custom_b2b",
		"custom_margin": "custom_pricing_row_8_column_2",
		"custom_pricing_row_8_column_3": "custom_margin",
		"custom_margin_": "custom_pricing_row_8_column_3",
	}

	for fieldname, previous_field in insert_after.items():
		name = f"Item-{fieldname}"
		if frappe.db.exists("Custom Field", name):
			frappe.db.set_value("Custom Field", name, "insert_after", previous_field, update_modified=False)

	for fieldname, previous_field in {
		"last_purchase_rate": "custom_pricing_summary_section",
		"custom_average_purchase_rate": "custom_pricing_row_1_column",
		"valuation_rate": "custom_pricing_row_8",
	}.items():
		_set_field_property(fieldname, "insert_after", previous_field, "Data")

	_set_item_pricing_field_order()


def _delete_obsolete_item_pricing_fields():
	for fieldname in OBSOLETE_ITEM_PRICING_FIELDS:
		name = f"Item-{fieldname}"
		if frappe.db.exists("Custom Field", name):
			frappe.delete_doc("Custom Field", name, force=True, ignore_permissions=True)


def _set_item_pricing_field_order():
	property_setter = "Item-main-field_order"
	field_order = _get_item_field_order(property_setter)
	pricing_fields = set(ITEM_PRICING_LAYOUT_FIELDS)
	pricing_fields.update(OBSOLETE_ITEM_PRICING_FIELDS)
	pricing_fields.update({"custom_vat_pricing_section", "custom_column_break_kcr7n"})

	rebuilt = []
	inserted = False
	for fieldname in field_order:
		if fieldname in pricing_fields:
			continue

		rebuilt.append(fieldname)
		if fieldname == "custom_pricing__tax":
			rebuilt.extend(ITEM_PRICING_LAYOUT_FIELDS)
			inserted = True

	if not inserted:
		rebuilt.extend(ITEM_PRICING_LAYOUT_FIELDS)

	value = json.dumps(rebuilt)
	if frappe.db.exists("Property Setter", property_setter):
		frappe.db.set_value("Property Setter", property_setter, "value", value, update_modified=False)
		return

	make_property_setter("Item", "main", "field_order", value, "Data", validate_fields_for_doctype=False)


def ensure_item_pricing_list_view():
	"""Keep pricing fields available for Item list fixtures/user settings."""
	for fieldname, in_list_view in {
		"custom_barcode": "1",
		"last_purchase_rate": "1",
		"standard_rate": "0",
		"custom_purchase_gross_rate": "1",
		"custom_sales_gross_rate": "1",
		"custom_margin": "1",
	}.items():
		_set_field_property(fieldname, "in_list_view", in_list_view, "Check")
	frappe.clear_cache(doctype="Item")


def _get_item_field_order(property_setter):
	value = frappe.db.get_value("Property Setter", property_setter, "value")
	if value:
		try:
			return json.loads(value)
		except (TypeError, ValueError):
			pass

	return [field.fieldname for field in frappe.get_meta("Item").fields]


def update_item_vat_prices(doc, method=None):
	"""Recalculate item VAT figures and persist net rates used by accounting."""
	if not doc.meta.has_field("custom_sales_rate_entry"):
		return

	for direction in VAT_PRICE_FIELDS:
		_apply_direction(doc, direction)

	_sync_last_purchase_rate_from_item_master(doc)
	_update_margin(doc)
	update_packing_vat_prices(doc)


def sync_last_purchase_rate_from_item_master(doc, method=None):
	"""Compatibility entrypoint: refresh from actual purchases, never maintained prices."""
	from retail.domains.item.average_purchase_rate import sync_average_purchase_rate_from_item

	sync_average_purchase_rate_from_item(doc)


def backfill_item_master_last_purchase_rates():
	"""Repair both history fields for existing Items."""
	from retail.domains.item.average_purchase_rate import backfill_average_purchase_rates

	backfill_average_purchase_rates()


def _apply_direction(doc, direction):
	fields = VAT_PRICE_FIELDS[direction]
	template = doc.get(fields["template"])
	rate = get_item_tax_rate(template) if template else 0.0
	entry = doc.get(fields["entry"])

	if entry in (None, ""):
		net = flt(doc.get(fields["base"]))
		vat = net * rate / 100
		gross = net + vat
	else:
		entry = flt(entry)
		if doc.get(fields["inclusive"]) and rate:
			net = entry / (1 + rate / 100)
			gross = entry
			vat = gross - net
		else:
			net = entry
			vat = net * rate / 100
			gross = net + vat
		doc.set(fields["base"], flt(net, 2))

	doc.set(fields["net"], flt(net, 2))
	doc.set(fields["vat"], flt(vat, 2))
	doc.set(fields["gross"], flt(gross, 2))


def _sync_last_purchase_rate_from_item_master(doc):
	"""Restore derived history fields on save, including API/import saves."""
	from retail.domains.item.average_purchase_rate import get_purchase_history_rates

	rates = get_purchase_history_rates(doc.name) if not doc.is_new() else {
		"last_purchase_rate": 0, "custom_average_purchase_rate": 0,
	}
	for field, value in rates.items():
		if doc.meta.has_field(field):
			doc.set(field, value)


def _get_item_master_purchase_rate(doc):
	if doc.get("custom_purchase_rate_entry") in (None, ""):
		return 0

	return flt(doc.get("custom_purchase_net_rate") or doc.get("custom_default_purchase_rate"), 2)


def update_packing_vat_prices(doc):
	"""Recalculate VAT breakdowns held on each Retail Packing Detail row."""
	if not doc.meta.has_field("custom_retail_packing_detail"):
		return

	for row in doc.get("custom_retail_packing_detail") or []:
		_set_missing_packing_purchase_rate_from_item(doc, row)
		_set_missing_packing_selling_rate_from_item(doc, row)
		for direction in PACKING_VAT_FIELDS:
			_apply_packing_direction(doc, row, direction)

		row.set("packing_margin", flt(row.get("selling_net_rate") - row.get("purchase_net_rate"), 2))


def _set_missing_packing_purchase_rate_from_item(doc, row):
	from retail.retail_app.doctype.retail_settings.retail_settings import packing_price_calculation_enabled
	if not packing_price_calculation_enabled("purchase"):
		return
	if flt(row.get("purchase_rate")) > 0:
		return
	from retail.domains.item.item_price_sync import _previous_item
	previous = _previous_item(doc)
	# A saved zero is deliberate, including on subsequent saves. Only new packing
	# rows should receive a default from the maintained unit price.
	if previous and any(
		(row.get("name") and old.get("name") == row.get("name")) or old.get("uom") == row.get("uom")
		for old in previous.get("custom_retail_packing_detail") or []):
		return

	factor = flt(row.get("conversion_factor") or 1) or 1
	item_net = flt(doc.get("custom_purchase_net_rate") or doc.get("custom_default_purchase_rate"))
	item_gross = flt(doc.get("custom_purchase_gross_rate") or item_net)
	if item_net <= 0 and item_gross <= 0:
		return

	mode = "Including VAT" if doc.get("custom_purchase_rate_includes_vat") else "Excluding VAT"
	row.set("purchase_vat_mode", mode)
	row.set("purchase_rate", flt((item_gross if mode == "Including VAT" else item_net) * factor, 2))


def _set_missing_packing_selling_rate_from_item(doc, row):
	"""Default empty or unscaled new rows from the stock-UOM selling rate."""
	from retail.retail_app.doctype.retail_settings.retail_settings import packing_price_calculation_enabled
	if not packing_price_calculation_enabled("selling"):
		return

	from retail.domains.item.item_price_sync import _previous_item
	previous = _previous_item(doc)
	if row.get("__retail_manual_selling_price") or (previous and any(
		(row.get("name") and old.get("name") == row.get("name")) or old.get("uom") == row.get("uom")
		for old in previous.get("custom_retail_packing_detail") or []
	)):
		return

	factor = flt(row.get("conversion_factor") or 1) or 1
	net = flt(doc.get("custom_sales_net_rate") or doc.get("standard_rate"))
	if net <= 0:
		return

	rate = get_item_tax_rate(doc.get("custom_tax"))
	inclusive = doc.get("custom_sales_rate_includes_vat")
	gross = flt(doc.get("custom_sales_gross_rate")) or net * (1 + rate / 100)
	unit_entry = gross if row.get("selling_vat_mode") == "Including VAT" else net
	unscaled_new_row = (
		row.get("__islocal") and factor != 1
		and not row.get("__retail_manual_selling_price")
		and flt(row.get("selling_rate"), 2) == flt(unit_entry, 2)
	)
	if flt(row.get("selling_rate")) and not unscaled_new_row:
		return
	row.set("selling_vat_mode", "Including VAT" if inclusive else "Excluding VAT")
	row.set("selling_rate", flt((gross if inclusive else net) * factor, 2))


def _apply_packing_direction(doc, row, direction):
	fields = PACKING_VAT_FIELDS[direction]
	entry = flt(row.get(fields["entry"]))
	template = doc.get(fields["template"])
	default_rate = get_item_tax_rate(template) if template else 0.0
	# A stored row percentage must not override the selected Item VAT template.
	rate = flt(default_rate if template else row.get(fields["rate"]))
	mode = row.get(fields["mode"]) or "Excluding VAT"

	if mode == "Including VAT" and rate:
		net = entry / (1 + rate / 100)
		gross = entry
		vat = gross - net
	else:
		net = entry
		vat = net * rate / 100
		gross = net + vat

	row.set(fields["mode"], mode)
	row.set(fields["rate"], flt(rate, 3))
	row.set(fields["net"], flt(net, 2))
	row.set(fields["vat"], flt(vat, 2))
	row.set(fields["gross"], flt(gross, 2))
	row.set(fields["status"], _get_packing_vat_status(mode, rate, row.get(fields["confirmed"])))


def _get_packing_vat_status(mode, rate, confirmed):
	if not rate:
		return "Exempt"

	status = f"{'Incl' if mode == 'Including VAT' else 'Excl'} {flt(rate, 3):g}%"
	if confirmed:
		return f"{status} OK"

	return f"{status} Pending"


def _update_margin(doc):
	selling_net = _get_selling_net_rate(doc)
	cost_net = _get_cost_net_rate(doc)
	margin = (selling_net - cost_net if selling_net else 0) if cost_net is not None else None
	margin_percent = (margin / selling_net * 100 if selling_net else 0) if margin is not None else None

	doc.set("custom_margin", flt(margin, 2) if margin is not None else None)
	doc.set("custom_margin_", flt(margin_percent, 3) if margin_percent is not None else None)


def _get_selling_net_rate(doc):
	if flt(doc.get("custom_sales_rate_entry")) > 0:
		return flt(doc.get("custom_sales_net_rate"))

	return flt(doc.get("standard_rate"))


def _get_cost_net_rate(doc):
	from retail.domains.item.margin_cost import get_margin_cost

	return get_margin_cost(doc)["cost"]


def get_item_tax_template_rows(template):
	"""Tax rows for one template. Repeated lines in the same request reuse this read."""
	if not template:
		return []
	cache = getattr(frappe.local, "_retail_item_tax_rows", None)
	if cache is None:
		cache = {}
		frappe.local._retail_item_tax_rows = cache
	if template not in cache:
		cache[template] = frappe.get_all(
			"Item Tax Template Detail",
			filters={"parent": template},
			fields=["tax_type", "tax_rate"],
			limit_page_length=0,
		)
	return cache[template]


@frappe.whitelist()
def get_item_tax_rate(template=None):
	"""Return the combined percentage configured in an Item Tax Template."""
	if not template:
		return 0.0

	return sum(flt(row.tax_rate) for row in get_item_tax_template_rows(template))


def _set_field_property(fieldname, property_name, value, property_type):
	name = f"Item-{fieldname}-{property_name}"
	if frappe.db.exists("Property Setter", name):
		frappe.db.set_value("Property Setter", name, "value", value, update_modified=False)
		return

	make_property_setter(
		"Item", fieldname, property_name, value, property_type, validate_fields_for_doctype=False
	)


def _set_custom_field_value(doctype, fieldname, property_name, value):
	name = f"{doctype}-{fieldname}"
	if frappe.db.exists("Custom Field", name):
		frappe.db.set_value("Custom Field", name, property_name, value, update_modified=False)
