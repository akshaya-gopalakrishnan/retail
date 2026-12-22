"""Validate supplier selection, existing Item backfill, and unchanged timestamps."""
import os
from pathlib import Path
from unittest.mock import patch
import frappe
from retail.item_list_supplier import set_supplier, sync_items

os.chdir(Path(__file__).resolve().parents[3] / 'sites')
frappe.init(site='retail-test.localhost')
frappe.connect()
try:
    items = frappe.get_all('Item', fields=['name', 'custom_default_supplier', 'modified'])
    for item in items:
        doc = frappe.get_doc('Item', item.name)
        set_supplier(doc)
        assert doc.custom_default_supplier == (item.custom_default_supplier or None), item.name
    cases = [([],None), ([('Other','Supplier A')],'Supplier A'),
             ([('Default','Supplier A'),('Other','Supplier B')],'Supplier A'),
             ([('Other','Supplier A'),('Third','Supplier B')],None),
             ([('Default',None),('Other','Supplier B')],None)]
    with patch('retail.item_list_supplier.frappe.db.get_single_value', return_value='Default'):
        for rows, expected in cases:
            doc = frappe._dict(item_defaults=[frappe._dict(company=c,default_supplier=s) for c,s in rows])
            set_supplier(doc)
            assert doc.custom_default_supplier == expected
    sync_items()
    assert items == frappe.get_all('Item', fields=['name', 'custom_default_supplier', 'modified'])
    hooks = frappe.get_hooks('doc_events')['Item']['before_save']
    assert 'retail.item_list_supplier.set_supplier' in hooks
    print({'items_verified': len(items), 'selection_cases':len(cases), 'sync_idempotent':True, 'save_hook_registered':True})
finally:
    frappe.db.rollback()
    frappe.destroy()
