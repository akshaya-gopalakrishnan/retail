"""Permission-checked Promo Price downloads and saves for the mobile app."""
import frappe

from retail.api.stock_reconciliation import _integer


HEADERS = (
    'name', 'description', 'promotion_scope', 'company', 'warehouse', 'disabled',
    'active_from', 'active_to', 'active_from_time', 'active_to_time',
    'min_qty', 'max_qty', 'min_sales_value', 'priority', 'owner', 'creation', 'modified',
)
PRODUCT_FIELDS = (
    'name', 'idx', 'item', 'item_group', 'brand', 'barcode', 'uom', 'price_list',
    'qty', 'max_qty', 'current_price', 'current_price_including_tax',
    'purchase_price', 'purchase_price_including_tax', 'vat_rate',
    'promo_price', 'promo_price_including_tax', 'discount_percent',
    'discount_amount', 'discount_input',
)


def _access():
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    frappe.has_permission('Promo Price', 'read', throw=True)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:inventory.promo_price')


@frappe.whitelist(methods=['GET'])
def get_promo_prices(status='All', company=None, warehouse=None, search='',
                     start=0, page_length=100):
    """List readable promotions, including expired and future promotions."""
    _access()
    statuses = ['Enabled', 'Disabled']
    if status not in ['All', *statuses]:
        frappe.throw('Invalid Promo Price status. Allowed: All, Enabled, Disabled')
    for field, value in [('company', company), ('warehouse', warehouse), ('search', search)]:
        if (field == 'search' or value is not None) and not isinstance(value, str):
            frappe.throw(field + ' must be a string.')
    start = _integer(start, 'start', 0)
    length = _integer(page_length, 'page_length', 1, 100)
    filters = {}
    if status != 'All':
        filters['disabled'] = int(status == 'Disabled')
    if company:
        filters['company'] = company
    if warehouse:
        filters['warehouse'] = warehouse
    or_filters = {field: ['like', '%' + search.strip() + '%']
                  for field in ('name', 'description')} if search.strip() else None
    rows = frappe.get_list('Promo Price', filters=filters, or_filters=or_filters,
        fields=list(HEADERS), start=start, page_length=length,
        order_by='modified desc, name desc')
    counts = frappe.get_list('Promo Price', filters=filters, or_filters=or_filters,
        fields=['count(*) as total_count'], order_by='', page_length=1)
    total = int(counts[0]['total_count']) if counts else 0
    more = start + len(rows) < total
    return dict(promo_prices=rows, total_count=total, has_more=more,
                next_start=start + len(rows) if more else None, available_statuses=statuses)


@frappe.whitelist(methods=['GET'])
def get_promo_price(name):
    """Download a saved promotion and its native product row identities."""
    _access()
    if not isinstance(name, str) or not name.strip():
        frappe.throw('name must be a non-empty string.')
    doc = frappe.get_doc('Promo Price', name.strip())
    doc.check_permission('read')
    doc.apply_fieldlevel_read_permissions()
    result = {field: doc.get(field) for field in (*HEADERS, 'notes')}
    result['products'] = [{field: row.get(field) for field in PRODUCT_FIELDS}
                          for row in doc.get('products') or []]
    return result


WRITE_HEADERS = (
    'description', 'promotion_scope', 'company', 'warehouse', 'disabled',
    'active_from', 'active_to', 'active_from_time', 'active_to_time',
    'min_qty', 'max_qty', 'min_sales_value', 'priority', 'notes',
)
WRITE_PRODUCT_FIELDS = (
    'name', 'item', 'item_group', 'brand', 'barcode', 'uom', 'price_list',
    'qty', 'max_qty', 'promo_price_including_tax', 'promo_price_excluding_tax',
    'discount_percent', 'discount_amount', 'discount_input',
)


def _number(value, field):
    import math
    try:
        if isinstance(value, bool):
            raise ValueError
        number = float(value) if value is not None else 0.0
        if not math.isfinite(number) or number < 0:
            raise ValueError
    except (TypeError, ValueError, OverflowError):
        frappe.throw(field + ' must be a finite non-negative number.')
    return number


def _save_payload(data):
    if isinstance(data, str):
        data = frappe.parse_json(data)
    if not isinstance(data, dict):
        frappe.throw('data must be a JSON object.')
    unknown = set(data) - set(WRITE_HEADERS) - {'name', 'modified', 'requestid', 'products'}
    if unknown:
        frappe.throw('Unsupported fields: ' + ', '.join(sorted(unknown)))
    requestid = data.get('requestid')
    if not isinstance(requestid, str) or not requestid.strip() or len(requestid) > 140:
        frappe.throw('requestid is required, maximum 140 characters.')
    for field in ('name', 'modified', *WRITE_HEADERS):
        if field not in ('disabled', 'min_qty', 'max_qty', 'min_sales_value'):
            value = data.get(field)
            if value is not None and not isinstance(value, str):
                frappe.throw(field + ' must be a string.')
    if not isinstance(data.get('description'), str) or not data['description'].strip():
        frappe.throw('description is required.')
    if data.get('promotion_scope') not in ('ITEM', 'CATEGORY', 'BRAND', 'WHOLE BILL'):
        frappe.throw('Select a valid promotion_scope.')
    rows = data.get('products')
    if not isinstance(rows, list) or not rows or len(rows) > 1000:
        frappe.throw('products must contain 1 to 1000 rows.')
    return data


def _prepare_product(values, scope):
    from frappe.utils import flt
    from retail.promotions.promo_price import get_item_for_promo_price
    if not isinstance(values, dict) or set(values) - set(WRITE_PRODUCT_FIELDS):
        frappe.throw('Unsupported product fields.')
    row = frappe._dict({key: value for key, value in values.items() if value is not None})
    for field in ('name', 'item', 'item_group', 'brand', 'barcode', 'uom', 'price_list', 'discount_input'):
        if field in row and not isinstance(row[field], str):
            frappe.throw(field + ' must be a string.')
    target = {'ITEM': 'item', 'CATEGORY': 'item_group', 'BRAND': 'brand'}.get(scope)
    if any(row.get(field) for field in ('item', 'item_group', 'brand') if field != target):
        frappe.throw('Only the selected promotion scope target is allowed.')
    if target and not row.get(target):
        frappe.throw(target + ' is required for ' + scope + ' promotions.')
    row.qty = _number(row.get('qty', 1), 'qty')
    row.max_qty = _number(row.get('max_qty'), 'max_qty')
    if scope == 'ITEM' and row.qty <= 0:
        frappe.throw('Item qty must be greater than zero.')
    for field in ('promo_price_excluding_tax', 'promo_price_including_tax', 'discount_percent', 'discount_amount'):
        row[field] = _number(row.get(field), field)
    fixed = bool(row.promo_price_excluding_tax or row.promo_price_including_tax)
    percent, amount = row.discount_percent, row.discount_amount
    if fixed and (percent or amount):
        frappe.throw('Use a fixed promo price or a discount, not both.')
    if not fixed and not percent and not amount:
        frappe.throw('Enter a promo price, discount_percent or discount_amount.')
    if percent > 100:
        frappe.throw('discount_percent cannot exceed 100.')
    if row.get('discount_input') not in (None, '', 'Percent', 'Amount'):
        frappe.throw('Invalid discount_input.')
    if percent and amount and not row.get('discount_input'):
        frappe.throw('Set discount_input when supplying both discount fields.')
    source = row.get('discount_input') or ('Percent' if percent else 'Amount' if amount else '')
    if (source == 'Percent' and not percent) or (source == 'Amount' and not amount):
        frappe.throw('discount_input must match a non-zero discount.')
    if scope == 'ITEM':
        item = frappe.get_doc('Item', row.item)
        item.check_permission('read')
        if item.disabled or item.has_variants:
            frappe.throw('Select an enabled item without variants.')
        if row.get('barcode'):
            matches = []
            if row.barcode == item.get('custom_barcode'):
                matches.append(item.stock_uom)
            matches.extend(b.uom or item.stock_uom for b in item.get('barcodes') or []
                           if b.barcode == row.barcode)
            matches.extend(frappe.get_all('Retail Packing Detail', filters={
                'parent': item.name, 'parenttype': 'Item',
                'parentfield': 'custom_retail_packing_detail', 'barcode': row.barcode}, pluck='uom'))
            if not matches or (row.get('uom') and row.uom not in matches):
                frappe.throw('Barcode does not belong to the selected item/UOM.')
            if not row.get('uom'):
                if len(set(matches)) != 1:
                    frappe.throw('Barcode matches multiple UOMs; supply uom.')
                row.uom = matches[0]
        context = get_item_for_promo_price(item_code=row.item, uom=row.get('uom'),
                                          barcode=row.get('barcode'), price_list=row.get('price_list'))
        for field in ('uom', 'barcode', 'price_list', 'current_price', 'current_price_including_tax', 'vat_rate'):
            row[field] = context[field]
        row.current_price *= row.qty
        row.current_price_including_tax *= row.qty
        factor = 1 + row.vat_rate / 100
        exclusive, inclusive = row.promo_price_excluding_tax, row.promo_price_including_tax
        if exclusive and inclusive and abs(flt(exclusive * factor, 2) - inclusive) > 0.011:
            frappe.throw('Inclusive and exclusive promo prices do not match the item VAT rate.')
        if exclusive and not inclusive:
            row.promo_price_including_tax = flt(exclusive * factor, 2)
        elif inclusive and not exclusive:
            row.promo_price_excluding_tax = flt(inclusive / factor, 2)
    else:
        if row.get('barcode'):
            frappe.throw('barcode is only supported for ITEM promotions.')
        if amount:
            frappe.throw('discount_amount requires an ITEM promotion.')
        if target:
            frappe.get_doc({'CATEGORY': 'Item Group', 'BRAND': 'Brand'}[scope], row[target]).check_permission('read')
    if percent and amount:
        expected = row.get('current_price_including_tax', 0) * percent / 100
        if abs(flt(expected, 2) - amount) > 0.011:
            frappe.throw('Discount percentage and amount do not match.')
    row.discount_input = source
    row.promo_price = row.pop('promo_price_excluding_tax')
    return row


@frappe.whitelist(methods=['POST'])
def save_promo_price(data=None):
    """Create/update a promotion atomically, retaining durable retry receipts."""
    import hashlib
    import json
    from frappe.utils import get_datetime
    _access()
    data = _save_payload(data)
    updating = bool(data.get('name'))
    frappe.has_permission('Promo Price', 'write' if updating else 'create', throw=True)
    key = hashlib.sha256((frappe.session.user + '\0' + data['requestid']).encode()).hexdigest()
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    lock = frappe.cache.lock('promo-price-save:' + key, timeout=300, blocking_timeout=10)
    if not lock.acquire():
        frappe.throw('Request is being saved. Retry with the same requestid.')
    frappe.db.after_commit.add(lock.release)
    frappe.db.after_rollback.add(lock.release)
    # A locking read sees the latest committed receipt, even after waiting.
    receipt = frappe.db.get_value('Promo Price API Request', key,
        ['promo_price', 'request_digest', 'response_json'], as_dict=True, for_update=True)
    if receipt:
        doc = frappe.get_doc('Promo Price', receipt.promo_price)
        doc.check_permission('read')
        doc.check_permission('write' if updating else 'create')
        if receipt.request_digest != digest:
            frappe.throw('requestid was already used with different data.')
        result = json.loads(receipt.response_json)
        result['reused'] = True
        return result
    if updating:
        doc = frappe.get_doc('Promo Price', data['name'], for_update=True)
        doc.check_permission('read')
        doc.check_permission('write')
        try:
            expected = get_datetime(data['modified']) if data.get('modified') else None
        except (TypeError, ValueError, OverflowError):
            expected = None
        if expected != get_datetime(doc.modified):
            frappe.throw('This promotion has changed. Reload and send its latest modified timestamp.',
                         frappe.TimestampMismatchError)
        if data['description'] != doc.description:
            frappe.throw('Keep the existing description when updating this promotion.')
    else:
        if data.get('modified'):
            frappe.throw('modified is only used for updates.')
        doc = frappe.new_doc('Promo Price')
    old_rows = {row.name for row in doc.get('products') or []}
    for field in WRITE_HEADERS:
        # Full replacement semantics; omitted optional fields reset to defaults.
        doc.set(field, data.get(field))
    doc.disabled = _integer(data.get('disabled', 0), 'disabled', 0, 1)
    for field in ('min_qty', 'max_qty', 'min_sales_value'):
        doc.set(field, _number(data.get(field), field))
    if doc.min_qty and doc.max_qty and doc.max_qty < doc.min_qty:
        frappe.throw('max_qty must be greater than or equal to min_qty.')
    if doc.priority:
        _integer(doc.priority, 'priority', 1, 20)
    if doc.company:
        frappe.get_doc('Company', doc.company).check_permission('read')
    if doc.warehouse:
        warehouse = frappe.get_doc('Warehouse', doc.warehouse)
        warehouse.check_permission('read')
        if warehouse.disabled or warehouse.is_group or (doc.company and warehouse.company != doc.company):
            frappe.throw('Select an enabled leaf warehouse belonging to the company.')
    products, seen = [], set()
    for values in data['products']:
        row = _prepare_product(values, doc.promotion_scope)
        if row.get('name'):
            if row.name not in old_rows or row.name in seen:
                frappe.throw('Product row name must belong to this promotion and occur once.')
            seen.add(row.name)
        products.append(row)
    doc.set('products', products)
    if updating:
        doc.save()
    else:
        doc.insert()
    result = dict(name=doc.name, modified=str(doc.modified), requestid=data['requestid'],
                  created=not updating, reused=False)
    frappe.get_doc(dict(doctype='Promo Price API Request', name=key,
        user=frappe.session.user, promo_price=doc.name, request_digest=digest,
        response_json=json.dumps(result))).insert(ignore_permissions=True)
    return result
