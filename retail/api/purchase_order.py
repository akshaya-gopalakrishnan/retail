"""Read-only Purchase Order download APIs for the mobile purchase flow."""
import frappe

from retail.api.stock_reconciliation import _integer


@frappe.whitelist(methods=['GET'])
def get_purchase_orders(status='All', company=None, supplier=None, search='',
                        start=0, page_length=100):
    """List submitted and cancelled POs with native ERP business statuses."""
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    frappe.has_permission('Purchase Order', 'read', throw=True)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.purchase_invoice')
    statuses = [s for s in (frappe.get_meta('Purchase Order').get_field('status').options or '').splitlines()
                if s and s != 'Draft']
    if status not in ['All', *statuses]:
        frappe.throw('Invalid Purchase Order status. Allowed: All, ' + ', '.join(statuses))
    if not isinstance(search, str):
        frappe.throw('search must be a string.')
    for field, value in [('company', company), ('supplier', supplier)]:
        if value is not None and not isinstance(value, str):
            frappe.throw(field + ' must be a string.')
    start = _integer(start, 'start', 0)
    length = _integer(page_length, 'page_length', 1, 100)
    filters = {'docstatus': ['in', [1, 2]]}
    if status != 'All':
        filters['status'] = status
    if company:
        filters['company'] = company
    if supplier:
        filters['supplier'] = supplier
    or_filters = {field: ['like', '%' + search.strip() + '%']
                  for field in ('name', 'supplier', 'supplier_name')} if search.strip() else None
    rows = frappe.get_list('Purchase Order', filters=filters, or_filters=or_filters,
        fields=['name', 'company', 'supplier', 'supplier_name', 'transaction_date', 'schedule_date',
                'currency', 'grand_total', 'total_qty', 'per_received', 'per_billed',
                'docstatus', 'status', 'owner', 'creation', 'modified'],
        start=start, page_length=length, order_by='modified desc, name desc')
    counts = frappe.get_list('Purchase Order', filters=filters, or_filters=or_filters,
        fields=['count(*) as total_count'], order_by='', page_length=1)
    total = int(counts[0]['total_count']) if counts else 0
    for row in rows:
        row['document_status'] = 'Submitted' if row['docstatus'] == 1 else 'Cancelled'
    more = start + len(rows) < total
    return dict(purchase_orders=rows, total_count=total, has_more=more,
                next_start=start + len(rows) if more else None, available_statuses=statuses)
