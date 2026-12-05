"""Profile and verify incremental native scheme synchronization; all changes roll back."""
import ast
import json
import os
import statistics
import subprocess
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import frappe
from retail.retail_app.doctype.promo_price.promo_price import PromoPrice
import retail.retail_app.doctype.promo_price.promo_price as controller

bench = Path(__file__).resolve().parents[3]
os.chdir(bench / "sites")
frappe.init(site="retail-test.localhost")
frappe.connect()
frappe.set_user("Administrator")
try:
    source = subprocess.check_output(["git", "-C", str(bench / "apps/retail"), "show", "HEAD:retail/retail_app/doctype/promo_price/promo_price.py"], text=True)
    cls = next(node for node in ast.parse(source).body if isinstance(node, ast.ClassDef) and node.name == "PromoPrice")
    method = next(node for node in cls.body if isinstance(node, ast.FunctionDef) and node.name == "sync_promotional_scheme")
    namespace = dict(vars(controller))
    exec(compile(ast.Module(body=[method], type_ignores=[]), "previous_sync", "exec"), namespace)
    old_sync = namespace["sync_promotional_scheme"]
    template = next(frappe.get_doc("Promo Price", name) for name in frappe.get_all("Promo Price", pluck="name")
                    if frappe.get_doc("Promo Price", name).promotion_scope == "ITEM")
    sample = template.products[0].as_dict()
    doc = frappe.copy_doc(template)
    doc.description = "SAVE-PROFILE-" + frappe.generate_hash(length=10)
    doc.disabled = 1
    doc.set("linked_schemes", [])
    doc.set("products", [])
    for _ in range(20):
        row = {key: value for key, value in sample.items() if key not in ("name", "parent", "parenttype", "parentfield", "idx", "creation", "modified", "owner", "modified_by")}
        doc.append("products", row)
    started = time.perf_counter()
    doc.insert(ignore_permissions=True)
    initial_ms = round((time.perf_counter() - started) * 1000)
    docname = doc.name
    original_links = [link.promotional_scheme for link in doc.linked_schemes]
    assert len(original_links) == 20

    def save_case(kind, previous=False):
        frappe.db.savepoint("profile_case")
        try:
            current = frappe.get_doc("Promo Price", docname)
            if kind == "notes":
                current.notes = "Profile notes change"
            elif kind == "one_row":
                current.products[0].promo_price = current.products[0].promo_price_including_tax = 0
                current.products[0].discount_input = "Percent"
                current.products[0].discount_percent = 17
            start = time.perf_counter()
            with patch.object(PromoPrice, "sync_promotional_scheme", old_sync if previous else PromoPrice.sync_promotional_scheme):
                current.save()
            elapsed = round((time.perf_counter() - start) * 1000)
            links = [link.promotional_scheme for link in current.linked_schemes]
            changed = sum(a != b for a, b in zip(original_links, links))
            if not previous:
                assert changed == (0 if kind == "notes" else 1), (kind, changed)
                if kind == "one_row":
                    assert frappe.db.get_value("Promotional Scheme", original_links[0], "disable") == 1
                    assert frappe.db.get_value("Pricing Rule", {"promotional_scheme": links[0]}, "discount_percentage") == 17
            return {"ms": elapsed, "schemes_rebuilt": changed}
        finally:
            frappe.db.rollback(save_point="profile_case")

    results = {kind: {"before": save_case(kind, True), "after": save_case(kind)} for kind in ("notes", "one_row")}

    def check_case(change, expected_changed):
        frappe.db.savepoint("regression_case")
        try:
            current = frappe.get_doc("Promo Price", docname)
            change(current)
            current.save()
            links = [link.promotional_scheme for link in current.linked_schemes]
            assert len(links) == len(current.products)
            assert len(set(links)) == len(links)
            assert len(set(links) - set(original_links)) == expected_changed, links
            assert all(frappe.db.exists("Pricing Rule", {"promotional_scheme": name}) for name in links)
            return current
        finally:
            frappe.db.rollback(save_point="regression_case")

    check_case(lambda d: d.products.reverse(), 0)
    check_case(lambda d: d.remove(d.products[-1]), 0)
    def append_row(d):
        d.append("products", {key: value for key, value in sample.items() if key not in ("name", "parent", "parenttype", "parentfield", "idx", "creation", "modified", "owner", "modified_by")})
    check_case(append_row, 1)
    check_case(lambda d: setattr(d, "priority", "2" if str(d.priority) != "2" else "3"), 20)
    check_case(lambda d: setattr(d, "active_from_time", "03:17:23"), 20)
    check_case(lambda d: setattr(d, "disabled", 0), 20)
    def missing_rule(d):
        frappe.db.delete("Pricing Rule", {"promotional_scheme": original_links[0]})
    check_case(missing_rule, 1)
    suite = unittest.defaultTestLoader.loadTestsFromName("retail.tests.test_promo_price_inputs")
    tests = unittest.TextTestRunner().run(suite)
    assert tests.wasSuccessful()
    print(json.dumps({"site": frappe.local.site, "rows": 20, "initial_save_ms": initial_ms, "measurements": results,
                      "regressions": ["notes", "one_row", "reorder", "remove", "append", "priority", "hours", "disable", "missing_rule_repair"], "rolled_back": True}, indent=2))
finally:
    frappe.db.rollback()
    frappe.destroy()
