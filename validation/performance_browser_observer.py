"""Real active-site browser measurements; unsaved forms only, no native patches."""
import json
import os
from pathlib import Path
import subprocess
import threading
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
os.environ["SITES_PATH"] = str(ROOT / "sites")
os.chdir(ROOT / "sites")
import frappe
from frappe.app import application_with_statics
from frappe.sessions import Session, delete_session
from werkzeug.serving import make_server, WSGIRequestHandler
from performance_core_integrity import snapshot, compare


class Quiet(WSGIRequestHandler):
    def log(self, *args, **kwargs):
        pass


def main():
    before = snapshot(ROOT)
    directory = HERE / "evidence"
    directory.mkdir(exist_ok=True)
    stem = "browser-item-add-" + uuid.uuid4().hex
    (directory / (stem + "-core-before.json")).write_text(json.dumps(before, sort_keys=True))
    frappe.init(site="retail-test.localhost", sites_path=str(ROOT / "sites"))
    frappe.connect()
    frappe.set_user("Administrator")
    company = frappe.db.get_value("Company", {}, "name")
    supplier = frappe.db.get_value("Supplier", {"disabled": 0}, "name")
    warehouse = frappe.db.get_value("Warehouse", dict(company=company, is_group=0, disabled=0), "name")
    items = frappe.get_list("Item", filters=dict(disabled=0, is_purchase_item=1, has_batch_no=0, has_serial_no=0),
                            fields=["name", "item_name", "stock_uom"], order_by="name", limit_page_length=2)
    assert company and supplier and warehouse and len(items) == 2, "Missing browser fixture masters"
    config = dict(company=company, supplier=supplier, warehouse=warehouse, items=items,
                  panel_selector_cache=os.environ.get("RETAIL_PANEL_SELECTOR_CACHE") == "1",
                  selector_only=os.environ.get("RETAIL_SELECTOR_ONLY") == "1")
    frappe.local.request = frappe._dict(cookies={})
    frappe.local.request_ip = "127.0.0.1"
    frappe.local.form_dict = frappe._dict()
    sid = Session(user="Administrator", user_type="System User", full_name="Administrator").sid
    frappe.db.commit()
    server = make_server("127.0.0.1", 0, application_with_statics(), threaded=True, request_handler=Quiet)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    path = directory / (stem + ".json")
    try:
        result = subprocess.run(["node", str(HERE / "performance_browser_observer.cjs")],
            env=dict(os.environ, RETAIL_SID=sid, RETAIL_URL="http://retail-test.localhost:" + str(server.server_port),
                     RETAIL_BROWSER_CONFIG=json.dumps(config), RETAIL_BROWSER_OUTPUT=str(path),
                     LD_LIBRARY_PATH=str(ROOT / "validation/expenses/browser-libs/usr/lib/x86_64-linux-gnu")),
            timeout=300, capture_output=True, text=True)
        (directory / (stem + ".log")).write_text(result.stdout + result.stderr)
        print(result.stdout)
        if result.returncode:
            print(result.stderr)
            raise RuntimeError("Browser check failed; retained log: " + str(directory / (stem + ".log")))
    finally:
        server.shutdown()
        frappe.init(site="retail-test.localhost", sites_path=str(ROOT / "sites"), force=True)
        frappe.connect()
        delete_session(sid=sid, reason="Retail performance observation complete")
        frappe.db.commit()
        frappe.destroy()
        integrity = compare(before, snapshot(ROOT))
        (directory / (stem + "-core-after.json")).write_text(json.dumps(integrity, sort_keys=True))
        assert integrity["unchanged"], integrity
    print(json.dumps(dict(evidence=str(path), core_integrity=integrity)))


if __name__ == "__main__":
    main()
