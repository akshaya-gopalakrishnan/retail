"""Rollback-only local test: resolve a display packing during a full invoice insert."""
import frappe
from frappe.utils import nowdate


def run():
    frappe.set_user("Administrator")
    try:
        company = frappe.get_all("Company", pluck="name", limit=1)[0]
        supplier = frappe.get_all("Supplier", pluck="name", limit=1)[0]
        base = "Import Test Box"
        if not frappe.db.exists("UOM", base):
            frappe.get_doc(dict(doctype="UOM", uom_name=base, must_be_whole_number=0)).insert()
        item = frappe.get_doc(dict(
            doctype="Item", item_code="IMPORT-PACKING-" + frappe.generate_hash(length=8),
            item_name="Temporary import packing check", stock_uom="Nos",
            item_group=frappe.get_all("Item Group", filters={"is_group": 0}, pluck="name", limit=1)[0],
            custom_retail_packing_detail=[dict(packing_uom=base, uom=base,
                conversion_factor=16, packing_name="Test Box", barcode=frappe.generate_hash(length=15))]
        )).insert()
        frappe.flags.in_import = True
        invoice = frappe.get_doc(dict(doctype="Purchase Invoice", company=company,
            supplier=supplier, posting_date=nowdate(), update_stock=0,
            items=[dict(item_code=item.name, uom=base, qty=0.5, rate=95,
                        conversion_factor=1)])).insert()
        row = invoice.items[0]
        assert row.uom == base, row.uom
        assert row.conversion_factor == 16, row.conversion_factor
        assert row.stock_uom == "Nos", row.stock_uom
        assert row.stock_qty == 8, row.stock_qty
        assert row.amount == 47.5, row.amount
        assert invoice.docstatus == 0
        print("PASS: full draft insert; 0.5 display Box -> 8 Nos; amount 47.50; rollback")
    finally:
        frappe.db.rollback()
        frappe.flags.in_import = False
