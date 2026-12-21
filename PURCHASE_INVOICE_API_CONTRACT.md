# Purchase Invoice API

Implemented in `retail/api/purchase_invoice.py`. General ERP API: no POS counter, branch, driver or Van Sales assignment is required.

All calls require an authenticated ERP session or `Authorization: token <api_key>:<api_secret>`. Send `Content-Type: application/json` and `Accept: application/json`. Draft creation requires Purchase Invoice Create permission and normal read access to the selected suppliers/items and linked records. Invoice listing requires Read permission; draft deletion requires Delete permission, as detailed below. These endpoints do not grant roles. Saving may create suppliers/items only when explicitly requested and permitted. UOMs, item/supplier groups, warehouses and serial numbers must already exist. Batches can be selected or explicitly created per item as described below.

## Select supplier and item

```http
GET https://<erp-domain>/api/method/retail.api.purchase_invoice.get_suppliers?search=ABC&start=0&page_length=20
Authorization: token <api_key>:<api_secret>
```

```json
{
  "message": [
    {"name": "S-6", "supplier_name": "ABC Trading LLC", "supplier_type": "Company", "tax_id": "100123456789003"}
  ]
}
```

```http
GET https://<erp-domain>/api/method/retail.api.purchase_invoice.get_items?search=Water&start=0&page_length=20
Authorization: token <api_key>:<api_secret>
```

```json
{
  "message": [
    {"name": "I-1", "item_name": "Water", "stock_uom": "Nos", "purchase_uom": "Nos", "has_batch_no": 0, "has_serial_no": 0}
  ]
}
```

Use each returned `name` as `supplier` or `item_code`. Searches return enabled suppliers and enabled purchase items, respect ERP record permissions, and support pagination (1–100 records per page). Search matches supplier ID/name/tax ID or item ID/name. Empty search returns a page of available records. Fetch further pages by increasing `start`.

Company, Warehouse, Cost Center, Project, tax templates and other Link dropdowns use the existing permission-checked Frappe resource API, for example `GET /api/resource/Warehouse?fields=["name","company"]&filters=[["company","=","<ERP Company name>"],["is_group","=",0],["disabled","=",0]]` (URL-encode JSON parameters).

## Load all selected item data

```http
POST https://<erp-domain>/api/method/retail.api.purchase_invoice.get_item_details
Authorization: token <api_key>:<api_secret>
Content-Type: application/json
```

```json
{
  "data": {
    "company": "<ERP Company name>",
    "supplier": "<existing ERP Supplier ID>",
    "set_posting_time": 1,
    "posting_date": "2026-12-11",
    "posting_time": "14:30:00",
    "currency": "AED",
    "buying_price_list": "Standard Buying",
    "update_stock": 1,
    "set_warehouse": "<ERP Warehouse name>",
    "item_code": "<existing ERP Item ID>",
    "uom": "Nos",
    "barcode": "6291234567890",
    "qty": 10
  }
}
```

The `message` contains the same purchase-line bundle used by Retail Desk:

| Key | Data |
| --- | --- |
| `item` | Full existing Item document, filtered by native field permissions; includes item name, stock/purchase UOM, serial/batch flags, UOMs, barcodes, defaults and configured Retail packing data. |
| `details` | Native Purchase Invoice row defaults, including UOM, conversion factor, buying rate, accounts and other applicable row fields. |
| `uoms` | Array of `{uom, conversion_factor}` from Item UOM conversion details. |
| `barcodes` | Array of `{barcode, uom}` from Item barcodes. |
| `item_code`, `uom`, `barcode`, `conversion_factor` | Selected row identity and conversion. |
| `batch_no`, `serial_no` | Resolved tracking values, when applicable; otherwise null. |
| `selling_rate`, `selling_vat_rate`, `purchase_vat_rate` | Current selected-UOM selling rate and VAT rates. |
| `vat_tax` | Managed VAT tax rows and item tax mappings, or null if the existing Desk bundle cannot resolve them. Saving still runs normal VAT validation. |

Reload item details when UOM, supplier or relevant company/tax context changes. `uom`, `barcode`, `qty` and header context are optional except the selected supplier/item IDs; send company and currency for correct company-specific defaults. Any save header below can also be sent as item-lookup context.

## Save a Purchase Invoice draft

```http
POST https://<erp-domain>/api/method/retail.api.purchase_invoice.save_purchase_invoice
Authorization: token <api_key>:<api_secret>
Content-Type: application/json
```

Full example with item entry/display fields (sample IDs only):

```json
{
  "data": {
    "requestid": "APP-PI-20261211-000001",
    "company": "<ERP Company name>",
    "supplier": "<existing ERP Supplier ID>",
    "set_posting_time": 1,
    "posting_date": "2026-12-11",
    "posting_time": "14:30:00",
    "due_date": "2026-12-11",
    "bill_no": "SUP-INV-12345",
    "bill_date": "2026-12-11",
    "currency": "AED",
    "conversion_rate": 1,
    "buying_price_list": "Standard Buying",
    "update_stock": 1,
    "set_warehouse": "<ERP Warehouse name>",
    "cost_center": "<ERP Cost Center name>",
    "apply_discount_on": "Grand Total",
    "additional_discount_percentage": 0,
    "discount_amount": 0,
    "custom_allow_selling_price": 1,
    "custom_update_item_master_rates": 0,
    "remarks": "Purchase invoice entered from app",
    "items": [
      {
        "item_code": "<existing ERP Item ID>",
        "item_name": "Existing Sample Item",
        "custom_item_barcode": "6291234567890",
        "uom": "Nos",
        "conversion_factor": 1,
        "warehouse": "<ERP Warehouse name>",
        "serial_no": "",
        "batch_no": "",
        "use_serial_batch_fields": 1,
        "qty": 10,
        "custom_foc_qty": 2,
        "custom_total_stock_qty": 12,
        "rate": 25,
        "custom_rate_including_vat": 26.25,
        "amount": 250,
        "custom_vat_amount": 12.5,
        "custom_amount_including_vat": 262.5,
        "vat_rate": 5,
        "vat_amount": 12.5,
        "custom_upd_sell_price": 1,
        "custom_cur_sell_rate": 30,
        "custom_new_sell_rate": 32,
        "custom_new_sell_incl": 33.6,
        "custom_sell_margin_pct": null
      }
    ]
  }
}
```

Required input: `requestid`, `company`, `supplier`, and a nonempty `items` array (maximum 1,000 rows). Each row requires an `item_code` (existing, or explicitly enabled for creation below), positive paid `qty`, and either VAT-exclusive `rate` or `custom_rate_including_vat`. Free quantities belong in non-negative `custom_foc_qty`. Zero purchase rates are accepted. When both rates are supplied, `rate` takes precedence. Normal ERP validation and site configuration can require additional fields, such as warehouse, purchase references, expense account or tracking data.

The supplier accepts an existing ERP ID or the supplier object described below. Item rows accept `create_if_missing` and `item_master`. Creation keys belong inside the supplier/item objects; top-level `create_if_missing`, `action`, `docstatus`, document names and other unsupported keys are rejected. There is no submit or preview option. This endpoint creates new drafts; edit existing drafts in ERP. It does not update an existing draft using a new request ID.

### Supplier invoice and posting fields

`bill_no` is Supplier Invoice Number; `bill_date` is Supplier Invoice Date. Both belong in `data`, not in the supplier object. `set_posting_time: 1` checks Edit Posting Date and Time and preserves the supplied `posting_date`/`posting_time` through native ERP validation. `0` leaves the checkbox unchecked and native ERP posting-time defaults apply. Use `YYYY-MM-DD` and `HH:mm:ss`, in the ERP site timezone.

### Supported optional fields

Header fields: `posting_date`, `posting_time`, `set_posting_time`, `due_date`, `bill_no`, `bill_date`, `currency`, `conversion_rate`, `buying_price_list`, `price_list_currency`, `plc_conversion_rate`, `update_stock`, `set_warehouse`, `cost_center`, `project`, `remarks`, `supplier_address`, `contact_person`, `shipping_address`, `billing_address`, `payment_terms_template`, `credit_to`, `tax_category`, `taxes_and_charges`, `transaction_type`, `apply_discount_on`, `additional_discount_percentage`, `discount_amount`, `custom_allow_selling_price`, `custom_update_item_master_rates`.

Row entry fields: `item_code`, `uom`, `warehouse`, `qty`, `custom_foc_qty`, `rate`, `custom_rate_including_vat`, `custom_item_barcode`, `barcode`, `serial_no`, `batch_no`, `serial_and_batch_bundle`, `use_serial_batch_fields`, `item_tax_template`, `expense_account`, `cost_center`, `project`, `description`, `purchase_order`, `po_detail`, `purchase_receipt`, `pr_detail`, `custom_upd_sell_price`, `custom_new_sell_rate`, `custom_new_sell_incl`, `custom_sell_margin_pct`, `custom_packing_selling_prices` (existing Retail packing-price JSON format).

Optional display fields accepted but recalculated/fetched by ERP: `item_name`, `conversion_factor`, `stock_uom`, `stock_qty`, `amount`, `custom_total_stock_qty`, `custom_vat_amount`, `custom_amount_including_vat`, `vat_rate`, `vat_amount`, `custom_cur_sell_rate`. These are not authoritative amounts or conversion factors. The response contains the final saved values.

Use existing Item UOMs and select the intended packing UOM. ERP derives the conversion factor. For tracked items, provide the existing batch/serial details or an existing applicable serial-and-batch bundle. Batch creation is optional per row as described below; serial-number masters are not created here. Normal native rules remain in effect when the draft is later submitted in ERP.

### Response

```json
{
  "message": {
    "status": "Success",
    "action": "Saved",
    "name": "PI-67",
    "docstatus": 0,
    "duplicate": false,
    "invoice": {
      "doctype": "Purchase Invoice",
      "name": "PI-67",
      "docstatus": 0,
      "supplier": "<existing ERP Supplier ID>",
      "net_total": 250,
      "total_taxes_and_charges": 12.5,
      "grand_total": 262.5
    }
  }
}
```

`invoice` above is abbreviated; the real response is the full saved Purchase Invoice with items, taxes, payment schedule, modified timestamp and native/custom fields subject to field-level permissions. Naming follows site settings.

`docstatus: 0` means Draft. No stock ledger or GL posting occurs. Selling/master-price update flags are stored for the existing ERP submission flow; draft saving does not run the submit handlers. The site's existing standalone PI logic may enable `update_stock` on stock-item drafts; stock movement still occurs only on submission.

Retry the identical request with the same `requestid` and authenticated user. It returns the same invoice with `duplicate: true`. Changing data with the same request ID is rejected. A new ID creates a new draft. If someone has since submitted/cancelled that invoice in ERP, a retry returns its current state without creating or submitting anything. Failures use normal Frappe HTTP error responses; they are not successful draft responses.

## Installation and verification

New additive invoice request-key/hash and supplier external-key fields are installed by Retail's after-sync/after-migrate hooks. For an existing site, run the targeted installer:

```sh
bench --site <target-site> execute retail.api.purchase_invoice.install
```

Installed on `retail-test.localhost`. Rollback-only database checks verified lookup bundles, draft-only saving, paid/FOC quantities, VAT totals, zero and inclusive rates, identical/conflicting retries, and no GL/stock ledger entries. Unit checks cover authentication/permission denial, unsupported submission/creation switches, master eligibility and numeric validation. Real app/token HTTP flow and tracked-item submission are not verified by these checks.

## Warehouse and item-wise Batch master download

The existing `retail.api.pos_sync.get_pos_master_data` API now returns `warehouses` and `batches` alongside the existing master arrays. Its existing POS authentication remains required. See [Purchase warehouse and item-wise batch masters](POS_API_CONTRACT.md#purchase-warehouse-and-item-wise-batch-masters) for full field examples, incremental synchronization and the dropdown flow. Filter warehouses by invoice company and batches by the selected `item_code`; send the selected warehouse/Batch `name` in `warehouse`/`batch_no`. No new warehouse or batch creation is added here.

## Optional supplier and item creation in the same request

Existing string supplier IDs and existing item rows remain supported. To create missing masters, use the same save endpoint with these objects (combine with the other invoice/row fields above):

```json
{
  "data": {
    "requestid": "APP-PI-NEW-20261211-000001",
    "company": "<ERP Company name>",
    "set_posting_time": 1,
    "posting_date": "2026-12-11",
    "posting_time": "14:30:00",
    "bill_no": "SUP-INV-12345",
    "bill_date": "2026-12-11",
    "currency": "AED",
    "update_stock": 1,
    "set_warehouse": "<ERP Warehouse name>",
    "supplier": {
      "supplier_id": "",
      "external_id": "APP-SUP-001",
      "create_if_missing": true,
      "supplier_name": "ABC Trading LLC",
      "supplier_type": "Company",
      "supplier_group": "<existing ERP Supplier Group>",
      "tax_id": "100123456789003"
    },
    "items": [
      {
        "item_code": "<existing ERP Item ID>",
        "create_if_missing": false,
        "qty": 10,
        "rate": 25,
        "uom": "Nos"
      },
      {
        "item_code": "ITEM-NEW-002",
        "item_name": "New Sample Item",
        "custom_item_barcode": "6291234567891",
        "create_if_missing": true,
        "item_master": {
          "item_name": "New Sample Item",
          "item_group": "<existing ERP Item Group>",
          "stock_uom": "Nos",
          "purchase_uom": "Nos",
          "is_stock_item": 1,
          "is_purchase_item": 1,
          "has_batch_no": 0,
          "has_serial_no": 0
        },
        "qty": 5,
        "rate": 40,
        "uom": "Nos"
      }
    ]
  }
}
```

Supplier resolution: if `supplier_id` is supplied, it must identify an existing readable, enabled Supplier. For an existing supplier selection, an empty or whitespace-only `external_id` is treated as omitted. For new suppliers, a supplied `external_id` must be a nonempty string of at most 140 characters. Missing/blank `supplier_id` resolves the optional `external_id` associated with this authenticated user. A conflicting explicit ID and mapped external ID is rejected. If neither resolves, creation requires `create_if_missing: true`, a supplier name, and native Supplier Create permission. `supplier_type` defaults to Company. `external_id` is optional but recommended to reuse the same newly-created supplier across later invoices; it is scoped to the authenticated user. Existing suppliers are reused without overwriting their name, tax or group. To create a new supplier, leave `supplier_id` blank; the response's `invoice.supplier` is its real ERP ID. An invalid nonempty explicit supplier ID is rejected instead of silently creating another supplier.

Item resolution: an existing `item_code` is reused with normal Item Read permission; `item_master` never overwrites an existing item. Missing items require `create_if_missing: true`, native Item Create permission and `item_master` with `item_name`, an existing `item_group`, and an existing `stock_uom`. Optional `purchase_uom` must also already exist. Native naming, UOM and Item validation remain active. Select the actual UOM and conversion configuration supported by that item. The new item's main barcode comes from `custom_item_barcode` (or `barcode`), using Retail's normal barcode synchronization. Existing item barcode masters are not edited by invoice rows.

Supported `item_master` keys: `item_name`, `item_group`, `stock_uom`, `purchase_uom`, `is_stock_item`, `is_purchase_item`, `is_sales_item`, `has_batch_no`, `has_serial_no`, `has_expiry_date`, `shelf_life_in_days`, `create_new_batch`, `batch_number_series`, `custom_tax`, `custom_purchase_tax_template`, `description`. New items must be purchase items. VAT uses existing company defaults, explicit row `item_tax_template`, or the Item's existing tax templates (`custom_purchase_tax_template`/`custom_tax`). If no applicable template/default exists, supply an existing template ID; numeric display `vat_rate` does not create/configure a tax template.

The saved response's `invoice.supplier` and each `invoice.items[].item_code` contain the actual ERP IDs. Supplier and Item Create permissions are required only when creating those masters. All new masters and the draft invoice save in one transaction. Any failure rolls back all creations from that call. Identical retries use the same request ID/payload and return the existing draft; a changed request needs a new ID. The endpoint never submits the invoice. For batch-tracked items, select an existing batch or include the optional per-row batch object below.

Verified locally with a newly-created supplier, new item/main barcode, an existing item, draft totals, supplier external-ID reuse, duplicate invoice retry, and failure rollback. All test business records were rolled back.

## Select or create a Batch per item

Item creation and Batch creation have independent flags. Keep all existing invoice, supplier, item, price and VAT fields; add `batch` only to rows that need it.

Select an existing Batch:

```json
{
  "item_code": "<existing batch-tracked ERP Item ID>",
  "create_if_missing": false,
  "batch_no": "EXISTING-BATCH-001",
  "use_serial_batch_fields": 1,
  "qty": 10,
  "rate": 25
}
```

Create a missing Batch for an existing Item:

```json
{
  "item_code": "<existing batch-tracked ERP Item ID>",
  "create_if_missing": false,
  "batch_no": "",
  "batch": {
    "batch_id": "NEW-BATCH-001",
    "create_if_missing": true,
    "manufacturing_date": "2026-12-11",
    "expiry_date": "2027-12-11"
  },
  "qty": 10,
  "rate": 25
}
```

Create both Item and Batch:

```json
{
  "item_code": "ITEM-NEW-BATCHED-001",
  "create_if_missing": true,
  "item_master": {
    "item_name": "New Batch-tracked Item",
    "item_group": "<existing ERP Item Group>",
    "stock_uom": "Nos",
    "purchase_uom": "Nos",
    "is_stock_item": 1,
    "is_purchase_item": 1,
    "has_batch_no": 1,
    "has_serial_no": 0
  },
  "batch": {
    "batch_id": "NEW-BATCH-002",
    "create_if_missing": true,
    "manufacturing_date": "2026-12-11",
    "expiry_date": "2027-12-11"
  },
  "qty": 5,
  "rate": 40
}
```

`batch` supports only `batch_id`, `create_if_missing`, `manufacturing_date`, `expiry_date`. Batch UOM is fetched from the resolved Item's stock UOM. Dates are optional and use `YYYY-MM-DD`; omitted manufacturing date uses the native default, and blank expiry may be calculated using native shelf-life settings. Explicit expiry before manufacturing date is rejected. With `batch.create_if_missing: true`, existing Batch dates supplied in the payload are updated. Omitted dates remain unchanged; blank/null dates clear the field subject to native validation. With the flag false or omitted, dates remain unchanged. Updates roll back if invoice saving fails.

An existing batch is reused only when enabled and linked to the selected Item, without a separate Batch permission check. A missing batch requires `batch.create_if_missing: true` and does not require separate Batch Create permission. The Item must have batch tracking enabled. If both `batch_no` and `batch.batch_id` are sent, they must match. Do not combine a batch selection/object with `serial_and_batch_bundle`. The API automatically sets `use_serial_batch_fields: 1` for a resolved batch.

Rows without batch tracking can leave `batch_no` blank and omit `batch`. The saved response contains each resolved `invoice.items[].batch_no`. Newly created supplier, Item, Batch and draft PI save atomically; any failure rolls back all creations from the request. Retries with the same request ID/payload return the same saved invoice. This does not submit/post the invoice or receive stock.

Verified on `retail-test.localhost`: new batch with draft PI, explicit dates/UOM, retry, existing selection, wrong-item rejection and batch rollback on invoice failure. Test records rolled back; public HTTP flow unverified.

## Additional Discount

These keys belong inside `data` at invoice level, alongside the supplier/items:

```json
{
  "apply_discount_on": "Grand Total",
  "additional_discount_percentage": 0,
  "discount_amount": 0
}
```

`apply_discount_on`: `Grand Total` or `Net Total`, matching ERP's Apply Additional Discount On selector. `additional_discount_percentage`: Additional Discount Percentage. `discount_amount`: Additional Discount Amount in invoice currency. For a 10% discount, send percentage `10` and amount `0`. For a fixed AED 25 discount on an AED invoice, send percentage `0` and amount `25`. For no additional discount, send both as `0`. When percentage is nonzero, native ERP calculates the discount amount; do not also supply a competing fixed amount. Existing native discount/tax calculations and draft-only behavior remain active.

## Purchase Invoices across all creators

```http
GET https://<erp-domain>/api/method/retail.api.purchase_invoice.get_my_purchase_invoices?status=Draft&search=ABC&start=0&page_length=20
Authorization: token <api_key>:<api_secret>
```

Lists all invoices the authenticated user can read, across all creators and
whether created in the app or Desk. The historical method name is retained for
client compatibility; there is no creator filter. No user ID parameter is accepted. Requires Purchase
Invoice **Read** permission and enabled mobile Inventory → Purchase Invoice access
when mobile permissions are configured. Native record and company restrictions
apply to the list and its count. This endpoint does not require Create permission.

Parameters:

- `status`: `All` (default), `Draft`, `Submitted`, or `Cancelled`; these correspond to document states, not payment states.
- `search`: optional invoice number, supplier ID, or supplier name search.
- `start`: zero-based offset, default 0; negative values become 0.
- `page_length`: default 20, clamped to 1–100. Increase `start` to load further pages.

Example response (sample data):

```json
{
  "message": {
    "invoices": [
      {
        "name": "PINV-00001",
        "supplier": "SUP-001",
        "supplier_name": "ABC Supplier",
        "posting_date": "2026-12-14",
        "grand_total": 525,
        "currency": "AED",
        "docstatus": 0,
        "document_status": "Draft",
        "payment_status": "Draft"
      }
    ],
    "total_count": 1,
    "has_more": false
  }
}
```

Results are ordered newest-created first, with invoice number as the tie-breaker.
`payment_status` is the native ERP invoice `status` (for example Draft, Unpaid,
Paid, Overdue, or Cancelled); `document_status` is always Draft, Submitted, or
Cancelled. Empty results return `invoices: []`, `total_count: 0`, and `has_more: false`.
Opening an invoice can use the existing permission-checked resource API:
`GET /api/resource/Purchase%20Invoice/<URL-encoded invoice name>`.

## Delete a permitted draft Purchase Invoice

```http
POST https://<erp-domain>/api/method/retail.api.purchase_invoice.delete_my_purchase_invoice
Authorization: token <api_key>:<api_secret>
Content-Type: application/json
Accept: application/json
```

Request body:

```json
{"name": "PINV-00003"}
```

Response on successful deletion:

```json
{
  "message": {
    "status": "Success",
    "name": "PINV-00003",
    "action": "Deleted"
  }
}
```

The existing authenticated session (`sid` cookie, with CSRF header when required)
or token identifies the user. No user ID or password is sent in the body.
Any authenticated user with native Read and Delete permission can delete, only
while `docstatus = 0`, regardless of creator.
Native Purchase Invoice Delete permission and configured mobile Purchase Invoice
access are required. Invoice ownership/state are checked under a row lock.
Native deletion hooks and linked-record checks remain enforced; no force or
permission bypass is used. Submitted/cancelled, unauthorized and missing invoices return errors. A repeated request after successful deletion returns a missing
record error rather than another successful deletion.

The app should show Delete for drafts, ask for confirmation, and remove the row
only after success. This removes the invoice and its child rows; it does not
request deletion of Supplier, Item or Batch masters created during draft saving.

## Purchase Invoice returns (draft only)

Returns use the same authentication and mobile Inventory → Purchase Invoice
permission as other Purchase Invoice app endpoints. The original invoice must be
submitted, must not be a return, and must be readable. Creator ownership is not
a restriction. Saving additionally requires native Purchase Invoice Create access.

### Load return items, barcodes and remaining quantities

```http
GET https://<erp-domain>/api/method/retail.api.purchase_invoice.get_purchase_return_data?purchase_invoice=PINV-00003
Authorization: token <api_key>:<api_secret>
```

Illustrative response (other original lines are also included):

```json
{
  "message": {
    "purchase_invoice": "PINV-00003",
    "supplier": "SUP-001",
    "supplier_name": "ABC Supplier",
    "company": "Example Company",
    "currency": "AED",
    "update_stock": 0,
    "items": [
      {
        "purchase_invoice_item": "original-row-a",
        "item_code": "ITEM-A",
        "item_name": "Item A",
        "barcode": "629000000001",
        "uom": "Nos",
        "conversion_factor": 1,
        "warehouse": null,
        "qty": 10,
        "returned_qty": 0,
        "draft_return_qty": 0,
        "returnable_qty": 10,
        "rate": 25,
        "is_free_item": false,
        "serial_nos": [],
        "batch_nos": []
      }
    ],
    "previous_returns": []
  }
}
```

`purchase_invoice_item` is the original child row ID. Store it with the app row;
it distinguishes repeated occurrences of the same item. Show `barcode` alongside
item code/name. Barcode comes from the original invoice line first, then the
matching UOM's Item Barcode; the Item main barcode is a fallback for stock UOM.
An item with no configured barcode returns an empty string.

`qty`, `returned_qty`, `draft_return_qty` and `returnable_qty` use the original
line's UOM. Submitted returns consume quantities; active draft returns reserve
them, even if made in Desk. Cancelled/deleted returns do not consume quantities.
Historical returns without original line references must be reviewed in ERP
before creating another return. `previous_returns` contains readable
return invoices across creators with name, docstatus, posting_date and grand_total.

### Save a full or partial return

```http
POST https://<erp-domain>/api/method/retail.api.purchase_invoice.save_purchase_return
Authorization: token <api_key>:<api_secret>
Content-Type: application/json
```

```json
{
  "data": {
    "requestid": "APP-RETURN-00001",
    "purchase_invoice": "PINV-00003",
    "posting_date": "2026-12-14",
    "remarks": "Partial supplier return",
    "items": [
      {"purchase_invoice_item": "original-row-a", "qty": 5},
      {"purchase_invoice_item": "original-row-c", "qty": 2}
    ]
  }
}
```

Send only selected original rows, once each, with positive quantities. The server
maps them into native negative return quantities, copies original rates/UOMs/tax
context and runs native insert/calculation/validation. Do not send item codes,
barcodes, rates or totals to identify or override return lines. `posting_date`
and `remarks` are optional; the native return mapper supplies default dates.

The response uses the existing draft-save envelope:

```json
{
  "message": {
    "status": "Success",
    "action": "Saved",
    "name": "PINV-RETURN-00001",
    "docstatus": 0,
    "duplicate": false,
    "invoice": {
      "doctype": "Purchase Invoice",
      "name": "PINV-RETURN-00001",
      "docstatus": 0,
      "is_return": 1,
      "return_against": "PINV-00003",
      "items": [
        {"purchase_invoice_item": "original-row-a", "qty": -5},
        {"purchase_invoice_item": "original-row-c", "qty": -2}
      ]
    }
  }
}
```

The `invoice` above is abbreviated; the actual response contains the full saved
document, filtered by native field permissions. Reusing identical `requestid`
and payload returns the same document with `duplicate: true`. Changing the
payload requires a new requestid. Requests are locked and recheck remaining
quantities before saving. This endpoint never submits the return.

For serial/batch tracked items, optional row fields are `serial_no` (newline
separated original serials) and `batch_no` (one of the original batches).
`serial_nos` in the lookup excludes serials used by active returns. Partial serial
returns require the selected serials; their count must equal returned stock
quantity (`qty × conversion_factor`). Multi-batch original lines require an
explicit batch selection. Native stock availability and serial/batch validation
remain in effect. Source bundle IDs are never reused as return bundles.

Paid and FOC lines have separate original row IDs and are selected independently;
the server does not automatically return the original full free allocation when
only part of a paid line is returned. Use `is_free_item` to label free rows.

`update_stock` and Purchase Receipt references follow the original invoice's
native return mapping. An invoice without Update Stock produces a financial
return; this endpoint does not create a Purchase Receipt return or move stock
for it. Receipt stock returns must be handled separately in ERP.

`get_my_purchase_invoices` now also includes `is_return` and `return_against` on
each row. The existing `delete_my_purchase_invoice` endpoint can delete the
readable draft returns across creators under the same native Delete checks.

## Item details in My Purchase Invoices

`get_my_purchase_invoices` includes an `items` array on every invoice. The URL,
authentication, status/search filters, invoice fields and pagination are unchanged.
Pagination counts invoices; each returned invoice includes all its readable item
rows in original row order. No item rows from invoices outside the authorized
page are fetched.

Example invoice entry (the outer `message.invoices` envelope is unchanged):

```json
{
  "name": "PINV-00003",
  "supplier": "SUP-001",
  "supplier_name": "ABC Supplier",
  "posting_date": "2026-12-14",
  "grand_total": 250,
  "currency": "AED",
  "docstatus": 1,
  "document_status": "Submitted",
  "payment_status": "Unpaid",
  "is_return": 0,
  "return_against": null,
  "items": [
    {
      "name": "original-row-a",
      "purchase_invoice_item": null,
      "item_code": "ITEM-A",
      "item_name": "Item A",
      "barcode": "629000000001",
      "description": "Item A",
      "qty": 10,
      "uom": "Nos",
      "conversion_factor": 1,
      "stock_qty": 10,
      "rate": 25,
      "amount": 250,
      "warehouse": "Example Warehouse",
      "is_free_item": false,
      "batch_no": null,
      "serial_no": null
    }
  ]
}
```

Item `name` is the current child row ID. On return lines,
`purchase_invoice_item` links to the original invoice child row. Original lines
normally have no such link. Return quantities, stock quantities and amounts keep
their native negative signs. Barcode uses the stored line's `custom_item_barcode`,
then its native `barcode`, or an empty string if neither is populated/readable.
`batch_no` and `serial_no` are the stored line fields; bundle-based tracking may
leave them empty. Use the return-data endpoint when selecting return tracking.

Only readable item fields are fetched. Restricted fields return null (barcode
returns an empty string); a restricted items table returns `items: []`.


## App API diagnostics

All dedicated endpoints in this file are recorded in **Settings → Apps Logs**,
including successful/failed requests, sanitized payload/response, reason and
recommended action. For generic ERP resource or `frappe.client.*` calls made by
the app, add `X-Retail-App: mobile` to enable the same logging. Authentication and
response formats are unchanged. See [Apps Logs](APPS_LOGS.md).


## Edit draft Purchase Invoices across creators

The existing `get_my_purchase_invoices` response now also includes `owner`,
`modified`, `can_edit` and `can_delete` on each invoice. Both action flags are
false for submitted/cancelled records. For drafts they reflect the authenticated
user's native Write/Delete permission on the record. No ERP roles are granted
or bypassed. Mobile Inventory → Purchase Invoice access is still required.

```json
{
  "name": "PINV-00003",
  "owner": "another-user@example.com",
  "modified": "2026-12-14 12:00:00.123456",
  "docstatus": 0,
  "can_edit": true,
  "can_delete": false
}
```

These are additional fields in each existing invoice object, not a new envelope.

```http
POST https://<erp-domain>/api/method/retail.api.purchase_invoice.update_purchase_invoice
Authorization: token <api_key>:<api_secret>
Content-Type: application/json
Accept: application/json
```

```json
{
  "name": "PINV-00003",
  "data": {
    "modified": "2026-12-14 12:00:00.123456",
    "remarks": "Corrected quantities",
    "items": [
      {"name": "existing-item-row-id", "qty": 5, "rate": 30}
    ]
  }
}
```

`modified` must be copied from the latest list/detail/save response. An outdated
version raises a TimestampMismatchError: reload and review before resubmitting.
The endpoint checks Read and Write permission, locks the invoice, and only saves
Drafts. The creator, document number and submission state are preserved.

For ordinary invoices, supported header fields match the draft-create API.
`supplier` is an existing Supplier ID. Omitted header fields and an omitted
`items` array remain unchanged. If `items` is supplied, it is the complete desired
item list: omitted rows are removed. Existing rows use their `name` (the child row
ID) and may send only changed input fields. New rows omit `name` and provide
item_code, positive qty and rate (or the inclusive rate). Existing ordinary invoice rows may change item_code; old tracking and purchase
references are cleared unless explicitly supplied. Native link validation remains active. UOM and other
input fields use the same `ITEM_FIELDS` as draft creation. Derived fields may be
echoed but are recalculated. Explicit supplier/item/batch creation uses the same create_if_missing fields and
native master Create checks as draft creation.
Native validations and totals remain active. Editing does not submit or post
stock/GL entries.

A draft return can be edited through this same endpoint, regardless of creator.
Its allowed edits are posting_date, remarks and existing item quantities, rates,
amounts and tracking. Return item entries accept `name`, positive `qty`, optional
non-negative `rate` and `amount`, serial_no and batch_no. Do not change return
source, supplier, item identities or UOMs. Remaining quantities and serial reservations are rechecked excluding the
return draft being edited. Return examples:

```json
{
  "name": "PINV-RETURN-00001",
  "data": {
    "modified": "2026-12-14 12:00:00.123456",
    "items": [
      {"name": "existing-return-row-id", "qty": 4}
    ]
  }
}
```

Success uses the existing save response shape, with `action: "Updated"`,
`docstatus: 0`, and the full field-permission-filtered `invoice`. Use its new
`modified` value for the next edit. Edit retries with an outdated version are
rejected rather than overwriting newer changes. The existing delete URL is
unchanged and no longer restricts deletion to the creator.

## Explicit barcode in return saves

`save_purchase_return` also accepts `items[].name` as an alias for the original
invoice child row ID: for example, `{"name": "01bkt3oqnt", "qty": 5}`.
Copy this from the original invoice's `items[].name`. Existing
`purchase_invoice_item` requests remain supported. If both identifiers are sent,
they must match. This alias applies when creating a return; when editing an
existing return, `name` identifies the current return row and
`purchase_invoice_item` identifies its original invoice row.

Return saves also accept optional `posting_time` and `set_posting_time`, in
addition to `posting_date`. To preserve an explicit posting date and time, send
`"set_posting_time": 1`, `"posting_date": "2026-12-15"`, and
`"posting_time": "15:02:04"`. These fields are passed to the native Purchase
Invoice validation on insert. Omitted fields retain the native return defaults.

Each `save_purchase_return` request item may also include `barcode`, copied from
`get_purchase_return_data`. It is optional for existing clients. When provided,
null or an empty string is treated as omitted. A nonblank barcode must exactly
match the original line's lookup barcode; mismatches are rejected
and the client should refresh return data. If both `name` and `purchase_invoice_item` are omitted,
null, or blank, provide both `item_code` and `barcode`. They must match exactly
one line of the original invoice. No match or multiple matches are rejected;
provide `purchase_invoice_item` to disambiguate duplicate lines. When a row ID
is supplied, any supplied item code and barcode must match that row. Repeating
the same original line through either identifier is rejected.

```json
{
  "data": {
    "requestid": "APP-RETURN-00001",
    "purchase_invoice": "PINV-00003",
    "posting_date": "2026-12-14",
    "remarks": "Partial return to supplier",
    "items": [
      {"purchase_invoice_item": "original-row-a", "barcode": "629000000001", "qty": 5},
      {"purchase_invoice_item": "original-row-c", "barcode": "629000000003", "qty": 2}
    ]
  }
}
```

The saved document response now includes an explicit `barcode` on each
`message.invoice.items` entry, including duplicate retries and draft updates.
It is derived from permission-filtered saved invoice fields, rather than blindly
repeating client input. Existing fields such as `custom_item_barcode` remain.
Missing or unreadable barcode values produce an empty string.

Example return item response:

```json
{
  "name": "return-row-a",
  "purchase_invoice_item": "original-row-a",
  "item_code": "ITEM-A",
  "barcode": "629000000001",
  "qty": -5,
  "rate": 25,
  "amount": -125
}
```


Return draft edits now use positive input quantities, just like return creation.
The server reads the existing document's `is_return` flag and stores negative
return quantities/amounts through native calculations. Ordinary invoice edits
keep positive quantities. No client `is_return` flag is accepted or required.
Omitted quantity preserves the existing quantity; explicit quantities must be
positive, finite and nonzero. Responses retain native negative return values.


### Editable rate and amount

Both ordinary draft and return draft item updates accept `rate` and `amount`:

```json
{
  "name": "PINV-RETURN-00001",
  "data": {
    "modified": "2026-12-14 14:30:00.123456",
    "items": [
      {"name": "return-item-row-id", "qty": 3, "rate": 30, "amount": 90}
    ]
  }
}
```

Use positive qty and non-negative rate/amount for both types. An amount-only
edit derives rate as amount / qty. If both rate and amount are provided, amount
must match qty × rate at the row's currency precision; inconsistent values are
rejected. Native taxes/totals are recalculated. For returns, the response stores
qty -3, rate 30, amount -90. Original invoices retain positive qty/amount. Free
item rows must keep zero rate and amount. An inclusive VAT rate can still be
used for ordinary invoice edits; any supplied amount must match the resulting
VAT-exclusive row amount. Never send a manually overridden tax/grand total.


## Shared draft creation/edit fields, including barcode

`update_purchase_invoice` now accepts the same ordinary draft header and item
input fields as `save_purchase_invoice`, with the existing document `name` and
latest `data.modified` added for editing. Optional requestid is accepted as a
log correlation reference; optimistic concurrency still uses modified.
Supplier objects, explicit Item/master/batch creation flags, barcode or
custom_item_barcode, UOM, warehouse, description, price/tax and supported selling
fields use the existing native permission and validation paths.

`barcode` is mapped to the saved custom_item_barcode field. If both aliases are
sent, their values must match. Both are returned through the existing saved
invoice response; `barcode` remains the app-facing alias.

Return edits accept the shared header/item fields too. They must retain the
original company, supplier, currency, conversion rate and stock-update behavior.
Resend optional `purchase_invoice` only with the existing source invoice ID.
For return lines, item_code, UOM and barcode must match the selected original
row. Existing rows use `name`; new/reselected original rows use
`purchase_invoice_item`. A retained original row can also be identified by
purchase_invoice_item when it uniquely matches an existing return row. This
allows adding other original invoice lines and removing unwanted lines by
sending the full desired items array. Returns cannot introduce an item outside
the original invoice. Free lines are selected by their own original row IDs.

Example return edit (sample IDs):

```json
{
  "name": "PINV-RETURN-00001",
  "data": {
    "modified": "2026-12-14 14:30:00.123456",
    "requestid": "APP-RETURN-EDIT-00001",
    "purchase_invoice": "PINV-00003",
    "company": "Example Company",
    "supplier": "SUP-001",
    "currency": "AED",
    "posting_date": "2026-12-14",
    "remarks": "Edited return",
    "items": [
      {
        "name": "existing-return-row-id",
        "purchase_invoice_item": "original-row-a",
        "item_code": "ITEM-A",
        "barcode": "629000000001",
        "description": "Edited description",
        "qty": 3,
        "uom": "Nos",
        "warehouse": "Example Warehouse",
        "rate": 30,
        "amount": 90
      },
      {
        "purchase_invoice_item": "original-row-c",
        "item_code": "ITEM-C",
        "barcode": "629000000003",
        "qty": 2,
        "uom": "Nos",
        "rate": 10,
        "amount": 20
      }
    ]
  }
}
```

Serial/batch values must still belong to the selected original row. Bundle IDs
must belong to this return draft/item and require native read access; original
invoice bundles cannot be reused. Positive input quantities/amounts are saved
as negative return quantities/amounts. Native taxes, totals, native field access
and linked-record validation stay active. Computed fields are never arbitrary
overrides; amount derives/validates rate as described above.

Return creation also accepts `due_date` and item fields `item_name`, `uom`, `warehouse`, and `rate`. The UOM must match the original invoice row. Supplied names and warehouses are applied to the mapped return row; supplied non-negative rates use the same price handling as return draft edits. Omitted fields retain native mapped defaults. Native insert validates dates, warehouses and accounting.

Supplier bill fields: `get_my_purchase_invoices` returns `bill_no` and `bill_date` immediately after `supplier_name` on each invoice. These contain the stored supplier invoice number and date (`YYYY-MM-DD`); each missing/blank value is returned as JSON `null`.
