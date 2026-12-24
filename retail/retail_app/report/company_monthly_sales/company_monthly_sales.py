"""Optional Retail screen over permission-filtered native invoice totals."""
import frappe
from frappe import _


def execute(filters=None):
    # Unregistered until normal app migration; additionally default off at runtime.
    if not frappe.conf.get("retail_company_monthly_sales_reader_enabled"):
        frappe.throw(_("Company monthly-sales reporting is not enabled."))
    filters = frappe._dict(filters or {})
    if not filters.get("company") or not filters.get("month"):
        frappe.throw(_("Please select a Company and a date within the month."))
    from retail.company_sales_reporting import monthly_sales
    result = monthly_sales(filters.company, month=filters.month)
    return [
        dict(fieldname="company", label=_("Company"), fieldtype="Link", options="Company", width=200),
        dict(fieldname="from_date", label=_("From Date"), fieldtype="Date", width=120),
        dict(fieldname="to_date", label=_("To Date"), fieldtype="Date", width=120),
        dict(fieldname="total_monthly_sales", label=_("Submitted Sales (Base Currency)"), fieldtype="Currency", width=220),
    ], [result], _("Includes signed returns. Shows invoices permitted for the current user. Source snapshot only; financial freshness is not certified.")
