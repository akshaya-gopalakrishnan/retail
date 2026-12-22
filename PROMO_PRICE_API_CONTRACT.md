# Promo Price GET APIs

Use `Authorization: token <api_key>:<api_secret>`. Both endpoints require normal
Promo Price Read permission and Mobile App Settings → Inventory → Promo Price
(`mobile:inventory.promo_price`) access when mobile permissions are configured.
The new mobile option is returned by the existing grouped login/settings response.
Explicit mobile selections must include this new option; unconfigured users retain
legacy access. No ERP roles or existing mobile selections are changed.

## List

`GET /api/method/retail.api.promo_price.get_promo_prices?status=All&start=0&page_length=100`

Optional parameters: `status` (All, Enabled, Disabled; default All), `company`,
`warehouse`, `search` (name or description), `start` (zero or greater), and
`page_length` (1–100, default 100). Company and warehouse filters match exact IDs.
Enabled means disabled=0; it does not mean the promotion is currently within its
schedule or meets quantity/value conditions. Expired and future records are included.

The Frappe `message` contains `promo_prices`, `total_count`, `has_more`,
`next_start` (null at the end), and `available_statuses` (Enabled, Disabled).
Both results and counts respect native permissions. Order: modified descending,
then name descending. Product rows are fetched separately through the details API.

Each header contains name, description, promotion_scope, company, warehouse,
disabled, active_from, active_to, active_from_time, active_to_time, min_qty,
max_qty, min_sales_value, priority, owner, creation, and modified.

## Details

`GET /api/method/retail.api.promo_price.get_promo_price?name=Weekend%20Offer`

Required `name`: exact saved Promo Price document name from the list, URL-encoded.
New names use the description, adding ` -1`, ` -2`, etc. when occupied.
Descriptions may repeat; use the returned name as the unique ID. Existing names
are preserved. The response `message`
contains the header fields above, notes, and products. Document and field-level
read permissions apply. Missing or inaccessible documents return native Frappe errors.

Each product contains name (native child row ID), idx, item, item_group, brand,
barcode, uom, price_list, qty, max_qty, current_price,
current_price_including_tax, purchase_price, purchase_price_including_tax,
vat_rate, promo_price, promo_price_including_tax, discount_percent,
discount_amount, and discount_input. Products retain their saved order and values;
these endpoints do not recalculate prices or generate promotional rules.

Scope is ITEM, CATEGORY, BRAND, or WHOLE BILL. Only the corresponding target is
populated; whole-bill rows have no individual item/category/brand target.
The APIs are read-only and do not create or update promotions.

## Save (create or update)

`POST /api/method/retail.api.promo_price.save_promo_price`

Use the same Authorization header plus `Content-Type: application/json`.
Requires Promo Price Read and Create (new) or Write (update), the mobile feature
permission, and normal document permissions. Native Promo Price validation,
Promotional Scheme generation and Pricing Rule generation run within the same
transaction. Validation failures roll back the request.

Complete create payload (replace company, warehouse, item, UOM and barcode with
actual ERP values; the dates below are examples):

```json
{
  "data": {
    "requestid": "promo-app-0001",
    "description": "Weekend Offer",
    "promotion_scope": "ITEM",
    "company": "YOUR COMPANY",
    "warehouse": "YOUR WAREHOUSE",
    "disabled": 0,
    "active_from": "2026-12-25",
    "active_to": "2026-12-27",
    "active_from_time": "08:00:00",
    "active_to_time": "23:00:00",
    "min_qty": 0,
    "max_qty": 0,
    "min_sales_value": 0,
    "priority": "4",
    "notes": "Weekend promotion",
    "products": [
      {
        "item": "ITEM-001",
        "uom": "Nos",
        "qty": 1,
        "max_qty": 5,
        "barcode": null,
        "price_list": "Standard Selling",
        "promo_price_including_tax": 8,
        "promo_price_excluding_tax": null,
        "discount_percent": null,
        "discount_amount": null,
        "discount_input": null
      }
    ]
  }
}
```

Required: requestid (nonblank, maximum 140 characters), description,
promotion_scope, and 1–1000 products. ITEM rows require item; CATEGORY rows require
item_group; BRAND rows require brand. WHOLE BILL requires exactly one row with
no item/item_group/brand. Do not mix targets from different scopes.

Barcode, both fixed price fields, discount_percent and discount_amount are each
optional and nullable. At least one positive pricing method must remain. A fixed
price cannot be combined with discounts. Zero fixed-price promotions are not
supported by the native Promo Price validation. Percent must be 0–100; amount
cannot exceed the current selling price including VAT and is supported only for
ITEM promotions. All numeric quantities/prices must be finite and nonnegative;
ITEM qty must be positive (default 1).

Use discount_percent=10 with fixed price fields omitted/null for a percentage
promotion. Use discount_amount=2 with fixed price fields and discount_percent
omitted/null for an amount promotion. discount_input is inferred if omitted;
when supplying both discount fields, specify Percent or Amount and ensure they
agree with the current selling price including VAT. The server computes the
other discount value through native validation.

For ITEM rows the server looks up current reference prices and VAT using the
existing Promo Price lookup, multiplies current prices by qty as the Desk form
does, and derives the missing fixed price counterpart. When both fixed prices
are supplied they must match the item VAT rate within currency rounding.
For non-item scopes, fixed prices are stored as supplied; a single item VAT rate
cannot be inferred for a category, brand or whole bill. Barcode must match the
selected item's main barcode, Item Barcode or Retail Packing Detail barcode and
its UOM. Missing barcode/UOM use the existing lookup defaults.

promo_price_excluding_tax is the writable API alias for the ERP row field
promo_price. The GET details response continues to use promo_price. Do not send
read-only GET fields (current/purchase prices, VAT, idx, owner, creation, linked
schemes, etc.) back to the save endpoint. All writable header fields appear in
the example; writable product fields also include name, item_group and brand.

Example success response (timestamps are illustrative):

```json
{
  "message": {
    "name": "Weekend Offer",
    "modified": "2026-12-22 14:35:00.000000",
    "requestid": "promo-app-0001",
    "created": true,
    "reused": false
  }
}
```

For updates send the complete desired header/products plus name and the latest
modified timestamp from GET details. Use a new requestid per intended change.
Retain products[].name from GET for existing rows; omit it for added rows.
Omitted rows are removed. Missing optional header fields reset to empty/default,
and omitted row fields are resolved afresh. Description must remain unchanged
on updates, for this update contract. Renaming is outside this endpoint.
Stale updates raise TimestampMismatchError before saving. Response created=false
indicates an update. Fetch details afterward to see the normalized saved values.

Retry the identical payload with the same requestid after a connection failure.
Request IDs are scoped to the authenticated user across all promotions. A durable
internal Promo Price API Request record stores the digest and original response
in the same transaction as the promotion. An identical retry returns that response
with reused=true and does not regenerate rules. Reusing the ID with changed data
is rejected. Replays still enforce current access. If the saved promotion was
subsequently deleted/renamed, the original ID does not create another promotion.
A Redis lock serializes concurrent retries until transaction commit/rollback.
The internal receipt DocType is installed by normal schema sync/migration; it
has no app-facing permissions and does not prevent native promotion deletion.

New promotions with the description `Weekend Offer` receive names `Weekend Offer`,
`Weekend Offer -1`, `Weekend Offer -2`, etc., skipping occupied names. The saved
description remains `Weekend Offer` for each. This applies to native Desk and API
creation. An identical requestid retry returns the original name without creating
another promotion. Name allocation is serialized using a transaction-held DB lock.
