"""Execute old and invoice-scoped cost SQL over the same ledger fixtures."""
import re
import sqlite3
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import frappe
from retail.retail_app.report import profitability as p
from retail.retail_app.report.pos_report_utils import pos_cost_joins


class TestScopedReportCosts(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        self.addCleanup(self.db.close)
        self.db.executescript('''
        create table `tabPOS Invoice` (name text, consolidated_invoice text);
        create table `tabPOS Invoice Item` (name text, parent text);
        create table `tabSales Invoice` (name text, docstatus int, update_stock int, is_return int);
        create table `tabSales Invoice Item` (name text, parent text, pos_invoice_item text,
            delivery_note text, dn_detail text, stock_qty real);
        create table `tabDelivery Note` (name text, docstatus int);
        create table `tabStock Ledger Entry` (voucher_type text, voucher_no text,
            voucher_detail_no text, stock_value_difference real, actual_qty real, is_cancelled int);
        insert into `tabPOS Invoice` values ('POS','SI');
        insert into `tabPOS Invoice Item` values ('P1','POS'),('P2','POS'),('P3','POS');
        insert into `tabSales Invoice` values ('SI',1,1,0),('OTHER',1,1,0),('DELIVERY',1,0,0);
        insert into `tabSales Invoice Item` values ('S1','SI','P1',null,null,1),
            ('S2','SI','P2',null,null,1),('O1','OTHER','P1',null,null,1),
            ('D1','DELIVERY',null,'DN','DN1',2);
        insert into `tabDelivery Note` values ('DN',1);
        insert into `tabStock Ledger Entry` values
            ('Sales Invoice','SI','S1',-20,-1,0),('Sales Invoice','SI','S1',-40,-1,0),
            ('Sales Invoice','SI','S1',-999,-1,1),('Sales Invoice','SI','S2',0,-1,0),
            ('Sales Invoice','OTHER','O1',-555,-1,0),('POS Invoice','POS','P1',-99,-1,0),
            ('POS Invoice','POS','P2',-88,-1,0),('Delivery Note','DN','DN1',-100,-10,0);
        ''')

    def sql(self, query, values, as_dict=True):
        params = dict(values)
        for key, value in list(params.items()):
            if isinstance(value, tuple):
                slots = []
                for i, member in enumerate(value):
                    param = f'{key}_{i}'
                    slots.append(':' + param)
                    params[param] = member
                query = query.replace('%(' + key + ')s', '(' + ','.join(slots) + ')')
                del params[key]
        query = re.sub(r'%\((\w+)\)s', r':\1', query)
        return [frappe._dict(dict(row)) for row in self.db.execute(query, params)]

    def compare(self, kind, name, items=()):
        doc = SimpleNamespace(doctype=kind, name=name, items=items,
            get=lambda field: 'SI' if field == 'consolidated_invoice' else None)
        if kind == 'POS Invoice':
            old = f'''select pii.name, coalesce(consolidated_cost.cost_amount,direct_cost.cost_amount) cost
                from `tabPOS Invoice` pi join `tabPOS Invoice Item` pii on pii.parent=pi.name
                {pos_cost_joins()} where pi.name=%(invoice)s'''
        else:
            old = f'''select sii.name, {p.sales_cost_sql()} cost from `tabSales Invoice` si
                join `tabSales Invoice Item` sii on sii.parent=si.name
                {p.sales_cost_join()} where si.name=%(invoice)s'''
        expected = {r.name: r.cost for r in self.sql(old, {'invoice': name})}
        with patch.object(frappe, 'db', SimpleNamespace(sql=self.sql)):
            actual = p.posted_costs(doc)
            self.assertEqual(p.bulk_posted_costs([doc]), expected)
        self.assertEqual(actual, expected)
        return actual

    def test_bulk_multiple_pos_bills_do_not_mix_consolidated_or_direct_costs(self):
        self.db.executescript("""
            insert into `tabPOS Invoice` values ('POS2',null);
            insert into `tabPOS Invoice Item` values ('P4','POS2');
            insert into `tabStock Ledger Entry` values ('POS Invoice','POS2','P4',-12,-1,0);
        """)
        docs = [SimpleNamespace(doctype='POS Invoice', name=name,
            get=lambda field, value=value: value) for name, value in [('POS','SI'),('POS2',None)]]
        with patch.object(frappe, 'db', SimpleNamespace(sql=self.sql)):
            self.assertEqual(p.bulk_posted_costs(docs), {'P1': 60, 'P2': 0, 'P3': None, 'P4': 12})

    def test_pos_consolidated_split_zero_missing_direct_and_reposting(self):
        self.assertEqual(self.compare('POS Invoice', 'POS'), {'P1': 60, 'P2': 0, 'P3': None})
        self.db.execute("update `tabSales Invoice` set docstatus=2 where name='SI'")
        self.assertEqual(self.compare('POS Invoice', 'POS'), {'P1': 99, 'P2': 88, 'P3': None})
        self.db.execute("update `tabSales Invoice` set docstatus=1 where name='SI'")
        self.db.execute("update `tabStock Ledger Entry` set stock_value_difference=30 where voucher_no='SI' and is_cancelled=0")
        self.assertEqual(self.compare('POS Invoice', 'POS')['P1'], -60)

    def test_sales_and_delivery_allocation_return_and_cancelled_delivery(self):
        self.assertEqual(self.compare('Sales Invoice', 'SI'), {'S1': 60, 'S2': 0})
        items = [frappe._dict(delivery_note='DN')]
        self.assertEqual(self.compare('Sales Invoice', 'DELIVERY', items), {'D1': 20})
        self.db.execute("update `tabSales Invoice` set is_return=1 where name='DELIVERY'")
        self.assertIsNone(self.compare('Sales Invoice', 'DELIVERY', items)['D1'])
        self.db.execute("update `tabDelivery Note` set docstatus=2")
        self.assertIsNone(self.compare('Sales Invoice', 'DELIVERY', items)['D1'])

    def test_promotion_batch_keeps_its_stricter_mapping_and_quantity_rules(self):
        from retail.retail_app.report.promotion_performance import promotion_performance as promo
        self.db.executescript("""
            alter table `tabSales Invoice Item` add column pos_invoice text;
            alter table `tabSales Invoice Item` add column docstatus int default 1;
            update `tabSales Invoice Item` set pos_invoice='POS' where parent='SI';
        """)
        doc = SimpleNamespace(name='POS', flags={}, items=[
            frappe._dict(name='P1', stock_qty=2), frappe._dict(name='P2', stock_qty=1),
            frappe._dict(name='P3', stock_qty=1)])
        def sql(query, values, **kw):
            return self.sql(query.replace('in %s', 'in %(names)s'), {'names': values[0]}, **kw)
        with patch.object(p, 'iter_report_invoices', return_value=iter([doc])), patch.object(
                frappe, 'db', SimpleNamespace(sql=sql)):
            self.assertEqual(promo.load_promotion_documents(['POS'])['POS'].flags[
                '_retail_promotion_costs'], {'P1': 60, 'P2': 0, 'P3': None})
        doc.items[0].stock_qty = 1
        with patch.object(p, 'iter_report_invoices', return_value=iter([doc])), patch.object(
                frappe, 'db', SimpleNamespace(sql=sql)):
            self.assertIsNone(promo.load_promotion_documents(['POS'])['POS'].flags[
                '_retail_promotion_costs']['P1'])
        self.db.execute("update `tabSales Invoice Item` set docstatus=2 where parent='SI'")
        with patch.object(p, 'iter_report_invoices', return_value=iter([doc])), patch.object(
                frappe, 'db', SimpleNamespace(sql=sql)):
            result = promo.load_promotion_documents(['POS'])['POS'].flags['_retail_promotion_costs']
            self.assertTrue(all(value is None for value in result.values()))
