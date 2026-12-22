"""Chromium checks on unsaved Items; barcode switches are restored in finally."""
import os
import subprocess
import threading
from pathlib import Path
from unittest.mock import patch

import frappe
import frappe.desk.form.meta as form_meta
from frappe.app import application_with_statics
from frappe.sessions import Session, delete_session
from werkzeug.serving import make_server, WSGIRequestHandler

BENCH = Path(__file__).resolve().parents[3]
os.chdir(BENCH / 'sites')
frappe.init(site='retail-test.localhost')
frappe.connect()
frappe.set_user('Administrator')
original_settings = {field: frappe.db.get_single_value("Retail Settings", field) for field in ("auto_generate_barcode", "auto_generate_packing_barcode")}
sid = None
server = None
source_patch = None
try:
    frappe.db.set_single_value("Retail Settings", {field: 0 for field in original_settings})
    frappe.clear_cache(doctype="Item")
    if os.environ.get('RETAIL_ITEM_TEST_SOURCE'):
        original_get_js = form_meta.get_js
        source = Path(os.environ['RETAIL_ITEM_TEST_SOURCE']).read_text()
        source_patch = patch.object(form_meta, 'get_js', side_effect=lambda path:
            form_meta.render_include(source) if str(path).endswith('/retail/public/js/forms/item.js') else original_get_js(path))
        source_patch.start()
        frappe.clear_cache(doctype='Item')
    frappe.local.request = frappe._dict(cookies={})
    frappe.local.request_ip = '127.0.0.1'
    frappe.local.form_dict = frappe._dict()
    sid = Session(user='Administrator', user_type='System User', full_name='Administrator').sid
    frappe.db.commit()
    class Quiet(WSGIRequestHandler):
        def log(self, *args, **kwargs):
            pass
    server = make_server('127.0.0.1', 0, application_with_statics(), threaded=True, request_handler=Quiet)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    result = subprocess.run(['node', str(Path(__file__).with_suffix('.cjs'))],
        env=dict(os.environ, RETAIL_URL='http://retail-test.localhost:' + str(server.server_port), RETAIL_SID=sid), timeout=150)
    if result.returncode:
        raise RuntimeError('Barcode settings browser verification failed')
finally:
    if server:
        server.shutdown()
    frappe.init(site='retail-test.localhost', force=True)
    frappe.connect()
    if source_patch:
        source_patch.stop()
        frappe.clear_cache(doctype='Item')
    frappe.db.set_single_value("Retail Settings", original_settings)
    if sid:
        delete_session(sid=sid, reason='Barcode settings browser check complete')
    frappe.db.commit()
    frappe.destroy()
