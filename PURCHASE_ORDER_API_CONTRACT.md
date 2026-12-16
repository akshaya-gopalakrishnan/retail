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
