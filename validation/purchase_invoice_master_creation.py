"""Rollback-only PI master-creation checks; requires installed API schema on retail-test.localhost."""
import os
from pathlib import Path
os.chdir(Path(__file__).resolve().parents[3] / 'sites')
import frappe
from unittest.mock import patch,Mock
frappe.init(site='retail-test.localhost');frappe.connect();frappe.set_user('Administrator')
from retail.api import purchase_invoice as api
try:
 seed=frappe.generate_hash(length=10)
 source=frappe.get_doc('Item','I-1')
 payload=dict(requestid='new-master-'+seed,company='nesto',currency='AED',set_warehouse='Tesla Warehouse - N',supplier=dict(external_id='SUP-'+seed,create_if_missing=True,supplier_name='API Test Supplier '+seed,supplier_type='Company'),items=[dict(item_code='API-ITEM-'+seed,item_name='New API Item',custom_item_barcode='API-BC-'+seed,create_if_missing=True,item_master=dict(item_name='New API Item',item_group=source.item_group,stock_uom='Nos',purchase_uom='Nos',is_stock_item=1,has_batch_no=0,has_serial_no=0,custom_purchase_tax_template=source.get('custom_purchase_tax_template')),qty=5,rate=40,uom='Nos'),dict(item_code='I-1',create_if_missing=False,qty=10,rate=25,uom='Nos')])
 result=api.save_purchase_invoice(data=payload)
 assert result['docstatus']==0
 invoice=frappe.get_doc('Purchase Invoice',result['name'])
 assert frappe.db.exists('Supplier',invoice.supplier)
 newcode=invoice.items[0].item_code
 assert frappe.db.exists('Item',newcode)
 assert frappe.db.exists('Item Barcode',{'parent':newcode,'barcode':'API-BC-'+seed})
 assert invoice.items[1].item_code=='I-1'
 print('New supplier, new item+barcode and existing item: draft',invoice.grand_total)
 with patch.object(frappe.cache,'lock',return_value=Mock(acquire=Mock(return_value=True))):
  retry=api.save_purchase_invoice(data=payload)
  assert retry['name']==invoice.name and retry['duplicate']
  assert api._supplier(dict(external_id='SUP-'+seed,create_if_missing=True,supplier_name='Ignored')).name==invoice.supplier
 print('Retry and external supplier identity passed')
 frappe.db.rollback()
 payload['requestid']='bad-'+seed
 payload['supplier']['external_id']='bad-SUP-'+seed
 payload['items'][0]['item_code']='BAD-ITEM-'+seed
 payload['items'][1]['qty']=-1
 before={dt:frappe.db.count(dt) for dt in ('Supplier','Item','Purchase Invoice')}
 try:api.save_purchase_invoice(data=payload)
 except frappe.ValidationError:pass
 else:raise AssertionError('Invalid quantity accepted')
 assert before=={dt:frappe.db.count(dt) for dt in before}
 print('Failure rolled back all created masters before outer rollback')
finally:frappe.db.rollback();frappe.destroy()
