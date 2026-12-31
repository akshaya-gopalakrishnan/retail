"""Signed receipt rounding, once per line (never per quantity)."""
import frappe
from frappe.utils import flt


def item_adjustment(payload):
    return sum(flt(row.get("item_roundoff")) for row in payload.get("items") or [])


def has_item_rounding(payload):
    return any("item_roundoff" in row for row in payload.get("items") or [])


def totals(payload, unrounded):
    """Return ERP grand total, payable total and signed rounding adjustment.

    With rounded_total, grand_total may be the unrounded amount or the final
    terminal amount. Without rounded_total, grand_total is the final payable.
    Header rounding_adjustment is a summary, not an additional adjustment.
    """
    adjustment = item_adjustment(payload)
    expected = flt(unrounded + adjustment, 2)
    if payload.get("rounding_adjustment") is not None and flt(payload["rounding_adjustment"], 2) != flt(adjustment, 2):
        frappe.throw("POS rounding_adjustment does not match signed item_roundoff totals.")
    if payload.get("rounded_total") is not None and flt(payload["rounded_total"], 2) != expected:
        frappe.throw("POS rounded_total does not match item totals plus signed item_roundoff.")
    if payload.get("grand_total") is not None:
        allowed = (expected, flt(unrounded, 2)) if payload.get("rounded_total") is not None else (expected,)
        if flt(payload["grand_total"], 2) not in allowed:
            frappe.throw("POS grand_total does not match item totals plus signed item_roundoff.")
    return unrounded, expected, adjustment
