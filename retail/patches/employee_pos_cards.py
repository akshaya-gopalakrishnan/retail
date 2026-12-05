"""Employee card identifiers beside the POS login fields."""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	create_custom_fields({"Employee": [
		{
			"fieldname": "pos_cards_column", "fieldtype": "Column Break",
			"insert_after": "pos_quick_pin_hash",
		},
		{
			"fieldname": "pos_cards_spacing", "fieldtype": "HTML",
			"insert_after": "pos_cards_column",
			"options": '<div style="height: 46px" aria-hidden="true"></div>',
		},
		{
			"fieldname": "pos_nfc", "label": "NFC", "fieldtype": "Data",
			"insert_after": "pos_cards_spacing", "no_copy": 1,
		},
		{
			"fieldname": "pos_msr", "label": "MSR", "fieldtype": "Data",
			"insert_after": "pos_nfc", "no_copy": 1,
		},
		{
			"fieldname": "pos_privileges_section", "label": "POS Operator Privileges",
			"fieldtype": "Section Break", "insert_after": "pos_msr",
		},
	]}, update=True)
	frappe.clear_cache(doctype="Employee")
