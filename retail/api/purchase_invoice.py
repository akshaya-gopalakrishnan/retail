"""Permission-checked Purchase Invoice and return draft APIs. Never submits documents."""
import hashlib
import json
import math

import frappe
from frappe.utils import cint

HEADER_FIELDS = (
    'company', 'posting_date', 'posting_time', 'set_posting_time', 'due_date', 'bill_no',
    'bill_date', 'currency', 'conversion_rate', 'buying_price_list', 'price_list_currency',
    'plc_conversion_rate', 'update_stock', 'set_warehouse', 'cost_center', 'project',
    'remarks', 'supplier_address', 'contact_person', 'shipping_address', 'billing_address',
    'payment_terms_template', 'credit_to', 'tax_category', 'taxes_and_charges', 'transaction_type',
    'apply_discount_on', 'additional_discount_percentage', 'discount_amount',
    'custom_allow_selling_price', 'custom_update_item_master_rates',
)
ITEM_FIELDS = (
    'item_code', 'uom', 'warehouse', 'qty', 'custom_foc_qty', 'rate',
    'custom_rate_including_vat', 'custom_item_barcode', 'barcode', 'serial_no', 'batch_no',
    'serial_and_batch_bundle', 'use_serial_batch_fields', 'item_tax_template',
    'expense_account', 'cost_center', 'project', 'description',
    'purchase_order', 'po_detail', 'purchase_receipt', 'pr_detail',
    'custom_upd_sell_price', 'custom_new_sell_rate', 'custom_new_sell_incl',
    'custom_sell_margin_pct', 'custom_packing_selling_prices',
)
# Display values may be echoed by clients, but ERP calculates them again.
DERIVED_ITEM_FIELDS = (
    'item_name', 'conversion_factor', 'stock_uom', 'stock_qty', 'amount',
    'custom_total_stock_qty', 'custom_vat_amount', 'custom_amount_including_vat',
    'vat_rate', 'vat_amount', 'custom_cur_sell_rate',
)


def install():
    from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
    create_custom_fields({'Purchase Invoice': [
        dict(fieldname='custom_purchase_api_key', label='Purchase API Request Key',
             fieldtype='Data', hidden=1, read_only=1, unique=1, no_copy=1),
        dict(fieldname='custom_purchase_api_hash', label='Purchase API Payload Hash',
             fieldtype='Data', hidden=1, read_only=1, no_copy=1),
    ], 'Supplier': [
        dict(fieldname='custom_purchase_api_external_id', label='Purchase App Supplier Key',
             fieldtype='Data', hidden=1, read_only=1, unique=1, no_copy=1),
    ]}, ignore_validate=True)


def _require():
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    frappe.has_permission('Purchase Invoice', 'create', throw=True)


def _payload(data=None, **kwargs):
    if isinstance(data, str):
        data = frappe.parse_json(data)
    if data is not None and not isinstance(data, dict):
        frappe.throw('data must be a JSON object.')
    return {**(data or {}), **{k: v for k, v in kwargs.items() if k not in ('cmd', 'csrf_token')}}


def _existing(doctype, name):
    if not isinstance(name, str) or not name.strip():
        frappe.throw(f'An existing {doctype} ID is required.')
    doc = frappe.get_doc(doctype, name)
    doc.check_permission('read')
    if doc.get('disabled') or (doctype == 'Item' and not doc.get('is_purchase_item')):
        frappe.throw(f'{doctype} {name} is not available for purchasing.')
    return doc


def _number(value, field, *, positive=False):
    try:
        result = float(value)
    except (TypeError, ValueError, OverflowError):
        frappe.throw(f'{field} must be a valid number.')
    if not math.isfinite(result) or result < 0 or (positive and result == 0):
        frappe.throw(f'{field} must be {"positive" if positive else "non-negative"}.')
    return result


def _create_flag(values):
    flag = values.get('create_if_missing', False)
    if flag not in (True, False, 0, 1) or isinstance(flag, str):
        frappe.throw('create_if_missing must be a boolean.')
    return bool(flag)


def _supplier(value):
    if isinstance(value, str):
        return _existing('Supplier', value)
    if not isinstance(value, dict):
        frappe.throw('supplier must be an existing ID or a supplier object.')
    allowed = {'supplier_id', 'external_id', 'create_if_missing', 'supplier_name',
               'supplier_type', 'supplier_group', 'tax_id'}
    if set(value) - allowed:
        frappe.throw('Unsupported supplier keys: ' + ', '.join(sorted(set(value) - allowed)))
    create = _create_flag(value)
    name = value.get('supplier_id')
    external = value.get('external_id')
    # Existing ERP selections may include an empty optional app reference.
    if name and isinstance(external, str) and not external.strip():
        external = None
    if external is not None and (not isinstance(external, str) or not external.strip() or len(external) > 140):
        frappe.throw('external_id must be a nonempty string, maximum 140 characters.')
    key = hashlib.sha256((frappe.session.user + '\0' + external).encode()).hexdigest() if external else None
    mapped = frappe.db.get_value('Supplier', {'custom_purchase_api_external_id': key}, 'name') if key else None
    if name and mapped and name != mapped:
        frappe.throw('supplier_id conflicts with external_id.')
    if name or mapped:
        return _existing('Supplier', name or mapped)
    if not create:
        frappe.throw('Supplier was not found. Select an existing supplier or enable create_if_missing.')
    if not isinstance(value.get('supplier_name'), str) or not value['supplier_name'].strip():
        frappe.throw('supplier_name is required for a new Supplier.')
    doc = frappe.new_doc('Supplier')
    doc.check_permission('create')
    for field in ('supplier_name', 'supplier_type', 'supplier_group', 'tax_id'):
        if field in value:
            doc.set(field, value[field])
    doc.supplier_type = doc.supplier_type or 'Company'
    doc.custom_purchase_api_external_id = key
    doc.insert()
    return doc


ITEM_MASTER_FIELDS = ('item_name', 'item_group', 'stock_uom', 'purchase_uom',
    'is_stock_item', 'is_purchase_item', 'is_sales_item', 'has_batch_no', 'has_serial_no',
    'has_expiry_date', 'shelf_life_in_days', 'create_new_batch', 'batch_number_series',
    'custom_tax', 'custom_purchase_tax_template', 'description')


def _item(values):
    code = values.get('item_code')
    if not isinstance(code, str) or not code.strip():
        frappe.throw('item_code is required.')
    create = _create_flag(values)
    if frappe.db.exists('Item', code):
        return _existing('Item', code)
    if not create:
        frappe.throw(f'Item {code} does not exist. Enable create_if_missing to create it.')
    master = values.get('item_master')
    if not isinstance(master, dict):
        frappe.throw('item_master is required for a new Item.')
    if set(master) - set(ITEM_MASTER_FIELDS):
        frappe.throw('Unsupported item_master keys: ' + ', '.join(sorted(set(master) - set(ITEM_MASTER_FIELDS))))
    for field in ('item_name', 'item_group', 'stock_uom'):
        if not isinstance(master.get(field), str) or not master[field].strip():
            frappe.throw(f'item_master.{field} is required.')
    doc = frappe.new_doc('Item')
    doc.check_permission('create')
    doc.item_code = code
    doc.update(master)
    if not doc.is_purchase_item:
        frappe.throw('New Items must be available for purchasing.')
    barcode = values.get('custom_item_barcode') or values.get('barcode')
    if barcode:
        # Retail rebuilds native barcodes from the Item's main/packing barcode fields.
        doc.custom_barcode = barcode
    doc.insert()
    return doc


def _batch(values, item):
    options = values.get('batch')
    if options is not None and not isinstance(options, dict):
        frappe.throw('batch must be a JSON object.')
    options = options or {}
    unknown = set(options) - {'batch_id', 'create_if_missing', 'manufacturing_date', 'expiry_date'}
    if unknown:
        frappe.throw('Unsupported batch keys: ' + ', '.join(sorted(unknown)))
    create = _create_flag(options)
    selected = values.get('batch_no')
    requested = options.get('batch_id')
    for value in (selected, requested):
        if value is not None and not isinstance(value, str):
            frappe.throw('batch_no and batch.batch_id must be strings.')
    selected, requested = (selected or '').strip(), (requested or '').strip()
    if selected and requested and selected != requested:
        frappe.throw('batch_no conflicts with batch.batch_id.')
    name = selected or requested
    if not name:
        if create or options:
            frappe.throw('batch.batch_id is required when providing batch details.')
        return None
    if not item.has_batch_no:
        frappe.throw('Selected Item does not have batch tracking enabled.')
    if values.get('serial_and_batch_bundle'):
        frappe.throw('Send batch_no/batch or serial_and_batch_bundle, not both.')
    exists = frappe.db.exists('Batch', name)
    if exists:
        doc = frappe.get_doc('Batch', name, for_update=create)
        if doc.disabled or doc.item != item.name:
            frappe.throw('Batch must be enabled and belong to the selected Item.')
        if not create:
            return doc.name
    else:
        if not create:
            frappe.throw(f'Batch {name} does not exist. Enable batch.create_if_missing to create it.')
        doc = frappe.new_doc('Batch')
        doc.batch_id = name
        doc.item = item.name
        doc.stock_uom = item.stock_uom
    from datetime import date
    for field in ('manufacturing_date', 'expiry_date'):
        if field in options:
            value = options[field]
            if value not in (None, ''):
                try:
                    value = date.fromisoformat(value).isoformat()
                except (TypeError, ValueError):
                    frappe.throw(f'batch.{field} must use YYYY-MM-DD.')
            doc.set(field, value or None)
    if doc.manufacturing_date and doc.expiry_date and str(doc.expiry_date) < str(doc.manufacturing_date):
        frappe.throw('Expiry Date cannot be earlier than Manufacturing Date.')
    if exists:
        doc.save(ignore_permissions=True)
    else:
        doc.insert(ignore_permissions=True)
    return doc.name


def _response(doc, duplicate=False):
    doc.apply_fieldlevel_read_permissions()
    invoice = doc.as_dict()
    for row in invoice.get('items') or []:
        row['barcode'] = row.get('custom_item_barcode') or row.get('barcode') or ''
    return dict(status='Success', action='Saved', name=doc.name, docstatus=doc.docstatus,
                duplicate=duplicate, invoice=invoice)


@frappe.whitelist(methods=['POST'])
def save_purchase_invoice(data=None, **kwargs):
    # Atomic draft creation
    _require()
    frappe.db.savepoint('purchase_api_save')
    try:
        return _save_purchase_invoice(data, **kwargs)
    except Exception:
        frappe.db.rollback(save_point='purchase_api_save')
        raise


def _save_purchase_invoice(data=None, **kwargs):
    _require()
    p = _payload(data, **kwargs)
    unknown = set(p) - set(HEADER_FIELDS) - {'requestid', 'supplier', 'items'}
    if unknown:
        frappe.throw('Unsupported keys: ' + ', '.join(sorted(unknown)))
    requestid = p.get('requestid')
    if not isinstance(requestid, str) or not requestid.strip() or len(requestid) > 140:
        frappe.throw('requestid is required (maximum 140 characters). Reuse it on retries.')
    key = hashlib.sha256((frappe.session.user + '\0' + requestid).encode()).hexdigest()
    digest = hashlib.sha256(json.dumps(p, sort_keys=True, separators=(',', ':'), default=str).encode()).hexdigest()
    # Hold until transaction completion, including the HTTP request's commit.
    lock = frappe.cache.lock('purchase-invoice-api:' + key, timeout=300, blocking_timeout=10)
    if not lock.acquire():
        frappe.throw("This request is being saved. Retry with the same requestid.")
    frappe.db.after_commit.add(lock.release)
    frappe.db.after_rollback.add(lock.release)
    name = frappe.db.get_value('Purchase Invoice', {'custom_purchase_api_key': key}, 'name')
    if name:
        doc = frappe.get_doc('Purchase Invoice', name)
        doc.check_permission('read')
        if doc.custom_purchase_api_hash != digest:
            frappe.throw('requestid was already used with different data. Use a new requestid.')
        return _response(doc, duplicate=True)
    supplier = _supplier(p.get('supplier'))
    rows = p.get('items')
    if not isinstance(rows, list) or not rows or len(rows) > 1000:
        frappe.throw('items must be a non-empty array of at most 1000 rows.')
    doc = frappe.new_doc('Purchase Invoice')
    doc.update({k: p[k] for k in HEADER_FIELDS if k in p})
    doc.supplier = supplier.name
    if not doc.company:
        frappe.throw('company is required.')
    for values in rows:
        if not isinstance(values, dict):
            frappe.throw('Each item must be a JSON object.')
        unknown = set(values) - set(ITEM_FIELDS) - set(DERIVED_ITEM_FIELDS) - {'create_if_missing', 'item_master', 'batch'}
        if unknown:
            frappe.throw('Unsupported item keys: ' + ', '.join(sorted(unknown)))
        item = _item(values)
        _number(values.get('qty'), 'qty', positive=True)
        for field in ('custom_foc_qty', 'rate', 'custom_rate_including_vat',
                      'custom_new_sell_rate', 'custom_new_sell_incl'):
            if values.get(field) is not None:
                _number(values[field], field)
        if values.get('rate') is None and values.get('custom_rate_including_vat') is None:
            frappe.throw('Each item requires rate or custom_rate_including_vat.')
        row_values = {k: values[k] for k in ITEM_FIELDS if k in values}
        row_values['item_code'] = item.name
        batch_no = _batch(values, item)
        if batch_no:
            row_values['batch_no'] = batch_no
            row_values['use_serial_batch_fields'] = 1
        doc.append('items', row_values)
    doc.set_missing_values()
    # Item defaults can fetch a buying rate; explicit rates always win.
    from retail.domains.transactions.vat import get_transaction_item_vat_rate
    for row, values in zip(doc.items, rows):
        if values.get('rate') is not None:
            row.rate = _number(values['rate'], 'rate')
        else:
            vat = get_transaction_item_vat_rate(row.item_code, child_doctype=row.doctype,
                parent_doctype=doc.doctype, transaction_type=doc.get('transaction_type'),
                item_tax_template=row.get('item_tax_template'), company=doc.company)
            row.rate = _number(values['custom_rate_including_vat'], 'custom_rate_including_vat') / (1 + vat / 100)
        if row.rate == 0:
            # Native totals and VAT helpers otherwise restore a fetched list/inclusive rate.
            row.price_list_rate = 0
            row.discount_percentage = 0
            row.discount_amount = 0
            row.amount = 0
            row.custom_rate_including_vat = 0
            row.custom_amount_including_vat = 0
    doc.custom_purchase_api_key = key
    doc.custom_purchase_api_hash = digest
    doc.insert()
    return _response(doc)


@frappe.whitelist(methods=['GET'])
def get_suppliers(search='', start=0, page_length=20):
    _require()
    filters = {'disabled': 0}
    return frappe.get_list('Supplier', filters=filters,
        or_filters={'name': ['like', f'%{search}%'], 'supplier_name': ['like', f'%{search}%'],
                    'tax_id': ['like', f'%{search}%']},
        fields=['name', 'supplier_name', 'supplier_type', 'tax_id'],
        start=max(cint(start), 0), page_length=min(max(cint(page_length), 1), 100), order_by='supplier_name')


@frappe.whitelist(methods=['GET'])
def get_items(search='', start=0, page_length=20):
    _require()
    return frappe.get_list('Item', filters={'disabled': 0, 'is_purchase_item': 1},
        or_filters={'name': ['like', f'%{search}%'], 'item_name': ['like', f'%{search}%']},
        fields=['name', 'item_name', 'stock_uom', 'purchase_uom', 'has_batch_no', 'has_serial_no'],
        start=max(cint(start), 0), page_length=min(max(cint(page_length), 1), 100), order_by='item_name')


@frappe.whitelist(methods=['POST'])
def get_item_details(data=None, **kwargs):
    """Return the existing Desk purchase line bundle, including UOM, VAT and selling data."""
    _require()
    p = _payload(data, **kwargs)
    _existing('Supplier', p.get('supplier'))
    item = _existing('Item', p.get('item_code'))
    from retail.domains.purchase.line_fill import fill_line
    doc = {k: p[k] for k in HEADER_FIELDS if k in p}
    doc.update(doctype='Purchase Invoice', supplier=p['supplier'], docstatus=0)
    result = fill_line(doc=doc, item_code=item.name, uom=p.get('uom'),
                       barcode=p.get('barcode'), qty=p.get('qty', 1))
    from frappe.client import get as get_document
    result['item'] = get_document('Item', item.name)
    result['uoms'] = [dict(uom=row.uom, conversion_factor=row.conversion_factor) for row in item.uoms]
    result['barcodes'] = [dict(barcode=row.barcode, uom=row.uom) for row in item.barcodes]
    return result


INVOICE_LIST_ITEM_FIELDS = (
    'name', 'purchase_invoice_item', 'item_code', 'item_name', 'description',
    'qty', 'uom', 'conversion_factor', 'stock_qty', 'rate', 'amount',
    'warehouse', 'is_free_item', 'batch_no', 'serial_no',
)


def _purchase_invoice_items(invoices):
    """Fetch all page item rows together, scoped to already authorized invoices."""
    grouped = {invoice['name']: [] for invoice in invoices}
    if not grouped:
        return grouped
    from frappe.model import get_permitted_fields
    meta = frappe.get_meta('Purchase Invoice')
    if cint(meta.get_field('items').permlevel) not in meta.get_permlevel_access(permission_type='read'):
        return grouped
    permitted = set(get_permitted_fields('Purchase Invoice Item',
        parenttype='Purchase Invoice', permission_type='read'))
    fields = ['parent', *[field for field in (*INVOICE_LIST_ITEM_FIELDS,
        'custom_item_barcode', 'barcode') if field in permitted]]
    # get_all is deliberately limited to the permission-checked parent page.
    rows = frappe.get_all('Purchase Invoice Item',
        filters={'parent': ['in', list(grouped)], 'parenttype': 'Purchase Invoice', 'parentfield': 'items'},
        fields=fields, order_by='parent asc, idx asc')
    for row in rows:
        item = {field: row.get(field) for field in INVOICE_LIST_ITEM_FIELDS}
        item['is_free_item'] = bool(row.get('is_free_item')) if 'is_free_item' in permitted else None
        item['barcode'] = row.get('custom_item_barcode') or row.get('barcode') or ''
        grouped[row['parent']].append(item)
    return grouped


@frappe.whitelist(methods=['GET'])
def get_my_purchase_invoices(status='All', search='', start=0, page_length=20):
    """List all invoices readable by the authenticated user, across creators."""
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    frappe.has_permission('Purchase Invoice', 'read', throw=True)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.purchase_invoice')

    states = {'Draft': 0, 'Submitted': 1, 'Cancelled': 2}
    if status not in ('All', *states):
        frappe.throw('status must be All, Draft, Submitted or Cancelled.')
    if not isinstance(search, str):
        frappe.throw('search must be a string.')
    start = max(cint(start), 0)
    page_length = min(max(cint(page_length), 1), 100)
    filters = {}
    if status != 'All':
        filters['docstatus'] = states[status]
    search = search.strip()
    or_filters = {field: ['like', f'%{search}%'] for field in
                  ('name', 'supplier', 'supplier_name')} if search else None
    # Both queries use get_list so native record/user permissions also apply to counts.
    invoices = frappe.get_list('Purchase Invoice', filters=filters, or_filters=or_filters,
        fields=['name', 'supplier', 'supplier_name', 'bill_no', 'bill_date', 'posting_date', 'grand_total',
                'currency', 'docstatus', 'status', 'is_return', 'return_against', 'owner', 'modified'],
        start=start, page_length=page_length, order_by='creation desc, name desc')
    counts = frappe.get_list('Purchase Invoice', filters=filters, or_filters=or_filters,
        fields=['count(*) as total_count'], order_by='', page_length=1)
    total_count = cint(counts[0]['total_count']) if counts else 0
    labels = {value: key for key, value in states.items()}
    items = _purchase_invoice_items(invoices)
    for invoice in invoices:
        invoice['bill_no'] = invoice.get('bill_no') or None
        invoice['bill_date'] = invoice.get('bill_date') or None
        invoice['items'] = items[invoice['name']]
        invoice.update(_draft_actions(invoice))
        invoice['document_status'] = labels[cint(invoice['docstatus'])]
        invoice['payment_status'] = invoice.pop('status')
    return {'invoices': invoices, 'total_count': total_count,
            'has_more': start + len(invoices) < total_count}


@frappe.whitelist(methods=['POST'])
def delete_my_purchase_invoice(name):
    """Delete a readable draft, regardless of creator, using native checks."""
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.purchase_invoice')
    if not isinstance(name, str) or not name.strip():
        frappe.throw('A Purchase Invoice name is required.')
    # Keep ownership/state checks and deletion in the same locked transaction.
    doc = frappe.get_doc('Purchase Invoice', name, for_update=True)
    doc.check_permission('read')
    doc.check_permission('delete')
    if doc.docstatus != 0:
        frappe.throw('Only draft Purchase Invoices can be deleted.')
    frappe.delete_doc('Purchase Invoice', doc.name, ignore_missing=False)
    return {'status': 'Success', 'name': doc.name, 'action': 'Deleted'}


def _return_source(name, *, lock=False):
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.purchase_invoice')
    if not isinstance(name, str) or not name.strip():
        frappe.throw('purchase_invoice is required.')
    doc = frappe.get_doc('Purchase Invoice', name, for_update=lock)
    doc.check_permission('read')
    if doc.docstatus != 1 or doc.is_return:
        frappe.throw('Select a submitted Purchase Invoice that is not itself a return.')
    return doc


def _return_quantities(source, exclude=None):
    # Internal validation includes all active returns, even if another user made one.
    # Drafts reserve quantities to prevent several app drafts returning the same stock.
    filters = {'return_against': source.name, 'is_return': 1, 'docstatus': ['in', [0, 1]]}
    if exclude:
        filters['name'] = ['!=', exclude]
    rows = frappe.get_all('Purchase Invoice',
        filters=filters,
        fields=['name', 'docstatus', 'items.purchase_invoice_item', 'items.qty'])
    totals = {}
    for row in rows:
        key = row.get('purchase_invoice_item')
        if not key:
            # Historical unlinked returns cannot safely be attributed to duplicate item lines.
            frappe.throw('An existing return has unlinked item rows. Review it in ERP before creating another return.')
        values = totals.setdefault(key, {'returned_qty': 0, 'draft_return_qty': 0})
        field = 'returned_qty' if row.docstatus == 1 else 'draft_return_qty'
        values[field] += abs(float(row.qty or 0))
    return totals


def _return_tracking(row):
    serials = set((row.get('serial_no') or '').split())
    batches = {row.batch_no} if row.get('batch_no') else set()
    if row.get('serial_and_batch_bundle'):
        bundle = frappe.get_doc('Serial and Batch Bundle', row.serial_and_batch_bundle)
        for entry in bundle.entries:
            if entry.serial_no:
                serials.add(entry.serial_no)
            if entry.batch_no:
                batches.add(entry.batch_no)
    return sorted(serials), sorted(batches)


def _used_return_serials(source, exclude=None):
    filters = {'return_against': source.name, 'is_return': 1, 'docstatus': ['in', [0, 1]]}
    if exclude:
        filters['name'] = ['!=', exclude]
    rows = frappe.get_all('Purchase Invoice',
        filters=filters,
        fields=['items.purchase_invoice_item', 'items.serial_no', 'items.serial_and_batch_bundle'])
    used = {}
    for row in rows:
        serials, _ = _return_tracking(row)
        used.setdefault(row.purchase_invoice_item, set()).update(serials)
    return used


def _purchase_return_barcode(row):
    barcode = row.get('custom_item_barcode') or row.get('barcode')
    if not barcode:
        barcode = frappe.db.get_value('Item Barcode', {'parent': row.item_code, 'uom': row.uom}, 'barcode')
    if not barcode and row.uom == row.stock_uom:
        barcode = frappe.db.get_value('Item', row.item_code, 'custom_barcode')
    return barcode or ''


@frappe.whitelist(methods=['GET'])
def get_purchase_return_data(purchase_invoice):
    source = _return_source(purchase_invoice)
    quantities = _return_quantities(source)
    used_serials = _used_return_serials(source)
    items = []
    for row in source.items:
        values = quantities.get(row.name, {'returned_qty': 0, 'draft_return_qty': 0})
        serials, batches = _return_tracking(row)
        serials = sorted(set(serials) - used_serials.get(row.name, set()))
        barcode = _purchase_return_barcode(row)
        items.append(dict(purchase_invoice_item=row.name, item_code=row.item_code,
            item_name=row.item_name, barcode=barcode or '', uom=row.uom,
            conversion_factor=row.conversion_factor, warehouse=row.warehouse,
            qty=row.qty, **values,
            returnable_qty=max(float(row.qty) - values['returned_qty'] - values['draft_return_qty'], 0),
            rate=row.rate, is_free_item=bool(row.get('is_free_item')),
            serial_nos=serials, batch_nos=batches))
    previous = frappe.get_list('Purchase Invoice',
        filters={'return_against': source.name, 'is_return': 1},
        fields=['name', 'docstatus', 'posting_date', 'grand_total'], page_length=0,
        order_by='creation desc, name desc')
    return dict(purchase_invoice=source.name, supplier=source.supplier,
        supplier_name=source.supplier_name, company=source.company, currency=source.currency,
        update_stock=source.update_stock, items=items, previous_returns=previous)


@frappe.whitelist(methods=['POST'])
def save_purchase_return(data=None, **kwargs):
    _require()
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.purchase_invoice')
    p = _payload(data, **kwargs)
    if set(p) - {'requestid', 'purchase_invoice', 'posting_date', 'posting_time', 'set_posting_time', 'due_date', 'remarks', 'items'}:
        frappe.throw('Unsupported purchase return fields.')
    requestid = p.get('requestid')
    if not isinstance(requestid, str) or not requestid.strip() or len(requestid) > 140:
        frappe.throw('requestid is required (maximum 140 characters). Reuse it on retries.')
    key = hashlib.sha256((frappe.session.user + '\0return\0' + requestid).encode()).hexdigest()
    digest = hashlib.sha256(json.dumps(p, sort_keys=True, separators=(',', ':'), default=str).encode()).hexdigest()
    lock = frappe.cache.lock('purchase-invoice-api:' + key, timeout=300, blocking_timeout=10)
    if not lock.acquire():
        frappe.throw('This return is being saved. Retry with the same requestid.')
    frappe.db.after_commit.add(lock.release)
    frappe.db.after_rollback.add(lock.release)
    frappe.db.savepoint('purchase_return_api_save')
    try:
        existing = frappe.db.get_value('Purchase Invoice', {'custom_purchase_api_key': key}, 'name')
        if existing:
            doc = frappe.get_doc('Purchase Invoice', existing)
            doc.check_permission('read')
            if doc.owner != frappe.session.user or not doc.is_return or doc.custom_purchase_api_hash != digest:
                frappe.throw('requestid was already used with different data. Use a new requestid.')
            return _response(doc, duplicate=True)
        source = _return_source(p.get('purchase_invoice'), lock=True)
        return _save_purchase_return(source, p, key, digest)
    except Exception:
        frappe.db.rollback(save_point='purchase_return_api_save')
        raise


def _resolve_purchase_return_row(values, originals):
    row_id = values.get('purchase_invoice_item')
    name = values.get('name')
    if row_id and name and row_id != name:
        frappe.throw('name and purchase_invoice_item must identify the same original invoice row.')
    row_id = row_id or name
    if row_id:
        if not isinstance(row_id, str) or row_id not in originals:
            frappe.throw('Return item row must belong to the original invoice.')
        row = originals[row_id]
        if values.get('item_code') is not None and values['item_code'] != row.item_code:
            frappe.throw('item_code must match the original invoice line.')
    else:
        item_code, barcode = values.get('item_code'), values.get('barcode')
        if not isinstance(item_code, str) or not item_code.strip() or not isinstance(barcode, str) or not barcode.strip():
            frappe.throw('Provide name, purchase_invoice_item, or both item_code and barcode.')
        matches = [row for row in originals.values()
                   if row.item_code == item_code and _purchase_return_barcode(row) == barcode]
        if len(matches) != 1:
            frappe.throw('item_code and barcode must match exactly one original invoice line. Provide purchase_invoice_item.')
        row = matches[0]
    if values.get('barcode') not in (None, ''):
        if not isinstance(values['barcode'], str) or values['barcode'] != _purchase_return_barcode(row):
            frappe.throw('barcode must match the original invoice line. Refresh return data.')
    return row.name


def _save_purchase_return(source, p, key, digest):
    from erpnext.controllers.sales_and_purchase_return import make_return_doc
    quantities = _return_quantities(source)
    used_serials = _used_return_serials(source)
    requested = p.get('items')
    if not isinstance(requested, list) or not requested or len(requested) > 1000:
        frappe.throw('items must be a non-empty array of at most 1000 rows.')
    originals = {row.name: row for row in source.items}
    chosen = {}
    for values in requested:
        if not isinstance(values, dict) or set(values) - {'name', 'purchase_invoice_item', 'item_code', 'item_name', 'uom', 'warehouse', 'rate', 'qty', 'barcode', 'serial_no', 'batch_no'}:
            frappe.throw('Each return item requires qty and either name, purchase_invoice_item, or item_code with barcode; serial_no and batch_no are optional.')
        row_id = _resolve_purchase_return_row(values, originals)
        if 'uom' in values and values['uom'] != originals[row_id].uom:
            frappe.throw('uom must match the selected original invoice row.')
        if row_id in chosen:
            frappe.throw('Return item rows must be unique and belong to the original invoice.')
        qty = _number(values.get('qty'), 'qty', positive=True)
        used = quantities.get(row_id, {})
        remaining = float(originals[row_id].qty) - used.get('returned_qty', 0) - used.get('draft_return_qty', 0)
        if qty > remaining + 1e-9:
            frappe.throw('Return quantity exceeds the remaining quantity for ' + row_id)
        chosen[row_id] = (values, qty)
    doc = make_return_doc('Purchase Invoice', source.name)
    doc.set('items', [row for row in doc.items if row.purchase_invoice_item in chosen])
    if len(doc.items) != len(chosen):
        frappe.throw('Some selected lines could not be mapped to a purchase return.')
    for row in doc.items:
        values, qty = chosen[row.purchase_invoice_item]
        original = originals[row.purchase_invoice_item]
        for field in ('item_name', 'warehouse'):
            if field in values:
                row.set(field, values[field])
        _set_return_row(row, original, values, qty, used_serials)
        _apply_edit_price(doc, row, values)
    for field in ('posting_date', 'posting_time', 'set_posting_time', 'due_date', 'remarks'):
        if field in p:
            doc.set(field, p[field])
    doc.custom_purchase_api_key = key
    doc.custom_purchase_api_hash = digest
    # Native insert calculates taxes/totals and validates linked return quantities.
    doc.insert()
    return _response(doc)


def _set_return_row(row, original, values, qty, used_serials):
    row.qty = -qty
    row.received_qty = -qty
    row.rejected_qty = 0
    row.stock_qty = -qty * float(original.conversion_factor or 1)
    # FOC rows are independently selectable original lines; do not copy a whole
    # invoice's free allocation into a partial return of its paid line.
    row.custom_foc_qty = 0
    row.custom_foc_key = None
    row.custom_foc_parent = None
    row.serial_and_batch_bundle = None
    serials, batches = _return_tracking(original)
    serials = sorted(set(serials) - used_serials.get(original.name, set()))
    if values.get('serial_no') is not None:
        if not isinstance(values['serial_no'], str):
            frappe.throw('serial_no must be a newline-separated string.')
        selected = values['serial_no'].split()
        if len(selected) != len(set(selected)) or not set(selected) <= set(serials):
            frappe.throw('Return serial numbers must belong to the original invoice line.')
        row.serial_no = '\n'.join(selected)
    elif serials:
        if abs(row.stock_qty) != len(serials):
            frappe.throw('Select serial_no for the partial return of ' + row.item_code)
        row.serial_no = '\n'.join(serials)
    else:
        row.serial_no = None
    batch = values.get('batch_no')
    if batch is not None and (not isinstance(batch, str) or batch not in batches):
        frappe.throw('batch_no must belong to the original invoice line.')
    if len(batches) > 1 and not batch:
        frappe.throw('Select batch_no for ' + row.item_code)
    row.batch_no = batch or (batches[0] if batches else None)
    if row.serial_no or row.batch_no:
        row.use_serial_batch_fields = 1
    if row.serial_no and len(row.serial_no.split()) != abs(row.stock_qty):
        frappe.throw('Serial count must match the returned stock quantity.')


def _draft_actions(invoice):
    if cint(invoice['docstatus']) != 0:
        return {'can_edit': False, 'can_delete': False}
    doc = frappe.get_doc('Purchase Invoice', invoice['name'])
    return {'can_edit': bool(frappe.has_permission('Purchase Invoice', 'write', doc=doc)),
            'can_delete': bool(frappe.has_permission('Purchase Invoice', 'delete', doc=doc))}


@frappe.whitelist(methods=['POST'])
def update_purchase_invoice(name, data=None, **kwargs):
    """Update a readable/writable draft without changing creator or submit state."""
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.purchase_invoice')
    if not isinstance(name, str) or not name.strip():
        frappe.throw('A Purchase Invoice name is required.')
    p = _payload(data, **kwargs)
    if set(p) - set(HEADER_FIELDS) - {'modified', 'requestid', 'purchase_invoice', 'supplier', 'items'}:
        frappe.throw('Unsupported Purchase Invoice update fields.')
    if not isinstance(p.get('modified'), str) or not p['modified']:
        frappe.throw('modified from the latest invoice response is required. Reload the invoice before editing.')
    frappe.db.savepoint('purchase_invoice_api_update')
    try:
        doc = frappe.get_doc('Purchase Invoice', name, for_update=True)
        doc.check_permission('read')
        doc.check_permission('write')
        if doc.docstatus != 0:
            frappe.throw('Only draft Purchase Invoices can be edited.')
        from frappe.utils import get_datetime
        try:
            expected_modified = get_datetime(p['modified'])
        except (TypeError, ValueError, OverflowError):
            frappe.throw('modified must be the timestamp from the latest invoice response.')
        if expected_modified != get_datetime(doc.modified):
            frappe.throw('This invoice has changed. Reload it before editing.', frappe.TimestampMismatchError)
        if 'requestid' in p and (not isinstance(p['requestid'], str) or not p['requestid'].strip() or len(p['requestid']) > 140):
            frappe.throw('requestid must be a nonempty string, maximum 140 characters.')
        if doc.is_return:
            _update_return_draft(doc, p)
        else:
            if 'purchase_invoice' in p:
                frappe.throw('purchase_invoice is only used for return drafts.')
            doc.update({field: p[field] for field in HEADER_FIELDS if field in p})
            if 'supplier' in p:
                doc.supplier = _supplier(p['supplier']).name
            if 'items' in p:
                _update_invoice_items(doc, p['items'])
        doc.save()
        result = _response(doc)
        result['action'] = 'Updated'
        return result
    except Exception:
        frappe.db.rollback(save_point='purchase_invoice_api_update')
        raise


def _update_invoice_items(doc, requested):
    if not isinstance(requested, list) or not requested or len(requested) > 1000:
        frappe.throw('items must be a non-empty array of at most 1000 rows.')
    existing = {row.name: row for row in doc.items}
    selected, used = [], set()
    for values in requested:
        if not isinstance(values, dict) or set(values) - set(ITEM_FIELDS) - set(DERIVED_ITEM_FIELDS) - {'name', 'create_if_missing', 'item_master', 'batch'}:
            frappe.throw('Unsupported Purchase Invoice item update fields.')
        name = values.get('name')
        if name and (not isinstance(name, str) or name not in existing or name in used):
            frappe.throw('Existing item row names must be unique and belong to this invoice.')
        if name:
            row = existing[name]
            used.add(name)
        else:
            row = doc.append('items', {})
        item_code = values.get('item_code', row.item_code)
        item = _item({**values, 'item_code': item_code})
        if name and item.name != row.item_code:
            # New item context must not inherit the previous item's links/tracking.
            for field in ('purchase_order', 'po_detail', 'purchase_receipt', 'pr_detail',
                          'serial_no', 'batch_no', 'serial_and_batch_bundle', 'item_tax_template'):
                if field not in values:
                    row.set(field, None)
            if 'uom' not in values:
                row.uom = item.purchase_uom or item.stock_uom
            row.conversion_factor = None
        qty = values.get('qty', row.qty)
        _number(qty, 'qty', positive=True)
        for field in ('custom_foc_qty', 'rate', 'custom_rate_including_vat', 'custom_new_sell_rate', 'custom_new_sell_incl'):
            if values.get(field) is not None:
                _number(values[field], field)
        if 'uom' in values and values['uom'] != row.uom:
            row.conversion_factor = None  # Native missing-item details fetches the new UOM factor.
        row.update({field: values[field] for field in ITEM_FIELDS if field in values})
        _apply_edit_barcode(row, values)
        row.item_code = item.name
        if 'batch' in values or 'batch_no' in values:
            batch_no = _batch(values, item)
            row.batch_no = batch_no
            if batch_no:
                row.use_serial_batch_fields = 1
        row.qty = qty
        row.received_qty = float(qty) + float(row.get('rejected_qty') or 0)
        _apply_edit_price(doc, row, values)
        selected.append(row)
    doc.set('items', selected)


def _update_return_draft(doc, p):
    source = _return_source(doc.return_against, lock=True)
    if p.get('purchase_invoice', source.name) != source.name:
        frappe.throw('The return must remain linked to its original Purchase Invoice.')
    for field in ('company', 'currency', 'conversion_rate', 'update_stock'):
        if field in p:
            matches = (_number(p[field], field) == float(source.get(field) or 0)) if field in {'conversion_rate', 'update_stock'} else p[field] == source.get(field)
            if not matches:
                frappe.throw(field + ' must match the original Purchase Invoice.')
    if 'supplier' in p:
        if _supplier(p['supplier']).name != source.supplier:
            frappe.throw('supplier must match the original Purchase Invoice.')
    doc.update({field: p[field] for field in HEADER_FIELDS if field in p})
    quantities = _return_quantities(source, exclude=doc.name)
    serials = _used_return_serials(source, exclude=doc.name)
    originals = {row.name: row for row in source.items}
    if 'items' in p:
        requested = p['items']
        if not isinstance(requested, list) or not requested or len(requested) > 1000:
            frappe.throw('items must be a non-empty array of at most 1000 rows.')
        existing = {row.name: row for row in doc.items}
        selected, used, used_sources = [], set(), set()
        mapped = None
        for values in requested:
            if not isinstance(values, dict) or set(values) - set(ITEM_FIELDS) - set(DERIVED_ITEM_FIELDS) - {
                    'name', 'purchase_invoice_item', 'create_if_missing', 'item_master', 'batch'}:
                frappe.throw('Unsupported Purchase Invoice return item update fields.')
            name = values.get('name')
            if name is not None and not isinstance(name, str):
                frappe.throw('Item row name must be a string.')
            if name and (name not in existing or name in used):
                frappe.throw('Return item row names must be unique and belong to this draft.')
            row = existing.get(name)
            reference = values.get('purchase_invoice_item') or (row.purchase_invoice_item if row else None)
            if not isinstance(reference, str) or reference not in originals or reference in used_sources:
                frappe.throw('Select unique original invoice rows using purchase_invoice_item.')
            # Existing creation payloads can identify a retained row by its source ID.
            if row is None and not name:
                matches = [item for item in doc.items if item.purchase_invoice_item == reference]
                if len(matches) == 1:
                    row = matches[0]
                    name = row.name
            if name in used:
                frappe.throw('Duplicate return item row.')
            if name:
                used.add(name)
            used_sources.add(reference)
            original = originals[reference]
            if row is None or row.purchase_invoice_item != reference:
                if mapped is None:
                    from erpnext.controllers.sales_and_purchase_return import make_return_doc
                    mapped_doc = make_return_doc('Purchase Invoice', source.name)
                    mapped = {item.purchase_invoice_item: item for item in mapped_doc.items}
                if reference not in mapped:
                    frappe.throw('The selected original row cannot be mapped to this return.')
                fields = mapped[reference].as_dict()
                for field in ('name', 'owner', 'creation', 'modified', 'modified_by', 'parent', 'parentfield', 'parenttype'):
                    fields.pop(field, None)
                if row is None:
                    row = doc.append('items', fields)
                else:
                    row.update(fields)
            if values.get('create_if_missing'):
                frappe.throw('Return items must already exist on the original invoice.')
            if 'item_code' in values and values['item_code'] != original.item_code:
                frappe.throw('item_code must match the selected original invoice row.')
            if 'uom' in values and values['uom'] != original.uom:
                frappe.throw('uom must match the selected original invoice row.')
            if values.get('custom_foc_qty'):
                frappe.throw('Select free quantities using their original free item row IDs.')
            barcode = values.get('barcode', values.get('custom_item_barcode'))
            if barcode is not None and (not isinstance(barcode, str) or barcode != _purchase_return_barcode(original)):
                frappe.throw('barcode must match the selected original invoice row.')
            qty = _number(values.get('qty', abs(row.qty)), 'qty', positive=True)
            row.update({field: values[field] for field in ITEM_FIELDS if field in values
                        and field not in {'qty', 'serial_no', 'batch_no', 'serial_and_batch_bundle', 'custom_foc_qty'}})
            _apply_edit_barcode(row, values)
            tracking = {field: values.get(field, row.get(field)) for field in ('serial_no', 'batch_no')}
            if 'batch' in values:
                tracking['batch_no'] = _batch(values, _existing('Item', original.item_code))
            _set_return_row(row, original, tracking, qty, serials)
            bundle_name = values.get('serial_and_batch_bundle')
            if bundle_name:
                bundle = frappe.get_doc('Serial and Batch Bundle', bundle_name)
                bundle.check_permission('read')
                if bundle.voucher_type != 'Purchase Invoice' or bundle.voucher_no != doc.name or bundle.item_code != row.item_code:
                    frappe.throw('Serial/batch bundle must belong to this return draft and item.')
                row.serial_and_batch_bundle = bundle.name
                row.serial_no = row.batch_no = None
                row.use_serial_batch_fields = 0
            _apply_edit_price(doc, row, values)
            selected.append(row)
        doc.set('items', selected)
    for row in doc.items:
        values = quantities.get(row.purchase_invoice_item, {})
        remaining = float(originals[row.purchase_invoice_item].qty) - values.get('returned_qty', 0) - values.get('draft_return_qty', 0)
        if abs(row.qty) > remaining + 1e-9:
            frappe.throw('Return quantity exceeds the remaining quantity for ' + row.purchase_invoice_item)


def _apply_edit_price(doc, row, values):
    if values.get('custom_rate_including_vat') is not None and values.get('rate') is None:
        from retail.domains.transactions.vat import get_transaction_item_vat_rate
        vat = get_transaction_item_vat_rate(row.item_code, child_doctype=row.doctype,
            parent_doctype=doc.doctype, transaction_type=doc.get('transaction_type'),
            item_tax_template=row.get('item_tax_template'), company=doc.company)
        row.rate = _number(values['custom_rate_including_vat'], 'custom_rate_including_vat') / (1 + vat / 100)
    _apply_edit_amount(row, values)
    if row.rate == 0:
        row.price_list_rate = row.discount_percentage = row.discount_amount = row.amount = 0
        row.custom_rate_including_vat = row.custom_amount_including_vat = 0


def _apply_edit_amount(row, values):
    """Use a positive input amount to derive/validate rate; native totals decide sign."""
    if 'rate' not in values and 'amount' not in values:
        return
    qty = abs(float(row.qty))
    amount = _number(values['amount'], 'amount') if 'amount' in values else None
    if 'rate' in values:
        rate = _number(values['rate'], 'rate')
    elif 'custom_rate_including_vat' in values:
        rate = float(row.rate)
    else:
        rate = amount / qty
    from frappe.utils import flt
    precision = row.precision('amount') if callable(getattr(row, 'precision', None)) else 2
    if amount is not None and flt(amount, precision) != flt(qty * rate, precision):
        frappe.throw('amount must equal qty multiplied by rate. Send only amount to derive the rate automatically.')
    if row.get('is_free_item') and rate:
        frappe.throw('Free item rows must keep a zero rate and amount.')
    row.rate = rate
    row.amount = float(row.qty) * rate
    if rate == 0:
        row.price_list_rate = row.discount_percentage = row.discount_amount = 0
        row.custom_rate_including_vat = row.custom_amount_including_vat = 0


def _apply_edit_barcode(row, values):
    if 'barcode' not in values and 'custom_item_barcode' not in values:
        return
    barcode = values.get('custom_item_barcode', values.get('barcode'))
    if barcode is not None and not isinstance(barcode, str):
        frappe.throw('barcode must be a string.')
    if 'barcode' in values and 'custom_item_barcode' in values and values['barcode'] != values['custom_item_barcode']:
        frappe.throw('barcode and custom_item_barcode must match.')
    row.custom_item_barcode = barcode
