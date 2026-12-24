"""Permanent expense IDs, isolated from Employee and other Retail counters."""
import re

import frappe
from frappe.model.naming import getseries

PREFIXES = {'Retail Expense Entry': 'E', 'Retail Expense Head': 'EH'}


def series_key(doctype):
    return 'retail-expense:' + PREFIXES[doctype]


def next_name(doctype):
    prefix = PREFIXES[doctype]
    key = series_key(doctype)
    # Pre-create the row so first-use allocation also locks an existing counter.
    frappe.db.sql('INSERT IGNORE INTO `tabSeries` (`name`, `current`) VALUES (%s, 0)', key)
    while True:
        name = prefix + '-' + getseries(key, 2)
        if not frappe.db.exists(doctype, name):
            return name


def synchronize_counter(doctype):
    key = series_key(doctype)
    frappe.db.sql('INSERT IGNORE INTO `tabSeries` (`name`, `current`) VALUES (%s, 0)', key)
    current = frappe.db.sql('SELECT `current` FROM `tabSeries` WHERE `name`=%s FOR UPDATE', key)[0][0]
    pattern = re.compile(r'^' + re.escape(PREFIXES[doctype]) + r'-(\d+)(?:-\d+)*$')
    highest = max((int(match.group(1)) for name in frappe.get_all(doctype, pluck='name')
                   if (match := pattern.fullmatch(name))), default=0)
    if highest > current:
        frappe.db.sql('UPDATE `tabSeries` SET `current`=%s WHERE `name`=%s', (highest, key))


def migrate_legacy(names_by_doctype=None):
    """Rename heads and draft expenses using native Link/dynamic-link updates.

    Submitted/cancelled legacy expense IDs are historical and stay unchanged.
    No commit: the caller owns the transaction and may roll everything back.
    """
    mappings = {}
    for doctype in ('Retail Expense Head', 'Retail Expense Entry'):
        if names_by_doctype is not None and not names_by_doctype.get(doctype):
            continue
        if not frappe.db.exists('DocType', doctype):
            continue
        synchronize_counter(doctype)
        pattern = re.compile(r'^' + re.escape(PREFIXES[doctype]) + r'-\d+(?:-\d+)*$')
        filters = {'docstatus': 0} if doctype == 'Retail Expense Entry' else {}
        if names_by_doctype is not None:
            filters['name'] = ['in', names_by_doctype[doctype]]
        rows = frappe.get_all(doctype, filters=filters, fields=['name'], order_by='creation asc, name asc')
        renamed = {}
        for row in rows:
            if pattern.fullmatch(row.name):
                continue
            name = next_name(doctype)
            frappe.rename_doc(doctype, row.name, name, force=True, merge=False,
                              show_alert=False, rebuild_search=False)
            renamed[row.name] = name
        mappings[doctype] = renamed
    return mappings


def install():
    if frappe.db.exists('DocType', 'Retail Expense Head'):
        # Preserve the previous company/head uniqueness supplied by format naming.
        frappe.db.add_unique('Retail Expense Head', ['company', 'expense_head'],
                             constraint_name='unique_expense_head_company')
    mapping = migrate_legacy()
    for doctype, renamed in mapping.items():
        if renamed:
            frappe.enqueue('frappe.utils.global_search.rebuild_for_doctype',
                           doctype=doctype, enqueue_after_commit=True)
    return mapping


def next_bill_number():
    """Allocate a permanent numeric bill number, independent of document IDs/dates."""
    key = 'retail-expense:bill-number'
    frappe.db.sql('INSERT IGNORE INTO `tabSeries` (`name`, `current`) VALUES (%s, 0)', key)
    while True:
        number = getseries(key, 2)
        if not frappe.db.exists('Retail Expense Entry', {'bill_no': number}):
            return number
