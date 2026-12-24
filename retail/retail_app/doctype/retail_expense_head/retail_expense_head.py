import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt
from retail.retail_app.doctype.retail_expense_entry.retail_expense_entry import account_for_company, input_tax_account, tax_code_values


class RetailExpenseHead(Document):
    def autoname(self):
        from retail.expense_numbering import next_name
        self.name = next_name(self.doctype)

    def validate(self):
        if frappe.db.exists(self.doctype, {'company': self.company, 'expense_head': self.expense_head,
                                          'name': ['!=', self.name]}):
            frappe.throw(_('This expense head already exists for this company.'))
        account_for_company(self.expense_account, self.company, root_type='Expense')
        values = tax_code_values(self.tax_template, self.company)
        self.tax_rate, self.tax_account = values.tax_rate, values.tax_account
        if not 0 <= flt(self.tax_rate) <= 100:
            frappe.throw(_('Tax rate must be between 0 and 100.'))
        if self.tax_rate and not self.tax_account:
            frappe.throw(_('Select an input tax account.'))
        if self.tax_account:
            input_tax_account(self.tax_account, self.company)

    def on_update(self):
        from retail.expense_list import head_updated
        head_updated(self)
