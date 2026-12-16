"""Rollback-only return regression using the existing retail-test purchasing fixtures."""
import os
import frappe
from unittest.mock import patch, Mock
os.chdir('/home/adler/frappe-bench/sites')
frappe.init(site='retail-test.localhost'); frappe.connect(); frappe.set_user('Administrator')
from retail.api import purchase_invoice as api
try:
    payload=dict(requestid='return-test-'+frappe.generate_hash(length=10),company='nesto',supplier='S-6',
        posting_date=frappe.utils.nowdate(),update_stock=0,items=[
            dict(item_code='I-1',qty=q,rate=25,custom_item_barcode='RETURN-BARCODE-'+str(i))
            for i,q in enumerate((10,5,10))])
    with patch.object(frappe.cache,'lock',return_value=Mock(acquire=Mock(return_value=True))):
        saved=api.save_purchase_invoice(data=payload)
        source=frappe.get_doc('Purchase Invoice',saved['name'])
        source.submit()
        preview=api.get_purchase_return_data(source.name)
        assert [r['returnable_qty'] for r in preview['items']]==[10,5,10]
        assert preview['items'][0]['barcode'] == source.items[0].custom_item_barcode
        assert preview['items'][0]['barcode']
        request=dict(requestid='return-partial-'+frappe.generate_hash(length=10),purchase_invoice=source.name,
            items=[dict(purchase_invoice_item=source.items[i].name,qty=q,barcode=preview['items'][i]['barcode']) for i,q in ((0,5),(2,2))])
        returned=api.save_purchase_return(data=request)
        assert returned['invoice']['items'][0]['barcode'] == preview['items'][0]['barcode']
        assert returned['invoice']['items'][1]['barcode'] == preview['items'][2]['barcode']
        ret=frappe.get_doc('Purchase Invoice',returned['name'])
        assert ret.docstatus==0 and ret.is_return and ret.return_against==source.name
        assert [r.qty for r in ret.items]==[-5,-2],[(r.qty,r.amount) for r in ret.items]
        listed = api.get_my_purchase_invoices(search=ret.name, page_length=20)
        listed_return = next(row for row in listed['invoices'] if row['name'] == ret.name)
        assert [row['qty'] for row in listed_return['items']] == [-5, -2], listed_return['items']
        assert listed_return['items'][0]['purchase_invoice_item'] == source.items[0].name
        assert listed_return['items'][0]['barcode'] == ret.items[0].custom_item_barcode
        assert listed_return['items'][0]['name'] == ret.items[0].name
        assert all(r.rate==25 for r in ret.items)
        assert abs(ret.net_total+175)<0.01
        assert api.save_purchase_return(data=request)['duplicate']
        after=api.get_purchase_return_data(source.name)
        assert [r['returnable_qty'] for r in after['items']]==[5,5,8]
        try:
            api.save_purchase_return(data={**request,'requestid':'over-'+frappe.generate_hash(length=10),
                'items':[dict(purchase_invoice_item=source.items[0].name,qty=6)]})
        except frappe.ValidationError:
            pass
        else:
            raise AssertionError('Over-return accepted')
        assert not frappe.db.exists('GL Entry',{'voucher_type':'Purchase Invoice','voucher_no':ret.name})
        assert not frappe.db.exists('Stock Ledger Entry',{'voucher_type':'Purchase Invoice','voucher_no':ret.name})
        # A permitted different user can edit a draft return without changing its creator.
        frappe.set_user('vsdriver@gmail.com')
        changed = api.update_purchase_invoice(ret.name, data={'modified': str(ret.modified),
            'requestid': 'edit-full-' + frappe.generate_hash(length=10),
            'purchase_invoice': source.name, 'company': source.company,
            'supplier': {'supplier_id': source.supplier}, 'currency': source.currency,
            'conversion_rate': source.conversion_rate, 'update_stock': source.update_stock, 'remarks': 'Full return edit payload',
            'items': [
                {'name':ret.items[0].name, 'purchase_invoice_item':source.items[0].name,
                 'item_code':source.items[0].item_code,'barcode':preview['items'][0]['barcode'],
                 'uom':source.items[0].uom,'warehouse':source.items[0].warehouse,
                 'description':'Edited return description','qty':4,'rate':30,'amount':120},
                {'name':ret.items[1].name,'qty':1,'amount':20},
                {'purchase_invoice_item':source.items[1].name,'item_code':source.items[1].item_code,
                 'barcode':preview['items'][1]['barcode'],'qty':2,'rate':15,'amount':30}]})
        assert [row['qty'] for row in changed['invoice']['items']] == [-4, -1, -2]
        assert changed['invoice']['items'][0]['description'] == 'Edited return description'
        assert changed['invoice']['items'][0]['barcode'] == preview['items'][0]['barcode']
        assert changed['invoice']['items'][2]['purchase_invoice_item'] == source.items[1].name
        assert changed['invoice']['owner'] == 'Administrator'
        assert abs(changed['invoice']['net_total'] + 170) < 0.01
        assert changed['invoice']['items'][0]['amount'] == -120
        assert changed['invoice']['items'][1]['rate'] == 20
        frappe.set_user('Administrator')
        restored = api.update_purchase_invoice(ret.name, data={'modified': str(changed['invoice']['modified']),
            'items': [{'name':ret.items[0].name,'qty':5,'rate':25}, {'name':ret.items[1].name,'qty':2,'rate':25}]})
        ret.reload()
        ret.submit()
        submitted_preview = api.get_purchase_return_data(source.name)
        assert submitted_preview['items'][0]['returned_qty'] == 5
        assert submitted_preview['items'][0]['draft_return_qty'] == 0
        assert submitted_preview['items'][0]['returnable_qty'] == 5
        ret.cancel()
        assert api.get_purchase_return_data(source.name)['items'][0]['returnable_qty'] == 10
        # Cancellation is covered above; draft deletion is verified on a fresh draft.
        second = api.save_purchase_return(data={**request, 'requestid': 'second-' + frappe.generate_hash(length=10)})
        api.delete_my_purchase_invoice(second['name'])
        assert [r['returnable_qty'] for r in api.get_purchase_return_data(source.name)['items']]==[10,5,10]
        # Paid and free source lines are independently returnable without copying
        # the full FOC allocation into a partial paid return.
        foc_payload = {**payload, 'requestid': 'foc-source-' + frappe.generate_hash(length=10),
            'items': [dict(item_code='I-1', qty=10, custom_foc_qty=2, rate=25)]}
        foc_saved = api.save_purchase_invoice(data=foc_payload)
        foc_source = frappe.get_doc('Purchase Invoice', foc_saved['name'])
        foc_source.submit()
        assert len(foc_source.items) == 2
        foc_return = api.save_purchase_return(data=dict(requestid='foc-return-' + frappe.generate_hash(length=10),
            purchase_invoice=foc_source.name, items=[
                dict(purchase_invoice_item=foc_source.items[0].name, qty=5),
                dict(purchase_invoice_item=foc_source.items[1].name, qty=1)]))
        assert [r['qty'] for r in foc_return['invoice']['items']] == [-5, -1]
        assert foc_return['invoice']['items'][1]['rate'] == 0
        assert abs(foc_return['invoice']['net_total'] + 125) < 0.01
        print('PASS: FOC partial paid/free lines, submitted and cancelled returns')
        print('PASS: barcode, partial 5/2 return, native totals, retry, draft reservations, excess denial, draft deletion, no draft GL/SLE')
finally:
    frappe.db.rollback(); frappe.destroy()
