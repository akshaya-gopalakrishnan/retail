"""Check existing stock supplier data and exercise updates in a rolled-back transaction."""
import os
from pathlib import Path
import frappe
from retail.stock_status_supplier import item_updated, set_supplier, sync_bins

os.chdir(Path(__file__).resolve().parents[3] / 'sites')
frappe.init(site='retail-test.localhost')
frappe.connect()
try:
    mismatches = frappe.db.sql("""
        SELECT COUNT(*) FROM `tabBin` b
        JOIN `tabWarehouse` w ON w.name=b.warehouse
        LEFT JOIN `tabItem Default` d ON d.parent=b.item_code AND d.company=w.company
            AND d.parenttype='Item' AND d.parentfield='item_defaults'
        WHERE COALESCE(b.custom_default_supplier,'') != COALESCE(d.default_supplier,'')
    """)[0][0]
    assert mismatches == 0, mismatches
    rows = frappe.db.sql("""
        SELECT b.name,b.item_code,b.warehouse,d.name AS default_row,d.default_supplier
        FROM `tabBin` b JOIN `tabWarehouse` w ON w.name=b.warehouse
        JOIN `tabItem Default` d ON d.parent=b.item_code AND d.company=w.company
            AND d.parenttype='Item' AND d.parentfield='item_defaults'
        WHERE COALESCE(d.default_supplier,'') != '' LIMIT 1
    """, as_dict=True)
    assert rows, 'Need an existing stocked item with default supplier for integration check'
    row = rows[0]
    before = frappe.db.get_value('Bin', row.name, ['actual_qty','stock_value','valuation_rate','modified'], as_dict=True)
    doc = frappe._dict(name=row.item_code)
    frappe.db.set_value('Item Default', row.default_row, 'default_supplier', None, update_modified=False)
    item_updated(doc)
    assert not frappe.db.get_value('Bin', row.name, 'custom_default_supplier')
    frappe.db.set_value('Item Default', row.default_row, 'default_supplier', row.default_supplier, update_modified=False)
    item_updated(doc)
    assert frappe.db.get_value('Bin', row.name, 'custom_default_supplier') == row.default_supplier
    new_bin = frappe._dict(item_code=row.item_code, warehouse=row.warehouse)
    set_supplier(new_bin)
    assert new_bin.custom_default_supplier == row.default_supplier
    sync_bins()
    assert before == frappe.db.get_value('Bin', row.name, ['actual_qty','stock_value','valuation_rate','modified'], as_dict=True)
    print({'mismatches': mismatches, 'item':row.item_code, 'checks':['clear','change','new bin','idempotent sync','stock and timestamps preserved']})
finally:
    frappe.db.rollback()
    frappe.destroy()
