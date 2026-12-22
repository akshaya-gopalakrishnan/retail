"""Measure real saves on a temporary disabled promotion and remove all test records."""
import os
import subprocess
import threading
from pathlib import Path

import frappe
from frappe.app import application_with_statics
from frappe.sessions import Session, delete_session
from werkzeug.serving import make_server, WSGIRequestHandler

bench = Path(__file__).resolve().parents[3]
os.chdir(bench / "sites")
frappe.init(site="retail-test.localhost")
frappe.connect()
frappe.set_user("Administrator")
frappe.local.request = frappe._dict(cookies={})
frappe.local.request_ip = "127.0.0.1"
frappe.local.form_dict = frappe._dict()
sid = Session(user="Administrator", user_type="System User", full_name="Administrator").sid
frappe.db.commit()
template = next(frappe.get_doc("Promo Price", name) for name in frappe.get_all("Promo Price", pluck="name")
                if frappe.get_doc("Promo Price", name).promotion_scope == "ITEM")
doc = frappe.copy_doc(template)
doc.description = "DISABLE-BROWSER-" + frappe.generate_hash(length=10)
doc.disabled = 1
doc.active_from = "2099-01-01"
doc.active_to = "2099-01-02"
doc.set("linked_schemes", [])
row_values = {key: value for key, value in template.products[0].as_dict().items()
              if key not in ("name", "parent", "parenttype", "parentfield", "idx", "creation", "modified", "owner", "modified_by")}
doc.set("products", [])
for _ in range(1):
    doc.append("products", row_values.copy())
doc.insert(ignore_permissions=True)
docname = doc.name
frappe.db.commit()

class Quiet(WSGIRequestHandler):
    def log(self, *args, **kwargs):
        pass

server = make_server("127.0.0.1", 0, application_with_statics(), threaded=True, request_handler=Quiet)
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    result = subprocess.run(
        ["node", str(Path(__file__).with_suffix(".cjs"))],
        env=dict(os.environ, RETAIL_SID=sid, RETAIL_PROMO=docname,
                 LD_LIBRARY_PATH="/tmp/retail-packing-browser-libs/usr/lib/x86_64-linux-gnu",
                 RETAIL_URL="http://retail-test.localhost:" + str(server.server_port)),
        timeout=300,
    )
    if result.returncode:
        raise RuntimeError("Promo entry browser check failed")
finally:
    server.shutdown()
    frappe.init(site="retail-test.localhost", force=True)
    frappe.connect()
    # Only the uniquely named, disabled test promotion and its generated records.
    schemes = frappe.get_all("Promotional Scheme", filters={"name": ["like", docname + "-%"]}, pluck="name")
    if frappe.db.exists("Promo Price", docname):
        frappe.delete_doc("Promo Price", docname, ignore_permissions=True, force=True)
    for name in schemes:
        frappe.delete_doc("Promotional Scheme", name, ignore_permissions=True, force=True)
    frappe.db.delete("Retail Promotion Revision", {"promotion_type": "Promo Price", "promotion": docname})
    frappe.db.delete("Version", {"ref_doctype": "Promo Price", "docname": docname})
    delete_session(sid=sid, reason="Promo save check complete")
    frappe.db.commit()
    frappe.destroy()
