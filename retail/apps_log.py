"""Combined diagnostics for Retail app APIs; business responses stay unchanged."""
import json
from pathlib import Path
from urllib.parse import unquote

import frappe
from frappe.utils import now_datetime
from frappe.model.naming import make_autoname
from retail.api.auth import LOGIN_METHODS
from retail.sales_order_api_log import sanitize_payload, response_issue
from retail.van_sales_sync_log import is_van_method, response_status

MAX_PAYLOAD_CHARS = 1024 * 1024


def request_method(request):
    form = getattr(frappe.local, 'form_dict', {}) or {}
    path = unquote(request.path).replace('/api/v1/', '/api/', 1)
    return form.get('cmd') or (path.removeprefix('/api/method/') if path.startswith('/api/method/') else path)


def is_app_request(request, method=None):
    method = method or request_method(request)
    if not isinstance(method, str):
        return False
    # These are the dedicated APIs and shared Retail endpoints supplied to apps.
    if method.startswith('retail.api.') or method in LOGIN_METHODS or method in {
        'retail.mobile_app_settings.get_settings', 'retail.van_stock.get_van_warehouse_stock',
    }:
        return True
    # Native resource/RPC APIs are shared with Desk. An optional app marker
    # identifies app calls without changing authentication or endpoint contracts.
    return bool((getattr(request, 'headers', None) or {}).get('X-Retail-App')) and (
        request.path.startswith(('/api/resource/', '/api/v1/resource/')) or
        method.startswith(('frappe.client.', 'frappe.desk.search.')))


def application(method):
    if method in LOGIN_METHODS or method.rsplit('.', 1)[-1] == 'driver_login':
        return 'Login'
    if method.startswith('retail.api.purchase_invoice.') or '/Purchase Invoice' in method or method.rsplit('.', 1)[-1] in {'create_supplier', 'create_batch'}:
        return 'Inventory'
    if is_van_method(method):
        return 'Van Sales'
    if method.rsplit('.', 1)[-1] in {'get_sales_order_data', 'save_sales_order'}:
        return 'Trading'
    if method.rsplit('.', 1)[-1] == 'get_warehouse_stock_snapshot':
        return 'Stock Lookup'
    if method == 'retail.mobile_app_settings.get_settings':
        return 'Mobile Settings'
    return 'Shared / Other'


def recommended_action(status, http_status, error_type, reason):
    if status == 'Success':
        return 'No action required.'
    if status == 'Duplicate':
        return 'Use the existing returned record. Do not create a new request reference for the same transaction.'
    if status == 'Pending':
        return 'Complete the ERP authentication steps, then sign in again.'
    if http_status == 401 or error_type in {'AuthenticationError', 'SessionExpired'}:
        return 'Sign in again or verify the configured API credentials, then retry.'
    if http_status == 403 or error_type == 'PermissionError':
        return 'Ask an authorized administrator to review mobile permissions, ERP permissions and record assignments shown in the reason.'
    if http_status == 404 or error_type == 'DoesNotExistError':
        return 'Refresh app data and verify the referenced record still exists before retrying.'
    if http_status == 429:
        return 'Wait for the rate limit to reset, then retry with the same request reference.'
    if error_type in {'LinkExistsError', 'LinkValidationError'}:
        return 'Review the linked records identified in the reason. Resolve the link restriction in ERP before retrying.'
    if error_type == 'DuplicateEntryError' or 'requestid was already used' in reason.lower():
        return 'Check the existing record and original request. Reuse the original payload for retries; use a new reference only for a different transaction.'
    if http_status >= 500:
        return 'Check whether the transaction already exists before retrying with the same request reference. Contact support with this log if the error persists.'
    return 'Correct the fields or quantities described in the reason, refresh app data, and retry. Check existing records before resending a transaction.'


def encoded_payload(value):
    clean = json.dumps(sanitize_payload(value), indent=2, default=str)
    if len(clean) <= MAX_PAYLOAD_CHARS:
        return clean
    return json.dumps({'truncated': True, 'original_characters': len(clean),
                       'preview': clean[:MAX_PAYLOAD_CHARS]}, indent=2)


def after_request(request, response):
    if response is None or request.method == 'OPTIONS':
        return
    try:
        method = request_method(request)
        if not is_app_request(request, method):
            return
        form = dict(getattr(frappe.local, 'form_dict', {}) or {})
        incoming = request.get_json(silent=True) if request.is_json else None
        # GET query parameters and form payloads are included alongside JSON data.
        incoming = {**form, **incoming} if isinstance(incoming, dict) else (incoming if incoming is not None else form)
        clean = sanitize_payload(incoming)
        values = dict(clean) if isinstance(clean, dict) else {}
        if isinstance(values.get('data'), dict):
            values = {**values['data'], **values}
        body = response.get_json(silent=True) if response.is_json else {
            'http_status': response.status_code, 'content_type': response.content_type}
        body = body if isinstance(body, dict) else {'message': body}
        status = response_status(response, body)
        error_type = str(body.get('exc_type') or '')[:140]
        flags = getattr(frappe.local, 'flags', None) or {}
        reason = flags.get('retail_app_original_permission_reason') or response_issue(body, response.status_code)
        user = getattr(getattr(frappe.local, 'session', None), 'user', None) or 'Guest'
        stamp = now_datetime()
        login = method in LOGIN_METHODS or method.rsplit('.', 1)[-1] == 'driver_login'
        record = dict(name=make_autoname('AL-.##', doctype='Apps Log'), creation=stamp, modified=stamp,
            owner=user, modified_by=user, docstatus=0, idx=0,
            application=application(method), operation=('Login (shared)' if method in {'login', 'frappe.auth.login'}
                else method.rsplit('.', 1)[-1])[:140],
            user=str(values.get('usr') or values.get('userid') or user)[:140] if login else user,
            status=status, http_status=response.status_code, http_method=request.method,
            endpoint=method[:1000], request_id=str(values.get('requestid') or values.get('request_id') or '')[:140],
            error_type=error_type, reason=reason or ('Request completed successfully.' if status == 'Success'
                else 'Existing request returned.' if status == 'Duplicate' else status),
            recommended_action=recommended_action(status, response.status_code, error_type, reason or ''),
            request_json=encoded_payload(clean), response_json=encoded_payload(body))
        # The framework has already committed/rolled back the business request.
        # Store diagnostics even for denied/Guest calls, without granting access.
        frappe.db.bulk_insert('Apps Log', fields=list(record), values=[tuple(record.values())])
        frappe.db.commit()
    except Exception:
        frappe.db.rollback()
        frappe.logger().exception('Could not save Apps Log diagnostics')


def install():
    """Sync only this log and its navigation; preserve existing site setup."""
    frappe.reload_doc('retail_app', 'doctype', 'apps_log', force=True)
    root = Path(frappe.get_app_path('retail')) / 'retail_app' / 'workspace'
    data = json.loads((root / 'apps_logs' / 'apps_logs.json').read_text())
    # Exported audit fields and document codes belong to the source site. In
    # particular, copying `modified` makes native optimistic locking reject an
    # otherwise current Workspace on the first migration after installation.
    source_metadata = {'creation', 'modified', 'modified_by', 'owner', 'docstatus', 'idx',
        'custom_document_code', 'custom_display_name'}
    data = {key: value for key, value in data.items() if key not in source_metadata}
    if frappe.db.exists('Workspace', 'Apps Logs'):
        doc = frappe.get_doc('Workspace', 'Apps Logs')
        doc.update({key: value for key, value in data.items() if key not in {'doctype', 'name', 'owner'}})
        doc.save(ignore_permissions=True)
    else:
        frappe.get_doc(data).insert(ignore_permissions=True)
    if frappe.db.exists('Workspace', 'Settings'):
        doc = frappe.get_doc('Workspace', 'Settings')
        if not any(row.label == 'Apps Logs' for row in doc.shortcuts):
            doc.append('shortcuts', dict(type='DocType', link_to='Apps Log', label='Apps Logs', color='Grey'))
        content = json.loads(doc.content or '[]')
        if not any(row.get('id') == 'sc_apps_logs' for row in content):
            content.append(dict(id='sc_apps_logs', type='shortcut', data=dict(shortcut_name='Apps Logs', col=3)))
            doc.content = json.dumps(content)
        doc.save(ignore_permissions=True)
    from retail.sidebar_registry import registry, routes, labels
    registry.cache_clear()
    routes.cache_clear()
    labels.cache_clear()
    # Add the new link only to Administrator's existing enabled Settings group.
    # Other users' saved Retail selections remain opt-in and unchanged.
    value = frappe.db.get_value('User', 'Administrator', 'retail_sidebar_permissions')
    if value:
        try:
            config = json.loads(value)
            selected = set(config['allowed']) if config.get('version') == 1 else set()
        except (ValueError, TypeError, KeyError):
            selected = set()
        if 'workspace:settings' in selected and 'workspace:apps_logs' not in selected:
            selected.add('workspace:apps_logs')
            frappe.db.set_value('User', 'Administrator', 'retail_sidebar_permissions',
                json.dumps({**config, 'allowed': sorted(selected)}))
    frappe.clear_cache()
