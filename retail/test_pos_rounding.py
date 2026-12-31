"""Signed rounding regressions; native document restoration uses no writes."""
import copy
import json
import unittest
from unittest.mock import patch

import frappe
from frappe.utils import flt

from retail.pos_rounding import totals
from retail.pos_exchange import split


class TestSignedItemRounding(unittest.TestCase):
    def payload(self, sign, adjustment):
        return dict(external_pos_reference='rounding-regression',
                    items=[dict(item_code='I-4081', qty=sign, rate=sign * 14.95,
                                amount=sign * 14.95, net_amount=sign * 14.24,
                                vat_amount=sign * .71, vat_rate=5,
                                rate_includes_vat=1, item_roundoff=adjustment)],
                    grand_total=flt(sign * 14.95 + adjustment, 2),
                    vat_amount=sign * .71,
                    payments=[dict(mode_of_payment='CASH', amount=flt(sign * 14.95 + adjustment, 2))])

    def test_signs_and_header_shapes(self):
        for sign in (1, -1):
            for adjustment in (.05, -.05, 0):
                for rounded in (False, True):
                    for final_header in (False, True):
                        p = self.payload(sign, adjustment)
                        if rounded:
                            p['rounded_total'] = p['grand_total']
                            if not final_header:
                                p['grand_total'] = sign * 14.95
                        p['rounding_adjustment'] = adjustment
                        before = copy.deepcopy(p)
                        gross, payable, actual = totals(p, sign * 14.95)
                        self.assertEqual(flt(gross, 2), sign * 14.95)
                        self.assertEqual(payable, flt(sign * 14.95 + adjustment, 2))
                        self.assertEqual(actual, adjustment)
                        self.assertEqual(split(p)[-1], payable)
                        self.assertEqual(p, before)

    def test_rounding_is_once_per_line_and_signed_in_mixed_exchange(self):
        p = self.payload(1, -.05)
        p['items'].append(self.payload(-1, .03)['items'][0])
        p.update(grand_total=-.02, vat_amount=0,
                 payments=[dict(mode_of_payment='CASH', amount=-.02)])
        self.assertEqual(split(p)[-1], -.02)
        self.assertEqual(totals({'items': [{'qty': -4, 'item_roundoff': .03}]}, -10), (-10, -9.97, .03))

    def test_inconsistent_headers_remain_rejected(self):
        for field in ('grand_total', 'rounded_total', 'rounding_adjustment'):
            p = self.payload(-1, -.05)
            p[field] = 42
            with patch('frappe.throw', side_effect=ValueError):
                with self.assertRaises(ValueError):
                    split(p)
        p = self.payload(-1, -.05)
        p['payments'][0]['amount'] = -14.95
        with patch('frappe.throw', side_effect=ValueError):
            with self.assertRaises(ValueError):
                split(p)

    def test_native_restore_preserves_net_vat_and_payment_balance(self):
        from retail.pos_completed_sale import restore
        # Unsaved native documents exercise real field precision and restoration.
        for sign in (1, -1):
            for adjustment in (.05, -.05, 0):
                for magnitude in (False, True):
                    self.check_native_restore(sign, adjustment, magnitude)

    def check_native_restore(self, sign, adjustment, magnitude):
        from retail.pos_completed_sale import restore
        p = self.payload(sign, adjustment)
        payable = p["grand_total"]
        if magnitude and sign < 0:
            p["grand_total"] = abs(p["grand_total"])
            p["items"][0]["net_amount"] = abs(p["items"][0]["net_amount"])
            p["items"][0]["amount"] = abs(p["items"][0]["amount"])
            p["vat_amount"] = abs(p["vat_amount"])
        item_code = frappe.db.get_value("Item", {"disabled": 0}, "name")
        self.assertTrue(item_code, "Native restoration requires an existing active Item")
        p["items"][0]["item_code"] = item_code
        d = frappe.get_doc(dict(doctype='POS Invoice', pos_sync_source='Offline POS',
            custom_pos_completed_payload=json.dumps(p), is_return=int(sign < 0),
            conversion_rate=2, currency='AED', company='Test',
            items=[dict(item_code=item_code, item_name='SONA CHAKKI ATTA 5KG', qty=sign,
                        amount=sign*14.24, net_amount=sign*14.24)],
            payments=[dict(mode_of_payment='CASH', amount=payable)]))
        with patch('retail.pos_tax_breakup.update'), patch.object(d, 'set_total_in_words'):
            restore(d)
            restore(d)  # insert/submit restoration must not apply rounding twice
        self.assertEqual(flt(d.items[0].net_amount, 2), sign * 14.24)
        self.assertEqual(flt(d.total_taxes_and_charges, 2), sign * .71)
        self.assertEqual(flt(d.grand_total, 2), sign * 14.95)
        self.assertEqual(d.rounded_total, payable)
        self.assertEqual(d.rounding_adjustment, adjustment)
        self.assertEqual(d.base_rounding_adjustment, adjustment * 2)
        self.assertEqual(d.base_rounded_total, payable * 2)
        self.assertEqual(d.outstanding_amount, 0)
        self.assertEqual(d.disable_rounded_total, 0)

    def test_exchange_component_payments_include_signed_rounding(self):
        from retail.api import pos_sync as api
        from retail.pos_exchange import post_exchange
        from unittest.mock import Mock
        for sold, returned in ((14.95, 14.95), (29.90, 14.95), (14.95, 29.90)):
            p = self.payload(1, -.05)
            p['items'][0].update(net_amount=sold-.71, amount=sold, rate=sold)
            back = self.payload(-1, .03)['items'][0]
            back.update(net_amount=-returned+.71, amount=-returned, rate=-returned)
            p['items'].append(back)
            final = flt(sold-returned-.02, 2)
            p.update(grand_total=final, vat_amount=0,
                     payments=[dict(mode_of_payment='CASH', amount=final)])
            components = []
            def base(part, counter, is_return=False):
                components.append(copy.deepcopy(part))
                d = frappe._dict(name=f'component-{len(components)}', is_return=is_return,
                                 return_against=None, outstanding_amount=0, consolidated_invoice='accounting')
                d.insert = Mock()
                d.submit = Mock()
                d.set_missing_values = Mock()
                return d
            with patch.multiple(api, _counter=Mock(return_value=frappe._dict(default_customer='C-1')),
                                _existing_invoice=Mock(return_value=None), _base_invoice=base,
                                _append_invoice_items=Mock(), _set_profile_taxes=Mock(),
                                _append_invoice_payments=Mock(), create_for_pos_invoice=Mock(return_value=[])):
                result = post_exchange(frappe._dict(p))
            self.assertEqual(result['grand_total'], final)
            self.assertEqual(len(components), 2)
            for component in components:
                expected = sum(r['net_amount']+r['vat_amount']+r['item_roundoff'] for r in component['items'])
                self.assertEqual(flt(component['grand_total'], 2), flt(expected, 2))
                self.assertEqual(flt(sum(t['amount'] for t in component['payments']), 2), flt(expected, 2))
