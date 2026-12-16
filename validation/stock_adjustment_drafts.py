"""Stock Entry draft verification; all test documents are rolled back."""
import copy
import json
import os
import uuid
from unittest.mock import Mock, patch

import frappe


def run():
    from retail.api.stock_adjustment import create_draft, update_draft, get_draft, get_stock_adjustments
    before = {dt: frappe.db.count(dt) for dt in ('Stock Entry', 'Stock Ledger Entry', 'GL Entry')}
    tag = 'VERIFY-ADJUSTMENT-' + uuid.uuid4().hex
    base = dict(requestid=tag, company='nesto', stock_entry_type='Material Receipt',
                set_posting_time=1, posting_date='2026-12-14', posting_time='18:00:00',
                to_warehouse='Stores - N', items=[dict(item_code='I-30', item_name='App display name',
                    barcode='BC0028290', qty=5, basic_rate=10)])
    try:
        created = create_draft(copy.deepcopy(base))
        doc = get_draft(created['name'])
        assert doc['docstatus'] == 0
        assert doc['purpose'] == 'Material Receipt'
        assert doc['items'][0]['qty'] == 5
        assert doc['items'][0]['item_name'] == frappe.db.get_value('Item', 'I-30', 'item_name')
        assert doc['items'][0]['barcode'] == 'BC0028290'
        assert doc['items'][0]['expense_account']
        assert doc['items'][0]['conversion_factor'] == 1
        assert create_draft(copy.deepcopy(base))['reused']
        changed = copy.deepcopy(base)
        changed['items'][0]['qty'] = 6
        try:
            create_draft(changed)
        except frappe.ValidationError:
            pass
        else:
            raise AssertionError('Changed retry accepted')
        changed.update(name=created['name'], modified=str(doc['modified']), requestid=tag + '-update')
        update_draft(changed)
        assert get_draft(created['name'])['items'][0]['qty'] == 6
        assert get_draft(created['name'])['items'][0]['barcode'] == 'BC0028290'
        assert update_draft(changed)['reused']
        stale = copy.deepcopy(changed)
        stale['requestid'] += '-stale'
        try:
            update_draft(stale)
        except frappe.TimestampMismatchError:
            pass
        else:
            raise AssertionError('Stale update accepted')
        issue = copy.deepcopy(base)
        issue.update(requestid=tag + '-issue', stock_entry_type='Material Issue', from_warehouse='Stores - N')
        issue.pop('to_warehouse')
        issue['items'][0].pop('basic_rate')
        issue_doc = get_draft(create_draft(issue)['name'])
        assert issue_doc['docstatus'] == 0 and issue_doc['purpose'] == 'Material Issue'
        warehouses = frappe.get_all('Warehouse', filters={'company':'nesto','disabled':0,'is_group':0,
            'name':['!=','Stores - N']}, pluck='name', limit=1)
        assert warehouses, 'Transfer fixture needs a second warehouse'
        transfer = copy.deepcopy(issue)
        transfer.update(requestid=tag + '-transfer', stock_entry_type='Material Transfer', to_warehouse=warehouses[0])
        transfer_doc = get_draft(create_draft(transfer)['name'])
        assert transfer_doc['docstatus'] == 0 and transfer_doc['purpose'] == 'Material Transfer'
        listed = get_stock_adjustments(company='nesto', docstatus='[0]', page_length='100')
        assert created['name'] in [d['name'] for d in listed['stock_adjustments']]
        submitted = frappe.get_all('Stock Entry', filters={'docstatus':1,'purpose':'Material Receipt',
            'custom_is_van_stock_entry':0}, pluck='name', limit=1)
        if submitted:
            blocked = copy.deepcopy(changed)
            blocked.update(name=submitted[0], requestid=tag + '-submitted')
            try:
                update_draft(blocked)
            except frappe.ValidationError:
                pass
            else:
                raise AssertionError('Submitted edit accepted')
        for dt in ('Stock Ledger Entry', 'GL Entry'):
            assert frappe.db.count(dt) == before[dt]
        print(json.dumps(dict(receipt=True, issue=True, transfer=True, update=True, read=True,
            list=True, retries=True, stale_rejected=True, submitted_check=bool(submitted),
            expense_account_resolved=True, ledgers_unchanged=True)))
    finally:
        frappe.db.rollback()
    assert frappe.db.count('Stock Entry') == before['Stock Entry']
    print('All test drafts rolled back.')


if __name__ == '__main__':
    os.chdir('/home/adler/frappe-bench/sites')
    frappe.init(site='retail-test.localhost')
    frappe.connect()
    frappe.set_user('Administrator')
    try:
        # Simulated requests share one rollback transaction; stub only the mutex.
        with patch.object(frappe.cache, 'lock', return_value=Mock(acquire=Mock(return_value=True))):
            run()
    finally:
        frappe.db.rollback()
        frappe.destroy()
