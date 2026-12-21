"""Keep Purchase Invoice supplier details and stock options in the header."""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from frappe.custom.doctype.property_setter.property_setter import make_property_setter


OPTIONS = (
    "update_stock",
    "is_subcontracted",
    "custom_allow_selling_price",
    "custom_update_item_master_rates",
)
WAREHOUSE_COLUMN = "custom_header_warehouse_column"
PAYMENT_FIELDS = ("mode_of_payment", "cash_bank_account", "paid_amount")


def payment_header_order(fields):
    """Keep payments at the end of Is Paid's column in any PI layout."""
    by_name = {field.fieldname: field for field in fields}
    order = [field.fieldname for field in fields if field.fieldname not in PAYMENT_FIELDS]
    index = order.index("is_paid") + 1
    while index < len(order) and by_name[order[index]].fieldtype not in (
        "Column Break", "Section Break", "Tab Break"
    ):
        index += 1
    order[index:index] = PAYMENT_FIELDS
    return order


def install_payment_header():
    meta = frappe.get_meta("Purchase Invoice")
    order = payment_header_order(meta.fields)
    make_property_setter(
        "Purchase Invoice", None, "field_order", frappe.as_json(order), "Data",
        for_doctype=True, validate_fields_for_doctype=False,
    )
    frappe.clear_cache(doctype="Purchase Invoice")


def install():
    create_custom_fields({"Purchase Invoice": [{
        "fieldname": WAREHOUSE_COLUMN,
        "fieldtype": "Column Break",
        "insert_after": "is_subcontracted",
    }]}, ignore_validate=True)
    meta = frappe.get_meta("Purchase Invoice")
    existing = [field.fieldname for field in meta.fields]
    if "apply_tds" not in existing:
        return
    moved = (*OPTIONS, *PAYMENT_FIELDS, "bill_no", "bill_date", WAREHOUSE_COLUMN,
             "set_warehouse", "rejected_warehouse")
    order = [name for name in existing if name not in moved]
    target = order.index("tax_id") + 1
    order[target:target] = ["bill_no", "bill_date"]
    target = order.index("apply_tds") + 1
    order[target:target] = [
        "is_subcontracted", *PAYMENT_FIELDS, WAREHOUSE_COLUMN, "update_stock",
        "custom_allow_selling_price", "custom_update_item_master_rates",
        "set_warehouse", "rejected_warehouse",
    ]
    make_property_setter(
        "Purchase Invoice", None, "field_order", frappe.as_json(order), "Data",
        for_doctype=True, validate_fields_for_doctype=False,
    )
    frappe.clear_cache(doctype="Purchase Invoice")
