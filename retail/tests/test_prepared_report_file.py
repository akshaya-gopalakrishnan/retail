import gzip
import json
import os
import unittest
from unittest.mock import patch

import frappe
from frappe.core.doctype.file.file import File
from frappe.core.doctype.file.exceptions import MaxFileSizeReachedError

from retail.core_compat.prepared_report_file import PREPARED_RESULT_LIMIT, RetailFile


class TestPreparedReportFile(unittest.TestCase):
    def test_native_large_result_save_and_read_round_trip(self):
        from frappe.core.doctype.prepared_report.prepared_report import create_json_gz_file

        prepared = None
        attachment = None
        try:
            with patch("frappe.core.doctype.prepared_report.prepared_report.enqueue"):
                prepared = frappe.get_doc({"doctype": "Prepared Report",
                    "report_name": "POS Invoice Profit", "filters": "{}"}).insert(ignore_permissions=True)
            # Incompressible JSON exceeds the old 25 MiB compressed limit.
            payload = {"columns": [], "result": [{"evidence": os.urandom(24 * 1024 * 1024).hex(),
                "net_sales": 2.86, "cost_amount": 0.24, "vat": 0.14}]}
            with patch("frappe.core.api.file.get_max_file_size", return_value=25 * 1024 * 1024):
                create_json_gz_file(payload, prepared.doctype, prepared.name, prepared.report_name)
            attachment = frappe.get_doc("File", {"attached_to_doctype": prepared.doctype,
                "attached_to_name": prepared.name})
            self.assertIsInstance(attachment, RetailFile)
            self.assertGreater(attachment.file_size, 25 * 1024 * 1024)
            self.assertEqual(attachment.is_private, 1)
            self.assertEqual(json.loads(prepared.get_prepared_data()), payload)
        finally:
            if attachment:
                attachment.delete(ignore_permissions=True)
            if prepared:
                prepared.db_set("status", "Completed")
                prepared.delete(ignore_permissions=True)

    def result_file(self):
        doc = RetailFile({"doctype": "File", "file_name": "pos_invoice_profit.json.gz",
            "is_private": 1, "attached_to_doctype": "Prepared Report",
            "attached_to_name": "test-result"})
        doc._content = gzip.compress(b'{"result": []}')
        return doc

    def test_large_result_retains_content(self):
        doc = self.result_file()
        # Reproduce the reported compressed size, without changing the bytes
        # during size validation.
        doc._content += b"x" * (32158970 - len(doc._content))
        original = doc._content
        with patch.object(frappe.db, "exists", return_value=True), patch(
                "frappe.core.api.file.get_max_file_size", return_value=25 * 1024 * 1024):
            self.assertEqual(doc.check_max_file_size(), 32158970)
        self.assertIs(doc._content, original)

    def test_ordinary_and_invalid_attachments_keep_native_check(self):
        for changes in ({"is_private": 0}, {"attached_to_doctype": "Sales Invoice"},
                {"file_name": "upload.gz"}, {"attached_to_name": None},
                {"_content": b"not gzip"}):
            doc = self.result_file()
            for key, value in changes.items():
                setattr(doc, key, value)
            with patch.object(frappe.db, "exists", return_value=True), patch.object(
                    File, "check_max_file_size", return_value=123) as native:
                self.assertEqual(doc.check_max_file_size(), 123)
                native.assert_called_once_with()
        with patch.object(frappe.db, "exists", return_value=False), patch.object(
                File, "check_max_file_size", return_value=123) as native:
            self.assertEqual(self.result_file().check_max_file_size(), 123)
            native.assert_called_once_with()

    def test_prepared_limit_and_larger_site_limit(self):
        doc = self.result_file()
        with patch.object(frappe.db, "exists", return_value=True), patch(
                "frappe.core.api.file.get_max_file_size", return_value=25 * 1024 * 1024), patch(
                "retail.core_compat.prepared_report_file.len", return_value=PREPARED_RESULT_LIMIT + 1,
                create=True), patch.object(frappe, "throw", side_effect=MaxFileSizeReachedError):
            with self.assertRaises(MaxFileSizeReachedError):
                doc.check_max_file_size()
        with patch.object(frappe.db, "exists", return_value=True), patch(
                "frappe.core.api.file.get_max_file_size", return_value=512 * 1024 * 1024), patch(
                "retail.core_compat.prepared_report_file.len", return_value=300 * 1024 * 1024,
                create=True):
            self.assertEqual(doc.check_max_file_size(), 300 * 1024 * 1024)
