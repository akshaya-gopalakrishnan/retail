"""Barcode price lookup and audited updates for authenticated app users."""

import frappe
import frappe.defaults
from frappe.utils import cint, flt, today


@frappe.whitelist(methods=['POST'])
def update_prices(request_id, barcode, selling=None, purchase=None):
    from retail.domains.item.barcode_price_update import update
    return update(request_id, barcode, selling=selling, purchase=purchase)


@frappe.whitelist(methods=['GET', 'POST'])
def get_prices(barcode):
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:stock_lookup')
    frappe.has_permission('Item', 'read', throw=True)
    frappe.has_permission('Item Price', 'read', throw=True)
    # This endpoint always exposes buying costs, not just retail prices.
    frappe.has_permission('Purchase Invoice', 'read', throw=True)
    if not isinstance(barcode, str) or not barcode.strip() or len(barcode.strip()) > 140:
        frappe.throw('barcode must be a nonempty string of at most 140 characters.')
    barcode = barcode.strip()
    item, uom, factor, packing = _resolve(barcode, allow_inactive=True)
    company = frappe.defaults.get_user_default('Company')
    if not company:
        frappe.throw('Set a default Company for this API user.')
    frappe.get_doc('Company', company).check_permission('read')
    currency = frappe.db.get_value('Company', company, 'default_currency')
    from retail.domains.transactions.vat import get_transaction_item_vat_rate

    result = dict(item_code=item.name, item_name=item.item_name, barcode=barcode,
                  item_group=item.get('item_group'), brand=item.get('brand'),
                  disabled=cint(item.get('disabled')),
                  uom=uom, conversion_factor=factor, currency=currency, company=company,
                  default_supplier=None if item.get('_barcode_deleted') else _default_supplier(item, company))
    if item.get('_barcode_deleted'):
        result.update(disabled=1, current_qty=0, default_supplier=None)
        for side in ('selling', 'purchase'):
            result[side] = dict(exclusive_rate=None, inclusive_rate=None,
                                vat_percent=None, source=None, status='missing_price')
        return result
    result['current_qty'] = _current_qty(item.name, company, factor)
    for side, price_list, parent in (
        ('selling', 'Standard Selling', 'Sales Invoice'),
        ('purchase', 'Standard Buying', 'Purchase Invoice'),
    ):
        rate, source = _rate(item, uom, packing, side, price_list, currency)
        vat = get_transaction_item_vat_rate(item.name, parent_doctype=parent,
                                           company=company, throw=True)
        result[side] = dict(exclusive_rate=rate,
            inclusive_rate=flt(rate * (1 + vat / 100), 2) if rate is not None else None,
            vat_percent=vat, source=source,
            status='available' if rate is not None else 'missing_price')
    return result


def _current_qty(item_code, company, factor):
    warehouses = frappe.get_list('Warehouse', filters={'company': company, 'is_group': 0},
                                pluck='name', limit_page_length=0)
    if not warehouses:
        return 0.0
    balances = frappe.get_all('Bin', filters={'item_code': item_code,
                             'warehouse': ['in', warehouses]}, pluck='actual_qty',
                             limit_page_length=0)
    return sum(flt(qty) for qty in balances) / factor


def _default_supplier(item, company):
    supplier_id = next((row.get('default_supplier')
        for row in item.get('item_defaults') or []
        if row.get('company') == company), None)
    if not supplier_id:
        return None
    supplier = frappe.get_doc('Supplier', supplier_id)
    supplier.check_permission('read')
    supplier.apply_fieldlevel_read_permissions()
    return dict(supplier_id=supplier.name, supplier_name=supplier.get('supplier_name'),
                tax_id=supplier.get('tax_id'))


def _resolve(barcode, allow_inactive=False):
    matches = set()
    for row in frappe.get_all('Item', filters={'custom_barcode': barcode}, fields=['name', 'stock_uom']):
        matches.add((row.name, row.stock_uom))
    for row in frappe.get_all('Item Barcode', filters={'barcode': barcode, 'parenttype': 'Item'},
                              fields=['parent', 'uom']):
        matches.add((row.parent, row.uom or frappe.db.get_value('Item', row.parent, 'stock_uom')))
    for row in frappe.get_all('Retail Packing Detail',
            filters={'barcode': barcode, 'parenttype': 'Item'}, fields=['parent', 'uom', 'disabled']):
        if row.disabled:
            frappe.throw('This packing barcode is disabled.')
        matches.add((row.parent, row.uom))
    if not matches:
        if allow_inactive:
            deleted = _deleted_barcode(barcode)
            if deleted:
                return deleted
        frappe.throw('Barcode not found.', frappe.DoesNotExistError)
    if len(matches) != 1:
        frappe.throw('Barcode matches multiple items or UOMs. Correct the barcode mapping.')
    item_code, uom = matches.pop()
    item = frappe.get_doc('Item', item_code)
    item.check_permission('read')
    if (item.disabled and not allow_inactive) or item.has_variants:
        frappe.throw('Item is disabled or is a variant template.')
    packings = [p for p in item.get('custom_retail_packing_detail') or []
                if p.uom == uom and not p.disabled]
    if len(packings) > 1:
        frappe.throw('Multiple enabled packings use this UOM. Correct the packing setup.')
    packing = packings[0] if packings else None
    factor = 1 if uom == item.stock_uom else next(
        (flt(row.conversion_factor) for row in item.get('uoms') or [] if row.uom == uom), 0)
    if packing and uom != item.stock_uom:
        packing_factor = flt(packing.conversion_factor)
        if factor and factor != packing_factor:
            frappe.throw('Packing and Item UOM conversion factors do not match.')
        factor = packing_factor
    if not uom or factor <= 0:
        frappe.throw('Barcode has no valid UOM conversion factor.')
    return item, uom, factor, packing


def _deleted_barcode(barcode):
    """Resolve retained deletion snapshots only when no live barcode matches."""
    matches = {}
    seen = set()
    for row in frappe.get_all('Deleted Document', filters={'deleted_doctype': 'Item'},
            fields=['deleted_name', 'data'], order_by='creation desc', limit_page_length=0):
        if row.deleted_name in seen or frappe.db.exists('Item', row.deleted_name):
            continue
        seen.add(row.deleted_name)
        snapshot = frappe.parse_json(row.data)
        if not isinstance(snapshot, dict):
            continue
        uoms = set()
        if snapshot.get('custom_barcode') == barcode:
            uoms.add(snapshot.get('stock_uom'))
        for child in snapshot.get('barcodes') or []:
            if child.get('barcode') == barcode:
                uoms.add(child.get('uom') or snapshot.get('stock_uom'))
        for child in snapshot.get('custom_retail_packing_detail') or []:
            if child.get('barcode') == barcode:
                uoms.add(child.get('uom'))
        for uom in uoms:
            matches[(row.deleted_name, uom)] = snapshot
    if not matches:
        return None
    if len(matches) != 1:
        frappe.throw('Barcode matches multiple deleted items or UOMs. Correct the barcode mapping.')
    (name, uom), snapshot = next(iter(matches.items()))
    item = frappe.get_doc(dict(snapshot, doctype='Item', name=name))
    item.check_permission('read')
    item.disabled = 1
    item._barcode_deleted = True
    factor = 1 if uom == item.stock_uom else next(
        (flt(row.conversion_factor) for row in item.get('uoms') or [] if row.uom == uom), 0)
    packing = next((row for row in item.get('custom_retail_packing_detail') or []
                    if row.uom == uom), None)
    if packing and uom != item.stock_uom:
        factor = flt(packing.conversion_factor)
    if not uom or factor <= 0:
        frappe.throw('Barcode has no valid UOM conversion factor.')
    return item, uom, factor, packing


def _rate(item, uom, packing, side, price_list, currency):
    # Exact UOM first; blank UOM prices are only accepted for stock UOM.
    filters = {'item_code': item.name, 'price_list': price_list,
               'buying' if side == 'purchase' else 'selling': 1}
    rows = frappe.get_list('Item Price', filters=filters,
        fields=['name', 'uom', 'currency', 'price_list_rate', 'valid_from', 'valid_upto',
                'supplier', 'customer', 'batch_no', 'packing_unit'],
        order_by='valid_from desc, modified desc', limit_page_length=0)
    date = today()
    for candidate in (uom, '') if uom == item.stock_uom else (uom,):
        for row in rows:
            if (row.uom or '') != candidate or row.supplier or row.customer or row.batch_no:
                continue
            if flt(row.packing_unit) > 1:
                continue
            if row.valid_from and str(row.valid_from) > date:
                continue
            if row.valid_upto and str(row.valid_upto) < date:
                continue
            frappe.get_doc('Item Price', row.name).check_permission('read')
            if row.currency != currency:
                frappe.throw(f'{price_list} currency must match the default Company currency ({currency}).')
            return flt(row.price_list_rate), price_list
    field = 'custom_purchase_net_rate' if side == 'purchase' else 'custom_sales_net_rate'
    if uom == item.stock_uom:
        rate = item.get(field)
        return (flt(rate), 'Item Master') if rate is not None else (None, None)
    field = 'purchase_net_rate' if side == 'purchase' else 'selling_net_rate'
    rate = packing.get(field) if packing else None
    return (flt(rate), 'Retail Packing Detail') if rate is not None else (None, None)
