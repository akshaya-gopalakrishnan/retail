"""Expense entry facade; all ledger posting stays in ERPNext documents."""
import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt, getdate


def account_for_company(name, company, *, root_type=None, payment=False):
    account = frappe.get_doc('Account', name)
    account.check_permission('read')
    if account.company != company or account.is_group or account.disabled:
        frappe.throw(_('Select an enabled ledger account in the expense company.'))
    currency = frappe.get_cached_value('Company', company, 'default_currency')
    if (account.account_currency or currency) != currency:
        frappe.throw(_('Expense Entry currently supports company currency accounts only.'))
    if root_type and account.root_type != root_type:
        frappe.throw(_('Account {0} must be an {1} account.').format(name, root_type))
    if payment and account.account_type not in ('Cash', 'Bank'):
        frappe.throw(_('Paid From must be a cash or bank account.'))
    return account


def input_tax_account(name, company):
    account = account_for_company(name, company)
    if account.account_type != 'Tax' or account.root_type not in ('Asset', 'Liability'):
        frappe.throw(_('Select a tax ledger under Assets or Liabilities.'))
    return account


def tax_code_values(name, company):
    if not name:
        return frappe._dict(tax_account=None, tax_rate=0)
    template = frappe.get_doc('Item Tax Template', name)
    template.check_permission('read')
    if template.disabled or template.company != company or len(template.taxes) != 1:
        frappe.throw(_('Select an enabled tax code with one input tax account in this company.'))
    tax = template.taxes[0]
    input_tax_account(tax.tax_type, company)
    if not 0 <= flt(tax.tax_rate) <= 100:
        frappe.throw(_('Tax rate must be between 0 and 100.'))
    return frappe._dict(tax_account=tax.tax_type, tax_rate=tax.tax_rate)


@frappe.whitelist()
def get_tax_code(name, company):
    if not frappe.has_permission('Retail Expense Entry', 'create'):
        frappe.throw(_('Not permitted'), frappe.PermissionError)
    return tax_code_values(name, company)


@frappe.whitelist()
def get_default_inclusive_tax(company):
    if not frappe.has_permission('Retail Expense Entry', 'create'):
        frappe.throw(_('Not permitted'), frappe.PermissionError)
    name = frappe.db.get_value('Item Tax Template',
        {'company': company, 'disabled': 0, 'title': 'UAE VAT 5%'}, 'name')
    if not name:
        frappe.throw(_('Set up an enabled UAE VAT 5% tax code for this company.'))
    values = tax_code_values(name, company)
    if flt(values.tax_rate) != 5:
        frappe.throw(_('The UAE VAT 5% tax code must have a 5% rate.'))
    values.tax_template = name
    return values


@frappe.whitelist()
def get_payment_account(mode_of_payment, company):
    if not frappe.has_permission('Retail Expense Entry', 'create'):
        frappe.throw(_('Not permitted'), frappe.PermissionError)
    mode = frappe.get_doc('Mode of Payment', mode_of_payment)
    mode.check_permission('read')
    return {'account': next((row.default_account for row in mode.accounts if row.company == company), None)}


class RetailExpenseEntry(Document):
    def autoname(self):
        from retail.expense_numbering import next_name
        self.name = next_name(self.doctype)

    def onload(self):
        if self.docstatus == 1 and self.purchase_invoice:
            self.set_onload('current_outstanding', frappe.db.get_value(
                'Purchase Invoice', self.purchase_invoice, 'outstanding_amount'))

    def validate(self):
        # Accounting references are server-owned, including child payment references.
        previous = self.get_doc_before_save()
        for field in ('purchase_invoice', 'journal_entry'):
            if self.get(field) != (previous.get(field) if previous else None):
                frappe.throw(_('Accounting references are assigned on posting.'))
        previous_payments = {r.name: r.payment_entry for r in previous.payments} if previous else {}
        for row in self.payments:
            if row.payment_entry != previous_payments.get(row.name):
                frappe.throw(_('Payment references are assigned on posting.'))
        self.currency = frappe.get_cached_value('Company', self.company, 'default_currency')
        center = frappe.get_doc('Cost Center', self.cost_center)
        if center.company != self.company or center.is_group or center.disabled:
            frappe.throw(_('Select an enabled branch / cost center in this company.'))
        if not self.items:
            frappe.throw(_('Add at least one expense.'))
        precision = self.precision('grand_total')
        self.net_total = self.tax_total = 0
        head_labels = []
        for row in self.items:
            head = frappe.get_doc('Retail Expense Head', row.expense_head)
            head.check_permission('read')
            if head.disabled or head.company != self.company:
                frappe.throw(_('Expense head must be enabled and belong to this company.'))
            head_labels.append(head.expense_head)
            row.expense_account = head.expense_account
            account_for_company(row.expense_account, self.company, root_type='Expense')
            if row.tax_inclusive and not row.tax_template:
                row.tax_template = get_default_inclusive_tax(self.company).tax_template
            values = tax_code_values(row.tax_template, self.company)
            row.tax_rate, row.tax_account = values.tax_rate, values.tax_account
            if flt(row.amount) <= 0 or not 0 <= flt(row.tax_rate) <= 100:
                frappe.throw(_('Expense amounts must be positive and tax rates between 0 and 100.'))
            if flt(row.tax_rate):
                if not row.tax_account:
                    frappe.throw(_('Select an input tax account for every taxed row.'))
                input_tax_account(row.tax_account, self.company)
            if head.proof_required and not self.receipt:
                frappe.throw(_('Attach a receipt for {0}.').format(head.expense_head))
            row.net_amount = flt(flt(row.amount) / (1 + flt(row.tax_rate) / 100)
                                 if row.tax_inclusive else row.amount, precision)
            row.tax_amount = flt(flt(row.amount) - row.net_amount if row.tax_inclusive
                                 else row.net_amount * flt(row.tax_rate) / 100, precision)
            row.total = flt(row.net_amount + row.tax_amount, precision)
            self.net_total += row.net_amount
            self.tax_total += row.tax_amount
        from retail.expense_list import summarize
        self.expense_heads = summarize(head_labels)
        self.net_total = flt(self.net_total, precision)
        self.tax_total = flt(self.tax_total, precision)
        self.grand_total = flt(self.net_total + self.tax_total, precision)
        self.total_paid = 0
        for row in self.payments:
            account = account_for_company(row.paid_from, self.company, payment=True)
            mode = frappe.get_doc('Mode of Payment', row.mode_of_payment)
            if not mode.enabled:
                frappe.throw(_('Select an enabled mode of payment.'))
            if mode.type in ('Cash', 'Bank') and mode.type != account.account_type:
                frappe.throw(_('Mode of payment must match the cash / bank account type.'))
            row.amount = flt(row.amount, precision)
            if row.amount <= 0:
                frappe.throw(_('Payment amounts must be positive.'))
            if account.account_type == 'Bank' and (not row.reference_no or not row.reference_date):
                frappe.throw(_('Bank payments require a reference number and date.'))
            self.total_paid += row.amount
        self.total_paid = flt(self.total_paid, precision)
        self.outstanding = flt(self.grand_total - self.total_paid, precision)
        if self.outstanding < 0:
            frappe.throw(_('Payments cannot exceed the expense total.'))
        if not self.supplier and self.outstanding:
            frappe.throw(_('Select a supplier for an unpaid balance, or pay the direct expense in full.'))
        if self.bill_date and getdate(self.bill_date) > getdate(self.posting_date):
            frappe.throw(_('Bill date cannot be after the expense date.'))
        if not (self.bill_no or '').strip():
            from retail.expense_numbering import next_bill_number
            self.bill_no = next_bill_number()

    def before_submit(self):
        status = frappe.db.get_value(self.doctype, self.name, 'docstatus', for_update=True)
        if status != 0:
            frappe.throw(_('This expense has already been posted or cancelled. Please reload.'))

    def on_submit(self):
        # Native insert/submit permissions apply; no elevation or explicit commits.
        # Failure of any payment rolls back the whole expense request.
        if self.supplier:
            self._post_supplier_bill()
        else:
            self._post_direct_expense()

    def _post_supplier_bill(self):
        from erpnext.accounts.doctype.payment_entry.payment_entry import get_payment_entry
        invoice = frappe.new_doc('Purchase Invoice')
        invoice.update(dict(company=self.company, supplier=self.supplier,
            posting_date=self.posting_date, set_posting_time=1,
            bill_no=self.bill_no, bill_date=self.bill_date,
            due_date=self.due_date or self.posting_date, currency=self.currency,
            conversion_rate=1, cost_center=self.cost_center, update_stock=0,
            disable_rounded_total=1, remarks=f'{self.name}: {self.remarks or "Expense"}'))
        uom = frappe.db.get_single_value('Stock Settings', 'stock_uom') or frappe.db.get_value('UOM', {'must_be_whole_number': 1}, 'name')
        for row in self.items:
            invoice.append('items', dict(item_name=row.expense_head,
                description=row.description or row.expense_head,
                qty=1, uom=uom, stock_uom=uom, conversion_factor=1,
                item_tax_template=row.tax_template,
                rate=row.net_amount, expense_account=row.expense_account,
                cost_center=self.cost_center))
        for account, amount in self._taxes().items():
            invoice.append('taxes', dict(charge_type='On Net Total', account_head=account,
                description=account, rate=0, category='Total',
                add_deduct_tax='Add', cost_center=self.cost_center))
        invoice.insert()
        account_for_company(invoice.credit_to, self.company)
        if flt(invoice.grand_total, self.precision('grand_total')) != self.grand_total:
            frappe.throw(_('Native invoice total differs from the expense. Review company defaults.'))
        invoice.submit()
        self.db_set('purchase_invoice', invoice.name)
        for row in self.payments:
            payment = get_payment_entry('Purchase Invoice', invoice.name,
                bank_account=row.paid_from, party_amount=row.amount, bank_amount=row.amount)
            payment.update(dict(posting_date=self.posting_date, mode_of_payment=row.mode_of_payment,
                reference_no=row.reference_no or self.name,
                reference_date=row.reference_date or self.posting_date))
            payment.insert()
            payment.submit()
            row.db_set('payment_entry', payment.name)

    def _taxes(self):
        taxes = {}
        for row in self.items:
            if row.tax_amount:
                taxes[row.tax_account] = taxes.get(row.tax_account, 0) + row.tax_amount
        return taxes

    def _post_direct_expense(self):
        journal = frappe.new_doc('Journal Entry')
        journal.update(dict(company=self.company, posting_date=self.posting_date,
            voucher_type='Journal Entry', user_remark=f'{self.name}: {self.remarks or "Expense"}'))
        for row in self.items:
            journal.append('accounts', dict(account=row.expense_account,
                debit_in_account_currency=row.net_amount, cost_center=self.cost_center,
                user_remark=row.description or row.expense_head))
        for account, amount in self._taxes().items():
            journal.append('accounts', dict(account=account, debit_in_account_currency=amount,
                cost_center=self.cost_center))
        for row in self.payments:
            journal.append('accounts', dict(account=row.paid_from, credit_in_account_currency=row.amount,
                cost_center=self.cost_center, user_remark=f'{row.mode_of_payment}: {row.reference_no or ""}'))
        journal.insert()
        journal.submit()
        self.db_set('journal_entry', journal.name)

    def on_cancel(self):
        for row in reversed(self.payments):
            if row.payment_entry:
                payment = frappe.get_doc('Payment Entry', row.payment_entry)
                if payment.docstatus == 1:
                    payment.cancel()
        for dt, name in [('Purchase Invoice', self.purchase_invoice), ('Journal Entry', self.journal_entry)]:
            if name:
                doc = frappe.get_doc(dt, name)
                if doc.docstatus == 1:
                    doc.cancel()
