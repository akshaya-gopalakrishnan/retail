"""Verify new Retail routes default closed on the active development site."""
import json
import os
from pathlib import Path
import uuid

import frappe
from performance_core_integrity import snapshot, compare


def main():
    root = Path(__file__).resolve().parents[3]
    before = snapshot(root)
    directory = Path(__file__).resolve().parent / "evidence"
    directory.mkdir(exist_ok=True)
    stem = "disabled-retail-routes-" + uuid.uuid4().hex
    (directory / (stem + "-core-before.json")).write_text(json.dumps(before, sort_keys=True))
    os.chdir(root / "sites")
    frappe.init(site="retail-test.localhost", sites_path=str(root / "sites"))
    frappe.connect()
    try:
        frappe.db.rollback()
        frappe.db.sql("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY")
        assert not frappe.conf.get("retail_bounded_van_lists_enabled")
        assert not frappe.conf.get("retail_company_monthly_sales_reader_enabled")
        from retail.api.van_sales_lists import get_page
        from retail.retail_app.report.company_monthly_sales.company_monthly_sales import execute
        denied = []
        for user in ("Administrator", "Guest"):
            frappe.set_user(user)
            for name, callback in (("bounded_van_lists", lambda: get_page("invoices")),
                                   ("company_monthly_sales", lambda: execute({}))):
                try:
                    callback()
                except (frappe.PermissionError, frappe.ValidationError):
                    denied.append(dict(user=user, route=name, disabled=True))
                else:
                    raise AssertionError("Disabled route was callable")
        assert not frappe.db.exists("Report", "Company Monthly Sales"), "Report unexpectedly registered"
        result = dict(site="retail-test.localhost", checks=denied, report_registered=False,
                      site_configuration_changed=False, native_records_modified=False)
    finally:
        frappe.db.rollback()
        frappe.destroy()
    result["core_integrity"] = compare(before, snapshot(root))
    path = directory / (stem + ".json")
    with path.open("x") as stream:
        json.dump(result, stream, indent=2)
    print(json.dumps(dict(evidence=str(path), **result)))
    assert result["core_integrity"]["unchanged"]


if __name__ == "__main__":
    main()
