"""Keep native report names, permissions, exports and prepared-report execution."""
from pathlib import Path

import frappe
from frappe.core.doctype.report.report import Report
from frappe.desk.query_report import get_script as standard_get_script


class RetailReport(Report):
    def execute_module(self, filters):
        result = self._execute_retail_module(filters)
        if not result or len(result) < 2:
            return result
        from frappe.desk.query_report import get_column_as_dict, normalize_result
        from retail.report_display_names import enrich_result

        columns = [get_column_as_dict(c) for c in result[0] or []]
        output = dict(columns=columns, result=normalize_result(result[1] or [], columns))
        if self.name == "General Ledger":
            from retail.core_compat.general_ledger import label_purchase_returns

            label_purchase_returns(output)
        from retail.payable_party_columns import add_supplier_columns

        add_supplier_columns(self.name, output)
        enrich_result(output)
        return (output['columns'], output['result'], *result[2:])

    def _execute_retail_module(self, filters):
        if self.name == "Stock Ledger":
            from retail.report_speed import stock_ledger
            return stock_ledger(filters, self._execute_stock_ledger)
        if self.name in ("Accounts Receivable", "Accounts Payable"):
            from retail.core_compat.accounts_receivable import ReceivablePayableReport

            payable = self.name == "Accounts Payable"
            return ReceivablePayableReport(filters).run({
                "account_type": "Payable" if payable else "Receivable",
                "naming_by": ["Buying Settings", "supp_master_name"] if payable
                else ["Selling Settings", "cust_master_name"],
            })
        if self.name in ("Accounts Receivable Summary", "Accounts Payable Summary"):
            from retail.core_compat.accounts_receivable_summary import AccountsReceivableSummary

            payable = self.name == "Accounts Payable Summary"
            return AccountsReceivableSummary(filters).run({
                "account_type": "Payable" if payable else "Receivable",
                "naming_by": ["Buying Settings", "supp_master_name"] if payable
                else ["Selling Settings", "cust_master_name"],
            })
        if self.name == "Item-wise Sales Register":
            from erpnext.accounts.report.item_wise_sales_register.item_wise_sales_register import _execute
            from retail.report_transaction_identity import enrich_report

            result = _execute(frappe._dict(filters or {}), additional_table_columns=[{
                "fieldname": "name", "label": "Source Item Row", "fieldtype": "Data",
                "hidden": 1, "_doctype": "Sales Invoice Item",
            }])
            for row in result[1]:
                if isinstance(row, dict) and row.get("invoice") and row.get("name"):
                    row["retail_source_detail"] = row["name"]
            return enrich_report(self.name, result, filters)
        if self.name == "Gross Profit":
            from retail.core_compat.gross_profit import execute

            return execute(frappe._dict(filters or {}))
        from retail.report_transaction_identity import enrich_report

        if self.name == "Stock Balance":
            from retail.stock_report_barcodes import execute

            result = execute(self.name, filters, super().execute_module)
            return enrich_report(self.name, result, filters)
        return enrich_report(self.name, super().execute_module(filters), filters)


    def _execute_stock_ledger(self, filters):
        from retail.stock_report_barcodes import execute
        from retail.report_transaction_identity import enrich_report
        return enrich_report(self.name, execute(self.name, filters, super().execute_module), filters)


@frappe.whitelist()
def get_script(report_name):
    result = standard_get_script(report_name)
    if report_name == "Gross Profit":
        result["script"] += "\n" + Path(__file__).with_name("gross_profit_filters.js").read_text()
    if report_name in ("Stock Ledger", "Stock Balance"):
        result["script"] += "\n" + Path(__file__).with_name("stock_report_barcodes.js").read_text()
    if report_name in ("Accounts Receivable", "Accounts Payable"):
        filename = frappe.scrub(report_name) + ".js"
        result["script"] = Path(__file__).with_name(filename).read_text() + "\n//# sourceURL=retail_" + filename
        print_script = frappe.scrub(report_name) + "_print.js"
        result["script"] += "\n" + Path(__file__).with_name(print_script).read_text()
    if report_name == "General Ledger":
        result["script"] += "\n" + Path(__file__).with_name("general_ledger_print.js").read_text()
    if report_name == "Accounts Payable Summary":
        result["script"] += "\n" + Path(__file__).with_name("accounts_payable_summary_print.js").read_text()
    return result
