import frappe
from frappe import _
from frappe.utils import cint

from retail.retail_app.report.slow_moving_items.slow_moving_items import execute as execute_slow_moving


def execute(filters=None):
	filters = frappe._dict(filters or {})
	limit = cint(filters.get("limit"))
	# Apply the item selection before the report's row limit.
	query_filters = frappe._dict(filters.copy())
	query_filters.limit = 0
	query_filters.supplier = None
	columns, rows = execute_slow_moving(query_filters)
	if filters.get("item_code"):
		rows = [row for row in rows if row.item_code == filters.item_code]
	supplier_map = get_purchase_supplier_map(
		[row.item_code for row in rows], filters.get("company"), filters.get("warehouse")
	)
	supplier_labels = get_supplier_labels({supplier for suppliers in supplier_map.values() for supplier in suppliers})
	result = []
	for row in rows:
		suppliers = sorted(supplier_map.get((row.item_code, row.warehouse), set()))
		shared = len(suppliers) > 1
		if filters.get("supplier") and filters.supplier not in suppliers:
			continue
		if cint(filters.get("only_shared_suppliers")) and not shared:
			continue
		row.supplier = _("Shared Supplier") if shared else (supplier_labels.get(suppliers[0], suppliers[0]) if suppliers else "")
		row.shared_suppliers = ", ".join(supplier_labels.get(supplier, supplier) for supplier in suppliers) if shared else ""
		if shared:
			row.sold_qty = None
		result.append(row)
	rows = result
	if limit > 0:
		rows = rows[:limit]
	for rank, row in enumerate(rows, start=1):
		row.rank = rank
	columns = [column for column in columns if column["fieldname"] != "supplier"]
	item_index = next((index for index, column in enumerate(columns) if column["fieldname"] == "item_code"), 0)
	columns[item_index:item_index] = [
		{"label": _("Supplier"), "fieldname": "supplier", "fieldtype": "Data", "width": 220},
		{"label": _("Shared Suppliers"), "fieldname": "shared_suppliers", "fieldtype": "Data", "width": 320},
	]
	return columns, rows


def get_supplier_labels(supplier_ids):
	if not supplier_ids or not frappe.has_permission("Supplier", "read"):
		return {}
	rows = frappe.get_list(
		"Supplier", filters={"name": ["in", sorted(supplier_ids)]},
		fields=["name", "supplier_name"], limit_page_length=len(supplier_ids),
	)
	return {
		row.name: f"{row.supplier_name} ({row.name})" if row.supplier_name and row.supplier_name != row.name else row.name
		for row in rows
	}


def get_purchase_supplier_map(item_codes, company=None, warehouse=None):
	"""All submitted purchase suppliers; never attribute pooled stock to the latest one.

	Use complete purchase history because the displayed quantity is current Bin stock,
	while the report dates restrict sales activity only.
	"""
	if not item_codes:
		return {}
	values = {"item_codes": tuple(set(item_codes)), "company": company or None, "warehouse": warehouse or None}
	rows = frappe.db.sql(
		"""
		select pii.item_code, pii.warehouse, pi.supplier
		from `tabPurchase Invoice Item` pii
		inner join `tabPurchase Invoice` pi on pi.name = pii.parent
		where pi.docstatus = 1 and pi.is_return = 0
			and pii.item_code in %(item_codes)s and pii.stock_qty > 0
			and ifnull(pi.supplier, '') != ''
			and (%(company)s is null or pi.company = %(company)s)
			and (%(warehouse)s is null or pii.warehouse = %(warehouse)s)
		union
		select pri.item_code, pri.warehouse, pr.supplier
		from `tabPurchase Receipt Item` pri
		inner join `tabPurchase Receipt` pr on pr.name = pri.parent
		where pr.docstatus = 1 and pr.is_return = 0
			and pri.item_code in %(item_codes)s and pri.stock_qty > 0
			and ifnull(pr.supplier, '') != ''
			and (%(company)s is null or pr.company = %(company)s)
			and (%(warehouse)s is null or pri.warehouse = %(warehouse)s)
		""",
		values,
		as_dict=True,
	)
	suppliers = {}
	for row in rows:
		suppliers.setdefault((row.item_code, row.warehouse), set()).add(row.supplier)
	return suppliers
