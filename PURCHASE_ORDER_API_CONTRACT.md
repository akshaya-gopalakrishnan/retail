# Purchase Order list API

`GET /api/method/retail.api.purchase_order.get_purchase_orders?status=All&start=0&page_length=100`

Use `Authorization: token <api_key>:<api_secret>`.
Requires normal Purchase Order Read permission and Mobile App Settings Inventory
Purchase Invoice access when configured. This is a read-only endpoint.

Includes submitted (docstatus=1) and cancelled (docstatus=2) POs; excludes drafts.
Optional query parameters: status, company, supplier, search (PO ID or supplier
ID/name), start, page_length (1–100). Default status is All. Status is the exact
native ERP business status. Available values are returned dynamically from ERP
in available_statuses; Draft is excluded.

Current native statuses: On Hold, To Receive and Bill, To Bill, To Receive,
Completed, Cancelled, Closed, Delivered.

Returns message with purchase_orders, total_count, has_more, next_start,
available_statuses. Each PO contains name, company, supplier, supplier_name,
transaction_date, schedule_date, currency, grand_total, total_qty, per_received,
per_billed, docstatus, status, document_status, owner, creation and modified.
per_received and per_billed are native ERP percentages; they are not quantities.
Native permissions apply to both rows and total_count. Sort is modified descending,
then name descending. URL-encode status values containing spaces.

This endpoint lists PO headers. It does not create a PI, map rows or download
item barcode/quantity details. Those operations remain separate work.

## Single order detail

`GET /api/method/retail.api.purchase_order.get_purchase_order?name=PO-24`

Uses the same token header and mobile access rules as the list, plus document-level
Purchase Order Read permission. `name` is required. Returns any readable order,
including draft/cancelled orders; check `docstatus` and `status` before processing.

The `message` contains name, company, supplier, supplier_name, transaction_date,
schedule_date, docstatus, status, currency, net_total, total_taxes_and_charges,
grand_total, per_received, per_billed, modified, and items.

Each item contains po_detail (actual Purchase Order Item row ID), idx, item_code,
item_name, barcode, warehouse, schedule_date, uom, stock_uom, conversion_factor,
rate, amount, ordered_qty, received_qty, remaining_to_receive_qty, billed_amount,
remaining_to_bill_amount, has_batch_no, and has_serial_no.
Quantities use the order row UOM; amounts use the order currency. Remaining values
are native ordered minus received quantity and amount minus billed_amt, floored at
zero. They are informational balances, not permission to process a closed order.
Barcode prefers the saved row barcode, then an Item Barcode matching the row UOM;
stock-UOM rows can fall back to the Item main barcode or an unqualified barcode.
Missing barcodes return an empty string. This download changes no documents and
does not implement Purchase Invoice upload/linking or reserve remaining quantities.
