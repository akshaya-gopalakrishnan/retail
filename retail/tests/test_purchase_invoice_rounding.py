"""Rollback-only integration coverage for manual rounding and native ledgers."""
import json

import frappe
from frappe.utils import flt, today
from erpnext.accounts.doctype.payment_entry.payment_entry import get_payment_entry
from retail.purchase_invoice_rounding import basis


def run_checks():
    """Run against an existing invoice's copied data, never change that draft."""
    frappe.db.savepoint("manual_rounding_checks")
    report = []
    try:
        source = frappe.copy_doc(frappe.get_doc("Purchase Invoice", "PI-106"))
        # Use new plain stock items so no original serial/batch bundle is reused.
        for row in source.items:
            item = frappe.get_doc(dict(doctype="Item", item_code="ROUND-CHECK-" + frappe.generate_hash(length=10),
                item_name="Rollback rounding check", item_group=frappe.db.get_value("Item", row.item_code, "item_group"),
                stock_uom=row.stock_uom, is_stock_item=1,
                custom_purchase_tax_template=frappe.db.get_value("Item", row.item_code, "custom_purchase_tax_template"))).insert()
            row.item_code = item.name
            row.serial_and_batch_bundle = None
            row.batch_no = row.serial_no = None
            row.purchase_order = row.po_detail = row.purchase_receipt = row.pr_detail = None
            row.barcode = None
        for apply_on, discount, percentage in (("Grand Total", 0, 0), ("Grand Total", 1.25, 0), ("Grand Total", 0, 5), ("Net Total", 1.25, 0), ("Net Total", 0, 5)):
            for target in (90, 91, 91.50, 93):
                doc = frappe.copy_doc(source)
                doc.posting_date = doc.bill_date = doc.due_date = today()
                doc.set("payment_schedule", [])
                doc.custom_manual_rounding = 0
                doc.disable_rounded_total = 0
                doc.additional_discount_percentage = percentage
                doc.discount_amount = discount
                doc.apply_discount_on = apply_on
                doc.calculate_taxes_and_totals()
                stock_fields = ("item_code", "qty", "stock_qty", "rate", "net_rate", "net_amount", "valuation_rate", "stock_uom", "warehouse")
                before = [[row.get(k) for k in stock_fields] for row in doc.items]
                taxes = [(row.tax_amount, row.tax_amount_after_discount_amount) for row in doc.taxes]
                grand_total = doc.grand_total
                doc.custom_manual_rounding = 1
                doc.custom_manual_rounded_total = target
                doc.custom_manual_rounding_basis = basis(doc)
                doc.calculate_taxes_and_totals()
                assert doc.grand_total == grand_total
                assert before == [[row.get(k) for k in stock_fields] for row in doc.items]
                assert taxes == [(row.tax_amount, row.tax_amount_after_discount_amount) for row in doc.taxes]
                assert doc.rounded_total == target
                assert doc.outstanding_amount == target
                assert doc.rounding_adjustment == flt(target - grand_total, doc.precision("rounding_adjustment"))
                doc.insert()
                doc.reload()
                assert doc.rounded_total == target, "Reload lost manual total"
                doc.submit()
                gl = frappe.get_all("GL Entry", filters={"voucher_type": "Purchase Invoice", "voucher_no": doc.name}, fields=["account", "debit", "credit"])
                assert gl, "No accounting posted"
                assert abs(sum(row.debit - row.credit for row in gl)) < 0.001, "Unbalanced GL"
                supplier_total = sum(row.credit - row.debit for row in gl if row.account == doc.credit_to)
                assert flt(supplier_total, 2) == target, (supplier_total, target)
                sle = frappe.get_all("Stock Ledger Entry", filters={"voucher_type": "Purchase Invoice", "voucher_no": doc.name}, fields=["item_code", "actual_qty", "stock_value_difference"])
                assert len(sle) == len(doc.items)
                assert flt(sum(row.stock_value_difference for row in sle), 2) == flt(doc.base_net_total, 2), "Rounding altered stock value"
                assert sum(row.actual_qty for row in sle) == sum(row.stock_qty for row in doc.items)
                payment = get_payment_entry("Purchase Invoice", doc.name)
                assert payment.references[0].outstanding_amount == target
                assert payment.references[0].allocated_amount == target
                if target == 91.5 and discount == 1.25 and apply_on == "Grand Total":
                    payment.reference_no = "ROUNDING-ROLLBACK-CHECK"
                    payment.reference_date = today()
                    payment.insert()
                    payment.submit()
                    doc.reload()
                    assert doc.outstanding_amount == 0, "Payment did not fully settle manual total"
                    payment.cancel()
                    doc.reload()
                    assert doc.outstanding_amount == target
                # Native cancellation must reverse both accounting and stock successfully.
                doc.cancel()
                report.append(dict(apply_on=apply_on, percentage=percentage, discount=discount, target=target, grand_total=grand_total, gl_balanced=True, payment=payment.references[0].allocated_amount, update_stock=doc.update_stock))
        # Direct Is Paid purchases use native cash/supplier/round-off postings.
        mode, cash_account = frappe.db.get_value("Mode of Payment Account", {
            "company": source.company, "default_account": ["is", "set"]}, ["parent", "default_account"])
        round_account = frappe.get_cached_value("Company", source.company, "round_off_account") or frappe.get_cached_value("Company", source.company, "default_expense_account")
        for target, paid in ((2, 2), (91.5, 91.5), (3, 1)):
            doc = frappe.copy_doc(source)
            doc.posting_date = doc.bill_date = doc.due_date = today()
            doc.set("payment_schedule", [])
            doc.additional_discount_percentage = 0
            doc.discount_amount = 1.25
            doc.apply_discount_on = "Grand Total"
            doc.custom_manual_rounding = 0
            doc.disable_rounded_total = 0
            doc.calculate_taxes_and_totals()
            doc.custom_manual_rounding = 1
            doc.custom_manual_rounded_total = target
            doc.custom_manual_rounding_basis = basis(doc)
            doc.is_paid = 1
            doc.mode_of_payment = mode
            doc.cash_bank_account = cash_account
            doc.paid_amount = paid
            doc.insert()
            doc.submit()
            doc.reload()
            assert doc.paid_amount == paid
            assert doc.outstanding_amount == target - paid
            gl = frappe.get_all("GL Entry", filters={"voucher_type": "Purchase Invoice", "voucher_no": doc.name}, fields=["account", "debit", "credit"])
            assert abs(sum(row.debit - row.credit for row in gl)) < 0.001
            assert flt(sum(row.credit - row.debit for row in gl if row.account == doc.credit_to), 2) == target - paid
            assert flt(sum(row.credit - row.debit for row in gl if row.account == cash_account), 2) == paid
            assert flt(sum(row.debit - row.credit for row in gl if row.account == round_account), 2) == doc.base_rounding_adjustment
            sle = frappe.get_all("Stock Ledger Entry", filters={"voucher_type": "Purchase Invoice", "voucher_no": doc.name}, fields=["actual_qty", "stock_value_difference"])
            assert flt(sum(row.stock_value_difference for row in sle), 2) == flt(doc.base_net_total, 2)
            doc.cancel()
            report.append(dict(is_paid=True, target=target, paid=paid, supplier_outstanding=target-paid, round_off=doc.rounding_adjustment, gl_balanced=True))
        # Stale basis is refused on the server, including API requests.
        doc = frappe.copy_doc(source)
        doc.custom_manual_rounding = 0
        doc.calculate_taxes_and_totals()
        doc.custom_manual_rounding = 1
        doc.custom_manual_rounded_total = 91.5
        doc.custom_manual_rounding_basis = basis(doc)
        doc.items[0].rate += 1
        try:
            doc.calculate_taxes_and_totals()
        except frappe.ValidationError:
            pass
        else:
            raise AssertionError("Changed invoice accepted a stale manual total")
        print(json.dumps({"cases": report, "stale_basis_rejected": True}))
    finally:
        frappe.db.rollback(save_point="manual_rounding_checks")
