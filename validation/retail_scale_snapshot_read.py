"""Benchmark the retained POS snapshot reader without replacing report functions.

These are reader-component measurements, never application/browser acceptance.
No native function is replaced and no report or public route is registered.
"""
import argparse
import hashlib
import json
from pathlib import Path
import time
import uuid

from guard import ROOT, verify
from capture import connection, query
from scale_projection import CONTROL
import reporting


def validate(scope, baseline=False):
    if baseline:
        from scale_report_reader import read
    else:
        from retail_scale_snapshot_reader import read
    paths = [Path(__file__).resolve(), Path(read.__code__.co_filename).resolve()]
    if not baseline:
        from retail_profit_page_keys import page_keys
        paths.append(Path(page_keys.__code__.co_filename).resolve())
    implementation_hashes = {str(path): hashlib.sha256(path.read_bytes()).hexdigest() for path in paths}
    verify()
    frappe = reporting.connect(scratch=True)
    try:
        db = connection(True, "phase5_scale")
        try:
            stored = query(db, f"SELECT * FROM {CONTROL}.scope WHERE name=%s", scope)[0]
        finally:
            db.close()
        filters = dict(company="Performance Synthetic", from_date="2026-01-01",
                       to_date="2026-12-31", pos_invoice=["<=", stored["after_name"]])
        start = time.monotonic()
        first = read(scope, filters)
        initial = time.monotonic() - start
        names = [r["invoice_no"] for r in first["result"] if not r.get("is_total_row")]
        from retail.retail_app.report.stock_movement_utils import run_query_report
        native = run_query_report("POS Invoice Profit", filters=dict(filters, pos_invoice=["in", names]),
                                  ignore_prepared_report=True)
        assert native["columns"] == first["columns"]
        assert reporting.canonical(native["result"][:-1]) == reporting.canonical(first["result"][:-1])
        count = frappe.db.sql("""SELECT COUNT(*) FROM `tabPOS Invoice`
            WHERE company=%s AND docstatus=1 AND posting_date BETWEEN %s AND %s AND name<=%s""",
            (filters["company"], filters["from_date"], filters["to_date"], stored["after_name"]))[0][0]
        assert count == first["count"] == stored["invoices"]
        samples = []
        for _ in range(5):
            start = time.monotonic()
            result = read(scope, filters)
            samples.append(time.monotonic() - start)
            assert result["result"] == first["result"]
        if first["next_token"]:
            second = read(scope, filters, after=first["next_token"])
            assert not set(names) & {r.get("invoice_no") for r in second["result"] if not r.get("is_total_row")}
        frappe.set_user("Guest")
        try:
            read(scope, filters)
        except frappe.PermissionError:
            pass
        else:
            raise AssertionError("Guest allowed to access retained snapshot")
        result = dict(scope=scope, item_lines=stored["actual_lines"], invoices=count,
                      implementation_sha256=implementation_hashes,
                      reader_implementation="retained mixed-order reader" if baseline else "Retail bounded date/invoice reader",
                      first_observed_reader_seconds=initial, repeated_reader_seconds=samples,
                      native_page_rows_exact=True, native_columns_exact=True,
                      source_filter_count_exact=True, summary=first["summary"], guest_denied=True,
                      native_function_replacement=False, application_report_tested=False,
                      dashboard_tested=False, database_cold_tested=False,
                      restricted_users_tested=False, live_freshness_certified=False,
                      full_filter_native_totals_tested=False, reader_enabled=False,
                      qualification="Frozen reader component; native first-page oracle and count; no application acceptance")
        assert implementation_hashes == {str(path): hashlib.sha256(path.read_bytes()).hexdigest() for path in paths}, "Reader source changed during measurement"
        path = ROOT / "phase5/evidence" / ("retail-only-snapshot-read-" + str(stored["actual_lines"]) + "-" + uuid.uuid4().hex + ".json")
        with path.open("x") as stream:
            json.dump(result, stream, indent=2, default=str)
        print(json.dumps(dict(evidence=str(path), **result), default=str), flush=True)
    finally:
        frappe.db.rollback()
        frappe.destroy()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scope")
    parser.add_argument("--baseline", action="store_true")
    args = parser.parse_args()
    validate(args.scope, baseline=args.baseline)
