# Unified app login

POST `/api/method/retail.api.auth.login`

Send JSON with `Content-Type: application/json` and retain the ERP session cookie for subsequent calls:

```json
{"usr": "user@example.com", "pwd": "password"}
```

No module parameter is required or trusted. Optionally set **App Module** on the User's assigned **Role Profile**. This explicit value determines `app_module`, even when the profile also contains roles for supporting operations. If the field is blank, exactly one matching functional module can be inferred:

| Roles in assigned Role Profile | Module |
| --- | --- |
| Sales User / Sales Manager | sales_order |
| Van Sales User / Van Sales Manager | van_sales |
| Purchase User / Purchase Manager | purchase |

A renamed/custom profile keeps its App Module setting. Standard Sales User, Van Sales User and Purchase User profiles receive matching defaults; existing Van Sales and VSDriver profiles receive van_sales. Existing nonempty settings are preserved. Missing or ambiguous module classification returns `app_module: null` and does not block login. Administrator/Store Manager profiles are not automatically assigned a module. Extra roles directly assigned to a User do not change classification. Login requires effective Sales or Van Sales area access, or Purchase Order read permission, independently of classification. Classification grants no permissions. Van assignment resolution runs only for a classified Van Sales account with Van Sales access; transaction endpoints retain their permission and assignment checks.

Successful Sales Order example (all successful modules use the same keys):

```json
{
  "message": {
    "status": "Success",
    "user": "user@example.com",
    "app_module": "sales_order",
    "sales_person_id": "SP-1",
    "sales_person_name": "Salesperson",
    "roles": ["Sales User"],
    "permissions": {"Trading": {"status": "enabled", "menus": {"Customers": "disabled", "Sales Order": "enabled"}}},
    "driverid": null,
    "vanid": null,
    "warehouse": null,
    "organizationid": null,
    "sessionid": null
  }
}
```

Native top-level login metadata can also be present. Van logins populate the driver, van, organization and active business session fields using the existing assignment resolver; they do not open a Van Session. Other modules return null in those fields. `sessionid` is a business Van Session ID, never the authentication cookie. Purchase Order read permission also permits login; this does not introduce new purchase business APIs.

Native password reset, two-factor authentication, licensing, login throttling, and disabled-user checks remain active. Incomplete native authentication returns `message.status = AuthenticationRequired` and must not be treated as success. Native authentication/authorization errors retain their normal HTTP error responses. Follow the existing ERP authentication challenge flow when required.

Both this endpoint and native `/api/method/login` are classified into the Sales Order API Log or Van Sales Sync Log by the account's Role Profile, including failed attempts for identifiable accounts. Credentials are redacted. Unknown, unmapped and multi-module accounts are not copied into either module log; native authentication logging remains available. Purchase logins and other app API calls are also recorded in Settings → Apps Logs; see [Apps Logs](APPS_LOGS.md).

Existing native login and `driver_login` endpoints retain their request/response contracts. Existing driver-specific calls continue to appear in Van Sales logs. Move both apps to this endpoint to obtain the shared response structure. No User assignments or historical logs are rewritten.

`message.permissions` is an object keyed by main mobile section. Each section has
a `status` (`"enabled"` or `"disabled"`) and a `menus` object mapping child menu
names to the same status strings. Home and Stock Lookup have empty `menus`.
All groups and child menus are included, even when disabled. A disabled group
always makes all its children disabled.

The permissions follow the mobile navigation in this order:

- Home
- Stock Lookup
- Van Sales: Customer, Load Stock, Unload Stock, Sale, Sale Return, Customer Payment, Expense Entry
- Inventory: Supplier, Purchase Invoice, Stock Adjustment
- Trading: Customers, Sales Order

Values are exactly `"enabled"` or `"disabled"`. Enable a menu only when its value
is `"enabled"`; do not test string truthiness. The login request keys remain unchanged. The permissions response is now grouped;
clients must read `permissions[group].status` and `permissions[group].menus[menu]`.

User → Mobile App Settings uses a separate mobile registry. A blank selection
preserves existing access; a saved empty selection disables all mobile menus.
Previous saved Retail-based mobile selections map to their corresponding mobile
features, including both Sale and Sale Return, and both Load and Unload Stock.
Saving the editor stores version 2 mobile identifiers. Roles and Desk access stay
unchanged. Mobile selections can only restrict existing Retail/native access.

`GET /api/method/retail.mobile_app_settings.get_settings` refreshes the current
user's effective mobile menu snapshot after login. The mobile client must consume
this snapshot to hide disabled menus. Dedicated Van Sales RPCs (including POS-file
Van aliases), Sales Order app RPCs and Purchase Invoice app RPCs check the saved
mobile selection on every request. Sale/Return, Load/Unload, Customer Payment and
Expense Entry have separate checks. Legacy driver login checks Van Sales access.
Native generic ERP resource/RPC calls retain existing Desk authorization.

User ID and Name display the ERP User identity as read-only fields. No App Password is displayed.
Password reset continues through native User actions.
