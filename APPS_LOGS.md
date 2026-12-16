# Apps Logs

Open **Settings → Apps Logs** (`/app/apps-log`). New logs use sequential IDs
`AL-01`, `AL-02`, and so on. Existing hash-named logs retain their IDs and links.
Each new app API call records:

- Date/time, authenticated user (or attempted login identity), application and operation.
- HTTP method/status, endpoint and request reference.
- Status: Success, Failed, Duplicate or Pending.
- Request Payload, API Response, Reason and Recommended Action.

The Settings sidebar entry has a list icon. Retail Permissions → Settings →
Apps Logs controls the menu and direct document/list access through the existing
Retail sidebar permission boundary. Native Apps Log Read permission is also
required. Default read-only access is defined for System Manager, Customer
Administrator and Super Admin; this does not assign those roles to any user.
Other users' saved Retail permission selections are unchanged. Administrator's
existing enabled Settings group receives the new link.

## Coverage

Automatically records all `retail.api.*` calls, including shared POS support
endpoints supplied to the apps; dedicated purchase invoice/return/list/delete
calls; Van Sales canonical and alias calls; Sales Order calls; mobile permission
refresh; `retail.van_stock.get_van_warehouse_stock`; and shared/native login calls
(`login`, `frappe.auth.login`). Native login calls are labelled Login (shared)
because the server cannot reliably distinguish a Desk login from an app login.
Existing POS, Van Sales and Sales Order logs remain unchanged.

For app calls to generic ERP APIs shared with Desk, the app should also send:

```http
X-Retail-App: mobile
```

This enables logging for `/api/resource/...` and `/api/v1/resource/...` requests,
plus `frappe.client.*` and `frappe.desk.search.*` method calls. It is a logging
marker only; it grants no access and does not change authentication. Dedicated
Retail APIs are logged even without it. Unmarked generic Desk calls are not
blanket-classified as app traffic.

Passwords, authentication cookies/tokens/API credentials and tracebacks are
redacted. Authentication headers are never persisted. Business payloads remain
available to authorized log readers. Request and response payloads are each
limited to 1 MiB of sanitized JSON text; larger payloads contain an explicit
`truncated` marker, original character count and preview. Responses returned to
the app are unchanged and are never truncated by this logger.

The Reason keeps the original permission denial in this private log before the
public permission formatter replaces it. Recommended actions are rule-based
operational guidance, not an automatic repair or a proven root-cause diagnosis.
Duplicate/server-error guidance asks the operator to check existing records and
preserve request references before retrying.

## Installation and verification

The DocType and navigation install on app installation/migration. Narrow existing
site setup:

```sh
bench --site retail-test.localhost execute retail.apps_log.install
```

Logs start after installation; no historical request bodies are reconstructed.
The logger runs after Frappe's business transaction handling, commits only its
new diagnostic row, and catches logging failures without changing the response.

Focused tests: `retail.tests.test_apps_log`. Chromium/real HTTP verification:
`env/bin/python apps/retail/validation/apps_logs_browser.py`.
