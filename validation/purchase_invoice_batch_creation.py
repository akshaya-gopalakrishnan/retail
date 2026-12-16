"""Rollback-only checks of PI batch creation on retail-test.localhost."""
import os
from pathlib import Path
os.chdir(Path(__file__).resolve().parents[3] / "sites")
import frappe
from unittest.mock import patch,Mock
frappe.init(site='retail-test.localhost');frappe.connect();frappe.set_user('Administrator')
from retail.api import purchase_invoice as api
try:
 item=frappe.get_doc('Item',frappe.db.get_value('Item',{'has_batch_no':1,'disabled':0,'is_purchase_item':1},'name'))
 seed=frappe.generate_hash(length=10)
 row=dict(item_code=item.name,uom=item.stock_uom,qty=2,rate=25,batch=dict(batch_id='PI-BATCH-'+seed,create_if_missing=True,manufacturing_date='2026-12-11',expiry_date='2027-12-11'))
 payload=dict(requestid='batch-pi-'+seed,company='nesto',supplier='S-6',currency='AED',set_warehouse='Tesla Warehouse - N',items=[row])
 result=api.save_purchase_invoice(data=payload)
 assert result['docstatus']==0
 batch=frappe.get_doc('Batch',row['batch']['batch_id'])
 assert batch.item==item.name and batch.stock_uom==item.stock_uom
 assert str(batch.expiry_date)=='2027-12-11'
 assert result['invoice']['items'][0]['batch_no']==batch.name
 with patch.object(frappe.cache,'lock',return_value=Mock(acquire=Mock(return_value=True))):
  assert api.save_purchase_invoice(data=payload)['duplicate']
  reused=api._batch(dict(batch_no=batch.name),item)
  assert reused==batch.name
  try:api._batch(dict(batch_no=batch.name),frappe._dict(name='OTHER',has_batch_no=1))
  except frappe.ValidationError:pass
  else:raise AssertionError('Wrong item accepted')
 print('New batch + draft, dates, retry, selected batch, wrong item checks passed')
 frappe.db.rollback()
 payload['requestid']='fail-'+seed
 payload['items']=[row,dict(item_code='I-1',qty=-1,rate=10)]
 try:api.save_purchase_invoice(data=payload)
 except frappe.ValidationError:pass
 else:raise AssertionError('Invalid row accepted')
 assert not frappe.db.exists('Batch',row['batch']['batch_id'])
 print('Batch creation rolled back with failed invoice')
finally:frappe.db.rollback();frappe.destroy()
