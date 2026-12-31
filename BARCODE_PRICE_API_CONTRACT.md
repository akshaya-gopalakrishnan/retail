# Barcode price check

`GET /api/method/retail.api.barcode_price.get_prices?barcode=83848392`

Authenticate with the existing `Authorization: token API_KEY:API_SECRET` header.
POST with a JSON body `{"barcode":"83848392"}` is also supported. Barcode must
be a string to preserve leading zeros. No supplier, item code or UOM is required.

The user needs Item, Item Price and Purchase Invoice read access, access to the
matched Item and default Company, and Stock Lookup mobile access when configured.
Set the API user's default Company; currency and company VAT defaults come from it.

`message.item_group` and `message.brand` contain the matched Item's group and brand,
alongside the existing item fields. An unset brand is returned as stored (blank or null).

`message.disabled` is 0 or 1. Disabled Items are returned by lookup; price updates
still reject them. `message.current_qty` is the sum of current Bin actual quantities
in accessible warehouses belonging to the default Company, divided by the barcode's
conversion factor (quantity in the response UOM).

When no live barcode matches, retained Item snapshots in Deleted Document are searched.
A matched deleted Item returns `disabled: 1`, `current_qty: 0`, null supplier and
null price/VAT/source values with `status: "missing_price"` on both price sides.
Item read permissions still apply. Missing deletion history cannot be reconstructed;
unknown barcodes still return Barcode not found. Ambiguous deleted matches are rejected.

`message.default_supplier` is read from the matched Item's native Item Defaults
row for that same Company. When configured it has this shape:

```json
{"supplier_id":"SUP-0001","supplier_name":"Example Supplier","tax_id":"100000000000003"}
```

It is `null` when no supplier is configured for that Company; another Company's
supplier is never substituted. Supplier document read permission and field-level
permissions apply. The supplier is shared by the Item's stock and packing barcodes.

Example response (actual local test data; values vary by site):

```json
{
  "message": {
    "item_code": "I-98",
    "item_name": "Earbuds",
    "barcode": "83848392",
    "uom": "Nos",
    "conversion_factor": 1,
    "currency": "AED",
    "company": "nesto",
    "default_supplier": null,
    "selling": {
      "exclusive_rate": 15.0,
      "inclusive_rate": 15.75,
      "vat_percent": 5.0,
      "source": "Standard Selling",
      "status": "available"
    },
    "purchase": {
      "exclusive_rate": 10.0,
      "inclusive_rate": 10.5,
      "vat_percent": 5.0,
      "source": "Standard Buying",
      "status": "available"
    }
  }
}
```

Rates are per matched UOM, for one unit of that UOM. Current, non-party,
non-batch Item Prices in Standard Selling/Standard Buying take precedence;
expired/future rows and packing-unit requirements above one are excluded.
Exact UOM prices take precedence over blank UOM prices (blank only for stock UOM).
Fallback uses the maintained exclusive Item Master or enabled packing price.
Zero is a valid price. Missing prices have null rates/source and status
`missing_price`. No implicit box multiplication or currency conversion occurs.
Prices in another currency cause a configuration error.

Purchase means current buying price, not last purchase or valuation cost.
Promotions, customer/supplier discounts and transaction pricing rules are excluded.
VAT comes from the respective Item template or default Company template; missing
VAT setup raises a configuration error. Inclusive rates round to two decimals.

Unknown, disabled or ambiguous barcodes, invalid UOM conversions and denied
permissions return standard Frappe errors. Exact saved barcodes are supported;
variable-weight/price scale-label decoding is outside this endpoint's contract.

# Update maintained prices

`POST /api/method/retail.api.barcode_price.update_prices`

Use the same authentication header plus `Content-Type: application/json`.

```json
{
  "request_id": "price-update-00001",
  "barcode": "83848392",
  "selling": {"rate": 21.00, "includes_vat": true},
  "purchase": {"rate": 10.00, "includes_vat": false}
}
```

Send selling, purchase, or both. Omitted sides remain unchanged. Rates must be
finite non-negative JSON numbers up to 999999999999.99; includes_vat must be a
JSON boolean. VAT rates, currency, Company and price lists are resolved on the
server and cannot be supplied by the client. Rates are rounded to two decimals.

Requires the existing lookup permissions, Retail Price Manager or System Manager
role, Item write permission and Item Price write/create permission as appropriate.
In User → Mobile App Settings → Stock Lookup, enable **Update Price** for users
whose mobile selection is configured. Its permission ID is
`mobile:stock_lookup.update_price`. Stock Lookup can remain enabled while Update
Price is unchecked. Login/settings responses include
`"Stock Lookup": {"status":"enabled","menus":{"Update Price":"enabled"}}`
(or `disabled` for the action). This checkbox restricts access; it does not grant
ERP roles or write permissions. Unconfigured mobile settings retain legacy access.
Both standard price lists must use the default Company's currency. There is no
currency conversion. These are shared maintained prices, not Company-specific
Item Price overrides; use a consistent Company/currency/tax configuration.

Stock-UOM barcodes update Item Master rates. For each supplied side, enabled
packings also update when its Retail Settings automatic packing price calculation
is enabled. When disabled, independent packing prices remain unchanged. A packing
barcode updates only its enabled Retail Packing Detail and UOM-specific Item Price;
stock-unit and sibling packing rates remain unchanged, even when automatic packing
calculation is enabled. A subsequent stock-unit update can recalculate that packing.

Existing generic Standard Selling/Standard Buying rows for the exact UOM update;
missing positive-price rows are created. Explicit zero clears an existing maintained
price and sets the master/packing rate to zero without creating a new zero-price row.
Duplicate, specialized or blank-stock-UOM prices require correction before updating.
Disabled/wrong-type price lists and ambiguous/invalid packing setups are rejected.

The response is the full lookup object inside Frappe's `message`, with added fields:

```json
{
  "status": "updated",
  "request_id": "price-update-00001",
  "reused": false,
  "audit_ids": ["RIA-2026-00001", "RIA-2026-00002"]
}
```

Audit IDs above are illustrative. The response also includes item identity, UOM,
Company, currency, default_supplier, selling and purchase objects as documented
above. At 5% VAT the example saves selling 20.00 exclusive / 21.00 inclusive and
purchase 10.00 exclusive / 10.50 inclusive.

`request_id` is required (maximum 140 characters) and scoped to the authenticated
user. Retries with the same payload return the original saved response and audit
IDs with `reused: true`, even if a later request changed the price. Reusing the ID
with different data, Company or barcode mapping is rejected. Concurrent updates
are serialized per Item. Use a new request_id for every new intended update.

Master, packing, price-list, audit and retry receipt writes share one transaction;
any failure rolls them all back. No invoice, stock valuation, ledger, last purchase
or average purchase history is rewritten. Each affected UOM/side gets an existing
Retail Item Rate Audit entry with user/time, old/new rates, barcode and request ID.
To restore a price, send another update request; the older master-only audit
reversal action is blocked for these entries to preserve synchronization.

Deployment must sync the new `Barcode Price API Request` DocType (normal migrate,
or targeted `bench --site SITE execute retail.domains.item.barcode_price_update.install`).
The targeted schema installation has been applied only to retail-test.localhost.
