"""Complete permission-aware native list comparison on the retained fixture.

This verifies the common paging primitive, not Van business context acceptance.
"""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import time
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "performance-phase1/phase2"))
from guard import connect
from performance_core_integrity import snapshot, compare


def digest(rows, state):
    for row in rows:
        state.update((json.dumps(row, sort_keys=True, default=str) + "\n").encode())


def main():
    before = snapshot(ROOT)
    directory = HERE / "evidence"
    directory.mkdir(exist_ok=True)
    stem = "mobile-list-paging-" + uuid.uuid4().hex
    (directory / (stem + "-core-before.json")).write_text(json.dumps(before, sort_keys=True))
    spec = importlib.util.spec_from_file_location("retail_paging", HERE.parent / "retail/mobile_list_paging.py")
    paging = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(paging)
    f = connect()
    results = []
    try:
        f.db.rollback()
        f.db.sql("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY")
        for user in ("Administrator", "perf-pos-a@example.invalid", "perf-pos-b@example.invalid"):
            f.set_user(user)
            filters = dict(company="Performance Synthetic", docstatus=["<", 2])
            fields = ["name", "customer", "posting_date", "grand_total", "outstanding_amount", "docstatus", "currency"]
            started = time.monotonic()
            original = f.get_list("Sales Invoice", filters=filters, fields=fields,
                                  order_by="name asc", limit_page_length=0)
            original_seconds = time.monotonic() - started
            expected, count = hashlib.sha256(), len(original)
            digest(original, expected)
            del original
            started = time.monotonic()
            first = paging.page(f.get_list, "Sales Invoice", filters, fields, page_length=200)
            first_seconds = time.monotonic() - started
            state, actual, queries = hashlib.sha256(), 0, 0
            current = first
            while True:
                digest(current["rows"], state)
                actual += len(current["rows"])
                queries += 1
                if not current["has_more"]:
                    break
                current = paging.page(f.get_list, "Sales Invoice", filters, fields,
                                      after=current["next_after"], page_length=200)
            assert actual == count and state.digest() == expected.digest()
            results.append(dict(user=user, rows=actual, native_unbounded_seconds=original_seconds,
                bounded_first_page_seconds=first_seconds, complete_traversal_seconds=time.monotonic()-started,
                queries=queries, page_length=200, maximum_query_result_rows=201,
                payload_and_order_exact=True, permission_engine="native frappe.get_list"))
    finally:
        f.db.rollback()
        f.destroy()
    result = dict(results=results, shared_host=True, database_cold=False,
                  browser_tested=False, van_context_tested=False, endpoint_enabled=False,
                  core_integrity=compare(before, snapshot(ROOT)))
    path = directory / (stem + ".json")
    with path.open("x") as stream:
        json.dump(result, stream, indent=2)
    print(json.dumps(dict(evidence=str(path), **result)))
    assert result["core_integrity"]["unchanged"]


if __name__ == "__main__":
    main()
