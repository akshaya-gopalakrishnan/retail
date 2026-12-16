import copy
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import frappe
from retail import transaction_identity as identity
from retail.report_transaction_identity import enrich_profitability_rows
from retail.retail_app.report import profitability as p


class TestReportIdentityPreload(unittest.TestCase):
    def test_reuses_inputs_preserves_consolidated_quantities_and_releases_context(self):
        source_line=frappe._dict(name='P1',parent='POS',idx=1,item_code='ITEM',item_name='Saved',
            uom='Pack',stock_uom='Nos',qty=2,stock_qty=12,conversion_factor=6,barcode='SIX')
        sale_line=frappe._dict(source_line, name='S1',parent='SI',pos_invoice='POS',
            pos_invoice_item='P1',stock_qty=6,qty=6,uom='Nos',conversion_factor=1)
        source=SimpleNamespace(items=[source_line],get=lambda f: '{}')
        sale=SimpleNamespace(items=[sale_line],get=lambda f: None)
        calls=[]
        def get_all(dt,**kwargs):
            calls.append(dt)
            if dt=='Item': return [frappe._dict(name='ITEM',item_name='Master',stock_uom='Nos')]
            if dt=='Retail Packing Detail': return [frappe._dict(parent='ITEM',barcode='SIX',
                uom='Pack',conversion_factor=6,packing_name='Six pack')]
            self.fail('Unexpected repeat invoice read: '+dt)
        with patch.object(frappe,'get_meta',return_value=SimpleNamespace(has_field=lambda f: True)), patch.object(
                frappe,'get_all',side_effect=get_all):
            lookup=identity.IdentityLookup({('Sales Invoice','SI')},documents={
                ('Sales Invoice','SI'):sale,('POS Invoice','POS'):source})
            self.assertEqual(calls,['Item','Retail Packing Detail'])
            rows=p.ProfitabilityRows()
            rows.append(frappe._dict(voucher_type='Sales Invoice',voucher_no='SI',
                invoice_item='S1',item_code='ITEM',net_sales=100,cost_amount=70))
            rows._retail_identity_context['lookups'].append(lookup)
            rows._retail_identity_context['items']=lookup.items
            enrich_profitability_rows(rows)
            self.assertEqual(rows[0].retail_transaction_name,'Six pack')
            self.assertEqual(rows[0].retail_transaction_qty,1)
            self.assertEqual(rows[0].net_sales,100)
            self.assertEqual(rows[0].cost_amount,70)
            self.assertEqual(rows._retail_identity_context,{'lookups':[],'items':{}})
            self.assertEqual(calls,['Item','Retail Packing Detail'])
            self.assertNotIn('_retail_identity_context',frappe.as_json(rows))

    def test_payload_is_parsed_once_only_for_transient_report_docs(self):
        payload=json.dumps({'items':[{'item_code':'ITEM','qty':1}]})
        doc=frappe._dict(custom_pos_completed_payload=payload,flags={'_retail_report_input':True})
        original=json.loads
        with patch('json.loads',wraps=original) as parse:
            first=p.completed_report_payload(doc)
            self.assertIs(first,p.completed_report_payload(doc))
            self.assertEqual(parse.call_count,1)
            doc.custom_pos_completed_payload=json.dumps({'items':[]})
            self.assertEqual(p.completed_report_payload(doc),{'items':[]})
            self.assertEqual(parse.call_count,2)
        plain=frappe._dict(custom_pos_completed_payload=payload,flags={})
        with patch('json.loads',wraps=original) as parse:
            p.completed_report_payload(plain)
            p.completed_report_payload(plain)
            self.assertEqual(parse.call_count,2)
            self.assertEqual(plain.flags,{})

    def test_payload_projection_keeps_resolution_inputs_only(self):
        line=frappe._dict(name='P1',parent='POS',idx=1,item_code='ITEM',qty=None)
        doc=SimpleNamespace(items=[line],get=lambda f: None)
        with patch.object(frappe,'get_meta',return_value=SimpleNamespace(has_field=lambda f: True)), patch.object(
                frappe,'get_all',return_value=[]):
            lookup=identity.IdentityLookup({('POS Invoice','POS')},documents={('POS Invoice','POS'):doc},
                payloads={('POS Invoice','POS'):[dict(item_code='ITEM',qty=2,uom='Nos',private_extra='unused')]})
        self.assertEqual(lookup.payloads[('POS Invoice','POS')],[dict(item_code='ITEM',qty=2,uom='Nos')])
