from __future__ import annotations

from collections import defaultdict

import frappe
from frappe import _
from frappe.utils import cint, flt, getdate


POS_REPORTS = (
	"POS Sales Summary",
	"POS Transaction Log",
	"POS Item-wise Sales",
	"POS Category Item Group Sales",
	"Item Group Sales Analysis",
	"POS Hourly Sales",
	"POS Return Report",
	"Cashier Wise Sales",
	"Counter Wise Sales",
	"Shift Closing Variance",
	"POS Payment Mode Summary",
	"POS Discount Report",
	"POS Price Override Report",
	"External POS Rate Audit",
	"POS Daily Closing Summary",
	"POS Cash Movement Report",
)

REPORT_ROLES = (
	{"role": "Sales User"},
	{"role": "Sales Manager"},
	{"role": "Accounts User"},
	{"role": "Accounts Manager"},
	{"role": "System Manager"},
)


def execute_report(report_name, filters=None):
	from retail.module_access import require
	require("POS")
	filters = get_filters(filters)
	return REPORT_EXECUTORS[report_name](filters)


def get_filters(filters=None):
	filters = frappe._dict(filters or {})
	filters.setdefault("from_date", getdate())
	filters.setdefault("to_date", getdate())
	return filters


def ensure_pos_reports():
	if not frappe.db.table_exists("Report"):
		return

	ensure_pos_dashboard_charts()

	for report_name in POS_REPORTS:
		if frappe.db.exists("Report", report_name):
			continue

		doc = frappe.new_doc("Report")
		doc.update(
			{
				"report_name": report_name,
				"module": "Retail-app",
				"ref_doctype": get_ref_doctype(report_name),
				"report_type": "Script Report",
				"is_standard": "Yes",
				"prepared_report": 0,
				"add_total_row": 1 if report_name not in ("POS Transaction Log", "POS Return Report") else 0,
			}
		)
		doc.roles = []
		for role in REPORT_ROLES:
			doc.append("roles", role)
		doc.flags.ignore_validate = True
		doc.save(ignore_permissions=True)

	from retail.patches.v1_2.setup_pos_workspace import execute as setup_pos_workspace

	setup_pos_workspace()


def ensure_pos_dashboard_charts():
	if not frappe.db.table_exists("Dashboard Chart Source") or not frappe.db.table_exists("Dashboard Chart"):
		return

	sources = {
		"POS Sales Trend 7 Days": "retail.retail_app.retail_dashboard.get_pos_sales_trend_7_days",
		"POS Sales by Counter": "retail.retail_app.retail_dashboard.get_pos_sales_by_counter",
		"POS Top Selling Products": "retail.retail_app.retail_dashboard.get_pos_top_selling_products",
	}
	chart_types = {
		"POS Sales Trend 7 Days": "Line",
		"POS Sales by Counter": "Bar",
		"POS Top Selling Products": "Bar",
	}

	for source_name in sources:
		if not frappe.db.exists("Dashboard Chart Source", source_name):
			source = frappe.new_doc("Dashboard Chart Source")
			source.update(
				{
					"source_name": source_name,
					"module": "Retail-app",
					"timeseries": 0,
				}
			)
			source.save(ignore_permissions=True)

		if frappe.db.exists("Dashboard Chart", source_name):
			continue

		chart = frappe.new_doc("Dashboard Chart")
		chart.update(
			{
				"chart_name": source_name,
				"module": "Retail-app",
				"chart_type": "Custom",
				"document_type": "POS Invoice",
				"source": source_name,
				"type": chart_types[source_name],
				"is_public": 1,
				"is_standard": 1,
				"filters_json": "[]",
				"dynamic_filters_json": "[]",
				"timeseries": 0,
				"number_of_groups": 0,
			}
		)
		chart.flags.ignore_validate = True
		chart.save(ignore_permissions=True)


def get_ref_doctype(report_name):
	if report_name in ("Shift Closing Variance",):
		return "POS Cashier Shift"
	if report_name == "POS Cash Movement Report":
		return "POS Cash Movement"
	if report_name == "External POS Rate Audit":
		return "External POS Rate Audit"
	if report_name == "POS Transaction Log":
		return "POS Invoice"
	return "POS Invoice"


def pos_invoice_conditions(filters, alias="pi", include_cancelled=False):
	conditions = [f"{alias}.docstatus in (1, 2)" if include_cancelled else f"{alias}.docstatus = 1"]
	values = {"from_date": filters.from_date, "to_date": filters.to_date}

	if filters.get("from_date"):
		conditions.append(f"{alias}.posting_date >= %(from_date)s")
	if filters.get("to_date"):
		conditions.append(f"{alias}.posting_date <= %(to_date)s")
	if filters.get("company"):
		conditions.append(f"{alias}.company = %(company)s")
		values["company"] = filters.company
	if filters.get("branch"):
		conditions.append(f"{alias}.pos_branch = %(branch)s")
		values["branch"] = filters.branch
	if filters.get("counter"):
		conditions.append(f"{alias}.pos_counter = %(counter)s")
		values["counter"] = filters.counter
	if filters.get("cashier_employee"):
		conditions.append(f"{alias}.pos_cashier_employee = %(cashier_employee)s")
		values["cashier_employee"] = filters.cashier_employee
	if filters.get("cashier"):
		conditions.append(f"{alias}.pos_cashier = %(cashier)s")
		values["cashier"] = filters.cashier
	if filters.get("customer"):
		conditions.append(f"{alias}.customer = %(customer)s")
		values["customer"] = filters.customer
	if filters.get("pos_profile"):
		conditions.append(f"{alias}.pos_profile = %(pos_profile)s")
		values["pos_profile"] = filters.pos_profile
	if filters.get("shift"):
		conditions.append(f"{alias}.pos_cashier_shift = %(shift)s")
		values["shift"] = filters.shift
	if filters.get("status"):
		if filters.status == "Cancelled":
			conditions.append(f"{alias}.docstatus = 2")
		elif filters.status == "Return":
			conditions.append(f"{alias}.docstatus = 1 and {alias}.is_return = 1")
		else:
			conditions.append(f"{alias}.docstatus = 1 and {alias}.status = %(status)s")
			values["status"] = filters.status

	return " and ".join(conditions), values


def item_conditions(filters, invoice_alias="pi", item_alias="pii"):
	conditions, values = pos_invoice_conditions(filters, invoice_alias)
	if filters.get("item_code"):
		conditions += f" and {item_alias}.item_code = %(item_code)s"
		values["item_code"] = filters.item_code
	if filters.get("item_group"):
		conditions += f" and {item_alias}.item_group = %(item_group)s"
		values["item_group"] = filters.item_group
	if filters.get("warehouse"):
		conditions += f" and {item_alias}.warehouse = %(warehouse)s"
		values["warehouse"] = filters.warehouse
	return conditions, values


def signed_amount_expr(field, alias="pi"):
	return f"case when {alias}.is_return = 1 then -abs(coalesce({alias}.{field}, 0)) else abs(coalesce({alias}.{field}, 0)) end"


def signed_item_amount_expr(field="base_net_amount", invoice_alias="pi", item_alias="pii"):
	return (
		f"case when {invoice_alias}.is_return = 1 then -abs(coalesce({item_alias}.{field}, 0)) "
		f"else abs(coalesce({item_alias}.{field}, 0)) end"
	)


def signed_qty_expr(invoice_alias="pi", item_alias="pii"):
	return (
		f"case when {invoice_alias}.is_return = 1 then -abs(coalesce({item_alias}.stock_qty, {item_alias}.qty, 0)) "
		f"else abs(coalesce({item_alias}.stock_qty, {item_alias}.qty, 0)) end"
	)


def get_payment_modes(invoice_names):
	if not invoice_names:
		return {}
	rows = frappe.db.sql(
		"""
		select parent, mode_of_payment
		from `tabSales Invoice Payment`
		where parent in %(invoice_names)s
			and ifnull(mode_of_payment, '') != ''
			and ifnull(amount, 0) != 0
		order by parent, idx
		""",
		{"invoice_names": tuple(invoice_names)},
		as_dict=True,
	)
	modes = defaultdict(list)
	for row in rows:
		if row.mode_of_payment not in modes[row.parent]:
			modes[row.parent].append(row.mode_of_payment)
	return {invoice: ", ".join(values) for invoice, values in modes.items()}


def pos_sales_summary(filters):
    from retail.retail_app.report.profitability import profitability_rows, report_result
    rows = profitability_rows(filters, "POS Invoice")
    from retail.pos_settlements import add_report_summaries, report_columns
    add_report_summaries(rows)
    return report_result(rows, pos_sales_summary_columns() + report_columns(), ['posting_date', 'branch', 'counter'])

def pos_transaction_log(filters):
	conditions, values = pos_invoice_conditions(filters, include_cancelled=True)
	rows = frappe.db.sql(
		f"""
		select
			pi.name as invoice_no,
			pi.posting_date,
			pi.posting_time,
			pi.pos_branch as branch,
			pi.pos_counter as counter,
			pi.pos_terminal_id as terminal_id,
			pi.pos_cashier_employee as cashier_employee,
			pi.pos_cashier as cashier,
			pi.customer,
			pi.customer_name,
			pi.docstatus,
			pi.status,
			pi.is_return,
			{signed_amount_expr("base_grand_total")} as grand_total,
			{signed_amount_expr("base_paid_amount")} as paid_amount,
			{signed_amount_expr("outstanding_amount")} as outstanding_amount,
			pi.external_pos_reference,
			pi.pos_bill_no,
			pi.remarks
		from `tabPOS Invoice` pi
		where {conditions}
		order by pi.posting_date desc, pi.posting_time desc, pi.creation desc
		""",
		values,
		as_dict=True,
	)
	payment_modes = get_payment_modes([row.invoice_no for row in rows])
	for row in rows:
		row.transaction_type = _("Return") if row.is_return else _("Sale")
		row.display_status = _("Cancelled") if row.docstatus == 2 else (_("Return") if row.is_return else row.status)
		row.payment_mode = payment_modes.get(row.invoice_no, "")
	allocations = invoice_settlement_rows([row.invoice_no for row in rows])
	for row in rows:
		modes = [row.payment_mode] if row.payment_mode else []
		for allocation in allocations.get(row.invoice_no, []):
			modes.append(allocation.settlement_type)
			field = SETTLEMENT_REPORT_FIELDS[allocation.settlement_type]
			row[field] = flt(row.get(field)) + flt(allocation.requested_amount)
			if allocation.settlement_type == "Credit Note Redeemed":
				row.credit_notes_applied = flt(row.get("credit_notes_applied")) + flt(allocation.applied_amount)
				row.credit_notes_unresolved = flt(row.get("credit_notes_unresolved")) + flt(allocation.unresolved_amount)
		row.payment_mode = ", ".join(dict.fromkeys(modes))
		bill_allocations = allocations.get(row.invoice_no, [])
		row.settlement_status = ", ".join(dict.fromkeys(a.status for a in bill_allocations))
	return pos_transaction_columns() + settlement_report_columns(), rows


def pos_cost_joins(*, scoped=False, batch=False):
	"""Prefer posted consolidated costs, retaining legacy direct POS stock entries.

	Aggregate before joining so split ledger entries cannot multiply sales values.
	A missing cost stays NULL; an actual zero-cost ledger entry stays zero.
	"""
	consolidated_scope = "and sii.parent = %(consolidated_invoice)s" if scoped else ""
	direct_scope = "and voucher_no = %(pos_invoice)s" if scoped else ""
	if batch:
		consolidated_scope = "and sii.parent in %(consolidated_invoices)s"
		direct_scope = "and voucher_no in %(pos_invoices)s"
	return """
		left join (
			select sii.pos_invoice_item, sii.parent,
				sum(-sle.stock_value_difference) as cost_amount
			from `tabSales Invoice Item` sii
			inner join `tabSales Invoice` si on si.name = sii.parent and si.docstatus = 1
			inner join `tabStock Ledger Entry` sle
				on sle.voucher_detail_no = sii.name and sle.voucher_no = sii.parent
				and sle.voucher_type = 'Sales Invoice' and sle.is_cancelled = 0
			where coalesce(sii.pos_invoice_item, '') != '' {consolidated_scope}
			group by sii.pos_invoice_item, sii.parent
		) consolidated_cost on consolidated_cost.pos_invoice_item = pii.name
			and consolidated_cost.parent = pi.consolidated_invoice
		left join (
			select voucher_detail_no, voucher_no, sum(-stock_value_difference) as cost_amount
			from `tabStock Ledger Entry`
			where voucher_type = 'POS Invoice' and is_cancelled = 0 {direct_scope}
			group by voucher_detail_no, voucher_no
		) direct_cost on direct_cost.voucher_detail_no = pii.name
			and direct_cost.voucher_no = pi.name
	""".format(consolidated_scope=consolidated_scope, direct_scope=direct_scope)


def pos_item_wise_sales(filters):
    from retail.retail_app.report.profitability import profitability_rows, report_result
    rows = profitability_rows(filters, "POS Invoice")
    enrich_pos_item_identity(rows)
    for field in ("serial_no", "batch_no", "serial_and_batch_bundle"):
        value = str(filters.get(field) or "").strip().lower()
        if value:
            rows[:] = [row for row in rows if value in str(row.get(field) or "").lower()]
    result = report_result(rows, item_sales_columns(), ['item_code', 'item_name', 'item_group', 'brand', 'warehouse',
                                                      'barcode', 'serial_no', 'batch_no', 'serial_and_batch_bundle'])
    columns = result[0]
    discount_index = next(i for i, column in enumerate(columns) if column['fieldname'] == 'discount')
    columns.insert(discount_index + 1, {
        'label': _('Promotion Discount'), 'fieldname': 'promotion_discount_amounts',
        'fieldtype': 'Currency', 'width': 160,
    })
    columns.insert(discount_index + 2, {
        'label': _('Total Discount'), 'fieldname': 'total_discount',
        'fieldtype': 'Currency', 'width': 160,
    })
    # Sum saved promotion amounts for this report's display only.
    # Leave revenue and profit unchanged.
    promotion_discount_total = 0
    for row in result[1]:
        if not row.get('is_total_row'):
            promotion_discount = sum(flt(value) for value in
                str(row.get('promotion_discount_amounts') or '').split(','))
            promotion_discount_total += promotion_discount
            row.promotion_discount_amounts = promotion_discount
            row.total_discount = (None if row.get('discount') is None
                else flt(row.discount) + promotion_discount)
    for row in result[1]:
        if row.get('is_total_row'):
            row.promotion_discount_amounts = promotion_discount_total
            members = [member for member in result[1] if not member.get('is_total_row')]
            row.total_discount = (None if any(member.total_discount is None for member in members)
                else sum(member.total_discount for member in members))
    return result


def enrich_pos_item_identity(rows):
	"""Keep POS-recorded identity and fill missing values from ERP stock data."""
	if not rows:
		return
	from collections import defaultdict
	refs = {(r.get("voucher_no"), r.get("invoice_item")) for r in rows
			if r.get("voucher_no") and r.get("invoice_item")}
	ledger = frappe.get_all("Stock Ledger Entry", filters={
		"voucher_type": "POS Invoice", "voucher_no": ["in", sorted({v for v, _ in refs})],
		"voucher_detail_no": ["in", sorted({d for _, d in refs})], "is_cancelled": 0},
		fields=["voucher_no", "voucher_detail_no", "serial_no", "batch_no", "serial_and_batch_bundle"])
	by_ref = defaultdict(list)
	for entry in ledger:
		by_ref[(entry.voucher_no, entry.voucher_detail_no)].append(entry)
	bundles = {e.serial_and_batch_bundle for e in ledger if e.serial_and_batch_bundle}
	entries = frappe.get_all("Serial and Batch Entry", filters={"parent": ["in", sorted(bundles)]},
		fields=["parent", "serial_no", "batch_no"], order_by="parent, idx") if bundles else []
	by_bundle = defaultdict(lambda: {"serial_no": [], "batch_no": []})
	for entry in entries:
		for field in ("serial_no", "batch_no"):
			if entry.get(field) and entry.get(field) not in by_bundle[entry.parent][field]:
				by_bundle[entry.parent][field].append(entry.get(field))
	for row in rows:
		for entry in by_ref.get((row.get("voucher_no"), row.get("invoice_item")), []):
			for field in ("serial_no", "batch_no", "serial_and_batch_bundle"):
				if not row.get(field) and entry.get(field):
					row[field] = entry.get(field)
		identity = by_bundle.get(row.get("serial_and_batch_bundle"), {})
		for field in ("serial_no", "batch_no"):
			if not row.get(field) and identity.get(field):
				row[field] = "\n".join(identity[field])
		if not row.get("barcode") and row.get("item_code"):
			row.barcode = (frappe.db.get_value("Item", row.item_code, "custom_barcode") or
				frappe.db.get_value("Item Barcode", {"parent": row.item_code}, "barcode") or "")

def pos_category_sales(filters):
    from retail.retail_app.report.profitability import profitability_rows, report_result
    rows = profitability_rows(filters, "POS Invoice")
    return report_result(rows, category_sales_columns(), ['item_group'])

def pos_hourly_sales(filters):
    from retail.retail_app.report.profitability import profitability_rows, report_result
    rows = profitability_rows(filters, "POS Invoice")
    for row in rows:
        hour = str(row.posting_time).split(":")[0].zfill(2)
        row.hour_label = f"{hour}:00 - {hour}:59"
    return report_result(rows, hourly_sales_columns(), ['posting_date', 'hour_label', 'branch', 'counter'])

def pos_return_report(filters):
	conditions, values = pos_invoice_conditions(filters)
	conditions += " and pi.is_return = 1"
	rows = frappe.db.sql(
		f"""
		select
			pi.name as return_invoice,
			pi.return_against,
			pi.posting_date,
			pi.posting_time,
			pi.pos_branch as branch,
			pi.pos_counter as counter,
			pi.pos_cashier_employee as cashier_employee,
			pi.pos_cashier as cashier,
			pi.customer,
			pi.customer_name,
			abs(coalesce(pi.base_grand_total, pi.grand_total, 0)) as return_amount,
			pi.external_pos_reference,
			pi.pos_original_reference,
			pi.remarks
		from `tabPOS Invoice` pi
		where {conditions}
		order by pi.posting_date desc, pi.posting_time desc, pi.creation desc
		""",
		values,
		as_dict=True,
	)
	return return_report_columns(), rows


def cashier_wise_sales(filters):
	from retail.retail_app.report.profitability import profitability_rows, report_result

	rows = profitability_rows(filters, "POS Invoice")
	payment_totals = get_cashier_payment_totals({row.invoice_no for row in rows})
	attached_invoices = set()
	for row in rows:
		if row.invoice_no in attached_invoices:
			continue
		row.update(payment_totals.get(row.invoice_no, {}))
		attached_invoices.add(row.invoice_no)
	from retail.pos_settlements import add_report_summaries, report_columns
	add_report_summaries(rows)
	return report_result(rows, cashier_sales_columns() + report_columns(), ['cashier_employee', 'cashier', 'branch'])


def get_cashier_payment_totals(invoice_names):
	if not invoice_names:
		return {}

	rows = frappe.db.sql(
		"""
		select
			pay.parent as invoice_no,
			sum(case when lower(coalesce(mop.type, '')) = 'cash'
				then case when pi.is_return = 1 then -abs(coalesce(pay.base_amount, 0))
					else abs(coalesce(pay.base_amount, 0)) end else 0 end) as cash_amount,
			sum(case when lower(coalesce(pay.mode_of_payment, '')) like '%%card%%'
				then case when pi.is_return = 1 then -abs(coalesce(pay.base_amount, 0))
					else abs(coalesce(pay.base_amount, 0)) end else 0 end) as card_amount,
			sum(case when lower(coalesce(mop.type, '')) != 'cash'
					and lower(coalesce(pay.mode_of_payment, '')) not like '%%card%%'
				then case when pi.is_return = 1 then -abs(coalesce(pay.base_amount, 0))
					else abs(coalesce(pay.base_amount, 0)) end else 0 end) as other_payment_amount
		from `tabSales Invoice Payment` pay
		inner join `tabPOS Invoice` pi on pi.name = pay.parent
		left join `tabMode of Payment` mop on mop.name = pay.mode_of_payment
		where pay.parent in %(invoice_names)s
		group by pay.parent
		""",
		{"invoice_names": tuple(invoice_names)},
		as_dict=True,
	)
	return {row.invoice_no: row for row in rows}

def counter_wise_sales(filters):
    from retail.retail_app.report.profitability import profitability_rows, report_result
    rows = profitability_rows(filters, "POS Invoice")
    return report_result(rows, counter_sales_columns(), ['branch', 'counter', 'terminal_id'])

def shift_closing_variance(filters):
	conditions = ["shift.opening_time >= %(from_date)s", "shift.opening_time <= date_add(%(to_date)s, interval 1 day)"]
	values = {"from_date": filters.from_date, "to_date": filters.to_date}
	if filters.get("branch"):
		conditions.append("shift.branch = %(branch)s")
		values["branch"] = filters.branch
	if filters.get("counter"):
		conditions.append("shift.current_counter = %(counter)s")
		values["counter"] = filters.counter
	if filters.get("cashier_employee"):
		conditions.append("shift.cashier_employee = %(cashier_employee)s")
		values["cashier_employee"] = filters.cashier_employee
	rows = frappe.db.sql(
		f"""
		select
			shift.name as cashier_shift,
			shift.branch,
			shift.current_counter as counter,
			shift.cashier_employee,
			shift.cashier_name,
			shift.status,
			shift.opening_time,
			shift.closing_time,
			shift.opening_amount,
			shift.cash_in_amount,
			shift.cash_out_amount,
			shift.expected_cash,
			shift.closing_amount,
			shift.variance,
			count(pi.name) as invoice_count,
			sum({signed_amount_expr("base_net_total")}) as net_sales
		from `tabPOS Cashier Shift` shift
		left join `tabPOS Invoice` pi on pi.pos_cashier_shift = shift.name and pi.docstatus = 1
		where {" and ".join(conditions)}
		group by shift.name
		order by shift.opening_time desc
		""",
		values,
		as_dict=True,
	)
	return shift_variance_columns(), rows


SETTLEMENT_REPORT_FIELDS = {
	"Credit Sale": "credit_sales",
	"Credit Note Issued": "credit_notes_issued",
	"Credit Note Redeemed": "credit_notes_redeemed",
	"Original Debt Reduction": "original_debt_reduction",
}


def settlement_report_columns():
	from retail.pos_settlements import report_columns
	columns = [c for c in report_columns() if c["fieldname"] != "current_customer_outstanding"]
	for column in columns:
		if column["fieldname"] == "credit_notes_redeemed":
			column["label"] = _("Credit Note Redemption Requested")
	return columns + [
		{"label": _("Original Debt Reduction"), "fieldname": "original_debt_reduction", "fieldtype": "Currency", "width": 160}]


def invoice_settlement_rows(invoice_names):
	result = defaultdict(list)
	if not invoice_names:
		return result
	for row in frappe.db.sql("""
		select t.pos_invoice, a.settlement_type, a.requested_amount, a.status,
			a.applied_amount, a.unresolved_amount
		from `tabPOS Accepted Transaction` t
		join `tabPOS Settlement Allocation` a on a.transaction = t.name
		where t.pos_invoice in %(names)s and a.settlement_type in %(types)s
			and a.requested_amount != 0
		order by a.creation
	""", {"names": tuple(invoice_names), "types": tuple(SETTLEMENT_REPORT_FIELDS)}, as_dict=True):
		result[row.pos_invoice].append(row)
	return result


def payment_mode_summary(filters):
	conditions, values = pos_invoice_conditions(filters)
	if filters.get("payment_mode"):
		conditions += " and pay.mode_of_payment = %(payment_mode)s"
		values["payment_mode"] = filters.payment_mode
	# Credit measures are separate from cash/card paid amounts. Pending requests
	# remain visible without being presented as successful accounting allocations.
	rows = frappe.db.sql(
		f"""
		select pi.posting_date, pi.pos_branch as branch, pi.pos_counter as counter,
			pi.pos_cashier_employee as cashier_employee, pi.pos_cashier as cashier,
			pay.mode_of_payment, pay.payment_type,
			count(distinct pi.name) as invoice_count,
			sum(case when pi.is_return = 1 then -abs(pay.amount) else abs(pay.amount) end) as paid_amount,
			sum(pay.credit_sales) as credit_sales,
			sum(pay.credit_notes_issued) as credit_notes_issued,
			sum(pay.credit_notes_redeemed) as credit_notes_redeemed,
			sum(pay.credit_notes_applied) as credit_notes_applied,
			sum(pay.credit_notes_unresolved) as credit_notes_unresolved,
			sum(pay.original_debt_reduction) as original_debt_reduction
		from (
			select p.parent, p.mode_of_payment, mop.type as payment_type,
				p.amount, 0 as credit_sales, 0 as credit_notes_issued,
				0 as credit_notes_redeemed, 0 as credit_notes_applied,
				0 as credit_notes_unresolved, 0 as original_debt_reduction
			from `tabSales Invoice Payment` p
			left join `tabMode of Payment` mop on mop.name = p.mode_of_payment
			where ifnull(p.amount, 0) != 0
			union all
			select t.pos_invoice, a.settlement_type, 'Non-cash Settlement', 0,
				if(a.settlement_type = 'Credit Sale', a.requested_amount, 0),
				if(a.settlement_type = 'Credit Note Issued', a.requested_amount, 0),
				if(a.settlement_type = 'Credit Note Redeemed', a.requested_amount, 0),
				if(a.settlement_type = 'Credit Note Redeemed', a.applied_amount, 0),
				if(a.settlement_type = 'Credit Note Redeemed', a.unresolved_amount, 0),
				if(a.settlement_type = 'Original Debt Reduction', a.requested_amount, 0)
			from `tabPOS Settlement Allocation` a
			join `tabPOS Accepted Transaction` t on t.name = a.transaction
			where a.settlement_type in ('Credit Sale', 'Credit Note Issued', 'Credit Note Redeemed', 'Original Debt Reduction')
				and a.requested_amount != 0
		) pay
		join `tabPOS Invoice` pi on pi.name = pay.parent
		where {conditions}
		group by pi.posting_date, pi.pos_branch, pi.pos_counter, pi.pos_cashier_employee, pi.pos_cashier, pay.mode_of_payment, pay.payment_type
		order by pi.posting_date desc, pi.pos_branch, pi.pos_counter, pay.mode_of_payment
		""", values, as_dict=True,
	)
	columns = payment_summary_columns()
	# Settlement labels are not ERP Mode of Payment documents.
	for column in columns:
		if column["fieldname"] == "mode_of_payment":
			column.update(fieldtype="Data")
			column.pop("options", None)
	columns += settlement_report_columns()
	# Populate each mode only on its own rows so the report's total row does
	# not count the same payment more than once. Keep settlement rows separate.
	payment_modes = sorted({
		row.mode_of_payment for row in rows
		if row.mode_of_payment and row.payment_type != "Non-cash Settlement"
	})
	for index, mode in enumerate(payment_modes):
		fieldname = f"payment_mode_total_{index}"
		columns.append({
			"label": _("Total {0} Sales").format(mode),
			"fieldname": fieldname,
			"fieldtype": "Currency",
			"width": 160,
		})
		for row in rows:
			row[fieldname] = (
				row.paid_amount
				if row.mode_of_payment == mode and row.payment_type != "Non-cash Settlement"
				else 0
			)
	return columns, rows


def completed_discount_rows(rows):
	"""Use immutable POS discounts, including receipts saved by older mappers."""
	from retail.pos_completed_sale import exclusive_line_amount
	from retail.promotions.history import discounts_by_item_row
	result = []
	seen = set()
	for row in rows:
		payload = frappe.parse_json(row.pop("completed_payload", None) or "{}")
		index = cint(row.pop("item_index", 0)) - 1
		if payload and 0 <= index < len(payload.get("items") or []):
			item = payload["items"][index]
			row.promotion_discount_amount = ", ".join(str(a["promotion_discount_amount"]) for a in item.get("applied_promotions", []) if isinstance(a, dict) and a.get("promotion_discount_amount") is not None)
			row.discount_amount = flt(item.get("discount_amount"))
			row.discount_percentage = flt(item.get("discount_percentage"))
			row.distributed_discount_amount = 0
			# One invoice summary per bill, never one copy per item.
			row.invoice_discount_amount = 0 if row.invoice_no in seen else flt(payload.get("discount_amount"))
			seen.add(row.invoice_no)
			factor = 1 + flt(item.get("vat_rate")) / 100 if cint(item.get("rate_includes_vat")) else 1
			row.price_list_rate = flt(item.get("rate")) / factor if factor > 0 else 0
			if item.get("amount") is not None:
				row.rate = exclusive_line_amount(item, factor) / flt(item.get("qty")) if factor > 0 and flt(item.get("qty")) else 0
			if not any(flt(row.get(key)) for key in ("discount_amount", "discount_percentage", "invoice_discount_amount")) and not row.promotion_discount_amount:
				continue
		if payload and 0 <= index < len(payload.get("items") or []):
			# Terminal cashier discount is a line total, not a unit amount.
			row.line_discount_amount = flt(row.discount_amount)
			# Keep the payload value in both compatibility fields; never divide by quantity.
		else:
			row.line_discount_amount = flt(row.get("discount_amount")) * flt(row.get("qty"))
		result.append(row)
	return result


def pos_discount_report(filters):
	conditions, values = item_conditions(filters)
	rows = frappe.db.sql(
		f"""
		select
			pi.name as invoice_no,
			pi.custom_pos_completed_payload as completed_payload,
			pii.idx as item_index,
			pi.posting_date,
			pi.pos_branch as branch,
			pi.pos_counter as counter,
			pi.pos_cashier_employee as cashier_employee,
			pi.pos_cashier as cashier,
			pii.name as retail_source_detail,
			pii.item_code,
			pii.item_name,
			pii.qty,
			pii.price_list_rate,
			pii.rate,
			pii.discount_percentage,
			pii.discount_amount,
			pii.distributed_discount_amount,
			pi.discount_amount as invoice_discount_amount,
			pi.additional_discount_percentage,
			coalesce(pii.base_net_amount, pii.net_amount, 0) as net_amount
		from `tabPOS Invoice Item` pii
		inner join `tabPOS Invoice` pi on pi.name = pii.parent
		where {conditions}
			and (
				coalesce(pi.custom_pos_completed_payload, '') != ''
				or abs(coalesce(pii.discount_amount, 0)) > 0
				or abs(coalesce(pii.discount_percentage, 0)) > 0
				or abs(coalesce(pii.distributed_discount_amount, 0)) > 0
				or abs(coalesce(pi.discount_amount, 0)) > 0
			)
		order by pi.posting_date desc, pi.posting_time desc, pi.creation desc, pii.idx
		""",
		values,
		as_dict=True,
	)
	return discount_columns(), completed_discount_rows(rows)


def pos_price_override_report(filters):
	conditions, values = item_conditions(filters)
	rows = frappe.db.sql(
		f"""
		select
			pi.name as invoice_no,
			pi.posting_date,
			pi.pos_branch as branch,
			pi.pos_counter as counter,
			pi.pos_cashier_employee as cashier_employee,
			pi.pos_cashier as cashier,
			pii.name as retail_source_detail,
			pii.item_code,
			pii.item_name,
			pii.qty,
			pii.price_list_rate,
			pii.rate,
			pii.base_price_list_rate,
			pii.base_rate,
			(coalesce(pii.base_rate, 0) - coalesce(pii.base_price_list_rate, 0)) as rate_difference,
			((coalesce(pii.base_rate, 0) - coalesce(pii.base_price_list_rate, 0)) * abs(coalesce(pii.qty, 0))) as amount_difference,
			pii.discount_percentage,
			pii.discount_amount
		from `tabPOS Invoice Item` pii
		inner join `tabPOS Invoice` pi on pi.name = pii.parent
		where {conditions}
			and coalesce(pii.base_price_list_rate, 0) > 0
			and abs(coalesce(pii.base_rate, 0) - coalesce(pii.base_price_list_rate, 0)) > 0.0001
		order by pi.posting_date desc, pi.posting_time desc, pi.creation desc
		""",
		values,
		as_dict=True,
	)
	return price_override_columns(), rows


def external_pos_rate_audit(filters):
	conditions = ["audit.posting_date between %(from_date)s and %(to_date)s"]
	values = {"from_date": filters.from_date, "to_date": filters.to_date}
	for field in ("company", "branch", "counter", "cashier", "cashier_employee", "item_code", "status"):
		if filters.get(field):
			conditions.append(f"audit.{field} = %({field})s")
			values[field] = filters[field]
	if filters.get("warehouse"):
		conditions.append("1 = 1")
	if filters.get("item_group"):
		conditions.append("item.item_group = %(item_group)s")
		values["item_group"] = filters.item_group

	rows = frappe.db.sql(
		f"""
		select
			audit.name,
			audit.status,
			audit.pos_invoice,
			audit.external_pos_reference,
			audit.posting_date,
			audit.posting_time,
			audit.company,
			audit.branch,
			audit.counter,
			audit.counter_code,
			audit.cashier,
			audit.cashier_employee,
			audit.item_code,
			audit.item_name,
			audit.uom,
			audit.qty,
			audit.pos_gross_rate,
			audit.erp_expected_gross_rate,
			audit.rate_difference,
			audit.pos_gross_amount,
			audit.erp_expected_gross_amount,
			audit.amount_difference,
			audit.difference_percent,
			audit.vat_rate,
			audit.pos_vat_amount,
			audit.erp_expected_vat_amount,
			audit.vat_difference,
			audit.promo_reference,
			audit.reason,
			audit.reviewed_by,
			audit.reviewed_on
		from `tabExternal POS Rate Audit` audit
		left join `tabItem` item on item.name = audit.item_code
		where {" and ".join(conditions)}
		order by audit.posting_date desc, audit.posting_time desc, audit.creation desc
		""",
		values,
		as_dict=True,
	)
	return external_pos_rate_audit_columns(), rows


def pos_daily_closing_summary(filters):
	columns, rows = pos_sales_summary(filters)[:2]
	rows = [r for r in rows if not r.get("is_total_row")]
	payments = get_daily_payment_totals(filters)
	variances = get_daily_shift_variances(filters)
	for row in rows:
		key = (row.posting_date, row.branch, row.counter)
		payment = payments.get(key, frappe._dict())
		variance = variances.get(key, frappe._dict())
		row.cash_amount = flt(payment.get("cash_amount"))
		row.non_cash_amount = flt(payment.get("non_cash_amount"))
		row.expected_cash = flt(variance.get("expected_cash"))
		row.closing_amount = flt(variance.get("closing_amount"))
		row.variance = flt(variance.get("variance"))
	from retail.retail_app.report.profitability import report_result
	from retail.pos_settlements import report_columns
	return report_result(rows, daily_closing_columns() + report_columns())


def get_daily_payment_totals(filters):
	conditions, values = pos_invoice_conditions(filters)
	rows = frappe.db.sql(
		f"""
		select
			pi.posting_date,
			pi.pos_branch as branch,
			pi.pos_counter as counter,
			sum(case when mop.type = 'Cash' then case when pi.is_return = 1 then -abs(coalesce(pay.amount, 0)) else abs(coalesce(pay.amount, 0)) end else 0 end) as cash_amount,
			sum(case when lower(coalesce(pay.mode_of_payment, '')) like '%%card%%' then case when pi.is_return = 1 then -abs(coalesce(pay.amount, 0)) else abs(coalesce(pay.amount, 0)) end else 0 end) as non_cash_amount
		from `tabSales Invoice Payment` pay
		inner join `tabPOS Invoice` pi on pi.name = pay.parent
		left join `tabMode of Payment` mop on mop.name = pay.mode_of_payment
		where {conditions}
		group by pi.posting_date, pi.pos_branch, pi.pos_counter
		""",
		values,
		as_dict=True,
	)
	return {(row.posting_date, row.branch, row.counter): row for row in rows}


def get_daily_shift_variances(filters):
	conditions = ["date(shift.opening_time) between %(from_date)s and %(to_date)s"]
	values = {"from_date": filters.from_date, "to_date": filters.to_date}
	if filters.get("branch"):
		conditions.append("shift.branch = %(branch)s")
		values["branch"] = filters.branch
	if filters.get("counter"):
		conditions.append("shift.current_counter = %(counter)s")
		values["counter"] = filters.counter
	rows = frappe.db.sql(
		f"""
		select
			date(shift.opening_time) as posting_date,
			shift.branch,
			shift.current_counter as counter,
			sum(shift.expected_cash) as expected_cash,
			sum(shift.closing_amount) as closing_amount,
			sum(shift.variance) as variance
		from `tabPOS Cashier Shift` shift
		where {" and ".join(conditions)}
		group by date(shift.opening_time), shift.branch, shift.current_counter
		""",
		values,
		as_dict=True,
	)
	return {(row.posting_date, row.branch, row.counter): row for row in rows}


def pos_cash_movement_report(filters):
	conditions = ["date(movement.posting_datetime) between %(from_date)s and %(to_date)s"]
	values = {"from_date": filters.from_date, "to_date": filters.to_date}
	if filters.get("branch"):
		conditions.append("movement.branch = %(branch)s")
		values["branch"] = filters.branch
	if filters.get("counter"):
		conditions.append("movement.counter = %(counter)s")
		values["counter"] = filters.counter
	if filters.get("cashier_employee"):
		conditions.append("movement.cashier_employee = %(cashier_employee)s")
		values["cashier_employee"] = filters.cashier_employee
	if filters.get("movement_type"):
		conditions.append("movement.movement_type = %(movement_type)s")
		values["movement_type"] = filters.movement_type
	rows = frappe.db.sql(
		f"""
		select
			movement.name,
			movement.posting_datetime,
			movement.branch,
			movement.counter,
			movement.counter_code,
			movement.terminal_id,
			movement.cashier_employee,
			movement.cashier_name,
			movement.cashier_shift,
			movement.counter_session,
			movement.movement_type,
			case when movement.movement_type = 'Cash Out' then -abs(movement.amount) else abs(movement.amount) end as signed_amount,
			movement.amount,
			movement.description,
			movement.journal_entry
		from `tabPOS Cash Movement` movement
		where {" and ".join(conditions)}
		order by movement.posting_datetime desc
		""",
		values,
		as_dict=True,
	)
	return cash_movement_columns(), rows


def base_filters():
	return [
		{"label": _("From Date"), "fieldname": "from_date", "fieldtype": "Date", "default": "Today", "reqd": 1},
		{"label": _("To Date"), "fieldname": "to_date", "fieldtype": "Date", "default": "Today", "reqd": 1},
	]


def pos_sales_summary_columns():
	return [
		{"label": _("Date"), "fieldname": "posting_date", "fieldtype": "Date", "width": 100},
		{"label": _("Branch"), "fieldname": "branch", "fieldtype": "Link", "options": "Branch", "width": 140},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 150},
		{"label": _("Invoice Count"), "fieldname": "invoice_count", "fieldtype": "Int", "width": 110},
		{"label": _("Return Count"), "fieldname": "return_count", "fieldtype": "Int", "width": 110},
		{"label": _("Sales Before Returns (excl. VAT, after discounts)"), "fieldname": "gross_sales", "fieldtype": "Currency", "width": 120},
		{"label": _("Return Amount"), "fieldname": "return_amount", "fieldtype": "Currency", "width": 130},
		{"label": _("Net Sales"), "fieldname": "net_sales", "fieldtype": "Currency", "width": 120},
		{"label": _("Paid Amount"), "fieldname": "paid_amount", "fieldtype": "Currency", "width": 120},
		{"label": _("Outstanding"), "fieldname": "outstanding_amount", "fieldtype": "Currency", "width": 120},
	]


def pos_transaction_columns():
	return [
		{"label": _("Invoice"), "fieldname": "invoice_no", "fieldtype": "Link", "options": "POS Invoice", "width": 170},
		{"label": _("Date"), "fieldname": "posting_date", "fieldtype": "Date", "width": 100},
		{"label": _("Time"), "fieldname": "posting_time", "fieldtype": "Time", "width": 90},
		{"label": _("Branch"), "fieldname": "branch", "fieldtype": "Link", "options": "Branch", "width": 130},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 140},
		{"label": _("Cashier Employee"), "fieldname": "cashier_employee", "fieldtype": "Link", "options": "Employee", "width": 150},
		{"label": _("Cashier"), "fieldname": "cashier", "fieldtype": "Data", "width": 140},
		{"label": _("Customer"), "fieldname": "customer_name", "fieldtype": "Data", "width": 160},
		{"label": _("Status"), "fieldname": "display_status", "fieldtype": "Data", "width": 110},
		{"label": _("Type"), "fieldname": "transaction_type", "fieldtype": "Data", "width": 90},
		{"label": _("Grand Total"), "fieldname": "grand_total", "fieldtype": "Currency", "width": 120},
		{"label": _("Paid"), "fieldname": "paid_amount", "fieldtype": "Currency", "width": 110},
		{"label": _("Payment Mode"), "fieldname": "payment_mode", "fieldtype": "Data", "width": 140},
		{"label": _("Settlement Status"), "fieldname": "settlement_status", "fieldtype": "Data", "width": 160},
		{"label": _("POS Bill No"), "fieldname": "pos_bill_no", "fieldtype": "Data", "width": 120},
		{"label": _("External Reference"), "fieldname": "external_pos_reference", "fieldtype": "Data", "width": 170},
	]


def item_sales_columns():
	return [
		{"label": _("Item"), "fieldname": "item_code", "fieldtype": "Link", "options": "Item", "width": 140},
		{"label": _("Item Name"), "fieldname": "item_name", "fieldtype": "Data", "width": 180},
		{"label": _("Barcode"), "fieldname": "barcode", "fieldtype": "Data", "width": 130},
		{"label": _("Serial No"), "fieldname": "serial_no", "fieldtype": "Small Text", "width": 150},
		{"label": _("Batch"), "fieldname": "batch_no", "fieldtype": "Small Text", "width": 130},
		{"label": _("Serial and Batch Bundle"), "fieldname": "serial_and_batch_bundle", "fieldtype": "Link", "options": "Serial and Batch Bundle", "width": 150},
		{"label": _("Item Group"), "fieldname": "item_group", "fieldtype": "Link", "options": "Item Group", "width": 130},
		{"label": _("Brand"), "fieldname": "brand", "fieldtype": "Link", "options": "Brand", "width": 130},
		{"label": _("Warehouse"), "fieldname": "warehouse", "fieldtype": "Link", "options": "Warehouse", "width": 140},
		{"label": _("Sold Qty"), "fieldname": "sold_qty", "fieldtype": "Float", "width": 100},
		{"label": _("Return Qty"), "fieldname": "return_qty", "fieldtype": "Float", "width": 100},
		{"label": _("Net Qty"), "fieldname": "net_qty", "fieldtype": "Float", "width": 90},
		{"label": _("Net Sales"), "fieldname": "net_amount", "fieldtype": "Currency", "width": 120},
		{"label": _("COGS"), "fieldname": "cost_amount", "fieldtype": "Currency", "width": 120},
		{"label": _("Gross Profit"), "fieldname": "gross_profit", "fieldtype": "Currency", "width": 120},
		{"label": _("Gross Profit Margin %"), "fieldname": "margin_percent", "fieldtype": "Percent", "width": 100},
		{"label": _("Cost Status"), "fieldname": "cost_status", "fieldtype": "Data", "width": 140},
		{"label": _("Invoice Count"), "fieldname": "invoice_count", "fieldtype": "Int", "width": 110},
	]


def category_sales_columns():
	return [
		{"label": _("Item Group"), "fieldname": "item_group", "fieldtype": "Link", "options": "Item Group", "width": 170},
		{"label": _("Item Count"), "fieldname": "item_count", "fieldtype": "Int", "width": 100},
		{"label": _("Invoice Count"), "fieldname": "invoice_count", "fieldtype": "Int", "width": 110},
		{"label": _("Sold Qty"), "fieldname": "sold_qty", "fieldtype": "Float", "width": 100},
		{"label": _("Return Qty"), "fieldname": "return_qty", "fieldtype": "Float", "width": 100},
		{"label": _("Net Qty"), "fieldname": "net_qty", "fieldtype": "Float", "width": 90},
		{"label": _("Net Sales"), "fieldname": "net_amount", "fieldtype": "Currency", "width": 120},
		{"label": _("COGS"), "fieldname": "cost_amount", "fieldtype": "Currency", "width": 120},
		{"label": _("Gross Profit"), "fieldname": "gross_profit", "fieldtype": "Currency", "width": 120},
		{"label": _("Gross Profit Margin %"), "fieldname": "margin_percent", "fieldtype": "Percent", "width": 100},
		{"label": _("Cost Status"), "fieldname": "cost_status", "fieldtype": "Data", "width": 140},
	]


def hourly_sales_columns():
	return [
		{"label": _("Date"), "fieldname": "posting_date", "fieldtype": "Date", "width": 100},
		{"label": _("Hour"), "fieldname": "hour_label", "fieldtype": "Data", "width": 120},
		{"label": _("Branch"), "fieldname": "branch", "fieldtype": "Link", "options": "Branch", "width": 130},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 140},
		{"label": _("Invoice Count"), "fieldname": "invoice_count", "fieldtype": "Int", "width": 110},
		{"label": _("Return Count"), "fieldname": "return_count", "fieldtype": "Int", "width": 110},
		{"label": _("Sales Before Returns (excl. VAT, after discounts)"), "fieldname": "gross_sales", "fieldtype": "Currency", "width": 120},
		{"label": _("Return Amount"), "fieldname": "return_amount", "fieldtype": "Currency", "width": 130},
		{"label": _("Net Sales"), "fieldname": "net_sales", "fieldtype": "Currency", "width": 120},
	]


def return_report_columns():
	return [
		{"label": _("Return Invoice"), "fieldname": "return_invoice", "fieldtype": "Link", "options": "POS Invoice", "width": 170},
		{"label": _("Original Invoice"), "fieldname": "return_against", "fieldtype": "Link", "options": "POS Invoice", "width": 170},
		{"label": _("Date"), "fieldname": "posting_date", "fieldtype": "Date", "width": 100},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 140},
		{"label": _("Cashier Employee"), "fieldname": "cashier_employee", "fieldtype": "Link", "options": "Employee", "width": 150},
		{"label": _("Cashier"), "fieldname": "cashier", "fieldtype": "Data", "width": 140},
		{"label": _("Customer"), "fieldname": "customer_name", "fieldtype": "Data", "width": 160},
		{"label": _("Return Amount"), "fieldname": "return_amount", "fieldtype": "Currency", "width": 130},
		{"label": _("Original Reference"), "fieldname": "pos_original_reference", "fieldtype": "Data", "width": 160},
		{"label": _("Remarks / Reason"), "fieldname": "remarks", "fieldtype": "Data", "width": 220},
	]


def cashier_sales_columns():
	return [
		{"label": _("Cashier Employee"), "fieldname": "cashier_employee", "fieldtype": "Link", "options": "Employee", "width": 160},
		{"label": _("Cashier"), "fieldname": "cashier", "fieldtype": "Data", "width": 150},
		{"label": _("Branch"), "fieldname": "branch", "fieldtype": "Link", "options": "Branch", "width": 140},
		{"label": _("Invoice Count"), "fieldname": "invoice_count", "fieldtype": "Int", "width": 110},
		{"label": _("Return Count"), "fieldname": "return_count", "fieldtype": "Int", "width": 110},
		{"label": _("Sales Before Returns (excl. VAT, after discounts)"), "fieldname": "gross_sales", "fieldtype": "Currency", "width": 120},
		{"label": _("Return Amount"), "fieldname": "return_amount", "fieldtype": "Currency", "width": 130},
		{"label": _("Net Sales"), "fieldname": "net_sales", "fieldtype": "Currency", "width": 120},
		{"label": _("Cash"), "fieldname": "cash_amount", "fieldtype": "Currency", "width": 120},
		{"label": _("Card"), "fieldname": "card_amount", "fieldtype": "Currency", "width": 120},
		{"label": _("Other Payments"), "fieldname": "other_payment_amount", "fieldtype": "Currency", "width": 140},
	]


def counter_sales_columns():
	return [
		{"label": _("Branch"), "fieldname": "branch", "fieldtype": "Link", "options": "Branch", "width": 140},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 160},
		{"label": _("Terminal ID"), "fieldname": "terminal_id", "fieldtype": "Data", "width": 120},
		{"label": _("Invoice Count"), "fieldname": "invoice_count", "fieldtype": "Int", "width": 110},
		{"label": _("Return Count"), "fieldname": "return_count", "fieldtype": "Int", "width": 110},
		{"label": _("Sales Before Returns (excl. VAT, after discounts)"), "fieldname": "gross_sales", "fieldtype": "Currency", "width": 120},
		{"label": _("Return Amount"), "fieldname": "return_amount", "fieldtype": "Currency", "width": 130},
		{"label": _("Net Sales"), "fieldname": "net_sales", "fieldtype": "Currency", "width": 120},
	]


def shift_variance_columns():
	return [
		{"label": _("Shift"), "fieldname": "cashier_shift", "fieldtype": "Link", "options": "POS Cashier Shift", "width": 170},
		{"label": _("Branch"), "fieldname": "branch", "fieldtype": "Link", "options": "Branch", "width": 130},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 140},
		{"label": _("Cashier Employee"), "fieldname": "cashier_employee", "fieldtype": "Link", "options": "Employee", "width": 150},
		{"label": _("Cashier Name"), "fieldname": "cashier_name", "fieldtype": "Data", "width": 150},
		{"label": _("Status"), "fieldname": "status", "fieldtype": "Data", "width": 100},
		{"label": _("Opening Time"), "fieldname": "opening_time", "fieldtype": "Datetime", "width": 160},
		{"label": _("Closing Time"), "fieldname": "closing_time", "fieldtype": "Datetime", "width": 160},
		{"label": _("Opening Amount"), "fieldname": "opening_amount", "fieldtype": "Currency", "width": 130},
		{"label": _("Cash In"), "fieldname": "cash_in_amount", "fieldtype": "Currency", "width": 110},
		{"label": _("Cash Out"), "fieldname": "cash_out_amount", "fieldtype": "Currency", "width": 110},
		{"label": _("Expected Cash"), "fieldname": "expected_cash", "fieldtype": "Currency", "width": 130},
		{"label": _("Closing Amount"), "fieldname": "closing_amount", "fieldtype": "Currency", "width": 130},
		{"label": _("Variance"), "fieldname": "variance", "fieldtype": "Currency", "width": 120},
		{"label": _("Invoice Count"), "fieldname": "invoice_count", "fieldtype": "Int", "width": 110},
		{"label": _("Net Sales"), "fieldname": "net_sales", "fieldtype": "Currency", "width": 120},
	]


def payment_summary_columns():
	return [
		{"label": _("Date"), "fieldname": "posting_date", "fieldtype": "Date", "width": 100},
		{"label": _("Branch"), "fieldname": "branch", "fieldtype": "Link", "options": "Branch", "width": 130},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 140},
		{"label": _("Cashier Employee"), "fieldname": "cashier_employee", "fieldtype": "Link", "options": "Employee", "width": 150},
		{"label": _("Cashier"), "fieldname": "cashier", "fieldtype": "Data", "width": 140},
		{"label": _("Mode of Payment"), "fieldname": "mode_of_payment", "fieldtype": "Link", "options": "Mode of Payment", "width": 150},
		{"label": _("Payment Type"), "fieldname": "payment_type", "fieldtype": "Data", "width": 110},
		{"label": _("Invoice Count"), "fieldname": "invoice_count", "fieldtype": "Int", "width": 110},
		{"label": _("Paid Amount"), "fieldname": "paid_amount", "fieldtype": "Currency", "width": 120},
	]


def discount_columns():
	return [
		{"label": _("Invoice"), "fieldname": "invoice_no", "fieldtype": "Link", "options": "POS Invoice", "width": 170},
		{"label": _("Date"), "fieldname": "posting_date", "fieldtype": "Date", "width": 100},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 140},
		{"label": _("Cashier Employee"), "fieldname": "cashier_employee", "fieldtype": "Link", "options": "Employee", "width": 150},
		{"label": _("Item"), "fieldname": "item_code", "fieldtype": "Link", "options": "Item", "width": 140},
		{"label": _("Item Name"), "fieldname": "item_name", "fieldtype": "Data", "width": 170},
		{"label": _("Qty"), "fieldname": "qty", "fieldtype": "Float", "width": 80},
		{"label": _("Price List Rate"), "fieldname": "price_list_rate", "fieldtype": "Currency", "width": 120},
		{"label": _("Rate"), "fieldname": "rate", "fieldtype": "Currency", "width": 100},
		{"label": _("Discount %"), "fieldname": "discount_percentage", "fieldtype": "Percent", "width": 100},
		{"label": _("Cashier Discount"), "fieldname": "discount_amount", "fieldtype": "Currency", "width": 130},
		{"label": _("Line Discount Total"), "fieldname": "line_discount_amount", "fieldtype": "Currency", "width": 140},
		{"label": _("Distributed Discount"), "fieldname": "distributed_discount_amount", "fieldtype": "Currency", "width": 140},
		{"label": _("Reported Bill Discount"), "fieldname": "invoice_discount_amount", "fieldtype": "Currency", "width": 130},
		{"label": _("Promotion Discounts"), "fieldname": "promotion_discount_amount", "fieldtype": "Data", "width": 180},
		{"label": _("Net Sales"), "fieldname": "net_amount", "fieldtype": "Currency", "width": 120},
	]


def price_override_columns():
	return [
		{"label": _("Invoice"), "fieldname": "invoice_no", "fieldtype": "Link", "options": "POS Invoice", "width": 170},
		{"label": _("Date"), "fieldname": "posting_date", "fieldtype": "Date", "width": 100},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 140},
		{"label": _("Cashier Employee"), "fieldname": "cashier_employee", "fieldtype": "Link", "options": "Employee", "width": 150},
		{"label": _("Cashier"), "fieldname": "cashier", "fieldtype": "Data", "width": 140},
		{"label": _("Item"), "fieldname": "item_code", "fieldtype": "Link", "options": "Item", "width": 140},
		{"label": _("Item Name"), "fieldname": "item_name", "fieldtype": "Data", "width": 170},
		{"label": _("Qty"), "fieldname": "qty", "fieldtype": "Float", "width": 80},
		{"label": _("Price List Rate"), "fieldname": "price_list_rate", "fieldtype": "Currency", "width": 120},
		{"label": _("Actual Rate"), "fieldname": "rate", "fieldtype": "Currency", "width": 110},
		{"label": _("Rate Difference"), "fieldname": "rate_difference", "fieldtype": "Currency", "width": 120},
		{"label": _("Amount Difference"), "fieldname": "amount_difference", "fieldtype": "Currency", "width": 140},
		{"label": _("Discount %"), "fieldname": "discount_percentage", "fieldtype": "Percent", "width": 100},
	]


def external_pos_rate_audit_columns():
	return [
		{"label": _("Audit"), "fieldname": "name", "fieldtype": "Link", "options": "External POS Rate Audit", "width": 170},
		{"label": _("Status"), "fieldname": "status", "fieldtype": "Data", "width": 100},
		{"label": _("POS Invoice"), "fieldname": "pos_invoice", "fieldtype": "Link", "options": "POS Invoice", "width": 170},
		{"label": _("External Reference"), "fieldname": "external_pos_reference", "fieldtype": "Data", "width": 180},
		{"label": _("Date"), "fieldname": "posting_date", "fieldtype": "Date", "width": 100},
		{"label": _("Branch"), "fieldname": "branch", "fieldtype": "Link", "options": "Branch", "width": 130},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 140},
		{"label": _("Counter Code"), "fieldname": "counter_code", "fieldtype": "Data", "width": 110},
		{"label": _("Cashier"), "fieldname": "cashier", "fieldtype": "Link", "options": "User", "width": 140},
		{"label": _("Cashier Employee"), "fieldname": "cashier_employee", "fieldtype": "Link", "options": "Employee", "width": 150},
		{"label": _("Item"), "fieldname": "item_code", "fieldtype": "Link", "options": "Item", "width": 140},
		{"label": _("Item Name"), "fieldname": "item_name", "fieldtype": "Data", "width": 170},
		{"label": _("Qty"), "fieldname": "qty", "fieldtype": "Float", "width": 80},
		{"label": _("POS Gross Rate"), "fieldname": "pos_gross_rate", "fieldtype": "Currency", "width": 120},
		{"label": _("ERP Expected Rate"), "fieldname": "erp_expected_gross_rate", "fieldtype": "Currency", "width": 130},
		{"label": _("Rate Difference"), "fieldname": "rate_difference", "fieldtype": "Currency", "width": 120},
		{"label": _("Amount Difference"), "fieldname": "amount_difference", "fieldtype": "Currency", "width": 140},
		{"label": _("Difference %"), "fieldname": "difference_percent", "fieldtype": "Percent", "width": 110},
		{"label": _("POS VAT"), "fieldname": "pos_vat_amount", "fieldtype": "Currency", "width": 110},
		{"label": _("ERP VAT"), "fieldname": "erp_expected_vat_amount", "fieldtype": "Currency", "width": 110},
		{"label": _("VAT Difference"), "fieldname": "vat_difference", "fieldtype": "Currency", "width": 120},
		{"label": _("Promo Reference"), "fieldname": "promo_reference", "fieldtype": "Data", "width": 140},
		{"label": _("Reason"), "fieldname": "reason", "fieldtype": "Data", "width": 260},
	]


def daily_closing_columns():
	columns = pos_sales_summary_columns()
	columns.extend(
		[
			{"label": _("Cash Amount"), "fieldname": "cash_amount", "fieldtype": "Currency", "width": 120},
			{"label": _("Card Amount"), "fieldname": "non_cash_amount", "fieldtype": "Currency", "width": 130},
			{"label": _("Expected Cash"), "fieldname": "expected_cash", "fieldtype": "Currency", "width": 130},
			{"label": _("Closing Amount"), "fieldname": "closing_amount", "fieldtype": "Currency", "width": 130},
			{"label": _("Variance"), "fieldname": "variance", "fieldtype": "Currency", "width": 120},
		]
	)
	return columns


def cash_movement_columns():
	return [
		{"label": _("Movement"), "fieldname": "name", "fieldtype": "Link", "options": "POS Cash Movement", "width": 170},
		{"label": _("Posting Datetime"), "fieldname": "posting_datetime", "fieldtype": "Datetime", "width": 160},
		{"label": _("Branch"), "fieldname": "branch", "fieldtype": "Link", "options": "Branch", "width": 130},
		{"label": _("Counter"), "fieldname": "counter", "fieldtype": "Link", "options": "POS Branch Counter", "width": 140},
		{"label": _("Counter Code"), "fieldname": "counter_code", "fieldtype": "Data", "width": 110},
		{"label": _("Terminal ID"), "fieldname": "terminal_id", "fieldtype": "Data", "width": 120},
		{"label": _("Cashier Employee"), "fieldname": "cashier_employee", "fieldtype": "Link", "options": "Employee", "width": 150},
		{"label": _("Cashier Name"), "fieldname": "cashier_name", "fieldtype": "Data", "width": 150},
		{"label": _("Cashier Shift"), "fieldname": "cashier_shift", "fieldtype": "Link", "options": "POS Cashier Shift", "width": 160},
		{"label": _("Counter Session"), "fieldname": "counter_session", "fieldtype": "Link", "options": "POS Counter Session", "width": 160},
		{"label": _("Movement Type"), "fieldname": "movement_type", "fieldtype": "Data", "width": 120},
		{"label": _("Signed Amount"), "fieldname": "signed_amount", "fieldtype": "Currency", "width": 120},
		{"label": _("Amount"), "fieldname": "amount", "fieldtype": "Currency", "width": 110},
		{"label": _("Description"), "fieldname": "description", "fieldtype": "Data", "width": 220},
		{"label": _("Journal Entry"), "fieldname": "journal_entry", "fieldtype": "Link", "options": "Journal Entry", "width": 160},
	]


REPORT_EXECUTORS = {
	"POS Sales Summary": pos_sales_summary,
	"POS Transaction Log": pos_transaction_log,
	"POS Item-wise Sales": pos_item_wise_sales,
	"POS Category Item Group Sales": pos_category_sales,
	"POS Hourly Sales": pos_hourly_sales,
	"POS Return Report": pos_return_report,
	"Cashier Wise Sales": cashier_wise_sales,
	"Counter Wise Sales": counter_wise_sales,
	"Shift Closing Variance": shift_closing_variance,
	"POS Payment Mode Summary": payment_mode_summary,
	"POS Discount Report": pos_discount_report,
	"POS Price Override Report": pos_price_override_report,
	"External POS Rate Audit": external_pos_rate_audit,
	"POS Daily Closing Summary": pos_daily_closing_summary,
	"POS Cash Movement Report": pos_cash_movement_report,
}
