import os
from pathlib import Path
os.chdir(Path(__file__).resolve().parents[3] / 'sites')
import frappe
frappe.init(site='retail-test.localhost');frappe.connect();frappe.set_user('Administrator')
try:
    item=frappe.get_all('Item',filters={'has_serial_no':1,'has_batch_no':0,'disabled':0},fields=['name','stock_uom'],limit=1)[0]
    doctype=os.environ.get('RETAIL_TRACKING_DOCTYPE','Purchase Receipt')
    assert doctype in ('Purchase Receipt','Purchase Invoice')
    doc=frappe.new_doc(doctype)
    doc.company=doc.company or frappe.get_all('Company',pluck='name',limit=1)[0]
    doc.supplier=frappe.get_all('Supplier',filters={'disabled':0},pluck='name',limit=1)[0]
    doc.set_warehouse=frappe.get_all('Warehouse',filters={'company':doc.company,'is_group':0},pluck='name',limit=1)[0]
    doc.update_stock=1
    doc.bill_no='FOC-SERIAL-ROLLBACK-'+frappe.generate_hash(length=8);doc.bill_date=frappe.utils.nowdate()
    serials=['FOC-CHECK-'+frappe.generate_hash(length=12) for _ in range(4)]
    doc.append('items',dict(item_code=item.name,uom=item.stock_uom,qty=2,custom_foc_qty=2,rate=10,warehouse=doc.set_warehouse,conversion_factor=1,serial_no='\n'.join(serials),use_serial_batch_fields=1))
    doc.append('items',dict(item_code='I-57',uom='Nos',qty=2,custom_foc_qty=1,rate=10,warehouse=doc.set_warehouse,conversion_factor=1,batch_no='2',use_serial_batch_fields=1))
    doc.insert()
    paid=next(row for row in doc.items if row.item_code==item.name and not row.custom_foc_parent);free=next(row for row in doc.items if row.custom_foc_parent==paid.custom_foc_key)
    batch_rows=[row for row in doc.items if row.item_code=='I-57']
    assert len(batch_rows)==2 and all(row.batch_no=='2' for row in batch_rows)
    assert paid.serial_no.splitlines()==serials[:2] and free.serial_no.splitlines()==serials[2:]
    assert paid.qty==2 and free.qty==2 and paid.amount==20 and free.amount==0
    assert not frappe.db.exists('Stock Ledger Entry',{'voucher_no':doc.name})
    assert not frappe.db.exists('GL Entry',{'voucher_no':doc.name})
    doc.submit()
    assert doc.docstatus==1
    assert frappe.db.exists('Stock Ledger Entry',{'voucher_no':doc.name})
    print(f'PASS: {doctype} draft and native submit; serials split paid/FOC, batch copied, free rate zero; all test stock/accounting rolled back')
finally:
    frappe.db.rollback();frappe.destroy()
