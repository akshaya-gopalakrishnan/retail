# Demo manual-test candidate — 31 December 2026

Branch: `release/demo-20261231`, based on GitHub main `69f7313`.
This is a demo candidate for manual acceptance. Customer production promotion is
outside this release.

## Included product changes

- Purchase/Sales static-panel quantity and Add handling, final-quantity pricing,
  Item Quick Entry and immediate barcode details; return scanning and quantities.
- New Purchase Invoice Update Stock defaults and return quantity columns.
- Purchase A4 and return layouts, invoice pagination, Accounts Payable,
  Accounts Payable Summary and General Ledger printing and supplier columns.
- Supplier Stock received-supplier reporting and filter clearing.
- Barcode preview/uniqueness and barcode price API item status/stock metadata.
- Deleted Item and Customer snapshots in existing POS master arrays.
- Signed POS item rounding on sales, returns and mixed exchanges.
- Saved promotion entry visibility and Sales Invoice field placement.
- Menu visibility preferences retain native document permissions.

This combines selected product changes from the development and product lanes.
It is not a snapshot of the entire development tree. Unfinished performance
readers, projection/working-set modules, diagnostic serialization, recovery queue
and closing batching, the unaccepted purchase stock GL override, local workspace
metadata and private evidence are excluded. Existing source trees are preserved.

## Local verification

- 14 focused JavaScript test files pass. The static-panel suite contains 17
  passing cases; its fixture now includes the actual quantity-sign method.
- 101 focused Python cases pass, including three menu-visibility cases.
- 26 native master-data/API cases pass on `retail-test.localhost`; master-data
  writes rolled back. No financial transaction was submitted.
- All 855 Python source files parse and 277 JSON files decode.
- Three JavaScript bundles and two SCSS bundles compile to temporary output.
- The legacy sidebar suite passes 37 of 39 cases. The exact-menu-order failure
  and protected-user editor-registry error also reproduce against unchanged
  GitHub main. Assertions were preserved.
- First image build passed. Its pre-install checks found one Apps Log fixture
  still patching the retired menu/access boundary. Its existing assertions now
  patch `access_selection`, as in the retained legacy sidebar tests; the actual
  menu-only tests also run in the image gate. The first image was not published.
- The next image passed 114 pre-install tests, fresh installation, two migrations,
  POS/required-schema gates, all 46 fixture schema checks and authenticated Desk
  assets. Registry publication was denied after layer upload. Build metadata now
  includes the repository source label. If registry publication fails, the
  workflow retains the validated image archive and checksum for three days.
- A subsequent build again passed installation, repeated migration and schema
  checks, but the frontend returned HTTP 502 after restart. The validation web
  service now uses the deployment manager's 120-second Gunicorn timeout and
  `/dev/shm` worker directory, waits for a real backend ping before the unchanged
  login/Desk/asset assertions, and emits service logs on failure. This is test
  environment readiness handling; it does not alter deployed application code.

These checks are source/local evidence. They do not establish image installation,
an existing-site upgrade, browser acceptance on demo, or financial acceptance.

## Build and deployment

Pushing this branch starts `Demo candidate image`. It builds committed Retail
source and pinned HRMS `e64a87695cf357a64b77867f9bbc47e0282c8b5d` against the
resolved digest of ERPNext `v15.108.3`. It then runs the existing isolated
fresh-install/repeated-migration validator and publishes to
`ghcr.io/akshaya-gopalakrishnan/retail:demo-<12-character-commit>` only on success.
The workflow does not access or replace any demo or customer containers.

If Actions is unavailable, run `build_demo_candidate.sh RETAIL_REPO HRMS_REPO
RETAIL_COMMIT` on a Docker host and run `validate_fresh_install.sh` against its
reported image. The source is archived from exact commits; dirty checkouts are
not consumed. These commands do not deploy the image.

Before replacing demo, inspect the current VPS Compose project, site, source
mounts and overlays, image and recent records. Preserve a complete database/files
backup and current image/config. Compare container hotfixes with the candidate.
Use every active Compose overlay and pin the new digest for all application
services. Migrate the positively identified demo site, repeat the POS schema
gate, check assets and authenticated Desk, and record the final image IDs.
Deployment commands require that current topology; do not copy historical
customer-stack paths. Retain maintenance if migration fails. Rolling back the
image alone may not reverse committed patches.

## Manual acceptance on demo

Check PI/PR/PO and SI panels: Item creation, barcode and packing selection,
repeated scans, quantity typing through pauses, Enter/blur/Add, manual zero and
nonzero rates, VAT/UOM/FOC and header totals. Verify standalone, receipt-linked
and return PI stock defaults; saved documents must retain their values.

Check purchase returns and original returned quantities, A4/PDF pagination and
the three accounting report layouts. Check Supplier Stock's Item/Supplier filters
and clear controls. Check promotion Edit Items and saved-menu navigation with an
ordinary user. Verify disabled/deleted POS master updates and signed rounding
with reconciled totals/tenders on normal, return and exchange paths. Financial
posting/GL/stock acceptance must be explicit before any production promotion.
