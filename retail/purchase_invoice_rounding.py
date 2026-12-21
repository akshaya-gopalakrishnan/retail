"""Manual final-total rounding using ERPNext's existing accounting fields."""
import math

import frappe
from frappe import _
from frappe.utils import flt
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from erpnext.accounts.doctype.purchase_invoice.purchase_invoice import PurchaseInvoice
from erpnext.controllers.taxes_and_totals import calculate_taxes_and_totals


def install():
    create_custom_fields({"Purchase Invoice": [
        dict(fieldname="custom_manual_rounding", label="Manual Round Off", fieldtype="Check",
             insert_after="grand_total", default="0", no_copy=1),
        dict(fieldname="custom_manual_rounded_total", label="Manual Rounded Total", fieldtype="Currency",
             options="currency", insert_after="custom_manual_rounding", no_copy=1,
             depends_on="eval:doc.custom_manual_rounding", mandatory_depends_on="eval:doc.custom_manual_rounding",
             description="Enter the final amount to pay, not the deduction. Example: for 15.00 less 2.00, enter 13.00. Difference posts to the Round Off Account."),
        dict(fieldname="custom_manual_rounding_previous_disabled", fieldtype="Check", hidden=1,
             no_copy=1, insert_after="custom_manual_rounded_total"),
        dict(fieldname="custom_manual_rounding_basis", fieldtype="Long Text", hidden=1,
             read_only=1, no_copy=1, insert_after="custom_manual_rounded_total"),
    ]}, ignore_validate=True)


def basis(doc):
    """Same deterministic, local snapshot as the browser; no database reads."""
    number = lambda value: f"{flt(value):.6f}"
    return frappe.as_json([
        [doc.get(k) or "" for k in ("company", "currency", "apply_discount_on")],
        [number(doc.get(k)) for k in ("conversion_rate", "grand_total", "discount_amount", "additional_discount_percentage")],
        [[row.item_code or "", row.uom or "", *[number(row.get(k)) for k in
          ("qty", "rate", "conversion_factor", "net_amount", "discount_percentage", "discount_amount")]]
         for row in doc.items],
        [[row.account_head or "", row.charge_type or "", row.category or "", row.add_deduct_tax or "",
          *[number(row.get(k)) for k in ("rate", "tax_amount_after_discount_amount")]]
         for row in doc.taxes],
    ], indent=None, separators=(",", ":"), ensure_ascii=False)


class ManualRoundingTotals(calculate_taxes_and_totals):
    def calculate_total_advance(self):
        # Called by native calculation only after all discount/shipping passes.
        doc = self.doc
        if doc.get("custom_manual_rounding"):
            if doc.is_return or doc.is_internal_transfer():
                frappe.throw(_("Manual Round Off is supported on ordinary Purchase Invoices only."))
            if doc.disable_rounded_total:
                frappe.throw(_("Uncheck Disable Rounded Total to use Manual Round Off."))
            target = flt(doc.custom_manual_rounded_total, doc.precision("rounded_total"))
            if not math.isfinite(target) or target <= 0 or flt(doc.grand_total) <= 0:
                frappe.throw(_("Manual Rounded Total must be greater than zero."))
            if doc.custom_manual_rounding_basis != basis(doc):
                frappe.throw(_("Invoice amounts changed. Clear and enter Manual Rounded Total again to confirm it."))
            doc.rounded_total = target
            doc.rounding_adjustment = flt(target - doc.grand_total, doc.precision("rounding_adjustment"))
            self._set_in_company_currency(doc, ["rounding_adjustment", "rounded_total"])
        return super().calculate_total_advance()


class RetailPurchaseInvoice(PurchaseInvoice):
    def calculate_taxes_and_totals(self):
        if not self.get("custom_manual_rounding"):
            return super().calculate_taxes_and_totals()
        ManualRoundingTotals(self)


def refresh_manual_rounding(doc):
    """Reapply only payable arithmetic after Retail's explicit VAT totals."""
    calculator = object.__new__(ManualRoundingTotals)
    calculator.doc = doc
    calculator.calculate_total_advance()
