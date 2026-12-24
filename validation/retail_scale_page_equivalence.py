"""Read-only MariaDB key-order oracle for the Retail paging candidate.

This verifies paging, not profitability values or report performance acceptance.
"""
import hashlib
import datetime
import json
from pathlib import Path
import uuid

from capture import connection, query
from guard import ROOT, verify
from retail_profit_page_keys import page_keys


def main():
    verify()
    db = connection(True, "phase5_scale")
    scope = "cb71eaaa45384dfd93f691b055c9cced"
    checks = []
    try:
        query(db, "SET SESSION max_statement_time=30")
        query(db, "SET SESSION TRANSACTION READ ONLY")
        db.begin()
        latest = query(db, """SELECT MAX(posting_date) day
            FROM phase5_scale_projection.compact_invoice WHERE scope=%s""", scope)[0]["day"]
        last_invoice = query(db, """SELECT MAX(invoice) invoice
            FROM phase5_scale_projection.compact_invoice WHERE scope=%s AND posting_date=%s""",
            (scope, latest))[0]["invoice"]
        lo, hi = str(latest - datetime.timedelta(days=1)), str(latest)
        for size in (1, 2, 7, 20, 500):
            after = None
            for label in ("first", "continuation", "exhausted-date"):
                if label == "exhausted-date":
                    after = dict(posting_date=str(latest), invoice=last_invoice)
                actual = page_keys(query, db, scope, lo, hi, size, after)
                args = [scope, lo, hi]
                continuation = ""
                if after:
                    continuation = " AND (posting_date<%s OR (posting_date=%s AND invoice>%s))"
                    args += [after["posting_date"], after["posting_date"], after["invoice"]]
                args.append(size + 1)
                expected = query(db, """SELECT invoice,posting_date FROM phase5_scale_projection.compact_invoice
                    WHERE scope=%s AND posting_date BETWEEN %s AND %s"""
                    + continuation + " ORDER BY posting_date DESC,invoice LIMIT %s", tuple(args))
                assert actual == expected, (size, label)
                checks.append(dict(page_size=size, boundary=label, rows=len(actual), exact=True))
                if label == "first":
                    last = actual[size - 1]
                    after = dict(posting_date=str(last["posting_date"]), invoice=last["invoice"])
        plan = query(db, """EXPLAIN SELECT MAX(posting_date) posting_date
            FROM phase5_scale_projection.compact_invoice WHERE scope=%s
            AND posting_date>=%s AND posting_date<=%s""", (scope, "2026-01-01", "2026-12-31"))
        db.rollback()
        helper = Path(page_keys.__code__.co_filename)
        result = dict(checks=checks, source_scope=scope, dates=[lo, hi], date_endpoint_plan=plan,
                      helper_sha256=hashlib.sha256(helper.read_bytes()).hexdigest(),
                      native_rows_modified=False, native_function_replacement=False,
                      qualification="Native MariaDB SQL key-order equivalence, not application or financial acceptance")
        path = ROOT / "phase5/evidence" / ("retail-page-equivalence-" + uuid.uuid4().hex + ".json")
        with path.open("x") as stream:
            json.dump(result, stream, indent=2, default=str)
        print(json.dumps(dict(evidence=str(path), cases=len(checks), exact=True), default=str))
    finally:
        db.rollback()
        db.close()


if __name__ == "__main__":
    main()
