// Transaction names remain the permanent system identifiers, but they do not
// need to occupy a client-facing list column when a useful business title is
// already available.
[
	"Journal Entry",
	"Payment Entry",
	"Sales Invoice",
	"Purchase Invoice",
	"Sales Order",
	"Purchase Order",
	"Delivery Note",
	"Purchase Receipt",
	"Stock Entry",
	"Material Request",
	"Customer",
	"Item",
	"Supplier",
	"Serial and Batch Bundle",
	"Bin",
	"Sales Taxes and Charges Template",
	"Counter",
].forEach((doctype) => {
	frappe.listview_settings[doctype] = frappe.listview_settings[doctype] || {};
	Object.assign(frappe.listview_settings[doctype], {
		hide_name_column: true,
		hide_name_filter: true,
	});
});

const counter_settings = frappe.listview_settings["Counter"];
counter_settings.add_fields = [
	...(counter_settings.add_fields || []),
	"counter_name",
];
counter_settings.formatters = counter_settings.formatters || {};
counter_settings.formatters.name = (value, df, doc) =>
	frappe.utils.escape_html(doc.counter_name || value || "");

// Keep the native Supplier link/filter value while displaying its full identity.
["Item", "Bin"].forEach((doctype) => {
	const settings = frappe.listview_settings[doctype];
	const escape = (value) => frappe.utils.escape_html(String(value || ""));
	const identity = (id, supplier) => {
		if (!id) return "";
		const name = supplier?.supplier_name || id;
		const reference = [id, supplier?.tax_id ? `${__("Tax ID")}: ${supplier.tax_id}` : ""].filter(Boolean).join(" · ");
		return `<a href="/app/supplier/${encodeURIComponent(id)}" title="${escape(name + " · " + reference)}" style="display:block;min-width:0;line-height:16px">
			<strong class="ellipsis" style="display:block">${escape(name)}</strong>
			<small class="ellipsis text-muted" style="display:block">${escape(reference)}</small>
		</a>`;
	};
	settings.formatters = settings.formatters || {};
	settings.formatters.custom_default_supplier = (value) => value
		? `<span class="retail-list-supplier" data-supplier="${escape(value)}" style="display:block;min-width:0">${identity(value)}</span>`
		: "";
	const onload = settings.onload;
	settings.onload = function (listview) {
		onload?.call(this, listview);
		if (listview.__retail_supplier_identity) return;
		listview.__retail_supplier_identity = true;
		const render = listview.render_list;
		let generation = 0;
		listview.render_list = function (...args) {
			const result = render.apply(this, args);
			const current = ++generation;
			const cells = this.$result.find(".retail-list-supplier");
			const ids = [...new Set(cells.map((i, cell) => cell.dataset.supplier).get())];
			if (ids.length) {
				// One permission-checked query per rendered page, not one per item.
				frappe.db.get_list("Supplier", {
					filters: {name: ["in", ids]}, fields: ["name", "supplier_name", "tax_id"], limit: ids.length,
				}).then((suppliers) => {
					if (current !== generation) return;
					const by_id = Object.fromEntries(suppliers.map((row) => [row.name, row]));
					cells.each((i, cell) => { cell.innerHTML = identity(cell.dataset.supplier, by_id[cell.dataset.supplier]); });
				}).catch(() => { /* Retain the ID when Supplier details are unavailable. */ });
			}
			return result;
		};
	};
});
