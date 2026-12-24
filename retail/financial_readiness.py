"""Internal, read-only financial exception detection; no API or scheduler hook.

This bounded diagnostic never grants company-wide readiness. A clean sample is
not proof that every stock pair, GL entry, capture dependency or writer is safe.
Call in a caller-owned read-only consistent snapshot and retain the returned
evidence outside native financial tables. No posting/recalculation is performed.
"""
from decimal import Decimal


def _number(value):
    if value is None:
        raise ValueError("Missing financial value")
    result = Decimal(str(value))
    if not result.is_finite():
        raise ValueError("Non-finite financial value")
    return result


def reconcile_pair(bin_rows, ledger_rows, *, complete, tolerance="0.000001"):
    """Evaluate an ordered, complete prefix without rounding source values.

    Missing opening history and rounding beyond tolerance are exceptions for
    review, never instructions to repair a ledger. Cancellation rows must be
    excluded by the collector. Input order is native posting datetime/creation/name.
    """
    tolerance = _number(tolerance)
    if tolerance < 0:
        raise ValueError("Negative tolerance")
    quantity = value = Decimal(0)
    exceptions = []
    latest = None
    count = 0
    for row in ledger_rows:
        count += 1
        quantity += _number(row["actual_qty"])
        value += _number(row["stock_value_difference"])
        for field, expected, code in (
            ("qty_after_transaction", quantity, "sle_quantity_chain"),
            ("stock_value", value, "sle_valuation_chain"),
        ):
            actual = _number(row[field])
            if abs(expected - actual) > tolerance:
                exceptions.append(dict(code=code, name=row["name"], expected=str(expected), actual=str(actual)))
        latest = row
    if not complete:
        exceptions.append(dict(code="incomplete_ledger_scan"))
    if len(bin_rows) != 1:
        exceptions.append(dict(code="missing_or_duplicate_bin", count=len(bin_rows)))
    elif complete:
        for field, expected, code in (
            ("actual_qty", _number(latest["qty_after_transaction"]) if latest else Decimal(0), "bin_sle_quantity"),
            ("stock_value", _number(latest["stock_value"]) if latest else Decimal(0), "bin_sle_valuation"),
        ):
            actual = _number(bin_rows[0][field])
            if abs(actual - expected) > tolerance:
                exceptions.append(dict(code=code, expected=str(expected), actual=str(actual)))
    return dict(rows_checked=count, complete=complete, exceptions=exceptions,
                consistent=complete and not exceptions)


def freshness_exceptions(source, captured, *, report_coordinate=None, capture_state=None):
    """Coordinates are opaque identities, not sortable GTID strings.

    Adapter supplies source identity AND commit coordinate, freshly observed.
    This detects mismatch; equality alone cannot certify a consistent capture.
    """
    issues = []
    valid = lambda coordinate: (isinstance(coordinate, dict)
        and bool(coordinate.get("source_id")) and bool(coordinate.get("commit")))
    if not valid(source) or not valid(captured):
        issues.append(dict(code="capture_coordinate_unavailable"))
    elif source != captured:
        issues.append(dict(code="stale_capture_coordinate"))
    if capture_state != "Ready":
        issues.append(dict(code="capture_not_ready", state=capture_state))
    if not valid(report_coordinate) or not valid(captured) or report_coordinate != captured:
        issues.append(dict(code="financial_reporting_freshness_unproven"))
    return issues


def collect_pair_exceptions(company, pairs, *, max_pairs=50, max_rows=10000):
    """Administrator-only bounded diagnostic. Uses SELECTs and changes no state.

    Exact pairs are explicit so this cannot silently represent a sampled scan as
    a whole-company reconciliation. Bounds apply to total ledger rows returned.
    Financial consistency beyond this scope, concurrent source changes and
    capture/report freshness remain unproven; readiness always stays closed.
    """
    import frappe

    if frappe.session.user != "Administrator":
        frappe.throw("Financial diagnostics require Administrator", frappe.PermissionError)
    if not 1 <= max_pairs <= 500 or not 1 <= max_rows <= 100000:
        raise ValueError("Invalid diagnostic bounds")
    pairs = list(pairs)
    if not pairs or len(pairs) > max_pairs or len(set(pairs)) != len(pairs):
        raise ValueError("Supply distinct bounded item/warehouse pairs")
    if not frappe.db.exists("Company", company):
        raise ValueError("Unknown company")
    results = []
    remaining = max_rows
    for item, warehouse in pairs:
        if frappe.db.get_value("Warehouse", warehouse, "company") != company:
            raise ValueError("Warehouse outside selected company")
        bins = frappe.db.sql("""SELECT name, actual_qty, stock_value FROM `tabBin`
            WHERE item_code=%s AND warehouse=%s LIMIT 2""", (item, warehouse), as_dict=True)
        rows = frappe.db.sql("""SELECT name, actual_qty, qty_after_transaction,
            stock_value_difference, stock_value FROM `tabStock Ledger Entry`
            WHERE company=%s AND item_code=%s AND warehouse=%s AND is_cancelled=0
            ORDER BY posting_datetime, creation, name LIMIT %s""",
            (company, item, warehouse, remaining + 1), as_dict=True)
        complete = len(rows) <= remaining
        checked = rows[:remaining]
        remaining -= len(checked)
        result = reconcile_pair(bins, checked, complete=complete)
        results.append(dict(item_code=item, warehouse=warehouse, **result))
    pending = frappe.db.sql("""SELECT name, status, company FROM `tabRepost Item Valuation`
        WHERE docstatus<2 AND status NOT IN ('Completed','Skipped')
        AND (company=%s OR company IS NULL OR company='') ORDER BY name LIMIT 101""",
        company, as_dict=True)
    exceptions = [dict(code="company_wide_reconciliation_unproven"),
                  dict(code="financial_reporting_freshness_unproven"),
                  dict(code="capture_coordinate_unavailable")]
    if pending:
        exceptions.append(dict(code="pending_valuation_work", displayed=min(100, len(pending)),
                               truncated=len(pending) > 100))
    return dict(company=company, pairs=results, pending_valuation=pending[:100],
                exceptions=exceptions, reporting_ready=False, scope="explicit_pairs",
                native_records_modified=False, posting_tests_authorized=False)
