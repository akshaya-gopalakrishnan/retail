"""Rollback-only cross-creator list/edit/delete checks for the reported test user."""
import os,json
from unittest.mock import Mock,patch
import frappe
os.chdir('/home/adler/frappe-bench/sites');frappe.init(site='retail-test.localhost');frappe.connect()
from retail.api import purchase_invoice as api
try:
    frappe.set_user('vsdriver@gmail.com')
    result=api.get_my_purchase_invoices(page_length=100)
    print('LIVE_USER_READ_ONLY',json.dumps({'user':frappe.session.user,'total_count':result['total_count'],
        'page_count':len(result['invoices']),'draft_actions':[{k:r[k] for k in ('name','owner','can_edit','can_delete')} for r in result['invoices'] if r['docstatus']==0]}))
    assert result['total_count']>0
    assert any(r['owner']!=frappe.session.user for r in result['invoices'])
    assert all(not r['can_edit'] and not r['can_delete'] for r in result['invoices'] if r['docstatus']!=0)
    frappe.set_user('Administrator')
    with patch.object(frappe.cache,'lock',return_value=Mock(acquire=Mock(return_value=True))):
        created=api.save_purchase_invoice(data=dict(requestid='shared-edit-'+frappe.generate_hash(length=10),
            company='nesto',supplier='S-6',update_stock=0,items=[dict(item_code='I-1',qty=10,rate=25)]))
        original=frappe.get_doc('Purchase Invoice',created['name'])
        frappe.set_user('vsdriver@gmail.com')
        listed=api.get_my_purchase_invoices(search=original.name)
        entry=next(row for row in listed['invoices'] if row['name']==original.name)
        assert entry['owner']=='Administrator' and entry['can_edit']
        updated=api.update_purchase_invoice(original.name,data={'modified':str(entry['modified']),
            'remarks':'Cross-creator API test','items':[{'name':original.items[0].name,'qty':5,'rate':30,'amount':150}]})
        assert updated['name']==original.name and updated['action']=='Updated'
        assert updated['invoice']['owner']=='Administrator'
        assert updated['invoice']['items'][0]['qty']==5 and updated['invoice']['items'][0]['rate']==30
        assert updated['invoice']['items'][0]['name']==original.items[0].name
        assert abs(updated['invoice']['net_total']-150)<0.01
        try:api.update_purchase_invoice(original.name,data={'modified':str(entry['modified']),'remarks':'Stale edit'})
        except frappe.TimestampMismatchError:pass
        else:raise AssertionError('Stale update accepted')
        if entry['can_delete']:
            api.delete_my_purchase_invoice(original.name)
            assert not frappe.db.exists('Purchase Invoice',original.name)
            print('PASS cross-creator list, draft edit, totals, owner preservation, stale conflict, draft delete')
        else:
            # Native Delete denial must still block the real operation.
            try:api.delete_my_purchase_invoice(original.name)
            except frappe.PermissionError:pass
            else:raise AssertionError('Native Delete permission bypassed')
            frappe.set_user('Administrator')
            # This fixture is temporary; change its creator to test an authorized
            # cross-creator deletion without deleting any existing invoice.
            frappe.db.set_value('Purchase Invoice',original.name,'owner','pos.api@arabscale.com',update_modified=False)
            api.delete_my_purchase_invoice(original.name)
            assert not frappe.db.exists('Purchase Invoice',original.name)
            print('PASS cross-creator edit/delete, native Delete denial, owner preservation and stale-version rejection')
finally:
    frappe.db.rollback();frappe.destroy()
