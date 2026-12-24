# Expenses

Basic company-specific heads are created automatically: Stationery, Rent, Fuel, Cleaning, Travel, Utilities, Telephone & Internet, Repairs & Maintenance, and General Expenses. Existing mappings and disabled heads are preserved. Add more with **New Expense Head** on the Expenses form; the head master is hidden from the sidebar. An Accounts Manager or System Manager maintains the heads; Accounts Users can read them and create entries. Optional tax codes use enabled ERPNext Item Tax Templates containing one configured tax ledger under Assets or Liabilities. A blank ledger currency inherits the company currency, matching ERPNext. Only recoverable input tax belongs in that code; include nonrecoverable tax in the expense amount.

Open **Accounts > Expenses** (`/app/retail-expense-entry`) for daily entry. Select company/date/cost center, add expense rows, attach receipts, and add any number of cash/bank payment rows. An amount can include tax or exclude it. Ticking Amount Includes Tax defaults an empty tax code to the company’s enabled UAE VAT 5% template. An existing code is preserved, and unticking changes the calculation to tax-exclusive without clearing the code. Bank rows require a reference and date. The mode defaults its company account where configured; the user can select another valid cash/bank ledger. Selecting a payment method fills an empty amount with the total still unpaid by other payment rows, including VAT. Existing partial amounts are preserved. Fully paid expenses do not receive another automatic payment.

New and draft expenses open in a compact popup. The two detail rows stay above the expense table; split payments, receipt attachment and totals stay below it. On desktop only table rows scroll. Both table headings reserve the same scrollbar width as their rows to keep column borders aligned. Small screens allow body scrolling so every field remains reachable. Link dropdowns escape the scrolling tables and open upward when needed.

**Save & New** saves a draft and opens another. **Save & Close** saves a draft and returns to the list. **Post** confirms and uses native Form Save/Submit with the existing accounting controller. Submitted expenses retain their normal full form for payment history, printing and cancellation. The popup moves and restores the existing native controls; it does not implement a second accounting document or calculation engine.

Posting uses normal native document permissions:

* With a supplier: one nonstock Purchase Invoice and one Payment Entry per initial payment row. No payment rows means unpaid. **Make Payment** prepares a native Payment Entry for later settlement; it still needs review and submission. **View Payments** lists invoice payments. Reload the expense to refresh current outstanding.
* Without a supplier: one balanced Journal Entry with expense/tax debits and one credit per payment row. Direct expenses must be fully paid.

Totals labelled “at Posting” preserve the initial payment snapshot; the current invoice outstanding appears separately on submitted supplier expenses. The original payment rows remain immutable. Employee reimbursements use the existing native Expense Claim flow.

Currency support is limited to company currency, including payment accounts and supplier payable accounts. Overpayments, disabled or mismatched company ledgers, and invalid tax codes are rejected. Native fiscal-period, duplicate supplier invoice, and account validation remain active. References are assigned by the server. A row lock prevents concurrent double submission. Posting runs in the request transaction without explicit commits: a failed payment rolls back the invoice, all payments, and expense submission.

Cancellation attempts to cancel the initial linked payments and the native invoice/journal using the user's native cancellation permissions. Later settlements or other dependencies remain subject to native cancellation rules. Do not edit accounting documents to work around failed cancellation.

Each user with an explicit Retail menu checklist needs the Expenses capability selected; head creation also requires the existing head capability and native master permissions. The head capability remains available in the permission editor, while its sidebar workspace is hidden. Visible list/form labels say Expenses, and the breadcrumb is Accounts. Internal document identifiers are retained so existing records and links continue to work.

## Verification

Ledger tests run against existing company configuration and roll back their temporary heads, supplier, expense, accounting documents and GL entries:

```
bench --site retail-test.localhost execute retail.retail_app.doctype.retail_expense_entry.test_retail_expense_entry.run
```

Real Chromium draft/menus/totals verification uses temporary master records and a temporary session, then removes them:

```
env/bin/python apps/retail/validation/expense_entry_browser.py
```

The browser screenshot is written to `/tmp/retail-expense-entry.png`.

Popup sizes, fixed header/footer scrolling, upward payment dropdowns, Save & Close, reopening drafts, Save & New, and small-screen access:

```
RETAIL_BROWSER_URL=http://retail-test.localhost:8000 env/bin/python apps/retail/validation/expense_popup_browser.py
```

These browser checks create draft expenses only and delete their temporary records. Ledger posting is covered by the rollback-only accounting suite above. In this environment Chromium's optional library path can be supplied with `RETAIL_BROWSER_LIBS`.

## IDs

Expenses use **E-01, E-02, ... E-99, E-100**. Heads use **EH-01, EH-02, ... EH-100**. Both have a minimum of two digits and no yearly reset. Their dedicated locked counters are `retail-expense:E` and `retail-expense:EH`; Employee and other Retail counters are not reused or reset. Deleting a record does not recycle its number. Head labels continue to display their friendly titles, and company/head uniqueness is preserved.

`retail.expense_numbering.install` converts legacy heads and draft expense IDs through Frappe's native link-preserving rename. Existing submitted/cancelled legacy expense IDs remain historical. Migration preserves amounts, payment rows, document status and accounting references. Existing valid IDs are retained and counters only move upward.

Read-only list/form verification, without consuming the next number:

```
env/bin/python apps/retail/validation/expense_numbering_browser.py
```

The default Expenses list shows ID, Expense Head, Bill / Reference No., Supplier, Expense Date, Tax, Total Expense, and Status. Expense Head is a server-owned summary of distinct friendly names in row order; long summaries show their full text on hover. Installation backfills this summary without changing transaction amounts, accounting links, status, or modified timestamps. Head title changes refresh affected summaries.

Bill Number remains editable. A blank or whitespace-only value is allocated on save from an independent, permanent numeric sequence (01, 02, ... 99, 100, ...), with no date/year reset. Existing values and manually supplied bill numbers remain unchanged; generated values skip numbers already used by an expense. Saving an existing nonblank value does not allocate again.
