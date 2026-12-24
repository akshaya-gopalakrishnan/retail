"""Derived head labels and default Expenses list columns; no accounting writes."""
import frappe

DOCTYPE = 'Retail Expense Entry'
FIELDS = ['expense_heads', 'bill_no', 'supplier', 'posting_date', 'tax_total', 'grand_total', 'status_field']


def summarize(labels):
    return ', '.join(dict.fromkeys(label for label in labels if label))


def backfill(names=None):
    if not frappe.db.has_column(DOCTYPE, 'expense_heads'):
        return
    entries = frappe.get_all(DOCTYPE, filters={'name': ['in', names]} if names is not None else {},
                             fields=['name', 'expense_heads'])
    if not entries:
        return
    rows = frappe.get_all('Retail Expense Item', filters={'parent': ['in', [row.name for row in entries]],
        'parenttype': DOCTYPE}, fields=['parent', 'expense_head'], order_by='parent, idx')
    head_names = list({row.expense_head for row in rows if row.expense_head})
    titles = dict(frappe.get_all('Retail Expense Head', filters={'name': ['in', head_names]},
                               fields=['name', 'expense_head'], as_list=True)) if head_names else {}
    labels = {}
    for row in rows:
        labels.setdefault(row.parent, []).append(titles.get(row.expense_head, row.expense_head))
    for row in entries:
        value = summarize(labels.get(row.name, []))
        if row.expense_heads != value:
            frappe.db.set_value(DOCTYPE, row.name, 'expense_heads', value, update_modified=False)


def head_updated(doc):
    previous = doc.get_doc_before_save()
    if previous and previous.expense_head != doc.expense_head:
        names = frappe.get_all('Retail Expense Item', filters={'expense_head': doc.name,
            'parenttype': DOCTYPE}, pluck='parent')
        if names:
            backfill(list(set(names)))


def install():
    if not frappe.db.exists('DocType', DOCTYPE):
        return
    backfill()
    settings = frappe.get_doc('List View Settings', DOCTYPE) if frappe.db.exists('List View Settings', DOCTYPE) else frappe.new_doc('List View Settings')
    settings.name = DOCTYPE
    settings.fields = frappe.as_json([{'fieldname': field} for field in FIELDS])
    settings.total_fields = '9'  # Native title/tag slots plus seven configured columns.
    settings.save(ignore_permissions=True)
    frappe.clear_cache(doctype=DOCTYPE)
