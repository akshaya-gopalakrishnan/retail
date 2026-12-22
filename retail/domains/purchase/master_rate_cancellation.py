"""Guarded reversal of purchase-owned master defaults; no commits or ledger writes."""
import json

import frappe
from frappe.utils import flt, now

from retail.domains.item import rate_audit
from retail.domains.purchase.price_history import lock_item

AUDIT = "Retail Item Rate Audit"
PURCHASES = ("Purchase Receipt", "Purchase Invoice")


def capture(item_code, direction=None, master_only=False):
    item = frappe.get_doc("Item", item_code)
    result = {}
    for side in ("Purchase", "Selling"):
        if direction and side != direction:
            continue
        fields = rate_audit._get_item_update_values(side, {"net": 0, "vat": 0, "gross": 0})
        result["master:" + side] = {
            "doctype": "Item", "name": item_code, "direction": side,
            "guard": {"stock_uom": item.stock_uom,
                      "tax": item.get("custom_purchase_tax_template" if side == "Purchase" else "custom_tax")},
            "values": {field: item.get(field) for field in fields},
        }
        if master_only:
            continue
        prefix = "purchase" if side == "Purchase" else "selling"
        for row in item.get("custom_retail_packing_detail") or []:
            fields = [prefix + "_" + suffix for suffix in (
                "rate", "vat_mode", "vat_rate", "net_rate", "vat_amount", "gross_rate", "vat_status")]
            result[f"packing:{row.name}:{side}"] = {
                "doctype": "Retail Packing Detail", "name": row.name, "direction": side,
                "guard": {"parent": row.parent, "uom": row.uom,
                          "conversion_factor": row.conversion_factor, "disabled": row.disabled,
                          "tax": row.get("custom_purchase_tax_template" if side == "Purchase" else "custom_tax"),
                          "confirmed": row.get(prefix + "_vat_confirmed")},
                "values": {field: row.get(field) for field in fields},
            }
    if not master_only:
        for price in frappe.get_all("Item Price", filters={"item_code": item_code,
                "price_list": ["in", ["Standard Buying", "Standard Selling"]]}, fields=["*"]):
            # Record the full identity/conditions: never substitute a different price row.
            result["price:" + price.name] = {
                "doctype": "Item Price", "name": price.name,
                "direction": "Purchase" if price.price_list == "Standard Buying" else "Selling",
                "values": dict(price),
            }
    return json.loads(frappe.as_json(result))


def save_snapshot(audit_name, before, after):
    frappe.db.set_value(AUDIT, audit_name, {
        "cancellation_before": frappe.as_json(before),
        "cancellation_after": frappe.as_json(after),
    }, update_modified=False)


def begin_update(doc, method=None):
    if not doc.get("custom_update_item_master_rates") or doc.get("is_return"):
        return
    states = {}
    for item_code in sorted({r.item_code for r in doc.get("items") or [] if r.item_code}):
        lock_item(item_code)
        states[item_code] = capture(item_code)
    doc.flags.retail_master_rate_before = states
    doc.flags.retail_master_rate_audits = set(frappe.get_all(AUDIT, filters={
        "source_doctype": doc.doctype, "source_name": doc.name}, pluck="name"))


def finish_update(doc, method=None):
    states = doc.flags.get("retail_master_rate_before") or {}
    existing = doc.flags.get("retail_master_rate_audits") or set()
    for item_code, before in states.items():
        audits = frappe.get_all(AUDIT, filters={"item": item_code,
            "source_doctype": doc.doctype, "source_name": doc.name},
            fields=["name"], order_by="creation asc, name asc")
        audits = [a for a in audits if a.name not in existing]
        if not audits:
            continue
        # One journal covers repeated rows and both rate directions atomically.
        save_snapshot(audits[0].name, before, capture(item_code))
        for audit in audits[1:]:
            save_snapshot(audit.name, {}, {})
    doc.flags.retail_master_rate_before = None


def _states(audit):
    return (frappe.parse_json(audit.cancellation_before or "{}"),
            frappe.parse_json(audit.cancellation_after or "{}"))


def _same(left, right):
    return left == right


def _baseline(key, target, predecessors):
    """Walk past cancelled revisions, including cancellations out of order."""
    for audit in reversed(predecessors):
        before, after = _states(audit)
        if key not in before and key not in after:
            if audit.cancellation_processed and not audit.cancellation_before:
                raise ValueError("older cancelled entry has no cancellation snapshot")
            if (key == "master:" + audit.direction and audit.action == "Update"
                    and audit.status != "Reversed" and audit.source_doctype not in PURCHASES):
                break
            continue
        if not _same(after.get(key), target):
            break  # A manual/untracked edit established a different baseline.
        if not audit.cancellation_processed:
            break
        target = before.get(key)
    return target


def _write(key, state, item_code, preserve_version=False):
    if state is None:
        if key.startswith("price:") and frappe.db.exists("Item Price", key[6:]):
            frappe.delete_doc("Item Price", key[6:], ignore_permissions=True)
        return
    dt, name = state["doctype"], state["name"]
    values = dict(state["values"])
    if dt == "Item Price":
        # Preserve the exact old row, including currency, conditions and revision.
        for field in (("name", "creation", "owner") if preserve_version else
                      ("name", "creation", "modified", "owner", "modified_by")):
            values.pop(field, None)
        if frappe.db.exists(dt, name):
            frappe.db.set_value(dt, name, values, update_modified=not preserve_version)
        else:
            price = frappe.get_doc({"doctype": dt, "name": name, **values})
            price.db_insert()
    else:
        frappe.db.set_value(dt, name, values)
    frappe.clear_document_cache("Item", item_code)


def cancel_rates(doc, method=None):
    """Keep normal history recalculation; restore only defaults still owned here."""
    from retail.domains.item.average_purchase_rate import sync_average_purchase_rates
    from retail.domains.item.item_price_sync import recalculate_transaction_item_prices, sync_item_master_margin
    from retail.domains.purchase.price_history import rollback_selling_prices

    source = frappe.get_all(AUDIT, filters={"source_doctype": doc.doctype,
        "source_name": doc.name, "action": "Update"}, fields=["*"], order_by="creation asc, name asc")
    items = sorted({a.item for a in source})
    initial = {}
    histories = {}
    for item_code in items:
        lock_item(item_code)
        initial[item_code] = capture(item_code)
        histories[item_code] = frappe.get_all(AUDIT, filters={"item": item_code},
            fields=["*"], order_by="creation asc, name asc")

    sync_average_purchase_rates(doc)
    recalculate_transaction_item_prices(doc)
    rollback_selling_prices(doc)
    review = set()
    if doc.get("custom_update_item_master_rates") and not doc.get("is_return") and not source:
        review.update(f"{r.item_code}: no Item Rate Audit found" for r in doc.get("items") or [] if r.item_code)
    for audit in reversed(source):
        if audit.cancellation_processed or audit.status == "Reversed":
            continue
        before, after = _states(audit)
        if not audit.cancellation_before:
            message = f"{audit.item}: {audit.direction} (older entry has no cancellation snapshot)"
            review.add(message)
            frappe.db.set_value(AUDIT, audit.name, {"cancellation_processed": 1,
                "remarks": (audit.remarks or "") + "\nCancellation review: " + message}, update_modified=False)
            continue
        history = histories[audit.item]
        index = next(i for i, row in enumerate(history) if row.name == audit.name)
        restored = False
        skipped = False
        outcomes = []
        restored_directions = set()
        for key in before.keys() | after.keys():
            old, new = before.get(key), after.get(key)
            try:
                target = _baseline(key, old, history[:index])
            except ValueError as error:
                _write(key, initial[audit.item].get(key), audit.item, preserve_version=True)
                message = f"{audit.item}: {key} ({error})"
                review.add(message)
                outcomes.append(message)
                skipped = True
                continue
            if _same(old, new) and _same(target, old):
                continue
            current = initial[audit.item].get(key)
            direction = (new or old)["direction"]
            later_master_edit = key.startswith("master:") and any(
                row.direction == direction and (row.action == "Update" or row.source_doctype == AUDIT) and row.status != "Reversed"
                and not row.cancellation_processed
                and (row.source_doctype, row.source_name) != (doc.doctype, doc.name)
                for row in history[index + 1:])
            if not _same(current, new) or later_master_edit:
                # Legacy cancellation handlers must not overwrite a newer default.
                _write(key, current, audit.item, preserve_version=True)
                message = f"{audit.item}: {key} (later change preserved)"
                review.add(message)
                outcomes.append(message)
                skipped = True
                continue
            _write(key, target, audit.item)
            outcomes.append(key + " restored")
            restored_directions.add(direction)
            restored = True
        frappe.db.set_value(AUDIT, audit.name, {"cancellation_processed": 1,
            "remarks": (audit.remarks or "") + "\nCancellation: " + (
                "; ".join(sorted(outcomes)) or "Covered by the source document's combined cancellation snapshot."),
            **({"status": "Reversed"} if restored and not skipped else {})}, update_modified=False)
        for direction in sorted(restored_directions):
            original = next((row for row in source if row.item == audit.item
                             and row.direction == direction), audit)
            rate_audit._insert_audit_log(item=audit.item, action="Reverse", direction=direction,
                old=rate_audit._get_item_rate_state(
                    frappe._dict(initial[audit.item]["master:" + direction]["values"]), direction),
                new=rate_audit._get_item_rate_state(frappe.get_doc("Item", audit.item), direction),
                vat_basis=original.vat_basis, vat_rate=original.vat_rate,
                source_doctype=doc.doctype, source_name=doc.name, reversed_audit=original.name,
                remarks="Source cancelled; unchanged Item Master, packing and Item Price values restored.")
    for item_code in items:
        item = frappe.get_doc("Item", item_code)
        for row in item.get("custom_retail_packing_detail") or []:
            frappe.db.set_value("Retail Packing Detail", row.name, "packing_margin",
                flt(flt(row.selling_net_rate) - flt(row.purchase_net_rate), 2))
        sync_item_master_margin(item_code)
        frappe.db.set_value("Item", item_code, "modified", now())
        frappe.clear_document_cache("Item", item_code)
    sync_average_purchase_rates(doc)
    if review:
        frappe.msgprint("Rates requiring review:<br>" + "<br>".join(
            frappe.utils.escape_html(message) for message in sorted(review)),
            title="Purchase cancellation rates", indicator="orange")
