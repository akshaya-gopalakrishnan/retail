(function () {
	function updateWarehouseColumns(frm) {
		const grid = frm.fields_dict.items?.grid;
		if (!grid) return;

		// Purpose is fetched by ERPNext from the selected Stock Entry Type,
		// so custom types (for example Damage) follow the same rules.
		const purpose = frm.doc.purpose;
		for (const [fieldname, hidden] of [
			["s_warehouse", purpose === "Material Receipt"],
			["t_warehouse", purpose === "Material Issue"],
		]) {
			if (Boolean(grid.get_docfield(fieldname)?.hidden) !== hidden) {
				grid.update_docfield_property(fieldname, "hidden", hidden ? 1 : 0);
			}
		}
	}

	frappe.ui.form.on("Stock Entry", {
		refresh: updateWarehouseColumns,
		purpose: updateWarehouseColumns,
		stock_entry_type: updateWarehouseColumns,
	});
})();
