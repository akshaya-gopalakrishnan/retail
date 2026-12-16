"""Real ERP draft checks, rolled back without submitting stock transactions."""
import copy
import json
import os
import uuid
from unittest.mock import Mock, patch

import frappe


def run():
    from retail.api.stock_reconciliation import create_draft, update_draft, get_draft
    from erpnext.stock.doctype.stock_reconciliation.stock_reconciliation import get_difference_account

    tag = 'VERIFY-STOCK-TAKE-' + uuid.uuid4().hex
    base = dict(requestid=tag, company='nesto', purpose='Stock Reconciliation',
                set_posting_time=1, posting_date='2026-12-14', posting_time='17:50:20',
                set_warehouse='Stores - N', items=[dict(item_code='I-30', qty=493)])
    before = {dt: frappe.db.count(dt) for dt in ('Stock Ledger Entry', 'GL Entry', 'Stock Reconciliation')}
    try:
        created = create_draft(copy.deepcopy(base))
        assert created['docstatus'] == 0
        doc = get_draft(created['name'])
        assert doc['items'][0]['qty'] == 493
        assert doc['items'][0]['current_qty'] == 488
        assert doc['expense_account'] == get_difference_account('Stock Reconciliation', 'nesto')
        assert not any(k.startswith('custom_stock_take_api_') for k in doc)
        assert create_draft(copy.deepcopy(base))['reused'] is True
        changed = copy.deepcopy(base)
        changed['items'][0]['qty'] = 494
        try:
            create_draft(changed)
        except frappe.ValidationError:
            pass
        else:
            raise AssertionError('Changed retry accepted')
        changed.update(name=created['name'], modified=str(doc['modified']), requestid=tag + '-update')
        updated = update_draft(changed)
        assert updated['docstatus'] == 0
        assert update_draft(changed)['reused'] is True
        assert get_draft(created['name'])['items'][0]['qty'] == 494
        stale = copy.deepcopy(changed)
        stale['requestid'] += '-stale'
        try:
            update_draft(stale)
        except frappe.TimestampMismatchError:
            pass
        else:
            raise AssertionError('Stale update accepted')
        opening = copy.deepcopy(base)
        opening.update(requestid=tag + '-opening', purpose='Opening Stock')
        opened = create_draft(opening)
        opening_doc = get_draft(opened['name'])
        assert opening_doc['expense_account'] == get_difference_account('Opening Stock', 'nesto')
        assert opened['docstatus'] == 0
        submitted = get_draft('SR-1')
        assert submitted['docstatus'] == 1
        blocked = copy.deepcopy(base)
        blocked.update(name='SR-1', modified=str(submitted['modified']), requestid=tag + '-submitted')
        try:
            update_draft(blocked)
        except frappe.ValidationError:
            pass
        else:
            raise AssertionError('Submitted document update accepted')
        zero = copy.deepcopy(base)
        zero['requestid'] = tag + '-zero'
        zero['items'][0]['qty'] = 0
        zero_doc = get_draft(create_draft(zero)['name'])
        assert zero_doc['items'][0]['qty'] == 0
        assert zero_doc['items'][0]['current_qty'] == 488
        for dt in ('Stock Ledger Entry', 'GL Entry'):
            assert frappe.db.count(dt) == before[dt], dt
        print(json.dumps(dict(create=True, update=True, read=True, duplicate_retry=True,
            changed_retry_rejected=True, stale_update_rejected=True, opening_account=True,
            submitted_update_rejected=True, zero_count=True,
            stock_ledger_unchanged=True, gl_unchanged=True)))
    finally:
        frappe.db.rollback()
    assert frappe.db.count('Stock Reconciliation') == before['Stock Reconciliation']
    print('All test drafts rolled back.')


if __name__ == '__main__':
    os.chdir('/home/adler/frappe-bench/sites')
    frappe.init(site='retail-test.localhost')
    frappe.connect()
    frappe.set_user('Administrator')
    try:
        # Repeated requests share this rollback transaction. Stub only the Redis
        # mutex, which normally releases at the end of each HTTP transaction.
        with patch.object(frappe.cache, 'lock', return_value=Mock(acquire=Mock(return_value=True))):
            run()
    finally:
        frappe.db.rollback()
        frappe.destroy()
