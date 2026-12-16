"""Rollback-only integration checks on retail-test.localhost; uses existing test masters."""
import os
from pathlib import Path
os.chdir(Path(__file__).resolve().parents[3] / 'sites')
import frappe
from unittest.mock import patch, Mock
frappe.init(site='retail-test.localhost');frappe.connect();frappe.set_user('Administrator')
from retail.api import purchase_invoice as api
try:
 print('suppliers',len(api.get_suppliers()),'items',len(api.get_items()))
 details=api.get_item_details(data=dict(company='nesto',supplier='S-6',item_code='I-1',currency='AED',set_warehouse='Tesla Warehouse - N',update_stock=1))
 print('lookup keys',sorted(details))
 before_prices=frappe.get_all('Item Price',filters={'item_code':'I-1'},fields=['name','price_list_rate','modified'],order_by='name')
 before_masters={dt:frappe.db.count(dt) for dt in ('Item','Supplier')}
 payload=dict(requestid='pi-api-check-'+frappe.generate_hash(length=10),company='nesto',supplier='S-6',bill_no='API-VERIFY-SUP-001',bill_date=frappe.utils.nowdate(),set_posting_time=1,posting_date=frappe.utils.nowdate(),posting_time='14:30:00',currency='AED',set_warehouse='Tesla Warehouse - N',update_stock=1,custom_allow_selling_price=1,custom_update_item_master_rates=1,items=[dict(item_code='I-1',qty=10,custom_foc_qty=2,rate=25,uom='Nos',conversion_factor=999,amount=999,custom_upd_sell_price=1,custom_new_sell_rate=32)])
 result=api.save_purchase_invoice(data=payload)
 doc=frappe.get_doc('Purchase Invoice',result['name'])
 assert doc.docstatus==0
 assert doc.bill_no=='API-VERIFY-SUP-001' and str(doc.bill_date)==frappe.utils.nowdate()
 assert doc.set_posting_time==1 and str(doc.posting_date)==frappe.utils.nowdate()
 assert str(doc.posting_time)=='14:30:00'
 assert doc.items[0].qty==10 and doc.items[0].custom_total_stock_qty==12
 assert doc.items[0].rate==25
 assert doc.items[0].conversion_factor==1 and doc.items[0].amount==250
 assert frappe.get_all('Item Price',filters={'item_code':'I-1'},fields=['name','price_list_rate','modified'],order_by='name')==before_prices
 assert all(frappe.db.count(dt)==count for dt,count in before_masters.items())
 assert not frappe.db.exists('GL Entry',{'voucher_type':'Purchase Invoice','voucher_no':doc.name})
 assert not frappe.db.exists('Stock Ledger Entry',{'voucher_type':'Purchase Invoice','voucher_no':doc.name})
 print('draft',doc.name,'net',doc.net_total,'tax',doc.total_taxes_and_charges,'total',doc.grand_total)
 with patch.object(frappe.cache,'lock',return_value=Mock(acquire=Mock(return_value=True))):
  retry=api.save_purchase_invoice(data=payload)
  assert retry['duplicate'] and retry['name']==doc.name
  try:api.save_purchase_invoice(data={**payload,'remarks':'changed'})
  except frappe.ValidationError:print('conflicting retry rejected')
  else:raise AssertionError('conflicting retry accepted')
 print('draft, FOC, retry, no GL/SLE passed')
 frappe.db.rollback()
 for rate_fields, expected in [({'rate': 0}, 0), ({'custom_rate_including_vat': 26.25}, 25)]:
  payload['requestid']='pi-api-rate-'+frappe.generate_hash(length=10)
  payload['items']=[dict(item_code='I-1',qty=2,uom='Nos',**rate_fields)]
  result=api.save_purchase_invoice(data=payload)
  assert result['docstatus']==0 and result['invoice']['items'][0]['rate']==expected
  print('rate case passed',rate_fields)
  frappe.db.rollback()
 for basis in ('Grand Total', 'Net Total'):
  for discount in ({'additional_discount_percentage':10,'discount_amount':0}, {'additional_discount_percentage':0,'discount_amount':10}):
   payload.update(requestid='pi-api-discount-'+frappe.generate_hash(length=10),apply_discount_on=basis,**discount)
   payload['items']=[dict(item_code='I-1',qty=10,rate=25,uom='Nos')]
   result=api.save_purchase_invoice(data=payload)
   invoice=result['invoice']
   assert invoice['docstatus']==0 and invoice['apply_discount_on']==basis
   expected=236.25 if discount['additional_discount_percentage'] else (252.5 if basis=='Grand Total' else 252.0)
   assert abs(invoice['grand_total']-expected)<0.01, (basis,discount,invoice['grand_total'])
   print('discount case passed',basis,discount,'grand_total',invoice['grand_total'])
   frappe.db.rollback()
finally:
 frappe.db.rollback();frappe.destroy()
