"""Check purchase packing controls in unsaved documents on the development site."""
import os
import subprocess
import threading
from pathlib import Path

import frappe
from frappe.app import application_with_statics
from frappe.sessions import Session, delete_session
from werkzeug.serving import make_server, WSGIRequestHandler
from werkzeug.wrappers import Response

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

class Quiet(WSGIRequestHandler):
    def log(self, *args, **kwargs):
        pass

# Serve a Retail-only test asset fixture: preserve the released emergency-draft
# handler so the previous two-file browser candidate cannot improve this sample.
asset_path = frappe.utils.get_assets_json()["retail_desk.bundle.js"]
asset = (bench / "sites" / asset_path.lstrip("/")).read_text()
original = subprocess.check_output(["git", "-C", str(bench / "apps/retail"), "show", "HEAD:retail/public/js/local_draft_recovery.js"], text=True)
original = original[original.index("\tfunction handleTrackedFormDirty("):original.index("\n\tfunction clearDirtyFormState(")]
assert asset.count("function handleTrackedFormDirty(") == 1
start = asset.index("function handleTrackedFormDirty(")
end = asset.index("function clearDirtyFormState(", start)
fixture = asset[:start] + original.strip() + "\n" + asset[end:]
assert "__retail_emergency_draft_timer" not in fixture
application = application_with_statics()
def candidate_application(environ, start_response):
    if environ.get("PATH_INFO") == asset_path:
        return Response(fixture, content_type="application/javascript")(environ, start_response)
    return application(environ, start_response)
server = make_server("127.0.0.1", 0, candidate_application, threaded=True, request_handler=Quiet)
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    result = subprocess.run(
        ["node", str(Path(__file__).with_name(os.environ.get("RETAIL_PANEL_SCRIPT", "purchase_panel_add_diagnosis.cjs")))],
        env=dict(os.environ, RETAIL_SID=sid,
                 LD_LIBRARY_PATH="/home/adler/frappe-bench/validation/expenses/browser-libs/usr/lib/x86_64-linux-gnu",
                 RETAIL_URL="http://retail-test.localhost:" + str(server.server_port)),
        timeout=300,
    )
    if result.returncode:
        raise RuntimeError("Quick Entry latency profile failed")
finally:
    server.shutdown()
    frappe.init(site="retail-test.localhost", force=True)
    frappe.connect()
    delete_session(sid=sid, reason="Packing search check complete")
    frappe.db.commit()
    frappe.destroy()
