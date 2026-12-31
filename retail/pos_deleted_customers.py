"""Retain deleted customers for the normal disabled-customer POS sync flow."""

import frappe
from frappe.utils import get_datetime, now_datetime, nowdate

DOCTYPE = "POS Deleted Customer"


def customer_deleted(doc, method=None):
	"""Capture only successful native deletions, within the deletion transaction."""
	_save_snapshot(doc.as_dict(), now_datetime())


def _save_snapshot(snapshot, deleted_on):
	name = snapshot["name"]
	values = {"deleted_on": deleted_on, "snapshot": frappe.as_json(snapshot)}
	if frappe.db.exists(DOCTYPE, name):
		frappe.db.set_value(DOCTYPE, name, values)
	else:
		frappe.get_doc({"doctype": DOCTYPE, "name": name, **values}).insert(ignore_permissions=True)


def backfill():
	"""Import recoverable historical deletions, retaining the latest per ID."""
	for row in frappe.get_all("Deleted Document", filters={"deleted_doctype": "Customer"},
		fields=["deleted_name", "data", "creation"], order_by="creation asc", limit_page_length=0):
		snapshot = frappe.parse_json(row.data)
		if not isinstance(snapshot, dict):
			continue
		snapshot["name"] = row.deleted_name
		existing = frappe.db.get_value(DOCTYPE, row.deleted_name, "deleted_on")
		if not existing or get_datetime(existing) < get_datetime(row.creation):
			_save_snapshot(snapshot, row.creation)


def deleted_master_customers(company=None, modified_filter=None):
	from retail.api.pos_sync import _master_customer_fields

	# The existing API supplies only its modified-after filter. Use deletion
	# time rather than snapshot/document modification time for cursor selection.
	filters = [["deleted_on", operator, value] for field, operator, value in (modified_filter or [])
		if field == "modified"]
	rows = frappe.get_all(DOCTYPE, filters=filters,
		fields=["name", "deleted_on", "snapshot"], limit_page_length=0)
	if not rows:
		return []
	live = set(frappe.get_all("Customer", filters={"name": ["in", [row.name for row in rows]]}, pluck="name"))
	customers = []
	for deleted in rows:
		if deleted.name in live:
			continue
		snapshot = frappe.parse_json(deleted.snapshot)
		customer = frappe._dict({field: snapshot.get(field) for field in _master_customer_fields()})
		customer.update(name=deleted.name, disabled=1, modified=deleted.deleted_on)
		customers.append(customer)
	if company and customers:
		_add_disabled_counter_fields(customers, company)
	return customers


def _add_disabled_counter_fields(customers, company):
	"""Deleted identities cannot carry spendable credit or promotion availability.

	These are cache deactivation values, not accounting-balance adjustments.
	Live (including disabled) customers keep the native enrichment path.
	"""
	from retail.pos_settlements import _summarize_allocations

	currency = frappe.get_cached_value("Company", company, "default_currency")
	ids = sorted({row.custom_sales_person for row in customers if row.custom_sales_person})
	people = {row.name: row for row in frappe.get_all("Sales Person", filters={"name": ["in", ids]},
		fields=["name", "custom_document_code", "sales_person_name", "custom_display_name"],
		limit_page_length=0)} if ids else {}
	for customer in customers:
		person = people.get(customer.custom_sales_person) or frappe._dict()
		customer.update(sales_person_id=person.get("custom_document_code"),
			sales_person_name=person.get("custom_display_name") or person.get("sales_person_name"),
			credit_limit=0, is_credit_customer=0, bypass_credit_limit_check=0,
			unused_credit_note_amount=0, unused_credit_notes=[], credit_note_currency=currency,
			credit_notes_as_of=str(now_datetime()), current_receivable=0, available_credit=0,
			loyalty_program=None, loyalty_program_name=None, loyalty_program_tier=None,
			loyalty_conversion_factor=0, loyalty_balances=[], loyalty_point_entries=[],
			gift_vouchers=[], promotions_as_of=nowdate())
		customer.update(_summarize_allocations([]))
