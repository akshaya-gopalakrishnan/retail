# Purchase Invoice manual round off

On a draft Purchase Invoice, enable **Manual Round Off** below **Grand Total**,
then enter **Manual Rounded Total** (for example 91.50). The amount is the final
payable total after item discounts, additional discounts and VAT. Grand Total,
item amounts and VAT remain calculated by the existing invoice flow.

The difference populates ERPNext's `rounding_adjustment` and `rounded_total`
fields, including company-currency equivalents. ERPNext posts the difference to
its Round Off Account and uses the rounded amount for supplier balances and
Payment Entry. Configure the Company's Round Off Account and Cost Center using
the normal accounting settings.

Changing invoice amounts clears the manual amount in Desk; enter it again after
finishing the changes. The server rejects a stale confirmation rather than
posting it. Unchecking Manual Round Off restores the previous Disable Rounded
Total setting. Submitted invoices cannot be edited through these fields.

The feature applies to ordinary positive Purchase Invoices; returns and internal
transfers retain their existing flow. Existing invoices/API requests with manual
rounding disabled use the original calculator. Entry uses local arithmetic and
refreshes only totals; no new RPC is made. ERPNext core and stock posting methods
are unchanged.

Installation: `bench --site retail-test.localhost execute retail.purchase_invoice_rounding.install`
(the same installer runs after installation/migration).

Development verification:

- `bench --site retail-test.localhost execute retail.tests.test_purchase_invoice_rounding.run_checks`
  uses copied PI-106 data and temporary stock items, posts/cancels invoices,
  verifies stock/GL/payment amounts, and rolls the transaction back.
- `RETAIL_LIVE_URL=http://retail-test.localhost:8000 env/bin/python apps/retail/validation/purchase_invoice_rounding.py`
  checks unsaved copies in Chromium, timing, RPC counts, invalidation, and
  browser/server calculation agreement. Requires Chromium and its libraries.

## Preparing a paid purchase before saving

Checking **Is Paid** fills Paid Amount immediately from the payable total after
rounding, advances and write-off. It follows subsequent total changes while in
automatic mode. Editing Paid Amount yourself preserves the partial payment;
uncheck/recheck Is Paid to return to full automatic payment. Select a configured
Mode of Payment to populate Cash/Bank Account using ERPNext's existing lookup.
Cash/Bank Account is required on paid drafts. Payment previews do not post any
ledger entries; native accounting posts on submission.

For Grand Total 15 and Manual Rounded Total 2, the adjustment is -13. Paying 2
leaves zero outstanding. Without payment, 2 remains payable to the supplier; only
13 is recorded as the round-off difference.
