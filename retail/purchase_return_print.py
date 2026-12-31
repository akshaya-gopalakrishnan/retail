"""Purchase return presentation only; never change transaction values."""
import re

import frappe

MARKER = '<!-- retail-purchase-return-print-v1 -->'
DOCTYPES = ('Purchase Receipt', 'Purchase Invoice')


def return_layout(html):
    """Keep the existing layout and format magnitudes only for returns."""
    html = html.replace('{{ _(doc_title.title()) }}',
        '{{ _("Purchase Return") if doc.get("is_return") else _(doc_title.title()) }}')
    # Current purchase layouts use fmt_money for quantities and monetary values.
    # Keep the exact original expression for ordinary purchase documents.
    html = re.sub(r'frappe\.utils\.fmt_money\((.*?), precision=',
        lambda m: 'frappe.utils.fmt_money(((' + m[1] + ')|abs) if doc.get("is_return") else (' + m[1] + '), precision=', html)
    return html


def install():
    """Create editable return formats from each site's current purchase A4."""
    installed = []
    for doctype in DOCTYPES:
        if not frappe.db.exists('Print Format', doctype + ' - A4'):
            continue
        source = frappe.get_doc('Print Format', doctype + ' - A4')
        name = 'Purchase Return - ' + doctype + ' - A4'
        if MARKER in (source.html or ''):
            continue
        target = frappe.copy_doc(source)
        target.name = name
        target.custom_document_code = None
        target.standard = 'No'
        target.html = return_layout(source.html or '')
        if frappe.db.exists('Print Format', name):
            # User-owned return layouts are preserved on subsequent installs.
            target = frappe.get_doc('Print Format', name)
        else:
            target.insert(ignore_permissions=True)
        # The standard/default server print path must work without Desk JS too.
        source.html = (MARKER + '\n{% if doc.get("is_return") %}\n' + target.html
            + '\n{% else %}\n' + source.html + '\n{% endif %}\n')
        source.save(ignore_permissions=True)
        frappe.clear_document_cache('Print Format', source.name)
        frappe.clear_document_cache('Print Format', name)
        installed.append(name)
    return installed
