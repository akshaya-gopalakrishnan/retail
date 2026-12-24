"""Ledger-level checks. Every case rolls back its records and accounting entries."""
import unittest
from unittest.mock import patch

import frappe
from frappe.utils import flt, nowdate


class TestRetailExpenseEntry(unittest.TestCase):
    def setUp(self):
        frappe.set_user('Administrator')
        frappe.db.savepoint('retail_expense_test')
        self.company = frappe.db.get_value('Company', {}, 'name')
        self.currency = frappe.get_cached_value('Company', self.company, 'default_currency')
        self.cost_center = frappe.db.get_value('Cost Center', {'company':self.company, 'is_group':0, 'disabled':0}, 'name')
        def account(**filters):
            return frappe.db.get_value('Account', dict(company=self.company, is_group=0, disabled=0, account_currency=self.currency, **filters), 'name')
        self.expense = account(root_type='Expense', account_type='')
        self.cash = account(account_type='Cash')
        self.bank = account(account_type='Bank')
        self.tax = account(root_type='Asset', account_type='Tax')
        if not self.tax:
            parent = frappe.db.get_value('Account', {'company':self.company, 'is_group':1, 'root_type':'Asset'}, 'name')
            self.tax = frappe.get_doc(dict(doctype='Account', account_name='Expense Test Input Tax '+frappe.generate_hash(length=8), company=self.company,
                parent_account=parent, account_type='Tax', account_currency=self.currency)).insert().name
        self.template = frappe.get_doc(dict(doctype='Item Tax Template', title='Expense Test '+frappe.generate_hash(length=8), company=self.company,
            taxes=[dict(tax_type=self.tax, tax_rate=5)])).insert().name
        self.head = frappe.get_doc(dict(doctype='Retail Expense Head', expense_head='Expense Test '+frappe.generate_hash(length=8),
            company=self.company, expense_account=self.expense, tax_rate=5, tax_account=self.tax, tax_template=self.template)).insert()
        self.cash_mode = frappe.db.get_value('Mode of Payment', {'type':'Cash', 'enabled':1}, 'name')
        self.bank_mode = frappe.db.get_value('Mode of Payment', {'type':'Bank', 'enabled':1}, 'name')
        self.supplier = frappe.get_doc(dict(doctype='Supplier', supplier_name='Expense Test '+frappe.generate_hash(length=8),
            supplier_group=frappe.db.get_value('Supplier Group', {'is_group':0}, 'name'), supplier_type='Company')).insert().name

    def tearDown(self):
        frappe.db.rollback(save_point='retail_expense_test')
        frappe.clear_messages()

    def payment(self, amount, bank=False):
        return dict(mode_of_payment=self.bank_mode if bank else self.cash_mode,
            paid_from=self.bank if bank else self.cash, amount=amount,
            reference_no='EXPENSE-TEST' if bank else None, reference_date=nowdate() if bank else None)

    def entry(self, supplier=False, payments=None, inclusive=False, amount=1000):
        return frappe.get_doc(dict(doctype='Retail Expense Entry', company=self.company, cost_center=self.cost_center,
            posting_date=nowdate(), supplier=self.supplier if supplier else None,
            items=[dict(expense_head=self.head.name, amount=amount, tax_rate=5, tax_account=self.tax, tax_template=self.template, tax_inclusive=inclusive)],
            payments=payments if payments is not None else [self.payment(400), self.payment(650, bank=True)]))

    def gl(self, dt, name):
        return frappe.get_all('GL Entry', filters={'voucher_type':dt, 'voucher_no':name, 'is_cancelled':0},
            fields=['account', 'debit', 'credit'])

    def test_direct_split_tax_and_cancellation(self):
        doc = self.entry().insert()
        doc.submit()
        self.assertTrue(doc.journal_entry)
        rows = self.gl('Journal Entry', doc.journal_entry)
        self.assertEqual(flt(sum(r.debit for r in rows),2),1050)
        self.assertEqual(flt(sum(r.credit for r in rows),2),1050)
        self.assertEqual(sum(r.debit for r in rows if r.account == self.tax),50)
        self.assertEqual(sum(r.credit for r in rows if r.account == self.cash),400)
        self.assertEqual(sum(r.credit for r in rows if r.account == self.bank),650)
        journal = doc.journal_entry
        doc.cancel()
        self.assertEqual(frappe.db.get_value('Journal Entry',journal,'docstatus'),2)

    def test_supplier_split_payments_and_cancellation(self):
        doc=self.entry(supplier=True).insert()
        doc.submit()
        self.assertEqual(frappe.db.get_value('Purchase Invoice',doc.purchase_invoice,'outstanding_amount'),0)
        self.assertEqual(len({r.payment_entry for r in doc.payments}),2)
        self.assertTrue(all(frappe.db.get_value('Payment Entry',r.payment_entry,'docstatus') == 1 for r in doc.payments))
        self.assertEqual(flt(sum(r.debit for r in self.gl('Purchase Invoice',doc.purchase_invoice)),2),1050)
        doc.cancel()
        self.assertEqual(frappe.db.get_value('Purchase Invoice',doc.purchase_invoice,'docstatus'),2)
        self.assertTrue(all(frappe.db.get_value('Payment Entry',r.payment_entry,'docstatus') == 2 for r in doc.payments))

    def test_partial_and_later_settlement(self):
        from erpnext.accounts.doctype.payment_entry.payment_entry import get_payment_entry
        doc=self.entry(supplier=True,payments=[self.payment(400)]).insert()
        doc.submit()
        self.assertEqual(doc.outstanding,650)
        self.assertEqual(frappe.db.get_value('Purchase Invoice',doc.purchase_invoice,'outstanding_amount'),650)
        payment=get_payment_entry('Purchase Invoice',doc.purchase_invoice,bank_account=self.cash)
        payment.reference_no='LATER-TEST'
        payment.reference_date=nowdate()
        payment.insert().submit()
        doc.reload()
        doc.onload()
        self.assertEqual(doc.get_onload().current_outstanding,0)

    def test_unpaid_and_inclusive(self):
        doc=self.entry(supplier=True,payments=[],inclusive=True,amount=1050).insert()
        doc.submit()
        self.assertEqual((doc.net_total,doc.tax_total,doc.grand_total,doc.outstanding),(1000,50,1050,1050))
        self.assertEqual(frappe.db.get_value('Purchase Invoice',doc.purchase_invoice,'outstanding_amount'),1050)

    def test_mixed_taxable_and_untaxed_rows(self):
        doc=self.entry(supplier=True,payments=[])
        doc.append('items',dict(expense_head=self.head.name,amount=200))
        doc.insert().submit()
        invoice=frappe.get_doc('Purchase Invoice',doc.purchase_invoice)
        self.assertEqual((doc.net_total,doc.tax_total,doc.grand_total),(1200,50,1250))
        self.assertEqual(invoice.taxes[0].tax_amount,50)
        self.assertEqual(invoice.items[0].item_tax_template,self.template)
        self.assertFalse(invoice.items[1].item_tax_template)

    def test_bill_number_generated_once_and_manual_number_preserved(self):
        from frappe.utils import add_years
        first=self.entry().insert()
        number=first.bill_no
        self.assertTrue(number.isdigit())
        first.remarks='Save again'
        first.save()
        self.assertEqual(first.bill_no,number)
        manual=self.entry()
        manual.bill_no='SUPPLIER-BILL-42'
        manual.insert()
        self.assertEqual(manual.bill_no,'SUPPLIER-BILL-42')
        later=self.entry()
        later.posting_date=add_years(nowdate(),1)
        later.bill_no='   '
        later.insert()
        self.assertEqual(int(later.bill_no),int(number)+1)
        self.assertEqual(first.name[:2],'E-')

    def test_generated_bill_number_skips_existing_manual_number(self):
        from retail.expense_numbering import next_bill_number
        first=next_bill_number()
        manual=self.entry()
        manual.bill_no=str(int(first)+1).zfill(2)
        manual.insert()
        generated=self.entry().insert()
        self.assertEqual(int(generated.bill_no),int(first)+2)

    def test_expense_head_summary_is_distinct_and_server_owned(self):
        other=frappe.get_doc(dict(doctype='Retail Expense Head',expense_head='Other '+frappe.generate_hash(length=8),
            company=self.company,expense_account=self.expense)).insert()
        doc=self.entry(supplier=True,payments=[])
        doc.expense_heads='forged summary'
        doc.append('items',dict(expense_head=self.head.name,amount=10))
        doc.append('items',dict(expense_head=other.name,amount=20))
        doc.insert()
        self.assertEqual(doc.expense_heads,self.head.expense_head+', '+other.expense_head)

    def test_head_summary_backfill_and_label_updates_preserve_accounting(self):
        from retail.expense_list import backfill
        doc=self.entry().insert()
        doc.submit()
        before=(doc.grand_total,doc.tax_total,doc.total_paid,doc.outstanding,doc.docstatus,doc.journal_entry,str(doc.modified))
        ledger=self.gl('Journal Entry',doc.journal_entry)
        frappe.db.set_value(doc.doctype,doc.name,'expense_heads',None,update_modified=False)
        backfill([doc.name])
        doc.reload()
        self.assertEqual(doc.expense_heads,self.head.expense_head)
        self.head.expense_head+=' Updated'
        self.head.save()
        doc.reload()
        self.assertEqual(doc.expense_heads,self.head.expense_head)
        self.assertEqual((doc.grand_total,doc.tax_total,doc.total_paid,doc.outstanding,doc.docstatus,doc.journal_entry,str(doc.modified)),before)
        self.assertEqual(self.gl('Journal Entry',doc.journal_entry),ledger)

    def test_expense_numbering_minimum_digits_and_counter_isolation(self):
        from retail.expense_numbering import next_name, series_key
        unrelated=frappe.db.sql("SELECT name,current FROM tabSeries WHERE name IN ('retail-short-code:E','E-') ORDER BY name")
        for dt,prefix in [('Retail Expense Entry','E'),('Retail Expense Head','EH')]:
            next_name(dt)
            frappe.db.sql('UPDATE tabSeries SET current=98 WHERE name=%s',series_key(dt))
            self.assertEqual(next_name(dt),prefix+'-99')
            self.assertEqual(next_name(dt),prefix+'-100')
            frappe.db.sql('UPDATE tabSeries SET current=999 WHERE name=%s',series_key(dt))
            self.assertEqual(next_name(dt),prefix+'-1000')
        self.assertEqual(frappe.db.sql("SELECT name,current FROM tabSeries WHERE name IN ('retail-short-code:E','E-') ORDER BY name"),unrelated)

    def test_new_ids_and_deleted_expense_number_is_not_reused(self):
        self.assertRegex(self.head.name,r'^EH-\d{2,}$')
        doc=self.entry().insert()
        self.assertRegex(doc.name,r'^E-\d{2,}$')
        previous=int(doc.name.split('-')[1])
        frappe.delete_doc(doc.doctype,doc.name)
        following=self.entry().insert()
        self.assertEqual(int(following.name.split('-')[1]),previous+1)

    def test_legacy_numbering_migration_preserves_links_and_amounts(self):
        from retail.expense_numbering import migrate_legacy
        doc=self.entry().insert()
        old_head='legacy-head-'+frappe.generate_hash(length=8)
        old_expense='legacy-expense-'+frappe.generate_hash(length=8)
        frappe.rename_doc('Retail Expense Head',self.head.name,old_head,force=True,show_alert=False,rebuild_search=False)
        frappe.rename_doc(doc.doctype,doc.name,old_expense,force=True,show_alert=False,rebuild_search=False)
        before=frappe.get_doc(doc.doctype,old_expense)
        mapping=migrate_legacy({'Retail Expense Head':[old_head],doc.doctype:[old_expense]})
        head_name=mapping['Retail Expense Head'][old_head]
        expense_name=mapping[doc.doctype][old_expense]
        after=frappe.get_doc(doc.doctype,expense_name)
        self.assertRegex(head_name,r'^EH-\d{2,}$')
        self.assertRegex(expense_name,r'^E-\d{2,}$')
        self.assertEqual(after.items[0].expense_head,head_name)
        self.assertTrue(all(row.parent==expense_name for row in after.items+after.payments))
        self.assertEqual((after.grand_total,after.tax_total,after.total_paid,after.outstanding),
                         (before.grand_total,before.tax_total,before.total_paid,before.outstanding))
        self.assertEqual([row.amount for row in after.payments],[row.amount for row in before.payments])
        self.assertEqual(migrate_legacy({'Retail Expense Head':[head_name],doc.doctype:[expense_name]}),
                         {'Retail Expense Head':{},doc.doctype:{}})

    def test_native_amendment_suffix_is_not_renamed_by_migration(self):
        from retail.expense_numbering import migrate_legacy
        doc=self.entry().insert()
        amended_name='E-1000-1'
        frappe.rename_doc(doc.doctype,doc.name,amended_name,force=True,show_alert=False,rebuild_search=False)
        self.assertEqual(migrate_legacy({doc.doctype:[amended_name]}),{doc.doctype:{}})
        self.assertTrue(frappe.db.exists(doc.doctype,amended_name))

    def test_duplicate_head_company_label_is_rejected(self):
        duplicate=frappe.copy_doc(self.head)
        with self.assertRaisesRegex(frappe.ValidationError,'already exists'):
            duplicate.insert()

    def test_inclusive_checkbox_defaults_uae_vat(self):
        default=frappe.db.get_value('Item Tax Template',{'company':self.company,'title':'UAE VAT 5%','disabled':0},'name')
        if not default:
            default=frappe.get_doc(dict(doctype='Item Tax Template',title='UAE VAT 5%',company=self.company,
                taxes=[dict(tax_type=self.tax,tax_rate=5)])).insert().name
        doc=self.entry(supplier=True,payments=[],inclusive=True,amount=1000)
        doc.items[0].tax_template=None
        doc.insert()
        self.assertEqual(doc.items[0].tax_template,default)
        self.assertEqual((doc.net_total,doc.tax_total,doc.grand_total),(952.38,47.62,1000))
        manual=self.entry(supplier=True,payments=[],inclusive=True,amount=1000).insert()
        self.assertEqual(manual.items[0].tax_template,self.template)
        exclusive=self.entry(supplier=True,payments=[],amount=1000)
        exclusive.items[0].tax_template=None
        exclusive.insert()
        self.assertFalse(exclusive.items[0].tax_template)
        self.assertEqual(exclusive.tax_total,0)

    def test_legacy_blank_currency_liability_vat(self):
        parent=frappe.db.get_value('Account',{'company':self.company,'is_group':1,'root_type':'Liability'},'name')
        account=frappe.get_doc(dict(doctype='Account',account_name='Expense Legacy VAT '+frappe.generate_hash(length=8),
            company=self.company,parent_account=parent,account_type='Tax')).insert()
        frappe.db.set_value('Account',account.name,'account_currency',None)
        frappe.clear_document_cache('Account',account.name)
        template=frappe.get_doc(dict(doctype='Item Tax Template',title='Expense Legacy VAT '+frappe.generate_hash(length=8),
            company=self.company,taxes=[dict(tax_type=account.name,tax_rate=5)])).insert()
        from retail.retail_app.doctype.retail_expense_entry.retail_expense_entry import get_tax_code
        self.assertEqual(get_tax_code(template.name,self.company).tax_rate,5)
        for supplier in (False,True):
            doc=self.entry(supplier=supplier)
            doc.items[0].tax_template=template.name
            doc.insert().submit()
            dt,name=('Purchase Invoice',doc.purchase_invoice) if supplier else ('Journal Entry',doc.journal_entry)
            rows=self.gl(dt,name)
            self.assertEqual(sum(row.debit for row in rows if row.account==account.name),50)
            self.assertEqual(doc.grand_total,1050)
        self.assertIsNone(frappe.db.get_value('Account',account.name,'account_currency'))

    def test_foreign_currency_tax_still_rejected(self):
        other=frappe.db.get_value('Currency',{'enabled':1,'name':['!=',self.currency]},'name')
        parent=frappe.db.get_value('Account',{'company':self.company,'is_group':1,'root_type':'Asset'},'name')
        account=frappe.get_doc(dict(doctype='Account',account_name='Expense Foreign Tax '+frappe.generate_hash(length=8),
            company=self.company,parent_account=parent,account_type='Tax',account_currency=other)).insert()
        template=frappe.get_doc(dict(doctype='Item Tax Template',title='Expense Foreign Tax '+frappe.generate_hash(length=8),
            company=self.company,taxes=[dict(tax_type=account.name,tax_rate=5)])).insert()
        from retail.retail_app.doctype.retail_expense_entry.retail_expense_entry import get_tax_code
        with self.assertRaisesRegex(frappe.ValidationError,'company currency'):
            get_tax_code(template.name,self.company)

    def test_default_heads_preserve_custom_settings(self):
        from retail.expense_defaults import DEFAULT_HEADS, ensure_company_heads
        ensure_company_heads(self.company)
        names=[head[0] for head in DEFAULT_HEADS]
        self.assertEqual(frappe.db.count('Retail Expense Head',{'company':self.company,'expense_head':['in',names]}),len(names))
        head=frappe.get_doc('Retail Expense Head',{'company':self.company,'expense_head':'Stationery'})
        head.expense_account=self.expense
        head.disabled=1
        head.save()
        count=frappe.db.count('Account',{'company':self.company})
        self.assertEqual(ensure_company_heads(self.company),[])
        head.reload()
        self.assertEqual((head.expense_account,head.disabled),(self.expense,1))
        self.assertEqual(frappe.db.count('Account',{'company':self.company}),count)
        for row in frappe.get_all('Retail Expense Head',filters={'company':self.company,'expense_head':['in',names]},fields=['expense_account','tax_template']):
            self.assertFalse(row.tax_template)
            self.assertEqual(frappe.db.get_value('Account',row.expense_account,'root_type'),'Expense')

    def test_duplicate_post_is_rejected(self):
        doc=self.entry().insert()
        doc.submit()
        count=frappe.db.count('Journal Entry')
        with self.assertRaises(frappe.ValidationError):
            doc.before_submit()
        self.assertEqual(frappe.db.count('Journal Entry'),count)

    def test_nonfinancial_user_cannot_post(self):
        user=frappe.get_doc(dict(doctype='User',email='expense-test-'+frappe.generate_hash(length=8)+'@example.invalid',
            first_name='Expense permission test',send_welcome_email=0,user_type='System User',roles=[dict(role='Sales User')])).insert()
        doc=self.entry()
        try:
            frappe.set_user(user.name)
            with self.assertRaises(frappe.PermissionError):
                doc.insert()
        finally:
            frappe.set_user('Administrator')

    def test_overpayment_and_unpaid_direct_rejected(self):
        for supplier,payments in [(True,[self.payment(1051)]),(False,[self.payment(400)])]:
            with self.assertRaises(frappe.ValidationError):
                self.entry(supplier=supplier,payments=payments).insert()

    def test_server_owned_links_and_bank_reference(self):
        doc=self.entry()
        doc.journal_entry='forged'
        with self.assertRaises(frappe.ValidationError):
            doc.insert()
        doc=self.entry()
        doc.payments[1].reference_no=None
        with self.assertRaises(frappe.ValidationError):
            doc.insert()

    def test_failed_second_payment_rolls_back_everything(self):
        from erpnext.accounts.doctype.payment_entry.payment_entry import PaymentEntry
        doc=self.entry(supplier=True).insert()
        frappe.db.savepoint('expense_failed_post')
        count=frappe.db.count('Purchase Invoice')
        payments=frappe.db.count('Payment Entry')
        original=PaymentEntry.on_submit
        calls=[]
        def fail_second(payment):
            calls.append(payment.name)
            if len(calls)==2:
                frappe.throw('Deliberate second payment failure')
            return original(payment)
        with patch.object(PaymentEntry,'on_submit',fail_second):
            with self.assertRaisesRegex(frappe.ValidationError,'Deliberate'):
                doc.submit()
        frappe.db.rollback(save_point='expense_failed_post')
        self.assertEqual(frappe.db.count('Purchase Invoice'),count)
        self.assertEqual(frappe.db.count('Payment Entry'),payments)
        doc.reload()
        self.assertEqual(doc.docstatus,0)
        self.assertFalse(doc.purchase_invoice)


def run():
    suite=unittest.defaultTestLoader.loadTestsFromTestCase(TestRetailExpenseEntry)
    result=unittest.TextTestRunner(verbosity=2).run(suite)
    if not result.wasSuccessful():
        raise RuntimeError('Expense accounting validation failed')
    return {'tests':result.testsRun,'status':'passed','records':'rolled back'}
