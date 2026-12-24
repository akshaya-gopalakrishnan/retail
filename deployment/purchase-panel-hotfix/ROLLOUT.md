# Shared Retail purchase-entry correction

The request-reuse, failed-Apply rollback and PI quantity-entry corrections live
in the normal shared Retail source, not in Total-specific client scripts:

- retail/public/js/forms/purchase_invoice_item_panel.js
- retail/public/js/forms/purchase_history.js
- retail/public/js/forms/transaction_items.js

The normal deployment/docker/Containerfile copies the Retail app, builds its
assets and snapshots the mappings through retail.build_asset_manifest. The
Retail entrypoint restores these mappings. Future releases must include these
source changes in their release checkout before building. A local working-tree
change alone does not update a different VPS checkout or existing image.
Do not ship unrelated dirty working-tree changes as part of this correction.
The earlier two-file browser optimization remains a separate candidate.

User rollout scope: all customer sites plus demo/staging. Total activation and
browser loading are confirmed in validation/PI_CLIENT_LATENCY_20261224.md.
Other running stacks are not yet confirmed updated. Before rollout, run
inventory-all-sites-on-vps.sh and compare each source version, shared sites
volume and Compose overlay list. Preserve each stack's own Python code,
configuration, CSS/assets and business data. Do not reuse Total's whole image
on a different release merely to distribute these three JS files.

Use retail-test.localhost for development checks. No schema migration or
financial-record changes are required by these three JavaScript corrections.
Normal native pricing, taxes, UOM validations and totals remain authoritative;
VAT reuse is guarded by the verified calculation context. Required failures
are rethrown with rollback, and purchase history is advisory.

The Total emergency activation command and its state/rollback path apply only
to the recorded Total release. They must not be executed against other stacks.
Each stack needs its own verified source patch, persistent image pin and backup.
Do not restart running sites as part of the requested no-restart rollout.
