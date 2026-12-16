"""Profitability uses signed base net revenue and current posted stock values."""
import frappe
from frappe.utils import flt


class ProfitabilityRows(list):
    """Carry request-local display inputs without adding report data fields."""
    def __init__(self):
        super().__init__()
        self._retail_identity_context = {"lookups": [], "items": {}}


def completed_report_payload(invoice):
    """Parse evidence once per transient report document, never across requests."""
    import json
    raw = invoice.get("custom_pos_completed_payload") or {}
    flags = getattr(invoice, "flags", None)
    cacheable = isinstance(flags, dict) and flags.get("_retail_report_input")
    if cacheable and flags.get("_retail_payload_source") is raw:
        return flags["_retail_payload_value"]
    try:
        value = json.loads(raw) if isinstance(raw, str) else raw
    except (TypeError, ValueError):
        value = {}
    if cacheable:
        flags["_retail_payload_source"] = raw
        flags["_retail_payload_value"] = value
    return value


def invoice_profitability(invoice, posted_item_costs, *, vat_accounts, promotion_discounts=None, offline_values=None):
    """Read submitted sales amounts in company currency, without rate fallbacks.

    Callers supply current posted costs keyed by invoice item, and the company's
    explicitly identified VAT accounts. Freight and other taxes are not VAT.
    Distributed discount is already the net (tax-exclusive) invoice reduction;
    adding the header discount as well would count it twice.
    Recorded POS promotion savings restore the pre-promotion reporting price;
    final revenue, VAT, payments and posted stock costs remain authoritative.
    """
    if invoice.get("doctype") not in ("Sales Invoice", "POS Invoice"):
        raise ValueError("Profitability accepts customer sales documents only")
    if invoice.get("docstatus") != 1:
        raise ValueError("Profitability accepts submitted documents only")
    items = invoice.get("items") or []
    taxes = invoice.get("taxes") or []
    source_documents = {}
    if offline_values is None:
        offline_values = offline_payload_values(invoice, source_documents=source_documents)
    net = sum(offline_values[i.get("name")].net_sales if i.get("name") in offline_values
              else flt(i.get("base_net_amount")) for i in items) if offline_values else flt(invoice.get("base_net_total"))
    result = frappe._dict(net_sales=net, gross_sales=0, discount=0,
                         sales_returns=-net if invoice.get("is_return") else 0,
                         vat=sum(flt(t.get("base_tax_amount_after_discount_amount"))
                                 for t in taxes if t.get("account_head") in vat_accounts),
                         revenue_status="Recorded", tax_status="Recorded", cost_status="Posted")
    if invoice.get("base_total_taxes_and_charges") is not None and abs(
        sum(flt(t.get("base_tax_amount_after_discount_amount")) for t in taxes)
        - flt(invoice.get("base_total_taxes_and_charges"))
    ) > 0.01:
        result.tax_status = "Recorded tax rows do not reconcile to header total taxes"
    if not invoice.get("is_return"):
        conversion = flt(invoice.get("conversion_rate")) or 1
        if promotion_discounts is None:
            promotion_discounts = invoice_promotion_discounts(invoice, source_documents=source_documents)
        promotion_discount = sum(v for k, v in promotion_discounts.items() if k not in offline_values) * conversion
        item_discount = sum(offline_values[i.get("name")].discount if i.get("name") in offline_values
                            else item_discount_value(i, conversion) for i in items)
        distributed = sum(flt(i.get("distributed_discount_amount")) * conversion for i in items if i.get("name") not in offline_values)
        if item_discount and not offline_values and any(t.get("included_in_print_rate") for t in taxes):
            result.gross_sales = result.discount = None
            result.revenue_status = "Tax-inclusive item discount lacks a verified net discount allocation"
        else:
            result.discount = item_discount + distributed + promotion_discount
            result.gross_sales = net + result.discount
    if offline_values and len(offline_values) == len(items):
        result.vat = sum(v.vat for v in offline_values.values())
        if not invoice.get("is_return"):
            result.discount = sum(flt(v.bill_discount) for v in offline_values.values())
            result.gross_sales = result.net_sales + result.discount + result.sales_returns
    if not offline_values and abs(sum(flt(i.get("base_net_amount")) for i in items) - net) > 0.01:
        result.revenue_status = "Invoice item net amounts do not reconcile to header net total"
        result.gross_sales = result.discount = None
    missing = [i.get("name") for i in items if posted_item_costs.get(i.get("name")) is None]
    result.cost_amount = None if missing or not items else sum(posted_item_costs[i.get("name")] for i in items)
    if result.cost_amount is None:
        result.cost_status = "No matched posted stock valuation: " + ", ".join(missing or ["no invoice items"])
    result.gross_profit, result.profit_percent = profit_values(net, result.cost_amount)
    if invoice.get("is_return"):
        result.profit_percent = None
    return result


def profit_values(net_sales, cogs):
    if net_sales is None or cogs is None:
        return None, None
    profit = flt(net_sales) - flt(cogs)
    return profit, profit / flt(net_sales) * 100 if net_sales else 0


def combined_source_status(rows):
    """Keep each distinct warning once, including after repeated grouping."""
    warnings = set()
    for row in rows:
        status = row.get("source_status")
        if status and status != "Recorded / Posted":
            warnings.update(message for message in status.split("; ")
                if message and message != "Recorded / Posted")
    return "; ".join(sorted(warnings)) or "Recorded / Posted"


def profitability_total(rows, label_field, revenue="net_sales", margin="profit_percent"):
    """Preserve unavailable inputs and calculate margin from aggregate amounts."""
    total = frappe._dict({label_field: frappe._("Total"), "is_total_row": 1})
    fields = [revenue, "cost_amount"]
    fields += ["gross_sales", "discount", "sales_returns", "vat", *VAT_INCLUSIVE_FIELDS]
    for field in fields:
        total[field] = (
            None if any(row.get(field) is None for row in rows)
            else sum(flt(row.get(field)) for row in rows)
        )
    if total.get("vat") is None:
        # Full invoices retain their trustworthy tax-row VAT even if per-item allocation is unknown.
        from collections import defaultdict
        invoices = defaultdict(list)
        for row in rows:
            invoices[(row.get("voucher_type"), row.get("invoice_no"))].append(row)
        if invoices and all(group[0].get("invoice_item_count") == len(group) for group in invoices.values()):
            total.vat = sum(flt(group[0].get("invoice_vat")) for group in invoices.values())
    total.source_status = combined_source_status(rows)
    total.gross_profit, total[margin] = profit_values(total[revenue], total.cost_amount)
    return total


def set_profit(row, revenue="net_sales", margin="profit_percent"):
    if row.get("missing_cost_rows"):
        row.cost_amount = None
    row.gross_profit, row[margin] = profit_values(row.get(revenue), row.get("cost_amount"))


def sales_cost_join(*, scoped=False):
    # Aggregate split SLEs before joining. Delivery costs are allocated in stock UOM.
    scope = "and voucher_no in %(cost_vouchers)s" if scoped else ""
    return """
    left join (
        select voucher_type, voucher_no, voucher_detail_no,
            sum(-stock_value_difference) cost_amount, sum(actual_qty) actual_qty
        from `tabStock Ledger Entry`
        where is_cancelled = 0 {scope}
        group by voucher_type, voucher_no, voucher_detail_no
    ) posted_cost on posted_cost.voucher_type = case when si.update_stock = 1
        then 'Sales Invoice' else 'Delivery Note' end
        and posted_cost.voucher_no = case when si.update_stock = 1
            then si.name else sii.delivery_note end
        and posted_cost.voucher_detail_no = case when si.update_stock = 1
            then sii.name else sii.dn_detail end
    """.format(scope=scope)


def sales_cost_sql():
    return """case when si.update_stock = 1 then posted_cost.cost_amount
        when si.is_return = 1 and posted_cost.actual_qty <= 0 then null
        when not exists (select 1 from `tabDelivery Note` dn
            where dn.name = sii.delivery_note and dn.docstatus = 1) then null
        else posted_cost.cost_amount * sii.stock_qty / nullif(-posted_cost.actual_qty, 0)
        end"""


VALUE_FIELDS = ("gross_sales", "discount", "sales_returns", "net_sales", "vat", "cost_amount")
VAT_INCLUSIVE_FIELDS = ("gross_sales_incl_vat", "discount_incl_vat", "net_sales_incl_vat")


def set_vat_inclusive_sales(row, precision=2):
    """Use recorded item VAT before grouping across different VAT rates.

    A zero net sale cannot establish VAT on a nonzero discount. Unknown
    allocations remain blank rather than assuming a current master tax rate.
    """
    net, vat, discount = row.get("net_sales"), row.get("vat"), row.get("discount")
    row.net_sales_incl_vat = flt(net + vat, precision) if net is not None and vat is not None else None
    row.discount_incl_vat = None
    if discount == 0:
        row.discount_incl_vat = 0
    elif discount is not None and vat is not None and net:
        row.discount_incl_vat = flt(discount * (1 + vat / net), precision)
    row.gross_sales_incl_vat = None
    if row.get("gross_sales") == 0:
        row.gross_sales_incl_vat = 0
    elif row.get("gross_sales") is not None and row.net_sales_incl_vat is not None and row.discount_incl_vat is not None:
        row.gross_sales_incl_vat = flt(row.net_sales_incl_vat + row.discount_incl_vat, precision)


def profitability_columns(columns=()):
    """One presentation contract, including explicit source discrepancies."""
    replaced = set(VALUE_FIELDS + VAT_INCLUSIVE_FIELDS) | {"net_amount", "sales_amount", "return_amount",
        "gross_profit", "margin_percent", "profit_percent", "cost_status", "source_status"}
    result = [c for c in columns if c["fieldname"] not in replaced]
    for field, label in zip(VALUE_FIELDS + ("gross_profit", "profit_percent"),
            ("Gross Sales", "Discount", "Sales Returns", "Net Sales", "VAT", "COGS",
             "Gross Profit", "Gross Profit Margin %")):
        result.append(dict(fieldname=field, label=frappe._(label),
            fieldtype="Percent" if field == "profit_percent" else "Currency", width=145))
        if field in ("gross_sales", "net_sales"):
            result.append(dict(fieldname=field + "_incl_vat", label=frappe._(label + " Incl. VAT"),
                fieldtype="Currency", width=180))
    result.append(dict(fieldname="source_status", label=frappe._("Source Status"), fieldtype="Data", width=350))
    return result


def recorded_vat_accounts(company):
    # Explicit VAT-labelled ledger accounts; never treat every Tax account as VAT.
    return set(frappe.get_all("Account", filters={"company": company,
        "account_type": "Tax", "account_name": ["like", "%VAT%"]}, pluck="name"))


def posted_costs(doc):
    flags = getattr(doc, "flags", None)
    if isinstance(flags, dict) and "_retail_report_costs" in flags:
        return flags["_retail_report_costs"]
    if doc.doctype == "Sales Invoice":
        vouchers = tuple(sorted({doc.name} | {
            item.delivery_note for item in doc.items if item.get("delivery_note")
        }))
        rows = frappe.db.sql(f"""select sii.name, {sales_cost_sql()} cost
            from `tabSales Invoice` si join `tabSales Invoice Item` sii on sii.parent=si.name
            {sales_cost_join(scoped=True)} where si.name=%(invoice)s""",
            {"invoice": doc.name, "cost_vouchers": vouchers}, as_dict=True)
    else:
        from retail.retail_app.report.pos_report_utils import pos_cost_joins
        rows = frappe.db.sql(f"""select pii.name,
            coalesce(consolidated_cost.cost_amount,direct_cost.cost_amount) cost
            from `tabPOS Invoice` pi join `tabPOS Invoice Item` pii on pii.parent=pi.name
            {pos_cost_joins(scoped=True)} where pi.name=%(pos_invoice)s""",
            {"pos_invoice": doc.name, "consolidated_invoice": doc.get("consolidated_invoice") or ""},
            as_dict=True)
    return {r.name: r.cost for r in rows}


def bulk_posted_costs(documents):
    """One filtered cost query per batch, preserving the single-invoice rules."""
    if not documents:
        return {}
    doctype = documents[0].doctype
    if doctype not in ("POS Invoice", "Sales Invoice") or any(d.doctype != doctype for d in documents):
        raise ValueError("Cost batches require one supported invoice type")
    names = tuple(doc.name for doc in documents)
    if doctype == "POS Invoice":
        from retail.retail_app.report.pos_report_utils import pos_cost_joins
        values = {"pos_invoices": names, "consolidated_invoices": tuple(sorted({
            doc.get("consolidated_invoice") for doc in documents if doc.get("consolidated_invoice")
        })) or ("",)}
        rows = frappe.db.sql(f"""select pii.name,
            coalesce(consolidated_cost.cost_amount,direct_cost.cost_amount) cost
            from `tabPOS Invoice` pi join `tabPOS Invoice Item` pii on pii.parent=pi.name
            {pos_cost_joins(batch=True)} where pi.name in %(pos_invoices)s""", values, as_dict=True)
    else:
        values = {"invoices": names, "cost_vouchers": tuple(sorted(set(names) | {
            item.delivery_note for doc in documents for item in doc.items if item.get("delivery_note")
        }))}
        rows = frappe.db.sql(f"""select sii.name, {sales_cost_sql()} cost
            from `tabSales Invoice` si join `tabSales Invoice Item` sii on sii.parent=si.name
            {sales_cost_join(scoped=True)} where si.name in %(invoices)s""", values, as_dict=True)
    return {r.name: r.cost for r in rows}


def prime_status_memo(documents, memo):
    vouchers = tuple(sorted({doc.get("consolidated_invoice") if doc.doctype == "POS Invoice"
        else doc.name for doc in documents} - {None, ""}))
    if not vouchers:
        return
    missing_gl = tuple(v for v in vouchers if ("gl", v) not in memo)
    if missing_gl:
        active = set(frappe.get_all("GL Entry", filters={"voucher_type": "Sales Invoice",
            "voucher_no": ["in", missing_gl], "is_cancelled": 0}, pluck="voucher_no",
            group_by="voucher_no", limit_page_length=0))
        for voucher in missing_gl:
            memo[("gl", voucher)] = voucher in active
    missing_links = tuple(v for v in vouchers if ("linked", v) not in memo)
    if documents[0].doctype == "POS Invoice" and missing_links:
        links = frappe.get_all("Sales Invoice Item", filters={"parent": ["in", missing_links]},
            fields=["parent", "pos_invoice_item"], limit_page_length=0)
        for voucher in missing_links:
            memo[("linked", voucher)] = set()
        for link in links:
            memo[("linked", link.parent)].add(link.pos_invoice_item)
    stock_vouchers = tuple(doc.name for doc in documents if doc.doctype == "Sales Invoice"
        and doc.get("update_stock") and ("stock_gl", doc.name) not in memo)
    if stock_vouchers:
        costs = frappe.db.sql("""select g.voucher_no, sum(g.credit-g.debit) cost
            from `tabGL Entry` g join `tabAccount` a on a.name=g.account
            where g.voucher_type='Sales Invoice' and g.voucher_no in %s and g.is_cancelled=0
            and a.account_type='Stock' group by g.voucher_no""", (stock_vouchers,), as_dict=True)
        for voucher in stock_vouchers:
            memo[("stock_gl", voucher)] = None
        for row in costs:
            memo[("stock_gl", row.voucher_no)] = row.cost


def iter_report_inputs(documents, memo, batch_size=1000, *, identity_context=None):
    from itertools import islice
    iterator = iter(documents)
    while batch := list(islice(iterator, batch_size)):
        costs = bulk_posted_costs(batch)
        prime_status_memo(batch, memo)
        sources = {}
        if batch[0].doctype == "Sales Invoice":
            references = sorted({item.get("pos_invoice") for doc in batch for item in doc.items
                if item.get("pos_invoice")})
            sources = {doc.name: doc for doc in iter_report_invoices("POS Invoice", references)}
        for doc in batch:
            doc.flags["_retail_report_costs"] = {item.name: costs[item.name]
                for item in doc.items if item.name in costs}
            doc.flags["_retail_report_sources"] = sources
        if identity_context is not None:
            from retail.transaction_identity import IdentityLookup, payload_items
            loaded = {(doc.doctype, doc.name): doc for doc in [*batch, *sources.values()]}
            identity_context["lookups"].append(IdentityLookup(
                {(doc.doctype, doc.name) for doc in batch}, documents=loaded,
                payloads={ref: payload_items(completed_report_payload(doc)) for ref, doc in loaded.items()},
                items=identity_context["items"]))
        for doc in batch:
            yield doc


def source_status(doc, values, *, memo=None):
    # One report calculation owns this cache; never reuse across requests/reposts.
    def read(key, loader):
        if memo is None:
            return loader()
        if key not in memo:
            memo[key] = loader()
        return memo[key]

    messages = [values[k] for k in ("revenue_status", "tax_status", "cost_status")
                if values[k] not in ("Recorded", "Posted")]
    voucher = doc.get("consolidated_invoice") if doc.doctype == "POS Invoice" else doc.name
    if voucher and not read(("gl", voucher), lambda: frappe.db.exists("GL Entry", {
            "voucher_type": "Sales Invoice", "voucher_no": voucher, "is_cancelled": 0})):
        messages.append("No active GL for " + voucher)
    if doc.doctype == "POS Invoice" and voucher:
        linked = read(("linked", voucher), lambda: set(frappe.get_all("Sales Invoice Item",
            filters={"parent": voucher}, pluck="pos_invoice_item")))
        if any(i.name not in linked for i in doc.items):
            messages.append("Stale or unmatched POS consolidation link: " + voucher)
    item_codes = tuple(sorted({i.item_code for i in doc.items}))
    warehouses = tuple(sorted({i.warehouse for i in doc.items if i.warehouse}))
    if item_codes and warehouses:
        if memo is not None:
            pending = matching_report_reposts(doc.company, item_codes, warehouses, memo)
        else:
            pending = frappe.db.sql("""select distinct r.name, r.status
            from `tabRepost Item Valuation` r
            left join `tabStock Ledger Entry` base on base.voucher_type=r.voucher_type and base.voucher_no=r.voucher_no
            where r.company=%s and r.docstatus=1 and r.status in ('Queued','In Progress','Failed')
            and ((r.item_code in %s and r.warehouse in %s)
                or (base.item_code in %s and base.warehouse in %s))""",
                (doc.company, item_codes, warehouses, item_codes, warehouses), as_dict=True)
        messages.extend("Stock repost " + r.status + ": " + r.name for r in pending)
    if voucher and doc.doctype == "Sales Invoice" and doc.get("update_stock") and values.cost_amount is not None:
        gl_cost = read(("stock_gl", voucher), lambda: frappe.db.sql("""select sum(g.credit-g.debit)
            from `tabGL Entry` g join `tabAccount` a on a.name=g.account
            where g.voucher_type='Sales Invoice' and g.voucher_no=%s and g.is_cancelled=0
            and a.account_type='Stock'""", voucher)[0][0])
        if gl_cost is not None and abs(flt(gl_cost)-values.cost_amount) > .011:
            messages.append("Posted SLE COGS differs from stock GL: " + voucher)
    return "; ".join(messages) or "Recorded / Posted"


def matching_report_reposts(company, item_codes, warehouses, memo):
    """Index pending repost pairs once per company in this calculation only."""
    key = ("company_reposts", company)
    if key not in memo:
        entries = frappe.db.sql("""select r.name, r.status,
            r.item_code, r.warehouse, base.item_code base_item, base.warehouse base_warehouse
            from `tabRepost Item Valuation` r
            left join `tabStock Ledger Entry` base
                on base.voucher_type=r.voucher_type and base.voucher_no=r.voucher_no
            where r.company=%s and r.docstatus=1
                and r.status in ('Queued','In Progress','Failed')""", company, as_dict=True)
        pairs = {}
        identities = {}
        for entry in entries:
            identity = (entry.name, entry.status)
            if identity not in identities:
                identities[identity] = len(identities)
            for pair in ((entry.item_code, entry.warehouse),
                         (entry.base_item, entry.base_warehouse)):
                if all(pair):
                    pairs.setdefault(pair, set()).add(identity)
        memo[key] = pairs, identities
    pairs, identities = memo[key]
    matches = set()
    for code in item_codes:
        for warehouse in warehouses:
            matches.update(pairs.get((code, warehouse), ()))
    return [frappe._dict(name=name, status=status)
            for name, status in sorted(matches, key=identities.__getitem__)]


def offline_payload_values(invoice, *, source_documents=None):
    """Read saved POS amounts without reconstructing terminal financial facts."""
    import json
    import math

    items = invoice.get("items") or []
    source_documents = source_documents if source_documents is not None else {}
    if invoice.get("doctype") == "Sales Invoice":
        sources = {}
        for item in items:
            name = item.get("pos_invoice")
            if name and item.get("pos_invoice_item") and name not in sources:
                if name not in source_documents:
                    source_documents[name] = frappe.get_doc("POS Invoice", name)
                original = source_documents[name]
                sources[name] = offline_payload_values(original) if original.docstatus == 1 else {}
        return {item.get("name"): sources[item.pos_invoice][item.pos_invoice_item]
                for item in items if item.get("pos_invoice") in sources
                and item.get("pos_invoice_item") in sources[item.pos_invoice]}
    if invoice.get("doctype") != "POS Invoice" or invoice.get("pos_sync_source") != "Offline POS":
        return {}
    payload = completed_report_payload(invoice)
    if not isinstance(payload, dict) or not isinstance(payload.get("items"), list):
        return {}
    result = {}
    for item in items:
        position = item.get("idx")
        if not isinstance(position, int) or not 1 <= position <= len(payload["items"]):
            continue
        line = payload["items"][position - 1]
        if not isinstance(line, dict) or line.get("item_code") != item.get("item_code"):
            continue
        if line.get("vat_amount", line.get("tax_amount")) is None:
            continue
        try:
            net = float(line["net_amount"])
            vat = float(line.get("vat_amount", line.get("tax_amount", 0)))
            discount = float(line.get("discount_amount") or 0)
            amount = float(line["amount"])
            if not all(math.isfinite(v) for v in (net, vat, discount, amount)):
                continue
        except (KeyError, TypeError, ValueError, OverflowError):
            continue
        sign = -1 if invoice.get("is_return") else 1
        result[item.get("name")] = frappe._dict(
            net_sales=sign * abs(net), vat=sign * abs(vat),
            amount=sign * abs(amount), discount=discount, discount_incl_vat=discount,
            # Header summaries are attached once, never distributed into items.
            bill_discount=payload.get("discount_amount", 0) if position == 1 else 0,
            bill_total=payload.get("grand_total") if position == 1 else 0,
            cashier_discount_amount=line.get("discount_amount", 0),
            promotion_discount_amounts=[a.get("promotion_discount_amount")
                for a in line.get("applied_promotions", []) if isinstance(a, dict)
                and a.get("promotion_discount_amount") is not None])
    return result


def invoice_promotion_discounts(invoice, *, source_documents=None):
    """Read immutable POS evidence, including exact consolidated item links.

    Values are per-line totals excluding VAT in invoice currency. Nothing is
    inferred from current Item prices or written back to submitted documents.
    """
    import json
    from retail.promotions.history import discounts_by_item_row

    items = invoice.get("items") or []
    if invoice.get("doctype") == "POS Invoice":
        if invoice.get("pos_sync_source") != "Offline POS":
            return {}
        payload = completed_report_payload(invoice)
        precision = invoice.precision("net_total") if callable(getattr(invoice, "precision", None)) else 2
        by_row = discounts_by_item_row(payload, precision=precision or 2)
        result = {}
        for item in items:
            position = item.get("idx")
            if position not in by_row:
                continue
            # The saved position must still identify the same sold item.
            if item.get("item_code") == payload["items"][position - 1].get("item_code"):
                result[item.get("name")] = by_row[position]
        return result
    if invoice.get("doctype") != "Sales Invoice":
        return {}
    references = {item.get("pos_invoice") for item in items
        if item.get("pos_invoice") and item.get("pos_invoice_item")}
    by_invoice = {}
    source_documents = source_documents if source_documents is not None else {}
    for name in references:
        if name not in source_documents:
            source_documents[name] = frappe.get_doc("POS Invoice", name)
        original = source_documents[name]
        by_invoice[name] = invoice_promotion_discounts(original) if original.docstatus == 1 else {}
    return {item.get("name"): by_invoice[item.pos_invoice][item.pos_invoice_item]
        for item in items if item.get("pos_invoice") in by_invoice
        and item.get("pos_invoice_item") in by_invoice[item.pos_invoice]}


def invoice_rows(doc, *, vat_accounts_by_company=None, status_memo=None):
    """Allocate persisted invoice fields to items, preserving header reconciliation.

    VAT uses ERPNext's persisted item-wise tax details, in company currency.
    Unknown item allocation remains unavailable instead of guessing a tax rate.
    """
    import json
    costs = posted_costs(doc)
    # The caller owns this memo for one calculation only. Standalone callers
    # and unexpected company/memo values retain the normal lookup path.
    if isinstance(vat_accounts_by_company, dict) and isinstance(doc.company, str):
        if doc.company not in vat_accounts_by_company:
            vat_accounts_by_company[doc.company] = recorded_vat_accounts(doc.company)
        accounts = vat_accounts_by_company[doc.company]
    else:
        accounts = recorded_vat_accounts(doc.company)
    flags = getattr(doc, "flags", None)
    source_documents = flags.get("_retail_report_sources", {}) if isinstance(flags, dict) else {}
    promotion_discounts = invoice_promotion_discounts(doc, source_documents=source_documents)
    offline_values = offline_payload_values(doc, source_documents=source_documents)
    values = invoice_profitability(doc, costs, vat_accounts=accounts,
        promotion_discounts=promotion_discounts, offline_values=offline_values)
    status = source_status(doc, values, memo=status_memo)
    conversion = flt(doc.conversion_rate) or 1
    vat_by_code = {}
    allocation_ok = True
    for tax in doc.taxes:
        if tax.account_head not in accounts:
            continue
        details = json.loads(tax.item_wise_tax_detail or "{}")
        if abs(sum(flt(v[1]) * conversion for v in details.values()) -
               flt(tax.base_tax_amount_after_discount_amount)) > 0.011:
            allocation_ok = False
        for code, detail in details.items():
            vat_by_code[code] = vat_by_code.get(code, 0) + flt(detail[1]) * conversion
    code_totals = {}
    for item in doc.items:
        code_totals[item.item_code] = code_totals.get(item.item_code, 0) + flt(item.base_net_amount)
    rows = []
    for item in doc.items:
        row = frappe._dict({k: doc.get(k) for k in
            ("company", "posting_date", "posting_time", "customer", "customer_name", "is_return", "status", "pos_profile")})
        row.update({k: item.get(k) for k in ("item_code", "item_name", "item_group", "brand", "warehouse", "uom", "stock_uom",
                                             "barcode", "serial_no", "batch_no", "serial_and_batch_bundle")})
        row.update(invoice_no=doc.name, sales_invoice=doc.get("consolidated_invoice") if doc.doctype == "POS Invoice" else doc.name,
            pos_invoice=doc.name if doc.doctype == "POS Invoice" else None,
            invoice_item=item.name, invoice_item_count=len(doc.items), invoice_vat=values.vat,
            voucher_type=doc.doctype, voucher_no=doc.name,
            branch=doc.get("pos_branch") or doc.get("branch"),
            counter=doc.get("pos_counter") if doc.doctype == "POS Invoice" else doc.get("custom_counter"),
            cashier=doc.get("pos_cashier") or doc.owner, cashier_employee=doc.get("pos_cashier_employee"),
            terminal_id=doc.get("pos_terminal_id"), van=doc.get("custom_van"),
            van_session=doc.get("custom_van_session"), driver=doc.get("custom_driver"), driver_name=doc.get("custom_driver_name"),
            net_sales=flt(item.base_net_amount), cost_amount=costs.get(item.name),
            qty=flt(item.stock_qty), net_qty=flt(item.stock_qty), items_sold=flt(item.stock_qty),
            sold_qty=0 if doc.is_return else flt(item.stock_qty),
            return_qty=-flt(item.stock_qty) if doc.is_return else 0,
            transaction_type="Return" if doc.is_return else "Sale", source_status=status)
        row.discount = (item_discount_value(item, conversion)
            + flt(item.distributed_discount_amount) * conversion
            + promotion_discounts.get(item.name, 0) * conversion)
        if item.name in offline_values:
            row.net_sales = offline_values[item.name].net_sales
            row.discount = offline_values[item.name].discount
        row.gross_sales = row.net_sales + row.discount if row.discount is not None else None
        row.sales_returns = 0
        if doc.is_return:
            row.gross_sales = row.discount = 0
            row.sales_returns = -row.net_sales
        if values.gross_sales is None:
            row.gross_sales = row.discount = None
        denominator = code_totals[item.item_code]
        row.vat = (vat_by_code.get(item.item_code, 0) * row.net_sales / denominator
                   if denominator else 0) if allocation_ok else None
        if len(doc.items) == 1:
            row.vat = values.vat
        if item.name in offline_values:
            row.vat = offline_values[item.name].vat
        if row.vat is None:
            row.source_status += "; VAT item allocation does not reconcile"
        precision = doc.precision("base_net_total") if callable(getattr(doc, "precision", None)) else 2
        set_vat_inclusive_sales(row, precision=precision if precision is not None else 2)
        if item.name in offline_values:
            raw = offline_values[item.name]
            row.cashier_discount_amount = raw.cashier_discount_amount
            # Keep each application amount, including multiple promotions, intact.
            row.promotion_discount_amounts = ", ".join(str(v) for v in raw.promotion_discount_amounts)
            row.discount_incl_vat = 0 if doc.is_return else flt(raw.discount_incl_vat, precision if precision is not None else 2)
            row.gross_sales = 0 if doc.is_return else row.net_sales + flt(raw.cashier_discount_amount)
            row.gross_sales_incl_vat = 0 if doc.is_return else row.gross_sales + row.vat
            row.net_sales_incl_vat = raw.amount
            row.discount = 0 if doc.is_return else raw.cashier_discount_amount
            row.discount_incl_vat = row.discount
            row.bill_discount = raw.bill_discount
            row.bill_total = raw.bill_total
        if doc.doctype == "Sales Invoice" and item.get("pos_invoice"):
            original = source_documents.get(item.pos_invoice)
            dimensions = (frappe._dict({field: original.get(field) for field in
                ("pos_branch", "pos_counter", "pos_cashier", "pos_cashier_employee")}) if original is not None
                else frappe.db.get_value("POS Invoice", item.pos_invoice,
                    ["pos_branch", "pos_counter", "pos_cashier", "pos_cashier_employee"], as_dict=True))
            if dimensions:
                row.branch, row.counter = dimensions.pos_branch, dimensions.pos_counter
                row.cashier, row.cashier_employee = dimensions.pos_cashier, dimensions.pos_cashier_employee
        row.net_rate = flt(item.base_net_rate)
        row.gross_profit, row.profit_percent = profit_values(row.net_sales, row.cost_amount)
        if doc.is_return:
            row.profit_percent = None
        # Header measures are attached once, never multiplied by item joins.
        row.paid_amount = flt(doc.base_paid_amount) if item.idx == 1 else 0
        row.outstanding_amount = flt(doc.outstanding_amount) * conversion if item.idx == 1 else 0
        rows.append(row)
    # Exact invoice VAT remains trustworthy even when item allocation is unavailable.
    return rows


def load_dashboard_invoice(doctype, name):
    """Read calculation inputs only, after permission-aware invoice selection.

    These transient documents must never be saved: unrelated child tables are
    intentionally absent. Keep normal document loading for all report callers.
    """
    if doctype not in ("Sales Invoice", "POS Invoice"):
        return frappe.get_doc(doctype, name)
    data = frappe.db.get_value(doctype, name, "*", as_dict=True, order_by=None)
    if not data:
        return frappe.get_doc(doctype, name)  # Preserve normal missing-document errors.
    data["doctype"] = doctype
    meta = frappe.get_meta(doctype)
    for fieldname in ("items", "taxes"):
        field = meta.get_field(fieldname)
        if not field or not field.options:
            return frappe.get_doc(doctype, name)
        data[fieldname] = frappe.db.get_values(field.options,
            {"parent": str(name), "parenttype": doctype, "parentfield": fieldname},
            "*", as_dict=True, order_by="idx asc") or []
    return frappe.get_doc(data)


def report_input_fields(doctype, kind):
    """Read calculation/evidence fields, not unrelated invoice columns."""
    wanted = {
        "header": """name owner creation modified docstatus idx company currency
            conversion_rate posting_date posting_time customer customer_name status
            pos_profile is_return return_against update_stock consolidated_invoice
            pos_sync_source custom_pos_completed_payload set_warehouse
            base_net_total net_total base_total total base_grand_total grand_total
            base_total_taxes_and_charges total_taxes_and_charges
            base_paid_amount paid_amount outstanding_amount discount_amount base_discount_amount
            pos_branch branch pos_counter custom_counter pos_cashier pos_cashier_employee
            pos_terminal_id custom_van custom_van_session custom_driver custom_driver_name""",
        "items": """name owner creation modified docstatus idx parent parenttype parentfield
            item_code item_name item_group brand warehouse uom stock_uom barcode serial_no
            batch_no serial_and_batch_bundle qty stock_qty conversion_factor
            rate base_rate net_rate base_net_rate amount base_amount net_amount base_net_amount
            price_list_rate base_price_list_rate discount_amount discount_percentage
            distributed_discount_amount is_free_item pos_invoice pos_invoice_item delivery_note dn_detail
            custom_retail_transaction_identity""",
        "taxes": """name owner creation modified docstatus idx parent parenttype parentfield
            account_head included_in_print_rate item_wise_tax_detail
            base_tax_amount_after_discount_amount tax_amount_after_discount_amount""",
    }[kind].split()
    # Existing columns can survive removed DocFields. The former SELECT * read
    # those values too, so retain them when calculations still reference them.
    columns = set(frappe.db.get_table_columns(doctype))
    return [field for field in wanted if field in columns]


def iter_report_invoices(doctype, names, batch_size=1000):
    """Load only calculation inputs for already permission-selected invoices.

    These transient documents must never be saved. Keep payloads and child
    ordering intact; unrelated payment/schedule child tables are not needed.
    """
    if not names:
        return
    if doctype not in ("Sales Invoice", "POS Invoice"):
        for name in names:
            yield frappe.get_doc(doctype, name)
        return
    meta = frappe.get_meta(doctype)
    children = [(fieldname, meta.get_field(fieldname).options) for fieldname in ("items", "taxes")]
    header_fields = report_input_fields(doctype, "header")
    child_fields = {fieldname: report_input_fields(childtype, fieldname) for fieldname, childtype in children}
    for offset in range(0, len(names), batch_size):
        batch = names[offset:offset + batch_size]
        headers = {row.name: row for row in frappe.get_all(doctype,
            filters={"name": ["in", batch]}, fields=header_fields, limit_page_length=0)}
        for fieldname, childtype in children:
            for data in headers.values():
                data[fieldname] = []
            for row in frappe.get_all(childtype, filters={"parent": ["in", batch],
                    "parenttype": doctype, "parentfield": fieldname}, fields=child_fields[fieldname],
                    order_by="parent, idx", limit_page_length=0):
                if row.parent in headers:
                    headers[row.parent][fieldname].append(row)
        for name in batch:
            if name not in headers:
                # Preserve native missing-document errors for concurrent deletion.
                yield frappe.get_doc(doctype, name)
            else:
                headers[name]["doctype"] = doctype
                doc = frappe.get_doc(headers[name])
                doc.flags["_retail_report_input"] = True
                yield doc


def profitability_rows(filters=None, doctype="Sales Invoice", *, van=False, dashboard=False, trading_only=False):
    from frappe.utils import getdate
    filters = frappe._dict(filters or {})
    conditions = {"docstatus": 1}
    # Opt in at trading report boundaries; POS, van and dashboard callers keep their scope.
    if trading_only:
        if doctype != "Sales Invoice":
            frappe.throw("Trading reports require Sales Invoice")
        conditions.update(is_pos=0, is_consolidated=0)
    for key in ("company", "customer", "pos_profile"):
        if filters.get(key):
            conditions[key] = filters[key]
    conditions["posting_date"] = ["between", [filters.get("from_date") or getdate(), filters.get("to_date") or getdate()]]
    mapping = {"counter": "pos_counter" if doctype == "POS Invoice" else "custom_counter",
               "branch": "pos_branch" if doctype == "POS Invoice" else "branch",
               "cashier": "pos_cashier" if doctype == "POS Invoice" else "owner",
               "cashier_employee": "pos_cashier_employee", "shift": "pos_cashier_shift",
               "pos_invoice": "name", "sales_invoice": "name", "van": "custom_van",
               "van_session": "custom_van_session", "driver": "custom_driver"}
    for key, field in mapping.items():
        if filters.get(key):
            if doctype == "Sales Invoice" and key in ("branch", "counter", "cashier", "cashier_employee"):
                continue  # Filter resolved original POS dimensions below.
            if not frappe.get_meta(doctype).has_field(field) and field not in ("name", "owner"):
                frappe.throw(f"{doctype} does not support the {key} filter")
            conditions[field] = filters[key]
    if van:
        conditions["custom_is_van_sale"] = 1
        from retail.van_assignment import is_operator
        if is_operator():
            sessions = frappe.get_all("Van Session", filters={"custom_salesperson": frappe.session.user}, pluck="name")
            if filters.get("van_session") and filters.van_session not in sessions:
                return []
            conditions["custom_van_session"] = ["in", sessions]
    if filters.get("status") == "Cancelled":
        return []
    if filters.get("status") == "Return":
        conditions["is_return"] = 1
    elif filters.get("status"):
        conditions["status"] = filters.status
    rows = [] if dashboard else ProfitabilityRows()
    vat_accounts_by_company = {}
    status_memo = {}
    names = frappe.get_list(doctype, filters=conditions, pluck="name", limit_page_length=0, order_by="posting_date desc, name")
    documents = (load_dashboard_invoice(doctype, name) for name in names) if dashboard else iter_report_invoices(doctype, names)
    for doc in iter_report_inputs(documents, status_memo,
            identity_context=getattr(rows, "_retail_identity_context", None)):
        for row in invoice_rows(doc, vat_accounts_by_company=vat_accounts_by_company, status_memo=status_memo):
            if all(not filters.get(k) or row.get(k) == filters[k] for k in ("item_code", "item_group", "warehouse", "brand", "branch", "counter", "cashier", "cashier_employee")):
                rows.append(row)
    return rows


def aggregate_profitability(rows, fields):
    from collections import defaultdict
    groups = defaultdict(list)
    for row in rows:
        groups[tuple(row.get(k) for k in fields)].append(row)
    result = []
    for key, members in groups.items():
        row = profitability_total(members, "_total")
        row.pop("_total", None)
        row.pop("is_total_row", None)
        row.update(dict(zip(fields, key)))
        for field in ("qty", "net_qty", "sold_qty", "return_qty", "items_sold", "paid_amount", "outstanding_amount",
                      "cash_amount", "card_amount", "other_payment_amount", "credit_sales", "credit_notes_issued",
                      "credit_notes_redeemed", "credit_notes_applied", "credit_notes_unresolved", "current_customer_outstanding"):
            if any(field in member for member in members):
                row[field] = sum(flt(m.get(field)) for m in members)
        for field in ("cashier_discount_amount", "promotion_discount_amounts"):
            if any(field in m for m in members):
                row[field] = ", ".join(str(m[field]) for m in members if field in m)
        if "item_code" not in fields and any("bill_discount" in m for m in members):
            row.discount = sum(flt(m.get("bill_discount")) if "bill_discount" in m else flt(m.discount) for m in members)
            row.discount_incl_vat = row.discount
            row.gross_sales = row.net_sales + row.discount + row.sales_returns
            row.gross_sales_incl_vat = row.gross_sales + row.vat if row.vat is not None else None
            if all(m.get("bill_total") is not None for m in members):
                row.net_sales_incl_vat = sum(flt(m.bill_total) for m in members)
        row.invoice_count = len({m.invoice_no for m in members if not m.is_return})
        row.return_count = len({m.invoice_no for m in members if m.is_return})
        row.item_count = len({m.item_code for m in members})
        row.average_bill_value = row.net_sales / row.invoice_count if row.invoice_count else 0
        row.source_status = combined_source_status(members)
        if all(m.is_return for m in members):
            row.profit_percent = None
        from retail.transaction_identity import packing_breakdown
        identities = [m for m in members if "retail_transaction_uom" in m]
        if identities:
            row.retail_packing_breakdown = packing_breakdown(identities)
        result.append(row)
    return result


def report_result(rows, columns, groups=None):
    from retail.report_transaction_identity import enrich_profitability_rows
    enrich_profitability_rows(rows)
    data = aggregate_profitability(rows, groups) if groups else rows
    if data:
        total = profitability_total(rows, next((c["fieldname"] for c in columns if c.get("fieldtype") in ("Data", "Link")), columns[0]["fieldname"]))
        if groups and "item_code" not in groups and any("bill_discount" in row for row in rows):
            total.discount = sum(flt(r.get("bill_discount")) if "bill_discount" in r else flt(r.discount) for r in rows)
            total.discount_incl_vat = total.discount
            total.gross_sales = total.net_sales + total.discount + total.sales_returns
            total.gross_sales_incl_vat = total.gross_sales + total.vat if total.vat is not None else None
            if all(r.get("bill_total") is not None for r in rows):
                total.net_sales_incl_vat = sum(flt(r.bill_total) for r in rows)
        total.source_status = combined_source_status(data)
        for field in ("cash_amount", "card_amount", "other_payment_amount", "credit_sales", "credit_notes_issued",
                      "credit_notes_redeemed", "credit_notes_applied", "credit_notes_unresolved", "current_customer_outstanding"):
            if any(field in row for row in rows):
                total[field] = sum(flt(row.get(field)) for row in rows)
        data.append(total)
    from retail.transaction_identity import append_columns, columns as identity_columns
    if any("retail_transaction_uom" in row for row in rows):
        columns = append_columns(columns, identity_columns(grouped=bool(groups)))
    columns = profitability_columns(columns)
    return columns, data, None, None, None, True


def item_discount_value(item, conversion):
    return (max(flt(item.get("discount_amount")), 0) * abs(flt(item.get("qty"))) * conversion
            if not item.get("is_free_item") and flt(item.get("rate")) else 0)
