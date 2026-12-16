"""Allow large private prepared results without raising ordinary upload limits."""

import frappe
from frappe import _
from frappe.core.doctype.file.file import File
from frappe.core.doctype.file.exceptions import MaxFileSizeReachedError


PREPARED_RESULT_LIMIT = 256 * 1024 * 1024


class RetailFile(File):
    def check_max_file_size(self):
        if not self._is_prepared_result():
            return super().check_max_file_size()

        from frappe.core.api.file import get_max_file_size

        # Respect sites which already permit larger files.
        limit = max(get_max_file_size(), PREPARED_RESULT_LIMIT)
        size = len(self._content or b"")
        if size > limit:
            frappe.throw(
                _("Prepared report result exceeded the maximum allowed size of {0} MB").format(
                    limit / 1048576
                ),
                exc=MaxFileSizeReachedError,
            )
        return size

    def _is_prepared_result(self):
        return bool(
            self.is_private
            and self.attached_to_doctype == "Prepared Report"
            and self.attached_to_name
            and (self.file_name or "").endswith(".json.gz")
            and (self._content or b"").startswith(b"\x1f\x8b")
            and frappe.db.exists("Prepared Report", self.attached_to_name)
        )
