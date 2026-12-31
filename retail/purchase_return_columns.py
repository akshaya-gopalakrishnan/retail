"""Read-only purchase return quantities and document list links."""

import copy
import json

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_field, create_custom_fields
from frappe.custom.doctype.property_setter.property_setter import make_property_setter

from retail.grid_view_settings import _get_user_settings, _save_user_settings, get_fixture_path


PARENTS = ("Purchase Order", "Purchase Invoice", "Purchase Receipt")
DISPLAY_FIELD = "custom_returned_stock_qty"
LABEL = "Returned Qty in Stock UOM"


def add_column(columns, parent):
    result = copy.deepcopy(columns)
    fieldname = "returned_qty" if parent == "Purchase Receipt" else DISPLAY_FIELD
    column = next((c for c in result if c.get("fieldname") == fieldname),
                  {"fieldname": fieldname, "columns": 2})
    result = [c for c in result if c.get("fieldname") != fieldname]
    anchor = next((i for i, c in enumerate(result)
                   if c.get("fieldname") == "custom_sell_margin_pct"), len(result) - 1)
    result.insert(anchor + 1, column)
    return result


def onload(doc, method=None):
    """Display submitted returns without storing or changing transaction quantities."""
    totals = {}
    if doc.docstatus == 1 and not doc.get("is_return"):
        if doc.doctype == "Purchase Invoice":
            totals = dict(frappe.db.sql("""
                SELECT item.purchase_invoice_item, -SUM(item.stock_qty)
                FROM `tabPurchase Invoice Item` item
                INNER JOIN `tabPurchase Invoice` parent ON parent.name = item.parent
                WHERE parent.return_against = %s AND parent.is_return = 1
                    AND parent.docstatus = 1
                GROUP BY item.purchase_invoice_item
            """, doc.name))
        elif doc.doctype == "Purchase Order":
            # Only physical returns count here; a separate debit note must not
            # count the same PR return twice. Sum stock units directly because
            # return documents can use different packing UOMs.
            for child, parent, link, stock_filter in (
                ("Purchase Receipt Item", "Purchase Receipt", "purchase_order_item", ""),
                ("Purchase Invoice Item", "Purchase Invoice", "po_detail", "AND parent.update_stock = 1"),
            ):
                for row, qty in frappe.db.sql(f"""
                    SELECT item.`{link}`, -SUM(item.stock_qty)
                    FROM `tab{child}` item
                    INNER JOIN `tab{parent}` parent ON parent.name = item.parent
                    WHERE item.purchase_order = %s AND parent.is_return = 1
                        AND parent.docstatus = 1 {stock_filter}
                    GROUP BY item.`{link}`
                """, doc.name):
                    totals[row] = totals.get(row, 0) + qty
    for row in doc.get("items", []):
        row.set(DISPLAY_FIELD, totals.get(row.name, 0))
    doc.set_onload("retail_return_columns_loaded", True)


@frappe.whitelist()
def get_returned_stock_quantities(doctype, name):
    """Load display quantities in web workers started before the onload hook."""
    if doctype not in ("Purchase Order", "Purchase Invoice"):
        frappe.throw("Unsupported purchase document")
    doc = frappe.get_doc(doctype, name)
    doc.check_permission("read")
    onload(doc)
    return {row.name: row.get(DISPLAY_FIELD) for row in doc.get("items", [])}


def install(metadata_only=False):
    fields = {parent + " Item": [{
        "fieldname": DISPLAY_FIELD, "label": LABEL, "fieldtype": "Float",
        "insert_after": "custom_sell_margin_pct" if parent == "Purchase Invoice" else "returned_qty",
        "read_only": 1, "is_virtual": 1, "no_copy": 1, "in_list_view": 1,
        "print_hide": 1, "columns": 2,
    }] for parent in ("Purchase Order", "Purchase Invoice")}
    if metadata_only:
        # These display fields are virtual and need no physical DB columns.
        # Use Frappe's bulk-field flag to suppress schema synchronization.
        previous = frappe.flags.in_create_custom_fields
        frappe.flags.in_create_custom_fields = True
        try:
            for child, definitions in fields.items():
                for definition in definitions:
                    existing = frappe.db.get_value("Custom Field", {
                        "dt": child, "fieldname": definition["fieldname"],
                    })
                    if existing:
                        field = frappe.get_doc("Custom Field", existing)
                        if not field.is_virtual:
                            frappe.throw("Existing return display field must be virtual")
                        field.update(definition)
                        field.flags.ignore_validate = True
                        field.save(ignore_permissions=True)
                    else:
                        create_custom_field(child, definition, ignore_validate=True)
        finally:
            frappe.flags.in_create_custom_fields = previous
    else:
        create_custom_fields(fields, ignore_validate=True)
    for prop, value, kind in (("in_list_view", 1, "Check"), ("depends_on", "", "Data")):
        make_property_setter("Purchase Receipt Item", "returned_qty", prop, value, kind)
    for parent in ("Purchase Invoice", "Purchase Receipt"):
        make_property_setter(parent, "return_against", "in_list_view", 1, "Check",
                             validate_fields_for_doctype=False)
    for parent in PARENTS:
        frappe.clear_cache(doctype=parent)
        frappe.clear_cache(doctype=parent + " Item")


def migrate_layouts():
    """Add the requested column once, keeping personal widths and other columns."""
    defaults = json.loads(get_fixture_path().read_text())
    for user in frappe.get_all("User", pluck="name"):
        if user == "Guest":
            continue
        for parent in PARENTS:
            settings = _get_user_settings(user, parent)
            cache_key = f"{parent}::{user}"
            cached = frappe.cache.hget("_user_settings", cache_key)
            if cached is not None:
                settings.update(json.loads(cached or "{}"))
            child = parent + " Item"
            for namespace, key in (("GridView", child), ("RetailScrollableGrid", "items")):
                if not isinstance(settings.get(namespace), dict):
                    settings[namespace] = {}
                columns = settings[namespace].get(key) or defaults[parent][child]
                settings[namespace][key] = add_column(columns, parent)
            _save_user_settings(user, parent, settings)
            frappe.db.after_commit.add(lambda key=cache_key: frappe.cache.hdel("_user_settings", key))


def execute():
    install()
    migrate_layouts()
