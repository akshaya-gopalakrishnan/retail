"""Expense popup layout and save-action validation with temporary draft records."""
import json
import os
import subprocess
import threading
import uuid
from pathlib import Path

import frappe
from frappe.app import application_with_statics
from frappe.sessions import Session, delete_session
from werkzeug.serving import make_server, WSGIRequestHandler
from retail.retail_app.doctype.retail_expense_entry.test_retail_expense_entry import TestRetailExpenseEntry

BENCH=Path(__file__).resolve().parents[3]
os.chdir(BENCH/'sites')
frappe.init(site='retail-test.localhost')
frappe.connect()
frappe.set_user('Administrator')
sid=None
server=None
fixture=None
tag='Expense browser '+uuid.uuid4().hex
try:
    fixture=TestRetailExpenseEntry()
    fixture.setUp()
    frappe.local.request=frappe._dict(cookies={})
    frappe.local.request_ip='127.0.0.1'
    frappe.local.form_dict=frappe._dict()
    sid=Session(user='Administrator',user_type='System User',full_name='Administrator').sid
    frappe.db.commit()
    class Quiet(WSGIRequestHandler):
        def log(self,*args,**kwargs):
            pass
    server=make_server('127.0.0.1',0,application_with_statics(),threaded=True,request_handler=Quiet)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    data=dict(company=fixture.company,cost_center=fixture.cost_center,head=fixture.head.name,head_title=fixture.head.expense_head,
        real_tax_template='UAE VAT 5% - N' if frappe.db.exists('Item Tax Template','UAE VAT 5% - N') else fixture.template,
        cash=fixture.cash,bank=fixture.bank,cash_mode=fixture.cash_mode,bank_mode=fixture.bank_mode,tag=tag)
    result=subprocess.run(['node',str(Path(__file__).with_suffix('.cjs'))],env=dict(os.environ,
        RETAIL_URL=os.environ.get('RETAIL_BROWSER_URL') or 'http://retail-test.localhost:'+str(server.server_port),RETAIL_SID=sid,
        RETAIL_EXPENSE_FIXTURE=json.dumps(data),
        LD_LIBRARY_PATH=os.environ.get('RETAIL_BROWSER_LIBS',str(BENCH/'validation/expenses/browser-libs/usr/lib/x86_64-linux-gnu'))),timeout=180)
    if result.returncode:
        raise RuntimeError('Expense browser verification failed')
finally:
    if server:
        server.shutdown()
    frappe.init(site='retail-test.localhost',force=True)
    frappe.connect()
    frappe.set_user('Administrator')
    for name in frappe.get_all('Retail Expense Entry',filters={'remarks':tag,'docstatus':0},pluck='name'):
        frappe.delete_doc('Retail Expense Entry',name)
    if fixture and hasattr(fixture,'head'):
        for dt,name in [('Retail Expense Head',fixture.head.name),('Supplier',fixture.supplier),('Item Tax Template',fixture.template)]:
            if frappe.db.exists(dt,name):
                frappe.delete_doc(dt,name)
        if frappe.db.get_value('Account',fixture.tax,'account_name').startswith('Expense Test Input Tax '):
            frappe.delete_doc('Account',fixture.tax)
    if sid:
        delete_session(sid=sid,reason='Expense browser verification complete')
    frappe.db.commit()
    frappe.destroy()
