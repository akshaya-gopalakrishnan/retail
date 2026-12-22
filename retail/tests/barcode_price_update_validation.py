"""Native database verification; rolls back all price, audit and receipt writes."""
import uuid
from unittest.mock import patch

import frappe
from retail.api.barcode_price import get_prices, update_prices
from retail.domains.item import barcode_price_update as writer


def run(barcode='83848392'):
    before = get_prices(barcode)
    item_code = before['item_code']
    before_item = frappe.get_doc('Item', item_code).as_dict()
    before_prices = frappe.get_all('Item Price', filters={'item_code': item_code}, fields=['*'], order_by='name')
    locks = []
    real_lock = frappe.cache.lock

    def track_lock(*args, **kwargs):
        lock = real_lock(*args, **kwargs)
        locks.append(lock)
        return lock

    def call(request_id, **kwargs):
        # Simulate request-end lock release without committing the test transaction.
        with patch.object(frappe.cache, 'lock', side_effect=track_lock):
            try:
                return update_prices(request_id, barcode, **kwargs)
            finally:
                if locks and locks[-1].owned():
                    locks[-1].release()

    request_id = 'validation-' + uuid.uuid4().hex
    try:
        result = call(request_id, selling=dict(rate=21, includes_vat=True),
                      purchase=dict(rate=10, includes_vat=False))
        assert result['status'] == 'updated', result
        assert result['selling']['exclusive_rate'] == 20, result
        assert result['selling']['inclusive_rate'] == 21, result
        assert result['purchase']['exclusive_rate'] == 10, result
        assert result['default_supplier'] == before['default_supplier']
        assert result['audit_ids']
        saved = frappe.get_doc('Item', item_code)
        assert saved.custom_sales_net_rate == 20
        assert saved.custom_purchase_net_rate == 10
        assert frappe.db.get_value('Item Price', dict(item_code=item_code,
            price_list='Standard Selling', uom=before['uom']), 'price_list_rate') == 20
        replay = call(request_id, selling=dict(rate=21, includes_vat=True),
                      purchase=dict(rate=10, includes_vat=False))
        assert replay['reused'] and replay['audit_ids'] == result['audit_ids']
        # A packing scan updates its own UOM without changing unit or sibling prices.
        packing = next(p for p in saved.custom_retail_packing_detail if not p.disabled and p.barcode)
        unit_before = get_prices(barcode)
        pack_before = get_prices(packing.barcode)
        with patch.object(frappe.cache, 'lock', side_effect=track_lock):
            try:
                packed = update_prices(request_id + '-packing', packing.barcode,
                    selling=dict(rate=105, includes_vat=True))
            finally:
                if locks[-1].owned():
                    locks[-1].release()
        assert packed['selling']['exclusive_rate'] == 100, packed
        assert packed['purchase'] == pack_before['purchase']
        assert get_prices(barcode)['selling'] == unit_before['selling']
        # Disabled automatic packing calculation preserves the explicit pack price.
        with patch.object(writer, 'packing_price_calculation_enabled', return_value=False):
            call(request_id + '-manual', selling=dict(rate=22, includes_vat=False))
        assert get_prices(packing.barcode)['selling']['exclusive_rate'] == 100
        # Enabled automatic calculation scales pack prices from the new unit rate.
        with patch.object(writer, 'packing_price_calculation_enabled', return_value=True):
            call(request_id + '-automatic', selling=dict(rate=20, includes_vat=False))
        assert get_prices(packing.barcode)['selling']['exclusive_rate'] == 20 * packing.conversion_factor
        try:
            call(request_id, selling=dict(rate=22, includes_vat=True))
        except frappe.ValidationError:
            pass
        else:
            raise AssertionError('Changed request_id payload was accepted')
        partial = call(request_id + '-partial', purchase=dict(rate=0, includes_vat=False))
        assert partial['purchase']['exclusive_rate'] == 0
        assert partial['selling']['exclusive_rate'] == 20
        assert call(request_id, selling=dict(rate=21, includes_vat=True),
                    purchase=dict(rate=10, includes_vat=False))['purchase']['exclusive_rate'] == 10
        # Failure after a successful first-side write must restore all writes.
        original_write = writer._write

        def fail_second(*args, **kwargs):
            if args[2] == 'purchase':
                raise RuntimeError('Injected purchase failure')
            return original_write(*args, **kwargs)

        with patch.object(writer, '_write', side_effect=fail_second):
            try:
                call(request_id + '-failure', selling=dict(rate=99, includes_vat=False),
                     purchase=dict(rate=77, includes_vat=False))
            except RuntimeError:
                pass
            else:
                raise AssertionError('Injected failure did not raise')
        restored = get_prices(barcode)
        assert restored['selling']['exclusive_rate'] == 20, restored
        assert restored['purchase']['exclusive_rate'] == 0, restored
        return dict(status='passed', checks=['master_and_price_lists', 'vat', 'supplier',
            'audit', 'idempotent_replay', 'changed_payload_rejected', 'partial_update',
            'explicit_zero', 'original_response_replayed', 'atomic_failure_rollback',
            'packing_only_update', 'automatic_packing_enabled_and_disabled'], rolled_back=True)
    finally:
        frappe.db.rollback()
        frappe.clear_document_cache('Item', item_code)
        assert frappe.get_doc('Item', item_code).as_dict() == before_item
        assert frappe.get_all('Item Price', filters={'item_code': item_code}, fields=['*'], order_by='name') == before_prices
