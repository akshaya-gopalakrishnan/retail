"""Check purchase packing controls in unsaved documents on the development site."""
import os
import json
import tempfile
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
restore_layout = None
if os.environ.get("RETAIL_PI_LAYOUT") == "native-three":
    from frappe.custom.doctype.property_setter.property_setter import make_property_setter
    from retail.purchase_invoice_layout import payment_header_order
    restore_layout = [df.fieldname for df in frappe.get_meta("Purchase Invoice").fields]
    frappe.db.delete("Property Setter", {"doc_type": "Purchase Invoice", "property": "field_order"})
    frappe.clear_cache(doctype="Purchase Invoice")
    native = frappe.get_meta("Purchase Invoice", cached=False)
    order = payment_header_order(native.fields)
    make_property_setter("Purchase Invoice", None, "field_order", frappe.as_json(order), "Data",
        for_doctype=True, validate_fields_for_doctype=False)
    frappe.db.commit()
    frappe.clear_cache(doctype="Purchase Invoice")
sid = Session(user="Administrator", user_type="System User", full_name="Administrator").sid
frappe.db.commit()

class Quiet(WSGIRequestHandler):
    def log(self, *args, **kwargs):
        pass

if os.environ.get("RETAIL_UI_RELEASE"):
    import frappe.desk.form.meta as form_meta
    original_form_meta = form_meta.get_meta
    replacements = []
    for relative in ("retail/public/js/forms/purchase_invoice_item_panel.js",
                     "retail/public/js/forms/purchase_history.js",
                     "retail/public/js/forms/purchase_packing_search.js"):
        current = (bench / "apps/retail" / relative).read_text().strip()
        legacy = subprocess.check_output(["git", "-C", str(bench / "apps/retail"), "show",
            os.environ["RETAIL_UI_RELEASE"] + ":" + relative], text=True).strip()
        replacements.append((current, legacy))
    def release_form_meta(doctype, cached=True):
        meta = original_form_meta(doctype, cached=False)
        if doctype == "Purchase Invoice":
            code = meta.get("__js") or ""
            for current, legacy in replacements:
                assert code.count(current) == 1, "Cannot locate PI script for release emulation"
                code = code.replace(current, legacy, 1)
            meta.set("__js", code)
        return meta
    form_meta.get_meta = release_form_meta

server = make_server("127.0.0.1", 0, application_with_statics(), threaded=True, request_handler=Quiet)
threading.Thread(target=server.serve_forever, daemon=True).start()
source_company = frappe.db.get_value("Purchase Invoice", "PI-106", "company")
mode = frappe.db.get_value("Mode of Payment Account", {"company": source_company, "default_account": ["is", "set"]}, ["parent", "default_account"], as_dict=True)
assert mode, "A configured Mode of Payment is required for this browser check"
snapshot_file = tempfile.NamedTemporaryFile(prefix="rounding-browser-", suffix=".json", delete=False)
snapshot_file.close()
try:
    result = subprocess.run(
        ["node", str(Path(__file__).with_suffix(".cjs"))],
        env=dict(os.environ, RETAIL_SID=sid, RETAIL_SNAPSHOT=snapshot_file.name,
                 RETAIL_MOP=mode.parent, RETAIL_CASH_ACCOUNT=mode.default_account,
                 LD_LIBRARY_PATH="/tmp/retail-packing-browser-libs/usr/lib/x86_64-linux-gnu",
                 RETAIL_URL=os.environ.get("RETAIL_LIVE_URL") or "http://retail-test.localhost:" + str(server.server_port)),
        timeout=300,
    )
    if result.returncode:
        raise RuntimeError("Purchase Invoice manual rounding checks failed")
    from retail.purchase_invoice_rounding import basis
    from retail.domains.transactions.vat import set_vat_rates
    for snapshot in json.loads(Path(snapshot_file.name).read_text()):
        doc = frappe.get_doc(snapshot)
        expected = doc.custom_manual_rounded_total
        assert basis(doc) == doc.custom_manual_rounding_basis
        doc.calculate_taxes_and_totals()
        set_vat_rates(doc)
        assert doc.rounded_total == expected
        assert doc.outstanding_amount == expected
    print("Browser snapshots accepted by server calculations and VAT finalization")
finally:
    Path(snapshot_file.name).unlink(missing_ok=True)
    server.shutdown()
    frappe.init(site="retail-test.localhost", force=True)
    frappe.connect()
    if restore_layout is not None:
        from frappe.custom.doctype.property_setter.property_setter import make_property_setter
        make_property_setter("Purchase Invoice", None, "field_order", frappe.as_json(restore_layout), "Data",
            for_doctype=True, validate_fields_for_doctype=False)
        frappe.db.commit()
        frappe.clear_cache(doctype="Purchase Invoice")
    delete_session(sid=sid, reason="Packing search check complete")
    frappe.db.commit()
    frappe.destroy()
