"""Opt-in reporting alternative to the native Company monthly-sales statistic.

No hooks, scheduled jobs or public API are registered. Callers must explicitly
adopt this reader after acceptance. Native Company values are never repaired.
"""
import frappe
from frappe.utils import get_first_day, get_last_day, today


def monthly_sales(company, *, month=None):
    """Return a permission-filtered source SUM in the caller's DB snapshot.

    Match the native statistic's source, signed base currency amount, submitted
    status and inclusive month boundaries. This read does not establish CDC or
    valuation readiness and does not claim global visibility for restricted users.
    """
    frappe.has_permission("Sales Invoice", "read", throw=True)
    if not frappe.get_list("Company", filters={"name": company}, pluck="name", limit_page_length=1):
        frappe.throw("Not permitted to read this Company", frappe.PermissionError)
    start = get_first_day(month or today())
    end = get_last_day(month or today())
    rows = frappe.get_list(
        "Sales Invoice",
        filters={"company": company, "docstatus": 1, "posting_date": ["between", [start, end]]},
        fields=["sum(base_grand_total) as total"],
        order_by="",
        limit_page_length=1,
    )
    return {
        "company": company,
        "from_date": start,
        "to_date": end,
        "total_monthly_sales": (rows[0].get("total") if rows else None) or 0,
        "permission_filtered": True,
        "source": "Sales Invoice",
        "snapshot_only": True,
        "native_company_updated": False,
    }
