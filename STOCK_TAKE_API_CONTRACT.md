# Stock Take API

All endpoints require ERP authentication (`Authorization: token <api_key>:<api_secret>`),
normal Stock Reconciliation permissions and Mobile App Settings Stock Take access
when mobile permissions are configured. Existing ERP roles and login responses are unchanged.
Use `Content-Type: application/json` for POST requests.

## List documents

`GET /api/method/retail.api.stock_reconciliation.get_stock_takes?docstatus=[0,1]&start=0&page_length=100`

Optional filters: `company`, `purpose`, `from_date`, `to_date` (posting dates).
Omitted `purpose` includes Opening Stock and Stock Reconciliation. Default statuses
are Draft (0) and Submitted (1). Returns `message` containing `total_count`,
`has_more`, `next_start` and `stock_takes` with name, company, purpose, posting_date,
posting_time, set_warehouse, docstatus, status, difference_amount, owner, creation and modified.

## Get counting items

`POST /api/method/retail.api.stock_reconciliation.get_stock_take_items`

```json
{"data":{"company":"<Company>","warehouse":"<Warehouse>","posting_date":"2026-12-14","posting_time":"17:50:20","include_zero_stock":1,"barcode":"","start":0,"page_length":100}}
```

An exact barcode filters to matching enabled stock items; blank/omitted barcode
returns the complete paginated list. Unknown barcode returns an empty list.
`current_qty` and `valuation_rate` use ERP balances at the requested timestamp.
Quantities are in stock UOM even for a packing barcode. Returns company, warehouse,
posting_date, posting_time, total_count, has_more, next_start and items with item_code,
item_name, item_group, stock_uom, warehouse, current_qty, valuation_rate,
has_batch_no, has_serial_no, and barcodes (`barcode`, `uom`). No counted_qty field.
This endpoint returns aggregate item balances, not batch/serial stock details.

## Read a document

`GET /api/method/retail.api.stock_reconciliation.get_draft?name=<Stock Reconciliation ID>`

Returns the complete permission-filtered ERP document under `message`, including
items and `modified`. Also permits viewing submitted/cancelled documents. Hidden
API retry metadata is excluded. Copy the exact returned `modified` into updates.

## Create a draft

`POST /api/method/retail.api.stock_reconciliation.create_draft`

```json
{
  "data": {
    "requestid": "APP-SR-20261214-000001",
    "company": "<Company>",
    "purpose": "Stock Reconciliation",
    "set_posting_time": 1,
    "posting_date": "2026-12-14",
    "posting_time": "17:50:20",
    "set_warehouse": "<Warehouse>",
    "items": [
      {"item_code":"<Item>","qty":25,"valuation_rate":8.5}
    ]
  }
}
```

Use `purpose: "Opening Stock"` for opening stock. Optional header fields:
`naming_series`, `expense_account`, `cost_center`. Omitted expense account resolves
through ERP's `get_difference_account`: company Stock Adjustment Account for
reconciliation; company Temporary account for opening stock. Missing configuration
returns a validation error. Supplied accounts are validated against the company.

Each row accepts item_code, warehouse, qty, valuation_rate, stock_uom, barcode,
allow_zero_valuation_rate, use_serial_batch_fields, batch_no and serial_no.
Send tracking using existing batch/serial records and native ERP rules; serial_no
is a newline-separated string. No master records are created.
Warehouse falls back from row to header to Stock Settings; it must be an enabled
non-group warehouse belonging to the company. Omitted valuation rate uses native
historical valuation; intentional zero rate needs allow_zero_valuation_rate=1.

`qty` is required: the final counted stock quantity in stock UOM, including explicit
zero. Omit uncounted rows. ERP computes current_qty, amounts and differences and
may remove rows with no change under native reconciliation validation.
At most 1000 rows can be saved in a draft. These calls never submit a document.

## Update a draft

`POST /api/method/retail.api.stock_reconciliation.update_draft`

Use the create payload with these additional fields inside `data`:

```json
{"name":"<Draft ID>","modified":"<exact modified from latest get_draft response>"}
```

Use a new requestid for each edit. `items` replaces the complete item table, so
include every counted row to retain. Only drafts with ERP Write permission can
be edited. Missing/stale modified is rejected; reload before retrying an edit.
Omitted headers preserve their values. Existing expense account is preserved
unless blank or the company/purpose changes without an explicit account.

Create/update response:

```json
{"message":{"name":"<Draft ID>","docstatus":0,"status":"Draft","modified":"<timestamp>","requestid":"APP-SR-20261214-000001","reused":false}}
```

Retry the exact payload with the same requestid: returns reused=true without
saving again. Reusing a requestid with different content is rejected. References
are scoped to the authenticated user; update history is retained per document.
A retry after a later edit returns the document's current state.

Install the hidden retry fields through Retail migration hooks, or explicitly:
`bench --site <site> execute retail.api.stock_reconciliation.install`.

Local rollback verification: `env/bin/python apps/retail/validation/stock_take_drafts.py`.
The fixture uses retail-test.localhost records, changes no ledgers, and rolls back
all test drafts. Its mutex is stubbed to simulate multiple requests in one transaction.
