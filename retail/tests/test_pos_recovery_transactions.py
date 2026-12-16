"""Recovery must release shared locks between bills, including skipped bills."""
import unittest
from contextlib import ExitStack
from unittest.mock import Mock, patch

import frappe
from retail import pos_settlements as settlements


class TestRecoveryTransactions(unittest.TestCase):
    def setUp(self):
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.stack.enter_context(patch.object(frappe.local, "request", None, create=True))
        self.stack.enter_context(patch.object(frappe.local, "flags", frappe._dict(), create=True))
        self.db = Mock()
        self.stack.enter_context(patch.object(frappe.local, "db", self.db, create=True))
        self.rows = [frappe._dict(name="A", branch="BR", customer="CU"),
                     frappe._dict(name="B", branch="BR", customer="CU")]
        self.stack.enter_context(patch.object(frappe, "get_all", return_value=self.rows))

    def test_completed_rows_release_locks_before_next_bill(self):
        events = []
        def get_doc(doctype, name, **kwargs):
            events.append(name)
            return frappe._dict(status="Reconciled")
        self.db.commit.side_effect = lambda: events.append("commit")
        with patch.object(frappe, "get_doc", side_effect=get_doc):
            self.assertEqual(settlements.recover(), {"processed": 2})
        self.assertEqual(events, ["A", "commit", "B", "commit"] * 2)
        self.db.rollback.assert_not_called()

    def test_existing_invoice_resolves_and_refreshes_before_commit(self):
        tx = frappe._dict(status="Posted", pos_invoice="POS-1")
        events = []
        self.db.commit.side_effect = lambda: events.append("commit")
        with patch.object(frappe, "get_doc", return_value=tx), \
             patch.object(settlements, "resolve_transaction", side_effect=lambda t: events.append("resolve")), \
             patch.object(settlements, "refresh_day", side_effect=lambda t: events.append("refresh")):
            settlements.recover()
        self.assertEqual(events, ["resolve", "refresh", "commit"] * 4)

    def test_posting_preserves_payload_and_return_routing(self):
        from retail.api import pos_sync as api
        tx = frappe._dict(status="Accepted", pos_invoice=None, sync_type="Return")
        payload = frappe._dict(external_pos_reference="original-ref", posting_date="2026-12-10")
        def post(transaction, handler):
            self.assertTrue(frappe.flags.pos_settlement_recovery)
            handler()
        with patch.object(frappe, "get_doc", return_value=tx), \
             patch("retail.pos_admin_recovery.effective_payload", return_value=payload), \
             patch.object(settlements, "post", side_effect=post), \
             patch.object(api, "create_pos_return_invoice") as endpoint:
            settlements.recover()
        self.assertEqual(endpoint.call_count, 4)
        endpoint.assert_called_with(payload)
        self.assertEqual(self.db.commit.call_count, 4)
        self.assertIsNone(frappe.flags.pos_settlement_recovery)

    def test_lock_failure_rolls_back_and_never_commits(self):
        self.db.get_value.side_effect = RuntimeError("lock timeout")
        with self.assertRaisesRegex(RuntimeError, "lock timeout"):
            settlements.recover()
        self.db.rollback.assert_called_once_with()
        self.db.commit.assert_not_called()

    def test_handled_posting_failure_records_exception_then_releases_locks(self):
        tx = Mock(status="Posted", pos_invoice="POS-1", doctype="POS Accepted Transaction", name="A")
        with patch.object(frappe, "get_doc", return_value=tx), \
             patch.object(settlements, "resolve_transaction", side_effect=ValueError("missing dependency")), \
             patch.object(settlements, "audit") as audit:
            settlements.recover()
        self.assertEqual(self.db.rollback.call_count, 4)
        self.db.rollback.assert_called_with(save_point="pos_recovery_transaction")
        self.assertEqual(self.db.commit.call_count, 4)
        self.assertEqual(audit.call_count, 4)
        self.assertEqual(tx.status, "Reconciliation Exception")

    def test_invalid_savepoint_aborts_instead_of_committing_partial_bill(self):
        tx = frappe._dict(status="Posted", pos_invoice="POS-1")
        def rollback(**kwargs):
            if kwargs:
                raise RuntimeError("savepoint lost after deadlock")
        self.db.rollback.side_effect = rollback
        with patch.object(frappe, "get_doc", return_value=tx), \
             patch.object(settlements, "resolve_transaction", side_effect=ValueError("deadlock")):
            with self.assertRaisesRegex(RuntimeError, "savepoint lost"):
                settlements.recover()
        self.db.rollback.assert_called_with()
        self.db.commit.assert_not_called()

    def test_failed_commit_aborts_and_rolls_back(self):
        self.db.commit.side_effect = RuntimeError("connection lost")
        with patch.object(frappe, "get_doc", return_value=frappe._dict(status="Cancelled")):
            with self.assertRaisesRegex(RuntimeError, "connection lost"):
                settlements.recover()
        self.db.rollback.assert_called_once_with()

    def test_request_cannot_commit_its_callers_work(self):
        frappe.local.request = object()
        with self.assertRaisesRegex(RuntimeError, "standalone job"):
            settlements.recover()
        self.db.commit.assert_not_called()


if __name__ == "__main__":
    unittest.main()
