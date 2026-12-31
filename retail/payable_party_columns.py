"""Supplier identity columns for native payable report results."""

import frappe
from frappe import _


REPORTS = {"Accounts Payable", "Accounts Payable Summary"}


def add_supplier_columns(report_name, result):
    if report_name not in REPORTS:
        return result
    columns, rows = result["columns"], result["result"]
    if not any(column.get("fieldname") == "party" for column in columns):
        return result

    # Native naming-series settings can already add either name field. Keep
    # one visible supplier name, in the requested position, for every setting.
    output = []
    for column in columns:
        if column.get("fieldname") in {"supplier_name", "party_name", "tax_id"}:
            continue
        output.append(column)
        if column.get("fieldname") == "party":
            output.extend([
                dict(fieldname="supplier_name", label=_("Supplier Name"), fieldtype="Data", width=200),
                dict(fieldname="tax_id", label=_("Tax ID"), fieldtype="Data", width=150),
            ])
    # Keep native column definitions and values; change only their presentation
    # order. Summary reports omit voucher-level fields by design.
    ageing = [column["fieldname"] for column in output
              if column.get("fieldname", "").startswith("range")
              and column["fieldname"][5:].isdigit()]
    requested = ["invoiced", "paid", "credit_note", "outstanding",
                 "voucher_type", "voucher_no", "age", *ageing,
                 "bill_no", "bill_date", "cost_center", "project"]
    tax_index = next(index for index, column in enumerate(output)
                     if column.get("fieldname") == "tax_id")
    prefix = output[:tax_index + 1]
    selected = [column for field in requested for column in output
                if column.get("fieldname") == field]
    remaining = [column for column in output[tax_index + 1:]
                 if column.get("fieldname") not in requested]
    result["columns"] = prefix + selected + remaining

    parties = sorted({row["party"] for row in rows
                      if row.get("party") and row.get("party_type") == "Supplier"})
    suppliers = {}
    if parties and frappe.has_permission("Supplier", "read"):
        for start in range(0, len(parties), 200):
            batch = parties[start:start + 200]
            for supplier in frappe.get_list(
                "Supplier", filters={"name": ["in", batch]},
                fields=["name", "supplier_name", "tax_id"], limit_page_length=len(batch),
            ):
                suppliers[supplier.name] = supplier
    for row in rows:
        supplier = suppliers.get(row.get("party")) if row.get("party_type") == "Supplier" else None
        if supplier:
            row["supplier_name"] = supplier.supplier_name or ""
            row["tax_id"] = supplier.tax_id or ""
        else:
            # Preserve names already supplied by the authorized report. Tax IDs
            # are shown only when returned by the permission-aware master query.
            row["supplier_name"] = (row.get("supplier_name") or row.get("party_name") or "") if row.get("party_type") == "Supplier" else ""
            row["tax_id"] = ""
    return result
