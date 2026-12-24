"""Read-only local VAT endpoint shapes, exceptions and row-scale timings."""
import copy
import json
import os
from pathlib import Path
import time
import traceback
import frappe
from retail.domains.transactions import vat

base=Path(__file__).resolve().parents[3]
os.chdir(base/'sites')
frappe.init(site='retail-test.localhost');frappe.connect();frappe.set_user('Administrator')
results=[]
try:
    child=frappe.get_all('Purchase Invoice Item',filters={'item_code':['!=','']},fields=['parent'],limit_page_length=1)[0]
    original=frappe.get_doc('Purchase Invoice',child.parent).as_dict()
    seed=next(row for row in original['items'] if row.get('item_code'))
    for count in [0,1,50,250,1000]:
        doc=copy.deepcopy(original);doc.update(name='new-vat-probe',docstatus=0,__islocal=1)
        doc['items']=[dict(copy.deepcopy(seed),name=f'probe-{i}',idx=i+1,parent=doc['name']) for i in range(count)]
        start=time.perf_counter()
        try:
            result=vat.get_transaction_vat_tax_rows(frappe.as_json(doc))
            results.append({'count':count,'ms':(time.perf_counter()-start)*1000,'ok':True,'tax_rows':result.get('tax_rows'),'rate_rows':len(result.get('item_tax_rates',{}))})
        except Exception as error:
            results.append({'count':count,'ms':(time.perf_counter()-start)*1000,'ok':False,'type':type(error).__name__,'traceback':traceback.format_exc()})
    for label,fn in [('single',lambda:vat.get_transaction_item_vat_rate(seed['item_code'],parent_doctype='Purchase Invoice',child_doctype='Purchase Invoice Item',company=original['company'])),('batch',lambda:vat.get_transaction_item_vat_rates('Purchase Invoice',company=original['company'],rows=[{'item_code':seed['item_code'],'child_doctype':'Purchase Invoice Item'}]*1000)),('purchase_alias',lambda:vat.get_purchase_item_vat_rate(seed['item_code']))]:
        start=time.perf_counter()
        try:
            result=fn();results.append({'endpoint':label,'ms':(time.perf_counter()-start)*1000,'ok':True,'value':result if not isinstance(result,list) else {'count':len(result),'distinct':list(set(result))}})
        except Exception:
            results.append({'endpoint':label,'ms':(time.perf_counter()-start)*1000,'ok':False,'traceback':traceback.format_exc()})
    output=base/'apps/retail/validation/evidence/pi-vat-incident/local-endpoints.json'
    output.write_text(json.dumps({'site':'retail-test.localhost','qualification':'Ordinary local fixture; not Total catalogue/history or deployed server proof','results':results},default=str,indent=2))
    print(json.dumps(results,default=str))
finally:
    frappe.db.rollback();frappe.destroy()
