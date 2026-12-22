"""Atomic barcode price writes. No commits: Frappe owns the request transaction."""

import hashlib
import json
import math

import frappe
from frappe.utils import flt, getdate

from retail.api import barcode_price as lookup
from retail.domains.item import rate_audit
from retail.domains.item.item_price_sync import (
    _clear_item_price, sync_item_price, sync_item_master_margin,
)
from retail.domains.purchase.price_history import lock_item
from retail.retail_app.doctype.retail_settings.retail_settings import packing_price_calculation_enabled

RECEIPT = 'Barcode Price API Request'


def install():
    frappe.reload_doc('retail_app', 'doctype', 'barcode_price_api_request')


def _payload(request_id, barcode, selling, purchase):
    for label, value in (('request_id', request_id), ('barcode', barcode)):
        if not isinstance(value, str) or not value.strip() or len(value.strip()) > 140:
            frappe.throw(f'{label} must be a nonempty string of at most 140 characters.')
    data = dict(request_id=request_id.strip(), barcode=barcode.strip())
    for side, value in (('selling', selling), ('purchase', purchase)):
        if value is None:
            continue
        if isinstance(value, str):
            value = frappe.parse_json(value)
        if not isinstance(value, dict) or set(value) != {'rate', 'includes_vat'}:
            frappe.throw(f'{side} must contain only rate and includes_vat.')
        rate = value['rate']
        if isinstance(rate, bool) or not isinstance(rate, (int, float)) or not math.isfinite(rate) or not 0 <= rate <= 999999999999.99:
            frappe.throw(f'{side}.rate must be a finite JSON number between 0 and 999999999999.99.')
        if not isinstance(value['includes_vat'], bool):
            frappe.throw(f'{side}.includes_vat must be a boolean.')
        data[side] = dict(rate=rate, includes_vat=value['includes_vat'])
    if not any(side in data for side in ('selling', 'purchase')):
        frappe.throw('Send selling, purchase, or both.')
    return data


def update(request_id, barcode, selling=None, purchase=None):
    if frappe.session.user == 'Guest':
        frappe.throw('Authentication is required.', frappe.AuthenticationError)
    rate_audit._require_price_manager()
    from retail.mobile_app_settings import require_workspace
    require_workspace('mobile:stock_lookup.update_price')
    data = _payload(request_id, barcode, selling, purchase)
    # Preflight all existing lookup, company, supplier, and mobile permissions.
    current = lookup.get_prices(data['barcode'])
    item, uom, factor, packing = lookup._resolve(data['barcode'])
    item.check_permission('write')
    key = hashlib.sha256((frappe.session.user + '\0' + data['request_id']).encode()).hexdigest()
    # Include the server-resolved Company so changing user defaults cannot replay across companies.
    digest = hashlib.sha256(json.dumps({**data, 'company': current['company']},
        sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    lock = frappe.cache.lock('barcode-price-update:' + key, timeout=300, blocking_timeout=10)
    if not lock.acquire():
        frappe.throw('Request is being processed. Retry with the same request_id.')
    def release_lock():
        if lock.owned():
            lock.release()
    frappe.db.after_commit.add(release_lock)
    frappe.db.after_rollback.add(release_lock)
    frappe.db.savepoint('barcode_price_update')
    try:
        receipt = frappe.db.get_value(RECEIPT, key,
            ['item', 'request_digest', 'response_json'], as_dict=True, for_update=True)
        if receipt:
            if receipt.request_digest != digest or receipt.item != item.name:
                frappe.throw('request_id was already used with different data or barcode mapping.')
            result = json.loads(receipt.response_json)
            result['reused'] = True
            return result
        lock_item(item.name)
        # Refresh after taking the Item lock, including the barcode and packing mapping.
        item, uom, factor, packing = lookup._resolve(data['barcode'])
        if item.name != current['item_code']:
            frappe.throw('Barcode mapping changed. Retry the lookup before updating.')
        item.check_permission('write')
        current = lookup.get_prices(data['barcode'])
        frappe.get_doc(dict(doctype=RECEIPT, name=key, user=frappe.session.user,
            item=item.name, request_digest=digest, response_json='{}')).insert(ignore_permissions=True)
        audits = []
        for side in ('selling', 'purchase'):
            if side not in data:
                continue
            price_list = 'Standard Selling' if side == 'selling' else 'Standard Buying'
            listed = frappe.get_doc('Price List', price_list)
            listed.check_permission('read')
            if not listed.enabled or not listed.get('selling' if side == 'selling' else 'buying'):
                frappe.throw(f'{price_list} is disabled or has the wrong price type.')
            if listed.currency != current['currency']:
                frappe.throw(f'{price_list} currency must match the default Company currency.')
            vat = current[side]['vat_percent']
            state = _state(data[side], vat)
            if uom == item.stock_uom:
                targets = [(None, uom, 1, state)]
                if packing_price_calculation_enabled(side):
                    for row in item.get('custom_retail_packing_detail') or []:
                        if row.disabled or row.uom == item.stock_uom:
                            continue
                        if not row.uom or flt(row.conversion_factor) <= 0:
                            frappe.throw('Enabled packing has an invalid UOM conversion factor.')
                        mode = row.get(f'{side}_vat_mode') == 'Including VAT'
                        entry = state['gross'] if mode else state['net']
                        derived = _state(dict(rate=entry * flt(row.conversion_factor), includes_vat=mode), vat)
                        targets.append((row, row.uom, flt(row.conversion_factor), derived))
            else:
                if not packing:
                    frappe.throw('Create an enabled Retail Packing Detail for this UOM before updating prices.')
                targets = [(packing, uom, factor, state)]
            seen = set()
            for row, target_uom, target_factor, target_state in targets:
                if target_uom in seen:
                    frappe.throw('Multiple enabled packings use the same UOM. Correct the packing setup.')
                seen.add(target_uom)
                _check_price(item.name, price_list, target_uom, stock_uom=item.stock_uom)
                audits.append(_write(item, row, side, target_state, vat, price_list,
                    target_uom, target_factor, data, current['company'], key))
        sync_item_master_margin(item.name)
        frappe.clear_document_cache('Item', item.name)
        result = dict(status='updated', request_id=data['request_id'], reused=False,
                      audit_ids=audits, **lookup.get_prices(data['barcode']))
        frappe.db.set_value(RECEIPT, key, 'response_json', frappe.as_json(result))
        return result
    except Exception:
        frappe.db.rollback(save_point='barcode_price_update')
        frappe.clear_document_cache('Item', item.name)
        raise


def _state(value, vat):
    rate = value['rate']
    if value['includes_vat']:
        return rate_audit._make_rate_state(rate / (1 + vat / 100), vat, rate)
    return rate_audit._make_rate_state(rate, vat)


def _check_price(item_code, price_list, uom, stock_uom=None):
    # Existing sync helpers intentionally bypass permissions; enforce them here first.
    rows = frappe.get_all('Item Price', filters=dict(item_code=item_code, price_list=price_list, uom=uom),
                          fields=['*'])
    if uom == stock_uom and frappe.db.exists('Item Price', {
        'item_code': item_code, 'price_list': price_list, 'uom': ['is', 'not set'],
    }):
        frappe.throw(f'{price_list} has a blank-UOM price for {item_code}. Set its stock UOM before updating.')
    if len(rows) > 1:
        frappe.throw(f'Multiple Item Prices for {item_code} / {price_list} / {uom}.')
    if not rows:
        frappe.has_permission('Item Price', 'create', throw=True)
        return
    row = rows[0]
    frappe.get_doc('Item Price', row.name).check_permission('write')
    if any(row.get(field) for field in ('supplier', 'customer', 'batch_no', 'valid_upto', 'reference', 'note')) or (
        row.get('valid_from') and getdate(row.valid_from) != getdate(row.creation)
    ) or flt(row.get('packing_unit')) > 1:
        frappe.throw(f'Item Price {row.name} has specific conditions. Review it before changing the maintained price.')


def _write(item, packing, side, state, vat, price_list, uom, factor, data, company, receipt_name):
    direction = 'Selling' if side == 'selling' else 'Purchase'
    source = dict(doctype=RECEIPT, name=receipt_name, company=company)
    # Record the selling revision before changing the master, preserving its before-image.
    if state['net'] == 0:
        _clear_item_price(item.name, uom, price_list)
    else:
        sync_item_price(item, price_list, state['net'], uom=uom, source=source)
    if packing is None:
        old = rate_audit._get_item_rate_state(item, direction)
        values = rate_audit._get_item_update_values(direction, state)
        item.update(values)
        frappe.db.set_value('Item', item.name, values)
    else:
        from retail.domains.item.vat_pricing import _get_packing_vat_status
        old = dict(net=flt(packing.get(f'{side}_net_rate')),
                   gross=flt(packing.get(f'{side}_gross_rate')),
                   vat=flt(packing.get(f'{side}_vat_amount')))
        mode = 'Including VAT' if data[side]['includes_vat'] else 'Excluding VAT'
        values = {f'{side}_rate': state['gross'] if mode == 'Including VAT' else state['net'],
            f'{side}_vat_mode': mode, f'{side}_vat_rate': vat,
            f'{side}_net_rate': state['net'], f'{side}_gross_rate': state['gross'],
            f'{side}_vat_amount': state['vat'],
            f'{side}_vat_status': _get_packing_vat_status(mode, vat, packing.get(f'{side}_vat_confirmed'))}
        packing.update(values)
        values['packing_margin'] = flt(flt(packing.get('selling_net_rate')) - flt(packing.get('purchase_net_rate')), 2)
        frappe.db.set_value('Retail Packing Detail', packing.name, values)
        # Touch the parent so Item incremental downloads see packing-only edits.
        frappe.db.set_value('Item', item.name, 'modified', frappe.utils.now())
    audit = rate_audit._insert_audit_log(item=item.name, action='Update', direction=direction,
        old=old, new=state, vat_basis='Including VAT' if data[side]['includes_vat'] else 'Excluding VAT',
        vat_rate=vat, source_doctype=RECEIPT, source_name=receipt_name,
        source_row=packing.name if packing else None, uom=uom, conversion_factor=factor,
        remarks=f'Barcode price API; barcode={data["barcode"]}; request_id={data["request_id"]}')
    return audit.name
