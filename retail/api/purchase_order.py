"""Read-only Purchase Order download APIs for the mobile purchase flow."""
import frappe
from frappe.utils import flt

from retail.api.stock_reconciliation import _integer


@frappe.whitelist(methods=['GET'])
def get_purchase_order(name):
    """Download one order with native row identities and current balances."""
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    frappe.has_permission('Purchase Order', 'read', throw=True)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.purchase_invoice')
    if not isinstance(name, str) or not name.strip():
        frappe.throw('name must be a non-empty string.')
    doc = frappe.get_doc('Purchase Order', name.strip())
    doc.check_permission('read')
    result = {field: doc.get(field) for field in (
        'name', 'company', 'supplier', 'supplier_name', 'transaction_date',
        'schedule_date', 'docstatus', 'status', 'currency', 'net_total',
        'total_taxes_and_charges', 'grand_total', 'per_received', 'per_billed', 'modified')}
    result['items'] = []
    for row in doc.get('items'):
        item = frappe.get_cached_doc('Item', row.item_code)
        barcode = row.get('custom_item_barcode') or row.get('barcode')
        if not barcode:
            barcodes = item.get('barcodes') or []
            barcode = next((b.barcode for b in barcodes if b.uom == row.uom), None)
            if not barcode and row.uom == row.stock_uom:
                barcode = item.get('custom_barcode') or next(
                    (b.barcode for b in barcodes if not b.uom), None)
        values = {field: row.get(field) for field in (
            'idx', 'item_code', 'item_name', 'warehouse', 'schedule_date',
            'uom', 'stock_uom', 'conversion_factor', 'rate', 'amount')}
        values.update(
            po_detail=row.name, barcode=barcode or '',
            ordered_qty=flt(row.qty), received_qty=flt(row.received_qty),
            remaining_to_receive_qty=max(flt(row.qty) - flt(row.received_qty), 0),
            billed_amount=flt(row.billed_amt),
            remaining_to_bill_amount=max(flt(row.amount) - flt(row.billed_amt), 0),
            has_batch_no=int(item.has_batch_no or 0),
            has_serial_no=int(item.has_serial_no or 0))
        result['items'].append(values)
    return result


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
