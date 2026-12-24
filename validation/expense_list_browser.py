"""Read-only browser verification of expense IDs; never allocate a document ID."""
import os
import subprocess
from pathlib import Path

import frappe
from frappe.sessions import Session, delete_session

BENCH=Path(__file__).resolve().parents[3]
os.chdir(BENCH/'sites')
frappe.init(site='retail-test.localhost');frappe.connect();frappe.set_user('Administrator')
sid=None
try:
    before=frappe.db.sql("SELECT name,current FROM tabSeries WHERE name IN ('retail-expense:E','retail-expense:EH') ORDER BY name")
    frappe.local.request=frappe._dict(cookies={})
    frappe.local.request_ip='127.0.0.1';frappe.local.form_dict=frappe._dict()
    sid=Session(user='Administrator',user_type='System User',full_name='Administrator').sid
    frappe.db.commit()
    result=subprocess.run(['node',str(Path(__file__).with_suffix('.cjs'))],env=dict(os.environ,
        RETAIL_URL='http://retail-test.localhost:8000',RETAIL_SID=sid,
        LD_LIBRARY_PATH=str(BENCH/'validation/expenses/browser-libs/usr/lib/x86_64-linux-gnu')),timeout=120)
    if result.returncode:raise RuntimeError('Expense naming browser verification failed')
    after=frappe.db.sql("SELECT name,current FROM tabSeries WHERE name IN ('retail-expense:E','retail-expense:EH') ORDER BY name")
    if before!=after:raise AssertionError('Read-only check consumed a number')
    print({'counters_unchanged':True,'counters':after})
finally:
    if sid:delete_session(sid=sid,reason='Expense numbering verification complete')
    frappe.db.commit();frappe.destroy()
