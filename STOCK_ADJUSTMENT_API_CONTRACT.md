# Stock Adjustment API

Implemented in `retail.api.stock_adjustment` using native ERP Stock Entry.
Requires authenticated ERP access, normal Stock Entry Create/Read/Write permissions
as applicable, and Mobile App Settings → Inventory → Stock Adjustment access when
mobile permissions are configured. No roles or login responses are changed.

Send `Authorization: token <api_key>:<api_secret>` and `Content-Type: application/json`.
These APIs save drafts only. Stock/accounting posting happens only on later ERP submission.

## Create draft

`POST /api/method/retail.api.stock_adjustment.create_draft`

Material Receipt example (replace sample IDs):

```json
{
  "data": {
    "requestid": "APP-SA-20261214-000001",
    "company": "<ERP Company name>",
    "stock_entry_type": "Material Receipt",
    "set_posting_time": 1,
    "posting_date": "2026-12-14",
    "posting_time": "18:00:00",
    "to_warehouse": "<ERP Warehouse name>",
    "remarks": "Stock adjustment from mobile",
    "items": [
      {
        "item_code": "<ERP Item code>",
        "item_name": "<Item name>",
        "barcode": "<Item barcode>",
        "qty": 5,
        "uom": "Nos",
        "basic_rate": 10,
        "allow_zero_valuation_rate": 0,
        "use_serial_batch_fields": 0,
        "batch_no": "",
        "serial_no": ""
      }
    ]
  }
}
```

Response:

```json
{"message":{"name":"<Stock Entry ID>","docstatus":0,"status":"Draft","modified":"<timestamp>","requestid":"APP-SA-20261214-000001","reused":false}}
```

`stock_entry_type` must be an existing readable Stock Entry Type whose purpose is
Material Receipt, Material Issue or Material Transfer. Custom types such as Damage
work if their configured purpose is one of those. ERP resolves purpose from type;
do not send purpose separately. Van Sales Stock Entries and manufacturing are excluded.

| Type purpose | Warehouse fields | Rate |
| --- | --- | --- |
| Material Receipt | Header to_warehouse or row t_warehouse | Optional basic_rate in company currency per stock UOM; otherwise ERP valuation |
| Material Issue | Header from_warehouse or row s_warehouse | Omit basic_rate; ERP calculates outgoing valuation |
| Material Transfer | Both warehouse sides | Omit basic_rate; ERP calculates outgoing valuation |

Material Issue payload:

```json
{"data":{"requestid":"APP-SA-ISSUE-000001","company":"<Company>","stock_entry_type":"Material Issue","from_warehouse":"<Warehouse>","remarks":"Damaged stock","items":[{"item_code":"<Item>","qty":2,"uom":"Nos"}]}}
```

Material Transfer payload:

```json
{"data":{"requestid":"APP-SA-TRANSFER-000001","company":"<Company>","stock_entry_type":"Material Transfer","from_warehouse":"<Source Warehouse>","to_warehouse":"<Target Warehouse>","items":[{"item_code":"<Item>","qty":2,"uom":"Nos"}]}}
```

Here qty is a positive movement quantity in the selected UOM, **not a final stock
count**. Native ERP resolves conversion_factor and transfer_qty. The API rejects
client-supplied calculated quantities/amounts/conversion factors. Do not send zero
or uncounted rows. At most 1000 rows per draft. Warehouses must be enabled,
non-group and belong to the selected company; explicit row warehouses override
header defaults. No warehouse names are hardcoded or silently selected.

Other optional headers: naming_series, cost_center, project, remarks,
posting_date, posting_time, set_posting_time. Set set_posting_time=1 to preserve
the specified timestamp; otherwise native ERP selects the posting timestamp.

item_name is an optional display field accepted on create/update; ERP resolves
the saved item name from item_code. barcode is optional and must belong to that item.

Other optional row fields: s_warehouse, t_warehouse, barcode, expense_account,
cost_center, project, set_basic_rate_manually, allow_zero_valuation_rate,
use_serial_batch_fields, batch_no, serial_no. Manual rates are only accepted on
receipts. Native ERP rules apply to zero valuation and tracking. Existing batches
and serial numbers must belong to the item and be readable; serial_no is a
newline-separated string. The API does not create items, batches or serial numbers.

expense_account and cost_center are optional row fields. ERP's native Stock Entry
validation resolves item/company defaults when omitted and reports missing/invalid
configuration. Supplied values are checked against the company. This API is for
ordinary stock movements, not opening entries.

## Read full document

`GET /api/method/retail.api.stock_adjustment.get_draft?name=<Stock Entry ID>`

Returns the full permission-filtered document under message, including items and
modified. Submitted/cancelled ordinary adjustments can also be viewed. Hidden API
retry metadata is excluded.

## Update draft

`POST /api/method/retail.api.stock_adjustment.update_draft`

Use the create payload, adding name and modified inside data:

```json
{"data":{"name":"<Draft ID>","modified":"<exact latest modified>","requestid":"APP-SA-UPDATE-000001","items":[{"item_code":"<Item>","qty":6,"uom":"Nos","basic_rate":10}]}}
```

Omitted headers preserve existing values. items replaces the full table: include
all rows to retain. Only drafts can be edited. Get the latest modified timestamp
before editing; stale/missing modified is rejected. The response uses the create
response structure and returns the new modified timestamp.

For every new operation use a new requestid. Retrying the exact same payload and
requestid returns reused=true without saving again; different content under the
same reference is rejected. Create references are scoped to the authenticated user;
update history is retained per document. A retry returns the current document state.

## List Draft/Submitted adjustments

`GET /api/method/retail.api.stock_adjustment.get_stock_adjustments?docstatus=[0,1]&start=0&page_length=100`

Optional filters: company, stock_entry_type. Page length is 1–100. Returns message
with total_count, has_more, next_start and stock_adjustments. Each row contains
name, company, purpose, stock_entry_type, posting_date, posting_time,
from_warehouse, to_warehouse, total_amount, docstatus, status, owner, creation,
modified. Results follow ERP read permissions and sort by modified descending.
Van Sales and other Stock Entry purposes are excluded.

Schema installs with Retail migration hooks or:
`bench --site <site> execute retail.api.stock_adjustment.install`.

Rollback integration check: `env/bin/python apps/retail/validation/stock_adjustment_drafts.py`.
The local fixture verifies ordinary receipt/issue/transfer, list/read/update,
retry protection, stale edit and submitted-document protection, native difference
account resolution, and unchanged stock/accounting ledgers. Test drafts are rolled
back. The Redis mutex is stubbed because simulated requests share one transaction.
