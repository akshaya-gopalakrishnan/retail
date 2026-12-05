"""Compare lookup values/query counts with the previous implementation on the test site."""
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
import retail.promotions.promo_price as module

bench = Path(__file__).resolve().parents[3]
os.chdir(bench / "sites")
frappe.init(site="retail-test.localhost")
frappe.connect()
frappe.set_user("Administrator")
try:
    source = subprocess.check_output(["git", "-C", str(bench / "apps/retail"), "show", "HEAD:retail/promotions/promo_price.py"], text=True)
    function = next(node for node in ast.parse(source).body if isinstance(node, ast.FunctionDef) and node.name == "get_item_for_promo_price")
    function.decorator_list = []
    namespace = dict(vars(module))
    exec(compile(ast.Module(body=[function], type_ignores=[]), "previous_lookup", "exec"), namespace)
    previous = namespace["get_item_for_promo_price"]
    samples = frappe.get_all("Item", filters={"disabled": 0}, fields=["name", "stock_uom"], limit=5)
    measurements = []
    for sample in samples:
        for uom in [None, sample.stock_uom]:
            values, timings, queries = [], [], []
            for lookup in [previous, module.get_item_for_promo_price]:
                runs = []
                for _ in range(3):
                    with patch.object(frappe.db, "get_value", wraps=frappe.db.get_value) as reads:
                        start = time.perf_counter()
                        result = lookup(item_code=sample.name, uom=uom)
                        runs.append((time.perf_counter() - start) * 1000)
                values.append(result)
                timings.append(round(statistics.median(runs), 2))
                queries.append(reads.call_count)
            assert all(values[1][key] == value for key, value in values[0].items()), "Lookup values changed"
            assert queries[1] < queries[0], "Expected fewer Item reads"
            measurements.append({"previous_ms": timings[0], "new_ms": timings[1], "previous_reads": queries[0], "new_reads": queries[1]})
    suite = unittest.defaultTestLoader.loadTestsFromName("retail.tests.test_promo_price_inputs")
    result = unittest.TextTestRunner(verbosity=1).run(suite)
    print(json.dumps({"lookups": measurements, "values_identical": True, "tests_passed": result.wasSuccessful()}, indent=2))
    if not result.wasSuccessful():
        raise RuntimeError("Promo Price input tests failed")
finally:
    frappe.db.rollback()
    frappe.destroy()
