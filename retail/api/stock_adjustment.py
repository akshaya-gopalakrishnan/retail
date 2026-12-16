"""Draft-only Stock Entry APIs for mobile inventory adjustments."""
import hashlib
import json
import math

import frappe
from frappe.utils import get_datetime

from retail.api.stock_reconciliation import _integer

PURPOSES = ('Material Receipt', 'Material Issue', 'Material Transfer')
HEADERS = ('company', 'stock_entry_type', 'posting_date', 'posting_time',
           'set_posting_time', 'from_warehouse', 'to_warehouse', 'remarks',
           'cost_center', 'project', 'naming_series')
ROWS = ('item_code', 'qty', 'uom', 's_warehouse', 't_warehouse', 'basic_rate',
        'allow_zero_valuation_rate', 'set_basic_rate_manually', 'expense_account',
        'cost_center', 'project', 'serial_no', 'batch_no', 'use_serial_batch_fields', 'barcode')


def install():
    from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
    create_custom_fields({'Stock Entry': [
        dict(fieldname='custom_adjustment_api_key', label='Adjustment API Key',
             fieldtype='Data', hidden=1, read_only=1, unique=1, no_copy=1),
        dict(fieldname='custom_adjustment_api_requests', label='Adjustment API Requests',
             fieldtype='Long Text', hidden=1, read_only=1, no_copy=1),
    ]}, ignore_validate=True)


def _access(permission):
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    frappe.has_permission('Stock Entry', permission, throw=True)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.stock_adjustment')


def _payload(data):
    if isinstance(data, str):
        data = frappe.parse_json(data)
    if not isinstance(data, dict):
        frappe.throw('data must be a JSON object.')
    unknown = set(data) - set(HEADERS) - {'name', 'modified', 'requestid', 'items'}
    if unknown:
        frappe.throw('Unsupported fields: ' + ', '.join(sorted(unknown)))
    reference = data.get('requestid')
    if not isinstance(reference, str) or not reference.strip() or len(reference) > 140:
        frappe.throw('requestid is required, maximum 140 characters.')
    key = hashlib.sha256((frappe.session.user + '\0' + reference).encode()).hexdigest()
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    return data, key, digest


def _linked(doctype, name, company=None):
    if not isinstance(name, str) or not name:
        frappe.throw(doctype + ' is required.')
    doc = frappe.get_doc(doctype, name)
    doc.check_permission('read')
    if doc.get('disabled') or doc.get('is_group') or company and doc.get('company') != company:
        frappe.throw('Invalid ' + doctype + ' for this adjustment.')
    return doc


def _response(doc, reference=None, reused=False):
    return dict(name=doc.name, docstatus=doc.docstatus,
                status=['Draft', 'Submitted', 'Cancelled'][doc.docstatus],
                modified=doc.modified, requestid=reference, reused=reused)


def _ordinary(doc):
    if doc.purpose not in PURPOSES or doc.get('custom_is_van_stock_entry'):
        frappe.throw('This API supports ordinary Material Receipt, Material Issue and Material Transfer only.')


def _apply(doc, data):
    doc.update({key: data[key] for key in HEADERS if key in data})
    _linked('Company', doc.company)
    entry_type = _linked('Stock Entry Type', doc.stock_entry_type)
    doc.purpose = entry_type.purpose
    _ordinary(doc)
    for field in ('cost_center', 'project'):
        if doc.get(field):
            _linked('Cost Center' if field == 'cost_center' else 'Project', doc.get(field), doc.company)
    for field in ('from_warehouse', 'to_warehouse'):
        if doc.get(field):
            _linked('Warehouse', doc.get(field), doc.company)
    if doc.purpose == 'Material Receipt' and doc.from_warehouse:
        frappe.throw('Material Receipt cannot have from_warehouse.')
    if doc.purpose == 'Material Issue' and doc.to_warehouse:
        frappe.throw('Material Issue cannot have to_warehouse.')
    items = data.get('items')
    if not isinstance(items, list) or not items or len(items) > 1000:
        frappe.throw('items must contain 1 to 1000 rows.')
    doc.set('items', [])
    for values in items:
        if not isinstance(values, dict) or set(values) - set(ROWS) - {'item_name'}:
            frappe.throw('Unsupported item fields.')
        # Accept the app's display name; native ERP resolves the saved name
        # from item_code, including when the client has an older label.
        if values.get('item_name') is not None and not isinstance(values['item_name'], str):
            frappe.throw('item_name must be a string.')
        item = _linked('Item', values.get('item_code'))
        if not item.is_stock_item or item.has_variants:
            frappe.throw('Select a stock item without variants.')
        row = {key: values[key] for key in ROWS if key in values}
        for field in ('qty', 'basic_rate'):
            if field == 'basic_rate' and values.get(field) is None:
                row.pop(field, None)
                continue
            try:
                number = float(values.get(field))
            except (ValueError, TypeError, OverflowError):
                frappe.throw(field + ' must be a valid number.')
            if not math.isfinite(number) or number < 0 or field == 'qty' and number == 0:
                frappe.throw('qty must be positive and basic_rate must be nonnegative.')
            row[field] = number
        if doc.purpose == 'Material Issue' and 'basic_rate' in row:
            frappe.throw('Omit basic_rate for Material Issue; ERP calculates outgoing valuation.')
        if doc.purpose == 'Material Transfer' and 'basic_rate' in row:
            frappe.throw('Omit basic_rate for Material Transfer; ERP calculates outgoing valuation.')
        if doc.purpose != 'Material Receipt' and row.get('set_basic_rate_manually'):
            frappe.throw('Outgoing valuation must be calculated by ERP; omit set_basic_rate_manually.')
        row['uom'] = values.get('uom') or item.stock_uom
        _linked('UOM', row['uom'])
        row['s_warehouse'] = values.get('s_warehouse') or doc.from_warehouse
        row['t_warehouse'] = values.get('t_warehouse') or doc.to_warehouse
        if doc.purpose == 'Material Receipt' and row['s_warehouse']:
            frappe.throw('Material Receipt cannot have s_warehouse.')
        if doc.purpose == 'Material Issue' and row['t_warehouse']:
            frappe.throw('Material Issue cannot have t_warehouse.')
        for field, needed in [('s_warehouse', doc.purpose != 'Material Receipt'),
                              ('t_warehouse', doc.purpose != 'Material Issue')]:
            if needed:
                _linked('Warehouse', row[field], doc.company)
        for field, doctype in [('expense_account', 'Account'), ('cost_center', 'Cost Center'), ('project', 'Project')]:
            if row.get(field):
                _linked(doctype, row[field], doc.company)
        if row.get('barcode') and row['barcode'] not in [b.barcode for b in item.get('barcodes', [])]:
            frappe.throw('Barcode does not belong to ' + item.name)
        if row.get('batch_no'):
            batch = _linked('Batch', row['batch_no'])
            if batch.item != item.name:
                frappe.throw('Batch does not belong to ' + item.name)
        if row.get('serial_no'):
            if not isinstance(row['serial_no'], str):
                frappe.throw('serial_no must be a newline-separated string.')
            for serial in row['serial_no'].split():
                if _linked('Serial No', serial).item_code != item.name:
                    frappe.throw('Serial number does not belong to ' + item.name)
        doc.append('items', row)
    # Native validate_item resolves UOM conversion, difference account and cost
    # center. Native validation and valuation remain authoritative on save.


@frappe.whitelist(methods=['POST'])
def create_draft(data=None):
    _access('create')
    data, key, digest = _payload(data)
    if data.get('name') or data.get('modified'):
        frappe.throw('name and modified are only used for updates.')
    lock = frappe.cache.lock('stock-adjustment-create:' + key, timeout=300, blocking_timeout=10)
    if not lock.acquire():
        frappe.throw('Request is being saved. Retry with the same requestid.')
    frappe.db.after_commit.add(lock.release)
    frappe.db.after_rollback.add(lock.release)
    name = frappe.db.get_value('Stock Entry', {'custom_adjustment_api_key': key}, 'name')
    if name:
        doc = frappe.get_doc('Stock Entry', name)
        doc.check_permission('read')
        if json.loads(doc.custom_adjustment_api_requests or '{}').get(key) != digest:
            frappe.throw('requestid was already used with different data.')
        return _response(doc, data['requestid'], True)
    doc = frappe.new_doc('Stock Entry')
    _apply(doc, data)
    doc.custom_adjustment_api_key = key
    doc.custom_adjustment_api_requests = json.dumps({key: digest})
    doc.insert()
    return _response(doc, data['requestid'])


@frappe.whitelist(methods=['POST'])
def update_draft(data=None):
    _access('write')
    data, key, digest = _payload(data)
    if not isinstance(data.get('name'), str) or not data['name']:
        frappe.throw('name is required inside data.')
    doc = frappe.get_doc('Stock Entry', data['name'], for_update=True)
    doc.check_permission('read')
    doc.check_permission('write')
    _ordinary(doc)
    history = json.loads(doc.custom_adjustment_api_requests or '{}')
    if key in history:
        if history[key] != digest:
            frappe.throw('requestid was already used with different data.')
        return _response(doc, data['requestid'], True)
    if doc.docstatus != 0:
        frappe.throw('Only draft Stock Adjustments can be updated.')
    try:
        expected = get_datetime(data['modified']) if isinstance(data.get('modified'), str) else None
    except (ValueError, TypeError, OverflowError):
        expected = None
    if expected != get_datetime(doc.modified):
        frappe.throw('Reload the draft and send its latest modified timestamp.', frappe.TimestampMismatchError)
    _apply(doc, data)
    history[key] = digest
    doc.custom_adjustment_api_requests = json.dumps(history)
    doc.save()
    return _response(doc, data['requestid'])


@frappe.whitelist(methods=['GET', 'POST'])
def get_draft(name):
    _access('read')
    doc = frappe.get_doc('Stock Entry', name)
    doc.check_permission('read')
    _ordinary(doc)
    doc.apply_fieldlevel_read_permissions()
    result = doc.as_dict()
    result.pop('custom_adjustment_api_key', None)
    result.pop('custom_adjustment_api_requests', None)
    result['status'] = ['Draft', 'Submitted', 'Cancelled'][doc.docstatus]
    return result


@frappe.whitelist(methods=['GET'])
def get_stock_adjustments(docstatus=None, start=0, page_length=100, company=None, stock_entry_type=None):
    _access('read')
    try:
        states = json.loads(docstatus) if isinstance(docstatus, str) else docstatus
    except (ValueError, TypeError):
        frappe.throw('docstatus must be an array containing 0 and/or 1.')
    states = [0, 1] if states is None else states
    if not isinstance(states, list) or not states or any(type(s) is not int or s not in (0, 1) for s in states):
        frappe.throw('docstatus must be an array containing 0 and/or 1.')
    start = _integer(start, 'start', 0)
    length = _integer(page_length, 'page_length', 1, 100)
    filters = {'docstatus': ['in', states], 'purpose': ['in', PURPOSES], 'custom_is_van_stock_entry': 0}
    if company:
        filters['company'] = company
    if stock_entry_type:
        filters['stock_entry_type'] = stock_entry_type
    rows = frappe.get_list('Stock Entry', filters=filters, fields=['name', 'company', 'purpose',
        'stock_entry_type', 'posting_date', 'posting_time', 'from_warehouse', 'to_warehouse',
        'total_amount', 'docstatus', 'owner', 'creation', 'modified'],
        order_by='modified desc, name desc', start=start, page_length=length)
    counts = frappe.get_list('Stock Entry', filters=filters, fields=['count(*) as total_count'],
                             order_by='', page_length=1)
    total = int(counts[0]['total_count']) if counts else 0
    for row in rows:
        row['status'] = 'Draft' if row['docstatus'] == 0 else 'Submitted'
    more = start + len(rows) < total
    return dict(stock_adjustments=rows, total_count=total, has_more=more,
                next_start=start + len(rows) if more else None)
