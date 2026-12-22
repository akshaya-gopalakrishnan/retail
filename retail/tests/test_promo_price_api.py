import unittest
from unittest.mock import Mock, patch

import frappe
from retail.api import promo_price as api


class TestPromoPriceAPI(unittest.TestCase):
    def setUp(self):
        frappe.local.session = frappe._dict(user='promo@example.com')
        frappe.local.flags = frappe._dict(in_test=False)
        for target in ('frappe.has_permission', 'retail.mobile_app_settings.require_workspace'):
            p = patch(target)
            setattr(self, 'permission' if target.startswith('frappe.') else 'mobile', p.start())
            self.addCleanup(p.stop)

    def test_list_filters_count_and_pagination(self):
        with patch.object(frappe, 'get_list', side_effect=[
            [frappe._dict(name='Offer')], [frappe._dict(total_count=3)]
        ]) as query:
            result = api.get_promo_prices(status='Disabled', company='ACME',
                warehouse='Stores', search=' Offer ', start='1', page_length='1')
        self.assertEqual(result['next_start'], 2)
        self.assertTrue(result['has_more'])
        self.assertEqual(result['total_count'], 3)
        first, count = query.call_args_list
        self.assertEqual(first.kwargs['filters'], {'disabled': 1, 'company': 'ACME', 'warehouse': 'Stores'})
        self.assertEqual(first.kwargs['filters'], count.kwargs['filters'])
        self.assertEqual(first.kwargs['or_filters'], count.kwargs['or_filters'])
        self.mobile.assert_called_once_with('mobile:inventory.promo_price')
        self.permission.assert_called_once_with('Promo Price', 'read', throw=True)

    def test_detail_preserves_saved_values_and_identity(self):
        doc = frappe._dict(name='Offer', notes='Test', products=[frappe._dict(
            name='row-1', idx=1, item='ITEM', promo_price_including_tax=8,
            discount_input='Percent', discount_percent=0)])
        doc.check_permission = Mock()
        doc.apply_fieldlevel_read_permissions = Mock()
        with patch.object(frappe, 'get_doc', return_value=doc) as query:
            result = api.get_promo_price(' Offer ')
        query.assert_called_once_with('Promo Price', 'Offer')
        doc.check_permission.assert_called_once_with('read')
        doc.apply_fieldlevel_read_permissions.assert_called_once()
        self.assertEqual(result['products'][0]['name'], 'row-1')
        self.assertEqual(result['products'][0]['promo_price_including_tax'], 8)
        self.assertEqual(result['notes'], 'Test')

    def test_invalid_input_and_access_fail_before_query(self):
        with patch.object(frappe, 'throw', side_effect=frappe.ValidationError), patch.object(frappe, 'get_list') as query:
            for kwargs in ({'status': 'Active'}, {'search': None}, {'start': -1}, {'page_length': 101}):
                with self.assertRaises(frappe.ValidationError):
                    api.get_promo_prices(**kwargs)
            query.assert_not_called()
            with self.assertRaises(frappe.ValidationError):
                api.get_promo_price(' ')
        self.mobile.side_effect = frappe.PermissionError
        with self.assertRaises(frappe.PermissionError):
            api.get_promo_prices()
        frappe.local.session.user = 'Guest'
        with patch.object(frappe, 'throw', side_effect=frappe.AuthenticationError):
            with self.assertRaises(frappe.AuthenticationError):
                api.get_promo_prices()

    def test_detail_denies_document_access(self):
        doc = Mock()
        doc.check_permission.side_effect = frappe.PermissionError
        with patch.object(frappe, 'get_doc', return_value=doc):
            with self.assertRaises(frappe.PermissionError):
                api.get_promo_price('Offer')
        doc.apply_fieldlevel_read_permissions.assert_not_called()


class TestPromoPriceSave(unittest.TestCase):
    def setUp(self):
        frappe.local.flags = frappe._dict(in_test=False)
        self.item = frappe._dict(name='ITEM', stock_uom='Nos', disabled=0,
            has_variants=0, custom_barcode='123', barcodes=[], check_permission=Mock())
        self.context = dict(uom='Nos', barcode='123', price_list='Standard Selling',
            current_price=10, current_price_including_tax=10.5, vat_rate=5)
        for p in (patch.object(frappe, 'get_doc', return_value=self.item),
                  patch.object(frappe, 'get_all', return_value=[]),
                  patch.object(frappe, 'get_system_settings', return_value="Banker's Rounding (legacy)"),
                  patch('retail.promotions.promo_price.get_item_for_promo_price', return_value=self.context),
                  patch.object(frappe, 'throw', side_effect=frappe.ValidationError)):
            p.start()
            self.addCleanup(p.stop)

    def test_optional_fields_and_vat_alias(self):
        row = api._prepare_product(dict(item='ITEM', promo_price_including_tax=8.4), 'ITEM')
        self.assertEqual(row.promo_price, 8)
        self.assertEqual(row.barcode, '123')
        self.assertNotIn('promo_price_excluding_tax', row)
        row = api._prepare_product(dict(item='ITEM', promo_price_excluding_tax=8,
            barcode=None, discount_percent=None, discount_amount=None), 'ITEM')
        self.assertEqual(row.promo_price_including_tax, 8.4)

    def test_discounts_and_quantity_base(self):
        row = api._prepare_product(dict(item='ITEM', qty=2, discount_amount=2.1), 'ITEM')
        self.assertEqual(row.current_price_including_tax, 21)
        self.assertEqual(row.discount_input, 'Amount')
        row = api._prepare_product(dict(discount_percent=10), 'WHOLE BILL')
        self.assertEqual(row.discount_input, 'Percent')

    def test_invalid_pricing_and_barcode(self):
        for values in (
            dict(item='ITEM'),
            dict(item='ITEM', discount_percent=101),
            dict(item='ITEM', promo_price_including_tax=8, discount_percent=10),
            dict(item='ITEM', promo_price_including_tax=-1),
            dict(item='ITEM', promo_price_including_tax=float('nan')),
            dict(item='ITEM', promo_price_including_tax=8, promo_price_excluding_tax=8),
            dict(item='ITEM', promo_price_including_tax=8, barcode='WRONG'),
            dict(item='ITEM', qty=0, discount_percent=10),
            dict(item='ITEM', discount_percent=10, discount_amount=5),
            dict(item='ITEM', discount_percent=10, discount_input='Amount'),
        ):
            with self.subTest(values=values), self.assertRaises(frappe.ValidationError):
                api._prepare_product(values, 'ITEM')
        with self.assertRaises(frappe.ValidationError):
            api._prepare_product(dict(discount_amount=1), 'WHOLE BILL')

    def test_request_allowlist(self):
        base = dict(requestid='test', description='Offer', promotion_scope='ITEM',
                    products=[dict(item='ITEM', discount_percent=10)])
        self.assertEqual(api._save_payload(base), base)
        for extra in ({'requestid': ''}, {'ignore_permissions': True}, {'products': []}):
            with self.assertRaises(frappe.ValidationError):
                api._save_payload(dict(base, **extra))


def run_save_integration():
    """Exercise native saves and receipts in one transaction, then roll back."""
    from retail.promotions.promo_price import get_item_for_promo_price
    from frappe.utils import today
    prefix = 'API validation ' + frappe.generate_hash(length=10)
    # Repeated calls below simulate separate requests in a single rollback-only
    # transaction. Mock just the request lock so the test cannot block itself.
    lock = Mock(acquire=Mock(return_value=True))
    before = {dt: frappe.db.count(dt) for dt in (
        'Promo Price', 'Promo Price API Request', 'Promotional Scheme', 'Pricing Rule')}
    try:
        item = frappe.get_all('Item', filters={'disabled': 0, 'has_variants': 0,
            'is_sales_item': 1}, fields=['name', 'stock_uom'], limit_page_length=1)[0]
        company = frappe.db.get_single_value('Global Defaults', 'default_company')
        context = get_item_for_promo_price(item_code=item.name, uom=item.stock_uom)
        payload = dict(requestid=prefix, description=prefix, promotion_scope='ITEM',
            company=company, active_from=today(), active_to=today(),
            products=[dict(item=item.name, uom=item.stock_uom,
                promo_price_excluding_tax=8, barcode=None,
                discount_percent=None, discount_amount=None)])
        with patch.object(frappe.cache, 'lock', return_value=lock):
            created = api.save_promo_price(payload)
            assert created['created'] and not created['reused']
            detail = api.get_promo_price(created['name'])
            assert detail['products'][0]['promo_price'] == 8
            assert detail['products'][0]['promo_price_including_tax'] == round(8 * (1 + context['vat_rate'] / 100), 2)
            doc = frappe.get_doc('Promo Price', created['name'])
            assert doc.linked_schemes
            assert frappe.db.exists('Pricing Rule', {'promotional_scheme': doc.linked_schemes[0].promotional_scheme})
            assert api.save_promo_price(payload)['reused']
            second = api.save_promo_price(dict(payload, requestid=prefix + '-second'))
            third = api.save_promo_price(dict(payload, requestid=prefix + '-third'))
            assert second['name'] == prefix + ' -1'
            assert third['name'] == prefix + ' -2'
            assert api.get_promo_price(second['name'])['description'] == prefix
            assert api.get_promo_price(third['name'])['description'] == prefix
            assert api.save_promo_price(payload)['name'] == prefix
            assert api.save_promo_price(dict(payload, requestid=prefix + '-second'))['name'] == second['name']
            changed = dict(payload, notes='different')
            try:
                api.save_promo_price(changed)
                raise AssertionError('Changed retry was accepted')
            except frappe.ValidationError:
                pass
            update = dict(payload, name=created['name'], modified=created['modified'],
                requestid=prefix + '-update', products=[dict(name=detail['products'][0]['name'],
                    item=item.name, uom=item.stock_uom, discount_percent=10)])
            updated = api.save_promo_price(update)
            assert not updated['created']
            saved = api.get_promo_price(created['name'])
            assert saved['products'][0]['name'] == detail['products'][0]['name']
            assert saved['products'][0]['discount_percent'] == 10
            assert api.save_promo_price(update)['reused']
            try:
                api.save_promo_price(dict(update, requestid=prefix + '-stale'))
                raise AssertionError('Stale update was accepted')
            except frappe.TimestampMismatchError:
                pass
            whole = dict(requestid=prefix + '-whole', description=prefix + ' Whole',
                promotion_scope='WHOLE BILL', company=company, active_from=today(),
                active_to=today(), products=[dict(discount_percent=15)])
            assert api.save_promo_price(whole)['created']
        print('PASS: native item create, duplicate-description suffixes, unchanged descriptions, VAT mapping, generated rules, retries, update, row identity, stale rejection, whole-bill create')
    finally:
        frappe.db.rollback()
    after = {dt: frappe.db.count(dt) for dt in before}
    assert before == after, (before, after)
    print('PASS: all temporary promotions, receipts, schemes and rules rolled back')


def run_site_unit_tests():
    """Run native pricing tests with initialized Frappe settings and DB proxies."""
    original_user = frappe.session.user
    original_flags = frappe.local.flags.copy()
    original_lang = frappe.local.lang
    try:
        frappe.local.lang = 'en'
        suite = unittest.defaultTestLoader.loadTestsFromNames([
            'retail.tests.test_promo_price_inputs',
            'retail.tests.test_promo_price_api',
            'retail.tests.test_promo_price_toggle',
            'retail.tests.test_mobile_app_settings',
        ])
        result = unittest.TextTestRunner(verbosity=1).run(suite)
        assert result.wasSuccessful(), 'Promo Price/mobile regression tests failed'
        return dict(tests=result.testsRun, passed=True)
    finally:
        frappe.session.user = original_user
        frappe.local.flags = frappe._dict(original_flags)
        frappe.local.lang = original_lang
        frappe.db.rollback()


class TestPromoPriceNaming(unittest.TestCase):
    def test_first_and_duplicate_names_use_current_reads(self):
        from retail.retail_app.doctype.promo_price import promo_price as controller
        for occupied, expected in (([None], 'Weekend Offer'),
                                   (['Weekend Offer', None], 'Weekend Offer -1'),
                                   (['Weekend Offer', 'Weekend Offer -1', None], 'Weekend Offer -2')):
            with self.subTest(expected=expected), patch.object(controller, 'frappe') as mocked:
                mocked.db.get_value.side_effect = occupied
                doc = frappe._dict(description='Weekend Offer')
                controller.PromoPrice.autoname(doc)
                self.assertEqual(doc.name, expected)
                self.assertEqual(doc.description, 'Weekend Offer')
                self.assertTrue(all(c.kwargs.get('for_update') for c in mocked.db.get_value.call_args_list))
                self.assertIn('FOR UPDATE', mocked.db.sql.call_args_list[1].args[0])

    def test_long_description_leaves_room_for_suffix(self):
        from retail.retail_app.doctype.promo_price import promo_price as controller
        with patch.object(controller, 'frappe') as mocked:
            mocked.db.get_value.side_effect = ['occupied', None]
            doc = frappe._dict(description='A' * 140)
            controller.PromoPrice.autoname(doc)
            self.assertEqual(doc.name, 'A' * 137 + ' -1')
            self.assertEqual(len(doc.name), 140)
            self.assertEqual(doc.description, 'A' * 140)
