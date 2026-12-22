import unittest
import frappe
from retail.retail_app.doctype.promo_price.promo_price import _scheme_signature


class TestPromoPriceToggle(unittest.TestCase):
    def test_only_disable_is_ignored_for_retention(self):
        before = frappe._dict(disabled=0, promotion_scope='ITEM')
        after = frappe._dict(disabled=1, promotion_scope='ITEM')
        row = frappe._dict(item='ITEM', discount_percent=10)
        self.assertNotEqual(_scheme_signature(before, row), _scheme_signature(after, row))
        self.assertEqual(_scheme_signature(before, row, ignore_disabled=True),
                         _scheme_signature(after, row, ignore_disabled=True))
        changed = frappe._dict(row, discount_percent=20)
        self.assertNotEqual(_scheme_signature(before, row, ignore_disabled=True),
                            _scheme_signature(after, changed, ignore_disabled=True))
        after.company = 'Another company'
        self.assertNotEqual(_scheme_signature(before, row, ignore_disabled=True),
                            _scheme_signature(after, row, ignore_disabled=True))
