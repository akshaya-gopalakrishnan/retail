"""Purchase A4 appearance; preserve transaction values and existing font sizes."""
import re

import frappe

MARKER = 'retail-purchase-invoice-appearance-v1'
CSS = """
/* retail-purchase-invoice-appearance-v1 */
@page { size: A4; margin: 10mm 12mm 17mm 12mm; }
.print-format { margin-top: 10mm; margin-right: 12mm; margin-bottom: 17mm; margin-left: 12mm; }
.print-format { padding: 0 !important; }
.print-format .retail-title-table { margin: 4px 0 7px; }
.print-format .retail-title-rule { display: none; }
.print-format .retail-title-cell { width: 100%; text-align: center; }
.print-format .retail-title-table .retail-title-cell { padding: 0 !important; }
.print-format .information-table { margin-bottom: 8px; }
.print-format .document-info-section { padding-top: 0 !important; }
.print-format .document-details td { border: 1px solid #222 !important; padding: 2px 5px !important; }
.print-format .document-details .detail-label { background: #909090; color: #fff; text-align: left; }
.print-format .item-table { border: 1px solid #111; margin-bottom: 8px; }
.print-format .item-table thead { display: table-header-group; }
.print-format .item-table th { background: #fff !important; color: #000 !important; border: 1px solid #111; padding: 4px 3px !important; text-align: center; }
.print-format .item-table th * { background: #fff !important; color: #000 !important; }
.print-format .item-table td { border: none; padding: 4px 3px !important; text-align: center; }
.print-format .item-table .col-description { text-align: left; }
.print-format .item-table tr { page-break-inside: avoid; break-inside: avoid; }
.print-format .item-table tbody tr:nth-child(odd) > td { background: #f0f3f7 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.print-format .item-table tbody tr:nth-child(even) > td { background: #fff !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.print-format .item-name { font-weight: 500; margin: 0; }
.print-format .quantity-uom { display: inline; margin-left: 3px; }
.print-format .summary-table .amount-words-section { width: 60%; padding: 6px 12px 0 0 !important; }
.print-format .summary-table .totals-section { width: 40%; }
.print-format .totals-table td { padding: 3px 4px !important; }
.print-format .amount-words-label { text-align: left; }
.print-format .amount-words-value { font-style: normal; }
.print-format .terms-section, .print-format .notes-section { margin-top: 8px; }
.print-format .signature-section { margin-top: 20px; }
@media print { .print-format { margin: 0 !important; } }
"""


def comment_item_codes(html):
    block = '{% if item.item_code %}<div class="item-code">{{ item.item_code }}</div>{% endif %}'
    # Normalize our existing comment before wrapping, making repeated runs safe.
    html = re.sub(r'{#\s*' + re.escape(block) + r'\s*#}', block, html)
    return html.replace(block, '{# ' + block + ' #}')


def hide_warehouse(html):
    """Remove only the printed header warehouse row."""
    return re.sub(
        r'{%\s*if doc.set_warehouse or doc.warehouse\s*%}\s*<tr>.*?</tr>\s*{%\s*endif\s*%}',
        '', html, flags=re.S,
    )


def purchase_layout(html, css):
    html = hide_warehouse(html)
    if MARKER in html:
        return comment_item_codes(html), css
    # Return wrappers can contain two full layouts; transform each one.
    html = comment_item_codes(html)
    html = re.sub(r'{#\s*{% if item.description %}.*?{% endif %}\s*#}', '', html, flags=re.S)
    html = re.sub(r'{% if item.description %}.*?{% endif %}', '', html, flags=re.S)
    html = html.replace('{{ _("Item Description") }}', '{{ _("Item Name") }}')
    html = html.replace('{{ _("Sr") }}<br>{{ _("No") }}', '{{ _("Sr No") }}')
    # Match the invoice header: supplier left, document details right.
    po = re.search(r'<div class="po-document-details">(.*?)</div>\s*<table class="po-addresses">.*?</table>', html, re.S)
    if po:
        html = html[:po.start()] + """<table class="information-table"><tr>
<td class="party-section"><div class="section-label">{{ _("Supplier") }}</div>
<div class="party-name">{{ doc.supplier_name or doc.supplier or "" }}</div>
<div class="party-address">{{ doc.address_display or "" }}</div>
{% if doc.contact_display %}<div>{{ doc.contact_display }}</div>{% endif %}
{% if doc.contact_mobile %}<div>{{ _("Mobile") }}: {{ doc.contact_mobile }}</div>{% endif %}
{% if doc.contact_email %}<div>{{ _("Email") }}: {{ doc.contact_email }}</div>{% endif %}
{% if doc.shipping_address_display %}<div class="contact-details"><strong>{{ _("Ship To") }}:</strong> {{ doc.shipping_address_display }}</div>{% endif %}
</td><td class="document-info-section">""" + po[1] + '</td></tr></table>' + html[po.end():]
    trn = """{% set supplier_trn = doc.get("tax_id") or (frappe.db.get_value("Supplier", doc.supplier, "tax_id") if doc.supplier else "") %}
{% if supplier_trn %}<div class="supplier-trn"><strong>{{ _("TRN") }}:</strong> {{ supplier_trn | e }}</div>{% endif %}"""
    html = re.sub(r'(<div class="party-name">.*?</div>)', lambda m: m[1] + '\n' + trn, html, flags=re.S)
    # Move each existing amount-in-words expression, without changing its value.
    pattern = r'<td class="summary-empty-section"></td>(.*?)<table class="amount-words-table">.*?<td class="amount-words-value">(.*?)</td>.*?</table>'
    html = re.sub(pattern, lambda m: '<td class="amount-words-section"><span class="amount-words-label">{{ _("In Words") }}: </span><span class="amount-words-value">' + m[2] + '</span></td>' + m[1], html, flags=re.S)
    return html + '\n<!-- ' + MARKER + ' -->\n', (css or '') + '\n' + CSS


def install():
    """Apply the authorized appearance to existing purchase A4 copies."""
    from retail.document_print_layout import GENERATOR
    names = [dt + ' - A4' for dt in ('Purchase Order', 'Purchase Invoice', 'Purchase Receipt')]
    names += ['Purchase Return - ' + dt + ' - A4' for dt in ('Purchase Invoice', 'Purchase Receipt')]
    changed = []
    for name in names:
        if not frappe.db.exists('Print Format', name):
            continue
        doc = frappe.get_doc('Print Format', name)
        html, css = purchase_layout(doc.html or '', doc.css or '')
        if (html, css, GENERATOR) != (doc.html, doc.css, doc.pdf_generator):
            doc.html, doc.css, doc.pdf_generator = html, css, GENERATOR
            doc.save(ignore_permissions=True)
            frappe.clear_document_cache('Print Format', name)
            changed.append(name)
    return changed
