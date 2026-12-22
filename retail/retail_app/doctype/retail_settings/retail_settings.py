import frappe
from frappe.model.document import Document
from frappe.utils.caching import request_cache


class RetailSettings(Document):
    def on_update(self):
        clear_packing_price_settings_cache()
        frappe.publish_realtime("retail_barcode_settings_changed", after_commit=True)
        # Boot snapshots are cached per user. Invalidate only after this save commits.
        frappe.db.after_commit.add(lambda: frappe.cache.delete_key("bootinfo"))
        frappe.publish_realtime("retail_packing_price_settings_changed",
                                get_packing_price_settings(), after_commit=True)


@request_cache
def _packing_price_settings_values():
    return frappe.db.get_singles_dict("Retail Settings")


def clear_packing_price_settings_cache():
    cache = getattr(frappe.local, "request_cache", None)
    if cache is not None:
        cache.pop(_packing_price_settings_values.__wrapped__, None)


def packing_price_calculation_enabled(direction):
    """Absent settings retain the existing behavior on upgrades."""
    value = _packing_price_settings_values().get(
        "auto_calculate_packing_" + direction + "_price"
    )
    return value is None or str(value) not in ("0", "False", "")


def get_packing_price_settings():
    return {"auto_calculate_packing_" + side + "_price": packing_price_calculation_enabled(side)
            for side in ("selling", "purchase")}


def extend_packing_price_bootinfo(bootinfo):
    """Refresh flags even when Frappe reuses an older user boot snapshot."""
    bootinfo.retail_packing_price_settings = get_packing_price_settings()


COMPANY_VAT_FIELDS = (
    "custom_default_purchase_vat_template",
    "custom_default_sales_vat_template",
    "custom_default_purchase_rate_includes_vat",
    "custom_default_sales_rate_includes_vat",
    "custom_enable_trading_sales_vat",
)


@frappe.whitelist()
def get_company_vat_settings(company=None):
    frappe.has_permission("Retail Settings", "read", throw=True)
    company = company or frappe.defaults.get_user_default("Company") or frappe.db.get_single_value("Global Defaults", "default_company")
    if not company:
        company = next(iter(frappe.get_list("Company", pluck="name", limit_page_length=1)), None)
    if not company:
        return {"company": None, "values": {}}
    doc = frappe.get_doc("Company", company)
    doc.check_permission("read")
    return {"company": doc.name, "modified": str(doc.modified),
            "can_write": bool(frappe.has_permission("Company", "write", doc=doc)),
            "values": {field: doc.get(field) for field in COMPANY_VAT_FIELDS}}


@frappe.whitelist()
def save_company_vat_settings(company, values, modified):
    frappe.has_permission("Retail Settings", "write", throw=True)
    doc = frappe.get_doc("Company", company)
    doc.check_permission("write")
    if str(doc.modified) != str(modified):
        frappe.throw("Company settings have changed. Reload VAT Settings before saving.", frappe.TimestampMismatchError)
    values = frappe.parse_json(values)
    if not isinstance(values, dict) or set(values) != set(COMPANY_VAT_FIELDS):
        frappe.throw("Invalid Company VAT settings.")
    from frappe.utils import cint
    for field in COMPANY_VAT_FIELDS:
        value = values[field]
        if field.endswith("_template"):
            value = value or None
            if value and value != doc.get(field):
                template = frappe.get_doc("Item Tax Template", value)
                template.check_permission("read")
                if template.company != company or template.disabled:
                    frappe.throw("Select an enabled VAT template belonging to the selected company.")
        else:
            value = cint(value)
            if value not in (0, 1):
                frappe.throw("VAT switches must be enabled or disabled.")
        doc.set(field, value)
    # Clearing a template here is intentional and must survive future setup runs.
    doc.custom_item_vat_defaults_initialized = 1
    doc.save()
    return get_company_vat_settings(company)


def barcode_generation_enabled(packing=False):
    """Missing switches retain automatic generation on upgrades."""
    field = "auto_generate_packing_barcode" if packing else "auto_generate_barcode"
    value = _packing_price_settings_values().get(field)
    return value is None or str(value) not in ("0", "False", "")


@frappe.whitelist()
def get_barcode_settings():
    if not (frappe.has_permission("Item", "create") or frappe.has_permission("Item", "write")):
        raise frappe.PermissionError
    return {"auto_generate_barcode": barcode_generation_enabled(),
            "auto_generate_packing_barcode": barcode_generation_enabled(packing=True)}
