"""Permission-checked stock-take document listing."""
import json
import hashlib
import math

import frappe
from frappe.utils import getdate

HEADERS = ('company', 'purpose', 'naming_series', 'posting_date', 'posting_time',
           'set_posting_time', 'set_warehouse', 'expense_account', 'cost_center')
ROWS = ('item_code', 'warehouse', 'qty', 'valuation_rate', 'allow_zero_valuation_rate',
        'use_serial_batch_fields', 'batch_no', 'serial_no')


def install():
    from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
    create_custom_fields({'Stock Reconciliation': [
        dict(fieldname='custom_stock_take_api_key', label='Stock Take API Key', fieldtype='Data',
             hidden=1, read_only=1, unique=1, no_copy=1),
        dict(fieldname='custom_stock_take_api_requests', label='Stock Take API Requests',
             fieldtype='Long Text', hidden=1, read_only=1, no_copy=1),
    ]}, ignore_validate=True)


def _access(permission):
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    frappe.has_permission('Stock Reconciliation', permission, throw=True)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.stock_take')


def _payload(data):
    if isinstance(data, str):
        data = frappe.parse_json(data)
    if not isinstance(data, dict):
        frappe.throw('data must be a JSON object.')
    unknown = set(data) - set(HEADERS) - {'name', 'modified', 'requestid', 'items'}
    if unknown:
        frappe.throw('Unsupported fields: ' + ', '.join(sorted(unknown)))
    requestid = data.get('requestid')
    if not isinstance(requestid, str) or not requestid.strip() or len(requestid) > 140:
        frappe.throw('requestid is required, maximum 140 characters.')
    key = hashlib.sha256((frappe.session.user + '\0' + requestid).encode()).hexdigest()
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    return data, key, digest


def _response(doc, requestid=None, reused=False):
    return dict(name=doc.name, docstatus=doc.docstatus,
                status=['Draft', 'Submitted', 'Cancelled'][doc.docstatus],
                modified=doc.modified, requestid=requestid, reused=reused)


def _apply(doc, data):
    from erpnext.stock.doctype.stock_reconciliation.stock_reconciliation import get_difference_account
    from erpnext.stock.utils import get_stock_balance
    from frappe.utils import nowdate, nowtime
    old_context = (doc.company, doc.purpose)
    doc.update({key: data[key] for key in HEADERS if key in data})
    doc.purpose = doc.purpose or 'Stock Reconciliation'
    if doc.purpose not in ('Stock Reconciliation', 'Opening Stock'):
        frappe.throw('Invalid purpose.')
    if not doc.company:
        frappe.throw('company is required.')
    frappe.get_doc('Company', doc.company).check_permission('read')
    doc.posting_date = doc.posting_date or nowdate()
    doc.posting_time = doc.posting_time or nowtime()
    if not doc.set_posting_time:
        doc.posting_date, doc.posting_time = nowdate(), nowtime()
    if not doc.expense_account or old_context != (doc.company, doc.purpose) and not data.get('expense_account'):
        doc.expense_account = get_difference_account(doc.purpose, doc.company)
    if not doc.expense_account:
        frappe.throw('Configure the company difference account for ' + doc.purpose + '.')
    for dt, value in [('Account', doc.expense_account), ('Cost Center', doc.cost_center)]:
        if value:
            linked = frappe.get_doc(dt, value)
            linked.check_permission('read')
            if linked.company != doc.company or linked.is_group or linked.get('disabled'):
                frappe.throw('Invalid ' + dt + ' for the selected company.')
    rows = data.get('items')
    if not isinstance(rows, list) or not rows or len(rows) > 1000:
        frappe.throw('items must contain 1 to 1000 counted rows.')
    doc.set('items', [])
    for values in rows:
        if not isinstance(values, dict) or set(values) - set(ROWS) - {'barcode', 'stock_uom'}:
            frappe.throw('Unsupported item fields.')
        if not values.get('item_code'):
            frappe.throw('item_code is required.')
        item = frappe.get_doc('Item', values['item_code'])
        item.check_permission('read')
        if item.disabled or not item.is_stock_item or item.has_variants:
            frappe.throw('Select an enabled stock item.')
        if values.get('stock_uom') and values['stock_uom'] != item.stock_uom:
            frappe.throw('qty must be in the item stock UOM.')
        barcode = values.get('barcode')
        if barcode and barcode not in [r.barcode for r in item.get('barcodes', [])]:
            frappe.throw('Barcode does not belong to ' + item.name)
        warehouse = values.get('warehouse') or doc.set_warehouse
        if not warehouse:
            warehouse = frappe.db.get_single_value('Stock Settings', 'default_warehouse')
        if not warehouse:
            frappe.throw('A warehouse is required for each item.')
        wh = frappe.get_doc('Warehouse', warehouse)
        wh.check_permission('read')
        if wh.company != doc.company or wh.is_group or wh.disabled:
            frappe.throw('Invalid warehouse for the selected company.')
        row = {key: values[key] for key in ROWS if key in values}
        for key in ('qty', 'valuation_rate'):
            if key == 'valuation_rate' and values.get(key) is None:
                continue
            try:
                number = float(values.get(key))
            except (TypeError, ValueError, OverflowError):
                frappe.throw(key + ' must be a nonnegative number.')
            if not math.isfinite(number) or number < 0:
                frappe.throw(key + ' must be a nonnegative number.')
            row[key] = number
        if values.get('valuation_rate') is None:
            row['valuation_rate'] = get_stock_balance(item.name, warehouse, doc.posting_date,
                doc.posting_time, with_valuation_rate=True)[1] or 0
        row.update(warehouse=warehouse, item_name=item.item_name, stock_uom=item.stock_uom,
                   barcode=barcode)
        doc.append('items', row)


@frappe.whitelist(methods=['GET', 'POST'])
def get_draft(name):
    """Full readable document, including submitted documents for viewing."""
    _access('read')
    doc = frappe.get_doc('Stock Reconciliation', name)
    doc.check_permission('read')
    doc.apply_fieldlevel_read_permissions()
    result = doc.as_dict()
    result.pop('custom_stock_take_api_key', None)
    result.pop('custom_stock_take_api_requests', None)
    result['status'] = ['Draft', 'Submitted', 'Cancelled'][doc.docstatus]
    return result


@frappe.whitelist(methods=['POST'])
def create_draft(data=None):
    _access('create')
    data, key, digest = _payload(data)
    if data.get('name') or data.get('modified'):
        frappe.throw('name and modified are only used for updates.')
    lock = frappe.cache.lock('stock-take-create:' + key, timeout=300, blocking_timeout=10)
    if not lock.acquire():
        frappe.throw('Request is being saved. Retry with the same requestid.')
    frappe.db.after_commit.add(lock.release)
    frappe.db.after_rollback.add(lock.release)
    name = frappe.db.get_value('Stock Reconciliation', {'custom_stock_take_api_key': key}, 'name')
    if name:
        doc = frappe.get_doc('Stock Reconciliation', name)
        doc.check_permission('read')
        if json.loads(doc.custom_stock_take_api_requests or '{}').get(key) != digest:
            frappe.throw('requestid was already used with different data.')
        return _response(doc, data['requestid'], True)
    doc = frappe.new_doc('Stock Reconciliation')
    _apply(doc, data)
    doc.custom_stock_take_api_key = key
    doc.custom_stock_take_api_requests = json.dumps({key: digest})
    doc.insert()
    return _response(doc, data['requestid'])


@frappe.whitelist(methods=['POST'])
def update_draft(data=None):
    _access('write')
    data, key, digest = _payload(data)
    if not isinstance(data.get('name'), str) or not data['name']:
        frappe.throw('name is required inside data.')
    doc = frappe.get_doc('Stock Reconciliation', data['name'], for_update=True)
    doc.check_permission('read')
    doc.check_permission('write')
    history = json.loads(doc.custom_stock_take_api_requests or '{}')
    if key in history:
        if history[key] != digest:
            frappe.throw('requestid was already used with different data.')
        return _response(doc, data['requestid'], True)
    if doc.docstatus != 0:
        frappe.throw('Only draft Stock Reconciliations can be updated.')
    from frappe.utils import get_datetime
    try:
        expected_modified = get_datetime(data['modified']) if isinstance(data.get('modified'), str) else None
    except (TypeError, ValueError, OverflowError):
        expected_modified = None
    if expected_modified != get_datetime(doc.modified):
        frappe.throw('This draft has changed. Reload and send its latest modified timestamp.',
                     frappe.TimestampMismatchError)
    _apply(doc, data)
    history[key] = digest
    doc.custom_stock_take_api_requests = json.dumps(history)
    doc.save()
    return _response(doc, data['requestid'])


@frappe.whitelist(methods=['POST'])
def get_stock_take_items(data=None):
    """Return eligible stock items; quantities are in stock UOM at the requested time."""
    from frappe.utils import nowdate, nowtime, get_time
    from erpnext.stock.utils import get_stock_balance
    from retail.mobile_app_settings import require_workspace

    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    frappe.has_permission('Stock Reconciliation', 'read', throw=True)
    require_workspace('mobile:inventory.stock_take')
    if isinstance(data, str):
        data = frappe.parse_json(data)
    if not isinstance(data, dict):
        frappe.throw('data must be a JSON object.')
    company, warehouse = data.get('company'), data.get('warehouse')
    if not isinstance(company, str) or not company or not isinstance(warehouse, str) or not warehouse:
        frappe.throw('company and warehouse are required.')
    frappe.get_doc('Company', company).check_permission('read')
    wh = frappe.get_doc('Warehouse', warehouse)
    wh.check_permission('read')
    if wh.company != company or wh.is_group or wh.disabled:
        frappe.throw('Select an enabled, non-group warehouse belonging to the company.')
    date = str(getdate(data.get('posting_date') or nowdate()))
    time = str(get_time(data.get('posting_time') or nowtime()))
    start = _integer(data.get('start', 0), 'start', 0)
    length = _integer(data.get('page_length', 100), 'page_length', 1, 100)
    include_zero = _integer(data.get('include_zero_stock', 1), 'include_zero_stock', 0, 1)
    barcode = data.get('barcode') or ''
    if not isinstance(barcode, str):
        frappe.throw('barcode must be a string.')
    barcode = barcode.strip()
    filters = [['Item', 'disabled', '=', 0], ['Item', 'is_stock_item', '=', 1],
               ['Item', 'has_variants', '=', 0]]
    if barcode:
        filters.append(['Item Barcode', 'barcode', '=', barcode])
    fields = ['name', 'item_name', 'item_group', 'stock_uom', 'has_batch_no', 'has_serial_no']
    candidates = frappe.get_list('Item', filters=filters, fields=fields,
                                order_by='name asc', limit_page_length=0, distinct=True)
    balances = {}
    if not include_zero:
        # Historical balances, rather than today's Bin, determine zero stock.
        for item in candidates:
            balances[item.name] = get_stock_balance(item.name, warehouse, date, time,
                                                    with_valuation_rate=True)
        candidates = [item for item in candidates if balances[item.name][0] != 0]
    total = len(candidates)
    result = []
    for item in candidates[start:start + length]:
        doc = frappe.get_doc('Item', item.name)
        doc.check_permission('read')
        qty, rate = balances.get(item.name, (None, None))
        if qty is None:
            qty, rate = get_stock_balance(item.name, warehouse, date, time, with_valuation_rate=True)
        result.append(dict(item_code=item.name, item_name=item.item_name, item_group=item.item_group,
            stock_uom=item.stock_uom, warehouse=warehouse, current_qty=qty or 0,
            valuation_rate=rate or 0, has_batch_no=item.has_batch_no, has_serial_no=item.has_serial_no,
            barcodes=[{'barcode': row.barcode, 'uom': row.uom or item.stock_uom}
                      for row in doc.get('barcodes', []) if not barcode or row.barcode == barcode]))
    has_more = start + len(result) < total
    return dict(company=company, warehouse=warehouse, posting_date=date, posting_time=time,
                total_count=total, has_more=has_more,
                next_start=start + len(result) if has_more else None, items=result)


def _integer(value, label, minimum, maximum=None):
    try:
        number = int(str(value))
    except (TypeError, ValueError):
        frappe.throw(f'{label} must be an integer.')
    if number < minimum or (maximum is not None and number > maximum):
        frappe.throw(f'Invalid {label}.')
    return number


@frappe.whitelist(methods=['GET', 'POST'])
def get_stock_takes(docstatus=None, start=0, page_length=100, company=None,
                    purpose=None, from_date=None, to_date=None):
    """List draft/submitted stock takes using normal ERP row permissions."""
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    frappe.has_permission('Stock Reconciliation', 'read', throw=True)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.stock_take')

    if docstatus is None:
        states = [0, 1]
    else:
        try:
            states = json.loads(docstatus) if isinstance(docstatus, str) else docstatus
        except (TypeError, ValueError):
            frappe.throw('docstatus must be an array containing 0 and/or 1.')
        if not isinstance(states, list) or not states or any(
            type(state) is not int or state not in (0, 1) for state in states
        ):
            frappe.throw('docstatus must be an array containing 0 and/or 1.')
    start = _integer(start, 'start', 0)
    page_length = _integer(page_length, 'page_length', 1, 100)
    filters = {'docstatus': ['in', states]}
    if company:
        filters['company'] = company
    if purpose:
        if purpose not in ('Stock Reconciliation', 'Opening Stock'):
            frappe.throw('Invalid purpose.')
        filters['purpose'] = purpose
    if from_date and to_date and getdate(from_date) > getdate(to_date):
        frappe.throw('from_date must be on or before to_date.')
    if from_date and to_date:
        filters['posting_date'] = ['between', [getdate(from_date), getdate(to_date)]]
    elif from_date:
        filters['posting_date'] = ['>=', getdate(from_date)]
    elif to_date:
        filters['posting_date'] = ['<=', getdate(to_date)]

    rows = frappe.get_list('Stock Reconciliation', filters=filters,
        fields=['name', 'company', 'purpose', 'posting_date', 'posting_time',
                'set_warehouse', 'docstatus', 'difference_amount', 'owner', 'creation', 'modified'],
        order_by='modified desc, name desc', start=start, page_length=page_length)
    counts = frappe.get_list('Stock Reconciliation', filters=filters,
        fields=['count(*) as total_count'], order_by='', page_length=1)
    total = int(counts[0]['total_count']) if counts else 0
    for row in rows:
        row['status'] = 'Draft' if row['docstatus'] == 0 else 'Submitted'
    has_more = start + len(rows) < total
    return {'total_count': total, 'has_more': has_more,
            'next_start': start + len(rows) if has_more else None, 'stock_takes': rows}
