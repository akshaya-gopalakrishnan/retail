"""Versioned, optional bounded Van lists; existing APIs retain their contracts."""
import frappe


@frappe.whitelist(methods=["GET", "POST"])
def get_page(resource, data=None, after=None, page_length=100, **kwargs):
    """No stock/accounting writes. This endpoint is not a catalogue delta feed."""
    from retail.api.van_sales import _payload, _context
    from retail.mobile_list_paging import page

    if not frappe.conf.get("retail_bounded_van_lists_enabled"):
        frappe.throw("Bounded Van lists are not enabled.", frappe.PermissionError)
    if resource not in ("invoices", "returns", "payments", "expenses", "customers"):
        frappe.throw("Unsupported list resource")
    p = _payload(data, **kwargs)
    ctx = _context(p, active=True)
    if resource in ("invoices", "returns"):
        doctype = "Sales Invoice"
        filters = dict(custom_is_van_sale=1, custom_driver=ctx.driver.name,
            company=ctx.company, is_return=int(resource == "returns"),
            docstatus=["<", 2], custom_van_session=ctx.session.name)
        fields = ["name", "name as invoiceid", "customer as customerid", "customer_name",
                  "posting_date", "grand_total", "outstanding_amount", "docstatus", "currency"]
    elif resource == "payments":
        doctype = "Payment Entry"
        filters = dict(custom_is_van_payment=1, custom_van_session=ctx.session.name,
                       company=ctx.company, docstatus=["<", 2])
        fields = ["name", "name as paymentid", "party as customerid", "paid_amount as amount",
                  "mode_of_payment", "posting_date", "docstatus"]
    elif resource == "expenses":
        doctype = "Van Expense"
        filters = dict(van_session=ctx.session.name, docstatus=["<", 2])
        fields = ["name", "name as expenseid", "expense_type", "amount", "mode_of_payment",
                  "proof_url", "remarks", "docstatus", "accounting_reference"]
    else:
        doctype = "Customer"
        filters = dict(disabled=0)
        fields = ["name", "customer_name", "customer_group", "territory", "mobile_no",
                  "email_id", "tax_id", "modified"]
    frappe.has_permission(doctype, "read", throw=True)
    try:
        result = page(frappe.get_list, doctype, filters, fields,
                      after=after, page_length=page_length)
    except ValueError as exc:
        frappe.throw(str(exc))
    return dict(status="Success", version=1, resource=resource, organizationid=ctx.company,
                sessionid=ctx.session.name, currency=ctx.currency, **result)
