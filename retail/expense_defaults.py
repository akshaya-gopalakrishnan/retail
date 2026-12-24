"""Company-specific starter expense heads; never overwrite an existing mapping."""
import frappe

# Head, acceptable existing leaf ledger names, new ledger name, preferred group.
DEFAULT_HEADS = (
    ('Stationery', ('Stationery', 'Stationery Expenses', 'Stationary From Suppliers'), 'Stationery Expense', 'Office & Various Expenses'),
    ('Rent', ('Rent', 'Rent Expense', 'Office Rent'), 'Rent Expense', 'Rent Expenses'),
    ('Fuel', ('Fuel', 'Fuel Expenses', 'Fuel Expense', 'Petrol'), 'Fuel Expense', 'Office & Various Expenses'),
    ('Cleaning', ('Cleaning', 'Cleaning Expenses'), 'Cleaning Expense', 'Office & Various Expenses'),
    ('Travel', ('Travel Expense', 'Travel and Conveyance', 'Travel Expenses'), 'Travel Expense', 'Travel Expenses'),
    ('Utilities', ('Water & Electricity', 'Electricity Expenses', 'Utilities Expense'), 'Utilities Expense', 'Utilities'),
    ('Telephone & Internet', ('Telephone & Internet', 'Telephone', 'Telephone Expenses'), 'Telephone and Internet Expense', 'Communications'),
    ('Repairs & Maintenance', ('Repairs and Maintenance', 'Maintenance', 'Repair and Maintenance'), 'Repairs and Maintenance Expense', 'Office & Various Expenses'),
    ('General Expenses', ('General Expense', 'General Expenses', 'Others - Office Various Expenses'), 'General Expense', 'Office & Various Expenses'),
)


def ensure_company_heads(company):
    if not frappe.db.exists('DocType', 'Retail Expense Head'):
        return []
    currency = frappe.get_cached_value('Company', company, 'default_currency')
    accounts = frappe.get_all('Account', filters={'company': company, 'root_type': 'Expense', 'disabled': 0},
        fields=['name', 'account_name', 'is_group', 'account_currency', 'parent_account'], order_by='lft')
    groups = [row for row in accounts if row.is_group]
    if not groups:
        return []  # A new company's chart is not ready yet.
    created = []
    for head, aliases, new_name, group_name in DEFAULT_HEADS:
        if frappe.db.exists('Retail Expense Head', {'company': company, 'expense_head': head}):
            continue
        account = next((row.name for alias in aliases for row in accounts
            if not row.is_group and row.account_currency == currency and row.account_name.casefold() == alias.casefold()), None)
        if not account:
            parent = next((row for row in groups if row.account_name == group_name), None)
            parent = parent or next((row for row in groups if row.account_name in ('Indirect Expenses', 'Expenses')), groups[0])
            ledger = frappe.get_doc(dict(doctype='Account', company=company, account_name=new_name,
                parent_account=parent.name, account_currency=currency, is_group=0))
            ledger.insert(ignore_permissions=True)
            account = ledger.name
        doc = frappe.get_doc(dict(doctype='Retail Expense Head', company=company,
            expense_head=head, expense_account=account, disabled=0))
        doc.insert(ignore_permissions=True)
        created.append(doc.name)
    return created


def company_updated(doc, method=None):
    ensure_company_heads(doc.name)


def install():
    for company in frappe.get_all('Company', pluck='name'):
        ensure_company_heads(company)
