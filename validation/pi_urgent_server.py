"""Read-only local purchase selector SQL and call timings; no app replacements."""
import json
import os
import sys
from pathlib import Path
from time import perf_counter
import frappe
from retail.domains.purchase.packing_search import search
from retail.domains.item.packing_scan import scan_barcode

os.chdir(Path(__file__).resolve().parents[3] / 'sites')
frappe.init(site='retail-test.localhost')
frappe.connect()
frappe.set_user('Administrator')
results=[]
try:
    item=frappe.db.get_value('Item', {'name':'I-54'}, ['name','item_name','custom_barcode'], as_dict=True)
    catalogue={table:frappe.db.count(table) for table in ['Item','Retail Packing Detail','Purchase Invoice Item']}
    indexes={table:frappe.db.sql('SHOW INDEX FROM `tab'+table+'`', as_dict=True) for table in ['Item','Retail Packing Detail']}
    for label,fn in [('initial',lambda:search('')),('code',lambda:search(item.name)),('name',lambda:search(item.item_name)),('packing_search',lambda:search('AJB123')),('exact_barcode',lambda:scan_barcode('AJB123'))]:
        for trial in range(3):
            queries=[]; active={}
            def profile(frame,event,arg):
                if frame.f_code.co_name!='sql' or not frame.f_code.co_filename.endswith('/database/database.py'):return
                if event=='call':active[id(frame)]=(perf_counter(),str(frame.f_locals.get('query','')))
                elif event=='return' and id(frame) in active:
                    start,query=active.pop(id(frame));queries.append({'ms':(perf_counter()-start)*1000,'sql':query})
            sys.setprofile(profile);start=perf_counter()
            try: value=fn()
            finally: elapsed=(perf_counter()-start)*1000;sys.setprofile(None)
            results.append({'operation':label,'trial':trial,'ms':elapsed,'result_count':len(value),'response_bytes':len(frappe.as_json(value)),'queries':queries})
    path=Path('../apps/retail/validation/evidence/pi-urgent-hotfix/server.json')
    path.write_text(json.dumps({'catalogue':catalogue,'indexes':indexes,'results':results},default=str,indent=2))
    print(json.dumps({'catalogue':catalogue,'results':[{k:v for k,v in r.items() if k!='queries'} for r in results]}))
finally:
    frappe.db.rollback()
    frappe.destroy()
