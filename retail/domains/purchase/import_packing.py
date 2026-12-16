"""Resolve customer-facing packing names on new Purchase Invoice imports."""

from decimal import Decimal, InvalidOperation

import frappe


def resolve_import_packing(doc, method=None):
    # Keep saved documents, APIs and interactive entry outside this adaptation.
    if not frappe.flags.in_import or doc.doctype != "Purchase Invoice" or not doc.is_new():
        return
    items = {}
    for row in doc.get("items") or []:
        if not row.get("item_code") or not row.get("uom"):
            continue
        code = row.item_code
        if code not in items:
            items[code] = frappe.get_cached_doc("Item", code)
        item = items[code]
        conversions = {r.uom: r.conversion_factor for r in item.get("uoms") or []}
        # Explicit native UOMs (including the stock UOM) retain normal behavior.
        if row.uom == item.stock_uom or row.uom in conversions:
            continue
        candidates = [p for p in item.get("custom_retail_packing_detail") or []
                      if not p.get("disabled") and p.get("packing_uom") == row.uom]
        if not candidates:
            continue
        barcode = row.get("barcode")
        if barcode:
            candidates = [p for p in candidates if p.get("barcode") == barcode]
        choices = {(p.get("uom"), p.get("conversion_factor")) for p in candidates}
        if len(choices) != 1:
            frappe.throw(f"Row {row.idx}: Packing {row.uom} for item {code} is ambiguous "
                         "or does not match the barcode. Supply the packing barcode.")
        native_uom, factor = next(iter(choices))
        try:
            factor = Decimal(str(factor))
            native_factor = Decimal(str(conversions.get(native_uom)))
        except (InvalidOperation, ValueError):
            frappe.throw(f"Row {row.idx}: Fix the packing conversion on item {code} before importing.")
        if not factor.is_finite() or factor <= 0 or factor != native_factor:
            frappe.throw(f"Row {row.idx}: Fix the packing conversion on item {code} before importing.")
        # Keep the entered UOM: its own whole-number rule remains authoritative.
        # Core calculates stock quantities, rates and amounts using this factor.
        row.conversion_factor = float(factor)
        row.stock_uom = item.stock_uom
