"""Explicit, audited PR/PI updates of maintained Item Master rates.

Master rates use company currency and stock UOM. VAT is recalculated from the
Item's respective tax template, so subsequent Item saves preserve the values.
Cancellation restores unchanged defaults using Retail Item Rate Audit snapshots.
"""

import frappe
from frappe.utils import flt

from retail.domains.item import rate_audit


def update_purchase_master_rates(doc):
	if not flt(doc.get("custom_update_item_master_rates")) or doc.get("is_return"):
		return
	rate_audit._require_price_manager()
	for row in doc.get("items") or []:
		if not row.get("item_code") or flt(row.get("qty")) <= 0:
			continue
		item = frappe.get_doc("Item", row.item_code)
		factor = _factor(item, row.get("uom"), row.get("conversion_factor"))
		# Zero is meaningful (free goods); never fall back to the undiscounted rate.
		rate = row.get("base_net_rate")
		if rate is None:
			rate = flt(row.get("net_rate")) * _currency_factor(doc, doc.get("currency"))
		_apply(doc, row, item, "Purchase", flt(rate) / factor, row.get("uom"), factor)


def update_selling_master_rate(doc, row, item, requests):
	if not flt(doc.get("custom_update_item_master_rates")) or doc.get("is_return"):
		return
	rate_audit._require_price_manager()
	# An explicit stock-UOM price takes precedence over independent packing prices.
	uom = item.stock_uom if flt(requests.get(item.stock_uom)) > 0 else row.get("uom")
	rate = flt(requests.get(uom))
	if rate <= 0:
		return
	factor = _factor(item, uom, row.get("conversion_factor") if uom == row.get("uom") else 1)
	currency = frappe.db.get_value("Price List", "Standard Selling", "currency")
	rate = rate * _currency_factor(doc, currency) / factor
	_apply(doc, row, item, "Selling", rate, uom, factor, packing_rates=requests)


def _factor(item, uom, factor):
	if not uom or uom == item.stock_uom:
		return 1
	factor = flt(factor)
	if factor <= 0:
		frappe.throw(f"Missing positive conversion factor for {item.name} / {uom}.")
	return factor


def _currency_factor(doc, currency):
	base_currency = frappe.db.get_value("Company", doc.company, "default_currency")
	if currency == base_currency:
		return 1
	if currency == doc.get("currency") and flt(doc.get("conversion_rate")) > 0:
		return flt(doc.conversion_rate)
	frappe.throw("Cannot convert the rate currency to the company's currency for Item Master.")


def _apply(doc, row, item, direction, net_rate, uom, factor, packing_rates=None):
	if net_rate <= 0:
		return
	rate_audit._apply_item_rate_update(
		item_code=item.name, direction=direction, new_net_rate=net_rate,
		source_doctype=doc.doctype, source_name=doc.name, source_row=row.name,
		supplier=doc.get("supplier"), uom=uom or item.stock_uom,
		conversion_factor=factor, vat_basis="Excluding VAT",
		remarks="PR/PI Item Master checkbox: company currency, stock UOM; VAT from Item tax template. Packing sync v2.",
	)
	_update_master_packings(doc, row, item, direction, flt(net_rate, 2), uom, factor, packing_rates)
	frappe.clear_document_cache("Item", item.name)


def _update_master_packings(doc, row, item, direction, net_rate, uom, factor, packing_rates=None):
	"""An explicit master update rebases enabled packs without saving the Item.

	Keep explicit selling prices selected on this purchase document. Other packs
	follow the new stock-UOM rate, including old zero/default prices. Updating a
	master never allocates barcodes or changes UOMs or historical transactions.
	"""
	from retail.domains.item.item_price_sync import sync_item_price
	from retail.domains.item.vat_pricing import _get_packing_vat_status

	side = "purchase" if direction == "Purchase" else "selling"
	from retail.retail_app.doctype.retail_settings.retail_settings import packing_price_calculation_enabled
	automatic = packing_price_calculation_enabled(side)
	price_list = "Standard Buying" if direction == "Purchase" else "Standard Selling"
	currency = frappe.db.get_value("Price List", price_list, "currency")
	price_currency_factor = _currency_factor(doc, currency)
	vat_rate = rate_audit._get_item_direction_vat_rate(item, direction)
	master_state = rate_audit._make_rate_state(net_rate, vat_rate)
	prices = {item.stock_uom: net_rate}
	if automatic and uom and uom != item.stock_uom:
		prices[uom] = net_rate * factor

	for packing in item.get("custom_retail_packing_detail") or []:
		if packing.get("disabled"):
			continue
		packing_factor = flt(packing.get("conversion_factor"))
		if not packing.get("uom") or packing_factor <= 0:
			frappe.throw(f"Missing positive packing conversion for {item.name} / {packing.name}.")
		if not automatic and not (side == "selling" and flt((packing_rates or {}).get(packing.uom)) > 0):
			continue
		packing_net_rate = net_rate * packing_factor
		mode = packing.get(f"{side}_vat_mode") or "Excluding VAT"
		# Requests are in price-list currency, unlike company-currency master rates.
		explicit_rate = packing.uom != item.stock_uom and flt((packing_rates or {}).get(packing.uom)) > 0
		if explicit_rate:
			packing_net_rate = flt(packing_rates[packing.uom]) * price_currency_factor
		state = rate_audit._make_rate_state(packing_net_rate, vat_rate)
		if not explicit_rate and mode == "Including VAT":
			# Scale the maintained inclusive price before deriving/rounding net.
			# E.g. 35.00/kg -> 17.50 per half kg, not 17.49 from rounded net.
			gross = flt(master_state["gross"] * packing_factor, 2)
			state = rate_audit._make_rate_state(gross / (1 + vat_rate / 100), vat_rate, gross)
		values = {
			f"{side}_rate": state["gross"] if mode == "Including VAT" else state["net"],
			f"{side}_vat_mode": mode,
			f"{side}_vat_rate": vat_rate,
			f"{side}_net_rate": state["net"],
			f"{side}_vat_amount": state["vat"],
			f"{side}_gross_rate": state["gross"],
			f"{side}_vat_status": _get_packing_vat_status(
				mode, vat_rate, packing.get(f"{side}_vat_confirmed")
			),
		}
		packing.update(values)
		values["packing_margin"] = flt(
			flt(packing.get("selling_net_rate")) - flt(packing.get("purchase_net_rate")), 2)
		frappe.db.set_value("Retail Packing Detail", packing.name, values)
		prices[packing.uom] = state["net"]

	source = {"doctype": doc.doctype, "name": doc.name, "company": doc.company, "row": row.name}
	for packing_uom, rate in prices.items():
		price_source = source
		if direction == "Selling" and not (
			packing_uom != item.stock_uom and flt((packing_rates or {}).get(packing_uom)) > 0
		):
			# Derived defaults are included in the master cancellation snapshot.
			# Explicit document packing overrides keep their existing rollback history.
			price_source = {**source, "doctype": "Item", "name": item.name}
		sync_item_price(item, price_list, rate / price_currency_factor,
			uom=packing_uom, source=price_source)
