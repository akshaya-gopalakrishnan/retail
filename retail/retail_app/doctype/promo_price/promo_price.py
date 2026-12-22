import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt, getdate, get_time
from retail.promotions.schedule import sync_scheme_hours
from retail.promotions.promo_price import get_purchase_prices, synchronize_discount

from retail.promotions.scheme_builder import (
	add_product_to_scheme,
	build_new_scheme,
	ensure_products,
	retire_linked_schemes,
	retire_scheme,
	update_linked_schemes,
	validate_active_dates,
)


class PromoPrice(Document):
	def autoname(self):
		base = (self.description or "").strip()
		if not base:
			frappe.throw(_("Description is required."))
		# Serialize allocations until commit/rollback, including Desk and API
		# saves. Locking reads see names committed while this request waited.
		key = "retail:promo-price-naming"
		frappe.db.sql("INSERT IGNORE INTO `tabSeries` (`name`, `current`) VALUES (%s, 0)", key)
		frappe.db.sql("SELECT `current` FROM `tabSeries` WHERE `name`=%s FOR UPDATE", key)
		self.name = base[:140]
		suffix = 0
		while frappe.db.get_value("Promo Price", self.name, "name", for_update=True):
			suffix += 1
			ending = f" -{suffix}"
			self.name = base[:140 - len(ending)] + ending

	def validate(self):
		validate_active_dates(self)
		ensure_products(self.products)
		self.validate_products()

	def on_update(self):
		self.sync_promotional_scheme()

	def on_trash(self):
		retire_linked_schemes(self)

	def validate_products(self):
		scope = self.get("promotion_scope") or ("CATEGORY" if self.products[0].item_group else "ITEM")
		self.promotion_scope = scope
		target = {"ITEM": "item", "CATEGORY": "item_group", "BRAND": "brand", "WHOLE BILL": None}.get(scope)
		if scope not in ("ITEM", "CATEGORY", "BRAND", "WHOLE BILL"):
			frappe.throw(_("Select a valid promotion scope."))
		if scope == "WHOLE BILL" and len(self.products) != 1:
			frappe.throw(_("Whole Bill requires one promotion row for all items."))
		purchase_prices = {}
		for row in self.products:
			if any(row.get(field) for field in ("item", "item_group", "brand") if field != target):
				frappe.throw(_("Row #{0}: Only the selected promotion scope is allowed.").format(row.idx))
			if target and not row.get(target):
				frappe.throw(_("Row #{0}: Select {1}.").format(row.idx, scope))
			synchronize_discount(row)
			if row.item:
				key = (row.item, row.uom)
				if key not in purchase_prices:
					purchase_prices[key] = get_purchase_prices(*key)
				row.update(purchase_prices[key])
			else:
				row.purchase_price = row.purchase_price_including_tax = 0

			has_price = flt(row.promo_price) or flt(row.promo_price_including_tax)
			if has_price and flt(row.discount_percent):
				frappe.throw(_("Row #{0}: Use Promo Price or Discount %, not both.").format(row.idx))

			if not has_price and not flt(row.discount_percent):
				frappe.throw(_("Row #{0}: Enter Promo Price or Discount %.").format(row.idx))

	def sync_promotional_scheme(self):
		before = self.get_doc_before_save()
		toggled = bool(before and bool(before.disabled) != bool(self.disabled))
		retained = self.unchanged_scheme_links(before, ignore_disabled=toggled)
		if toggled:
			# Preserve the existing schemes/rules when only enabled state changes.
			# Native scheme save propagates the flag to its existing Pricing Rules.
			for name in set(retained.values()):
				scheme = frappe.get_doc("Promotional Scheme", name)
				scheme.disable = self.disabled
				for slab in scheme.price_discount_slabs:
					slab.disable = self.disabled
				scheme.save(ignore_permissions=True)
				sync_scheme_hours(self, scheme)
		old_links = {link.promotional_scheme for link in self.get("linked_schemes") or []}
		if before:
			old_links.update(link.promotional_scheme for link in before.get("linked_schemes") or [])
		for name in old_links - set(retained.values()):
			retire_scheme(name)
		self.set("linked_schemes", [])
		for row in self.products:
			if row.name in retained:
				self.append("linked_schemes", {"promotional_scheme": retained[row.name]})
				continue
			apply_on = "Brand" if row.get("brand") else "Item Code" if row.item else "Item Group"
			scheme = build_new_scheme(self, apply_on)
			scheme.name = f"{self.name}-{row.idx}-{frappe.generate_hash(length=6)}"
			if self.promotion_scope == "WHOLE BILL":
				scheme.mixed_conditions = 1
				for group in frappe.get_all("Item Group", fields=["name", "parent_item_group"]):
					if not group.parent_item_group:
						scheme.append("item_groups", {"item_group": group.name})
			else:
				add_product_to_scheme(scheme, row)
			scheme.append(
				"price_discount_slabs",
				{
					"disable": self.disabled,
					"rule_description": self.description,
					"min_qty": flt(self.min_qty),
					"max_qty": flt(row.max_qty) or flt(self.max_qty),
					"min_amount": flt(self.min_sales_value),
					"rate_or_discount": "Discount Percentage" if flt(row.discount_percent) else "Rate",
					"rate": flt(row.promo_price) or flt(row.promo_price_including_tax),
					"discount_percentage": flt(row.discount_percent),
					"for_price_list": row.price_list,
					"warehouse": self.warehouse,
					"priority": str(self.priority) if self.priority else None,
				},
			)
			scheme.insert(ignore_permissions=True)
			sync_scheme_hours(self, scheme)
			self.append("linked_schemes", {"promotional_scheme": scheme.name})

		update_linked_schemes(self)


	def unchanged_scheme_links(self, before, *, ignore_disabled=False):
		"""Keep native schemes only for unchanged rows with intact generated rules."""
		if not before or len(before.products) != len(before.get("linked_schemes") or []):
			return {}
		candidates = {}
		current_rows = {row.name: row for row in self.products}
		for old_row, link in zip(before.products, before.linked_schemes):
			row = current_rows.get(old_row.name)
			if row and _scheme_signature(self, row, ignore_disabled=ignore_disabled) == _scheme_signature(before, old_row, ignore_disabled=ignore_disabled):
				candidates[row.name] = link.promotional_scheme
		if not candidates:
			return {}
		names = list(set(candidates.values()))
		intact = set(frappe.get_all("Promotional Scheme",
			filters={"name": ["in", names], "disable": (before.disabled if ignore_disabled else self.disabled) or 0}, pluck="name"))
		rules = set(frappe.get_all("Pricing Rule",
			filters={"promotional_scheme": ["in", names]}, pluck="promotional_scheme"))
		return {row: name for row, name in candidates.items() if name in intact and name in rules}


def _scheme_signature(doc, row, *, ignore_disabled=False):
	"""Only fields consumed by native scheme construction and scheduling."""
	return (
		tuple(doc.get(field) or "" for field in ("description", "company", "currency", "promotion_scope")),
		tuple(flt(doc.get(field)) for field in ("disabled", "min_qty", "max_qty", "min_sales_value", "priority")
			if field != "disabled" or not ignore_disabled),
		tuple(str(getdate(doc.get(field))) if doc.get(field) else "" for field in ("active_from", "active_to")),
		tuple(str(get_time(doc.get(field))) if doc.get(field) is not None and doc.get(field) != "" else ""
			for field in ("active_from_time", "active_to_time")),
		tuple(row.get(field) or "" for field in ("item", "item_group", "brand", "uom", "price_list")),
		tuple(flt(row.get(field)) for field in ("qty", "max_qty", "promo_price", "promo_price_including_tax", "discount_percent")),
	)
