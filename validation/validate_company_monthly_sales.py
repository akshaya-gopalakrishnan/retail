"""Read-only existing-fixture monthly aggregate/permission controls.

Does not create users/invoices, post financial writes or enable the report.
Missing representative data is reported explicitly, not synthesized as passed.
"""
import importlib.util
import json
from decimal import Decimal
from pathlib import Path
import sys
import time
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "performance-phase1/phase2"))
from guard import connect
from performance_core_integrity import snapshot, compare


def main():
    before = snapshot(ROOT)
    directory = HERE / "evidence"
    directory.mkdir(exist_ok=True)
    stem = "company-monthly-sales-" + uuid.uuid4().hex
    (directory / (stem + "-core-before.json")).write_text(json.dumps(before, sort_keys=True))
    spec = importlib.util.spec_from_file_location("monthly_sales_candidate", HERE.parent / "retail/company_sales_reporting.py")
    reader = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(reader)
    f = connect()
    result = dict(source="retained private native fixture", report_enabled=False,
                  concurrent_financial_writes_tested=False, large_dataset_tested=False,
                  native_company_modified=False, months=[])
    try:
        f.db.rollback()
        f.db.sql("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY")
        company = "Performance Synthetic"
        company_before = f.db.get_value("Company", company, "total_monthly_sales")
        for month in range(1, 13):
            date = f"2026-{month:02d}-15"
            start = time.monotonic()
            actual = reader.monthly_sales(company, month=date)
            seconds = time.monotonic() - start
            oracle = f.db.sql("""SELECT COALESCE(SUM(base_grand_total),0), COUNT(*),
                COALESCE(SUM(is_return),0) FROM `tabSales Invoice`
                WHERE company=%s AND docstatus=1 AND posting_date BETWEEN %s AND %s""",
                (company, actual["from_date"], actual["to_date"]))[0]
            assert Decimal(str(actual["total_monthly_sales"])) == Decimal(str(oracle[0]))
            result["months"].append(dict(month=date[:7], total=actual["total_monthly_sales"],
                submitted_count=oracle[1], returns=oracle[2], seconds=seconds, source_sum_exact=True))
        result["docstatus_inventory"] = f.db.sql("""SELECT docstatus,COUNT(*) count
            FROM `tabSales Invoice` WHERE company=%s GROUP BY docstatus""", company, as_dict=True)
        result["month_boundary_inventory"] = f.db.sql("""SELECT posting_date,docstatus,
            COUNT(*) count, SUM(base_grand_total) total FROM `tabSales Invoice`
            WHERE company=%s AND YEAR(posting_date)=2026
            AND (DAY(posting_date)=1 OR posting_date=LAST_DAY(posting_date))
            GROUP BY posting_date,docstatus ORDER BY posting_date,docstatus""", company, as_dict=True)
        users = f.db.sql("""SELECT DISTINCT u.name FROM tabUser u JOIN `tabHas Role` r ON r.parent=u.name
            WHERE u.enabled=1 AND u.user_type='System User' AND u.name NOT IN ('Administrator','Guest')
            AND r.role IN ('Accounts User','Accounts Manager','Sales User','Sales Manager')
            ORDER BY u.name LIMIT 10""", as_dict=True)
        result["restricted_users"] = []
        for user in users:
            f.set_user(user.name)
            try:
                actual = reader.monthly_sales(company, month="2026-12-15")
                total, count, after = Decimal(0), 0, ""
                while True:
                    page = f.get_list("Sales Invoice", filters=dict(company=company, docstatus=1,
                        posting_date=["between", [actual["from_date"], actual["to_date"]]], name=[">", after]),
                        fields=["name", "base_grand_total"], order_by="name", limit_page_length=500)
                    for row in page:
                        total += Decimal(str(row.base_grand_total))
                    count += len(page)
                    if len(page) < 500:
                        break
                    after = page[-1].name
                assert Decimal(str(actual["total_monthly_sales"])) == total
                result["restricted_users"].append(dict(user=user.name, allowed=True, visible_count=count,
                    visible_invoice_sum_exact=True))
            except f.PermissionError:
                result["restricted_users"].append(dict(user=user.name, allowed=False))
        f.set_user("Guest")
        try:
            reader.monthly_sales(company, month="2026-12-15")
        except f.PermissionError:
            result["guest_denied"] = True
        else:
            raise AssertionError("Guest was allowed")
        f.set_user("Administrator")
        company_after = f.db.get_value("Company", company, "total_monthly_sales")
        assert company_before == company_after
        result.update(native_company_before=company_before, native_company_after=company_after,
                      snapshot_read_only=True, non_admin_user_data_available=bool(users),
                      row_restricted_visibility_demonstrated=False,
                      large_dataset_rows=sum(int(r["count"]) for r in result["docstatus_inventory"]))
    finally:
        f.db.rollback()
        f.destroy()
    result["core_integrity"] = compare(before, snapshot(ROOT))
    path = directory / (stem + ".json")
    with path.open("x") as stream:
        json.dump(result, stream, indent=2, default=str)
    print(json.dumps(dict(evidence=str(path), **result), default=str))
    assert result["core_integrity"]["unchanged"]


if __name__ == "__main__":
    main()
