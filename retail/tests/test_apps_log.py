import json
from unittest import TestCase
from unittest.mock import Mock, patch

import frappe
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request, Response
from retail import apps_log as log


class TestAppsLog(TestCase):
    def setUp(self):
        stamp = patch.object(log, 'now_datetime', return_value='2026-12-14 12:00:00')
        stamp.start()
        self.addCleanup(stamp.stop)

    def record(self, method, incoming, result, code=200, verb='POST', headers=None, user='app@example.com'):
        request = Request(EnvironBuilder(path='/api/method/' + method, method=verb,
            json=incoming if verb == 'POST' else None, query_string=incoming if verb == 'GET' else None,
            headers=headers).get_environ())
        response = Response(json.dumps(result), status=code, content_type='application/json')
        original = response.get_data()
        db = Mock()
        with patch.object(frappe.local, 'form_dict', incoming, create=True), \
                patch.object(frappe.local, 'session', frappe._dict(user=user), create=True), \
                patch.object(frappe.local, 'flags', frappe._dict(), create=True), \
                patch.object(frappe, 'db', db), patch.object(log, 'make_autoname', return_value='AL-01'):
            log.after_request(request, response)
        self.assertEqual(response.get_data(), original)
        if not db.bulk_insert.called:
            return None, db
        kwargs = db.bulk_insert.call_args.kwargs
        return dict(zip(kwargs['fields'], kwargs['values'][0])), db

    def test_purchase_get_query_and_item_response_are_logged(self):
        saved, db = self.record('retail.api.purchase_invoice.get_my_purchase_invoices',
            {'status': 'Draft', 'start': '0'}, {'message': {'invoices': [{'name': 'PI-1', 'items': [{'qty': 2}]}]}}, verb='GET')
        self.assertEqual(saved['name'], 'AL-01')
        self.assertEqual(saved['application'], 'Inventory')
        self.assertEqual(json.loads(saved['request_json'])['status'], 'Draft')
        self.assertEqual(json.loads(saved['response_json'])['message']['invoices'][0]['name'], 'PI-1')
        self.assertEqual(saved['reason'], 'Request completed successfully.')
        db.commit.assert_called_once()

    def test_failed_login_is_logged_without_passwords_or_session_credentials(self):
        saved, _ = self.record('retail.api.auth.login', {'usr': 'buyer@example.com', 'pwd': 'private-pwd',
            'data': json.dumps({'api_key': 'private-key', 'password': 'nested-pwd'})},
            {'exc_type': 'AuthenticationError', 'sid': 'private-sid', 'exception': 'private traceback'}, 401, user='Guest')
        serialized = saved['request_json'] + saved['response_json']
        for secret in ('private-pwd', 'private-key', 'nested-pwd', 'private-sid', 'private traceback'):
            self.assertNotIn(secret, serialized)
        self.assertEqual(saved['user'], 'buyer@example.com')
        self.assertEqual(saved['owner'], 'Guest')
        self.assertEqual(saved['status'], 'Failed')
        self.assertIn('Sign in again', saved['recommended_action'])

    def test_return_failure_preserves_reason_and_request_reference(self):
        saved, _ = self.record('retail.api.purchase_invoice.save_purchase_return',
            {'data': {'requestid': 'RET-1', 'items': [{'qty': 11}]}},
            {'exc_type': 'ValidationError', '_server_messages': json.dumps([
                json.dumps({'message': 'Return quantity exceeds the remaining quantity.'})])}, 417)
        self.assertEqual(saved['request_id'], 'RET-1')
        self.assertIn('exceeds the remaining', saved['reason'])
        self.assertIn('Correct the fields or quantities', saved['recommended_action'])

    def test_duplicate_pending_and_permission_actions(self):
        for body, status in [({'message': {'duplicate': True}}, 'Duplicate'),
                             ({'message': {'status': 'AuthenticationRequired'}}, 'Pending')]:
            saved, _ = self.record('retail.api.van_sales.post_sale', {}, body)
            self.assertEqual(saved['status'], status)
            self.assertNotEqual(saved['recommended_action'], 'No action required.')
        saved, _ = self.record('retail.api.pos_sync.save_sales_order', {}, {'exc_type': 'PermissionError'}, 403)
        self.assertEqual(saved['application'], 'Trading')
        self.assertIn('administrator', saved['recommended_action'])

    def test_scope_includes_app_endpoints_and_marked_generic_requests(self):
        for method in ('retail.api.purchase_invoice.delete_my_purchase_invoice', 'retail.api.van_sales.get_load_stock',
                       'retail.api.pos_sync.get_pos_master_data', 'retail.van_stock.get_van_warehouse_stock',
                       'retail.mobile_app_settings.get_settings', 'login'):
            request = Request(EnvironBuilder(path='/api/method/' + method).get_environ())
            self.assertTrue(log.is_app_request(request), method)
        request = Request(EnvironBuilder(path='/api/resource/Purchase%20Invoice/PI-1').get_environ())
        self.assertFalse(log.is_app_request(request))
        request = Request(EnvironBuilder(path='/api/resource/Purchase%20Invoice/PI-1',
            headers={'X-Retail-App': 'mobile'}).get_environ())
        self.assertTrue(log.is_app_request(request))
        saved, db = self.record('frappe.desk.form.load.getdoc', {}, {'message': {}}, verb='GET')
        self.assertIsNone(saved)
        db.commit.assert_not_called()

    def test_large_payload_is_explicitly_truncated_as_valid_json(self):
        with patch.object(log, 'MAX_PAYLOAD_CHARS', 100):
            result = json.loads(log.encoded_payload({'items': 'a' * 1000, 'pwd': 'secret'}))
        self.assertTrue(result['truncated'])
        self.assertGreater(result['original_characters'], 100)
        self.assertNotIn('secret', json.dumps(result))

    def test_storage_failure_does_not_change_response(self):
        request = Request(EnvironBuilder(path='/api/method/retail.api.purchase_invoice.save_purchase_invoice').get_environ())
        response = Response('{"message":{"name":"PI-1"}}', content_type='application/json')
        db = Mock()
        db.bulk_insert.side_effect = RuntimeError('storage unavailable')
        with patch.object(frappe.local, 'form_dict', {}, create=True), \
                patch.object(frappe.local, 'session', frappe._dict(user='Administrator'), create=True), \
                patch.object(frappe, 'db', db), patch.object(log, 'make_autoname', return_value='AL-01'), \
                patch.object(frappe, 'logger', return_value=Mock()):
            log.after_request(request, response)
        self.assertEqual(response.get_json()['message']['name'], 'PI-1')
        db.rollback.assert_called_once()
        db.commit.assert_not_called()

    def test_navigation_permission_is_independent_under_settings(self):
        from retail.sidebar_registry import registry, routes, target_entries
        from retail.sidebar_permissions import target_allowed
        entry = target_entries('doctype', 'Apps Log')
        self.assertEqual(len(entry), 1)
        settings = next(group for group in registry() if group['workspace'] == 'Settings')
        self.assertEqual(entry[0]['parent'], settings['id'])
        self.assertEqual(routes()['Apps Logs'], ['List', 'Apps Log'])
        with patch('retail.sidebar_permissions.selection', return_value={settings['id']}):
            self.assertFalse(target_allowed('doctype', 'Apps Log'))
        with patch('retail.sidebar_permissions.selection', return_value={settings['id'], entry[0]['id']}):
            self.assertTrue(target_allowed('doctype', 'Apps Log'))
