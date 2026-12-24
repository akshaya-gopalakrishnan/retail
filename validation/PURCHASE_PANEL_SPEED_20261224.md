# Purchase panel request reduction - local verification

Target: retail-test.localhost. Total was not accessed or deployed.

Implementation:
- Reuse permission-checked item, purchase/selling VAT and selling-rate data during one purchase-panel commit.
- Reuse bundled document VAT only when the selected row list, item tax template and document context still match. Remap preview child IDs to real row IDs.
- Keep native pricing handlers, totals, tracking and save validation. Fresh lookups remain for changed context, missing tax bundles and changed item/tax structure.
- Defer advisory purchase history and debounced VAT reads while panel work is active.
- Batch item-grid refreshes across the purchase commit; await the existing items_add completion promise.
- Reuse tracking metadata, including create_new_batch, already supplied by the item resolver.
- Display available error messages/network status instead of blaming the entry for every failure.

Evidence:
- Before: ordinary PI commit made three follow-up requests (selling VAT, document tax rows, item VAT). Local commit 185-196 ms in earlier runs.
- After: ordinary PI/PR/PO Add and repeated Add made zero follow-up requests after form startup settled. Latest ordinary commits 57-115 ms; quantity edits 83-105 ms. These are local samples, not customer-site measurements.
- At 150 ms simulated network latency, the earlier optimized PI repeated Add completed in 72 ms and quantity edit in 109 ms, both without follow-up requests.
- 21 Chromium scenarios passed across PI/PR/PO: packing factor 10 and stock quantities, repeat merge, quantity edit, manual rate, missing VAT bundle, changed rows, changed header. Required fallback requests were observed.
- Existing Enter-navigation Chromium checks passed for SI/PI/PR/PO plus purchase Quick Entry, retaining entered values and scanner focus.
- PI and PR draft save/reload preserved qty 3, rate 20, amount 60, stock qty 30 and grand total 63; temporary drafts were deleted. Separate browser sessions avoid cross-form callback races.
- Two rollback-only stock identity integration tests passed with the development site session.
- Six purchase-line Python unit tests passed. Four Node suites passed: purchase stock identity, transaction VAT, packing VAT, trading VAT.
- Retail asset build passed. Core files and existing unrelated edits were preserved.

Verification limitations:
- The older full purchase_invoice_item_panel.cjs test stops at an unrelated warehouse/barcode placement assertion before item-entry checks. Focused browser checks above validate this change.
- The original long-delay error on Total has not been reproduced or proven fixed by these local changes.

Test setup notes: development Redis cache and queue were initially stopped; both were started locally. The first cleanup attempt was retried after queue startup; the temporary PI-123 draft was removed. A combined PI-to-PR save test exposed a native late callback (field warehouse_section not found); save checks were rerun in separate browser sessions.
