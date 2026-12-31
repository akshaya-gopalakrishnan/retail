(function () {
	if (!window.frappe?.ui?.form) return;

	const parentDoctypes = ["Purchase Receipt", "Purchase Invoice"];
	const itemDoctypes = ["Purchase Receipt Item", "Purchase Invoice Item"];

	parentDoctypes.forEach((doctype) => {
		frappe.ui.form.on(doctype, {
			onload(frm) {
				frm.__retail_loaded_selling_rates = new Set();
			},
			refresh(frm) {
				toggleReturnedQtyColumn(frm);
				toggleSellPriceColumns(frm);
				addSellPriceButtons(frm);
				addItemRateUpdateButton(frm);
				refreshAllRows(frm);
			},
			custom_allow_selling_price(frm) {
				toggleSellPriceColumns(frm);
			},
			is_return(frm) {
				toggleReturnedQtyColumn(frm);
			},
			before_submit(frm) {
				confirmSellPriceUpdates(frm);
			},
		});
	});

	itemDoctypes.forEach((doctype) => {
		frappe.ui.form.on(doctype, {
			item_code(frm, cdt, cdn) {
				return fetchCurrentSellingRate(frm, cdt, cdn);
			},
			uom(frm, cdt, cdn) {
				return fetchCurrentSellingRate(frm, cdt, cdn);
			},
			rate(frm, cdt, cdn) {
				updateMargin(frm, cdt, cdn);
			},
			net_rate(frm, cdt, cdn) {
				updateMargin(frm, cdt, cdn);
			},
			async custom_upd_sell_price(frm, cdt, cdn) {
				const row = locals[cdt]?.[cdn];
				if (!row) return;

				if (row.custom_upd_sell_price && !flt(row.custom_cur_sell_rate)) {
					await fetchCurrentSellingRate(frm, cdt, cdn);
				}
				const values = {};
				if (row.custom_upd_sell_price && !flt(row.custom_new_sell_rate)) {
					values.custom_new_sell_rate = flt(row.custom_cur_sell_rate);
				}
				if (Object.keys(values).length) {
					await frappe.model.set_value(cdt, cdn, values);
				}
				await updateInclusiveRate(frm, cdt, cdn);
				updateMargin(frm, cdt, cdn);
			},
			custom_new_sell_rate(frm, cdt, cdn) {
				setRowSellPriceUpdate(frm, cdt, cdn, flt(locals[cdt]?.[cdn]?.custom_new_sell_rate) > 0);
				updateInclusiveRate(frm, cdt, cdn).then(() => updateMargin(frm, cdt, cdn));
			},
			custom_new_sell_incl(frm, cdt, cdn) {
				setRowSellPriceUpdate(frm, cdt, cdn, flt(locals[cdt]?.[cdn]?.custom_new_sell_incl) > 0);
				updateExclusiveRate(frm, cdt, cdn).then(() => updateMargin(frm, cdt, cdn));
			},
		});
	});

	function addSellPriceButtons(frm) {
		if (!parentDoctypes.includes(frm.doctype) || frm.doc.docstatus !== 0) return;
		if (!hasSellPriceFields(frm)) return;
		if (!frm.doc.custom_allow_selling_price) return;

		frm.add_custom_button(__("Tick All"), () => setAllSellPriceUpdates(frm, 1), __("Sell Price"));
		frm.add_custom_button(__("Untick All"), () => setAllSellPriceUpdates(frm, 0), __("Sell Price"));
	}

	function addItemRateUpdateButton(frm) {
		if (!parentDoctypes.includes(frm.doctype) || frm.doc.docstatus !== 1) return;
		frm.add_custom_button(__("Update Item Master Rates"), () => updateItemMasterRates(frm), __("Retail"));
	}

	async function updateItemMasterRates(frm) {
		const preview = (await frappe.call({
			method: "retail.domains.item.rate_audit.get_purchase_document_rate_preview",
			args: {
				source_doctype: frm.doctype,
				source_name: frm.doc.name,
			},
		})).message || [];

		if (!preview.length) {
			frappe.msgprint(__("No Item Master purchase rate changes found."));
			return;
		}

		const dialog = new frappe.ui.Dialog({
			title: __("Update Item Master Purchase Rates"),
			size: "extra-large",
			fields: [
				{ fieldtype: "HTML", fieldname: "preview_html" },
			],
			primary_action_label: __("Confirm Update"),
			primary_action: async () => {
				const selectedRows = getSelectedPreviewRows(dialog);
				if (!selectedRows.length) {
					frappe.msgprint(__("Select at least one item row."));
					return;
				}
				const result = await frappe.call({
					method: "retail.domains.item.rate_audit.apply_purchase_document_rate_updates",
					args: {
						source_doctype: frm.doctype,
						source_name: frm.doc.name,
						source_rows: selectedRows,
					},
					freeze: true,
					freeze_message: __("Updating Item Master Rates"),
				});
				dialog.hide();
				frappe.show_alert({
					message: __("Updated {0} Item Master rate(s)", [(result.message || []).length]),
					indicator: "green",
				});
			},
		});

		dialog.fields_dict.preview_html.$wrapper.html(getPreviewHtml(preview));
		dialog.show();
	}

	function getSelectedPreviewRows(dialog) {
		return dialog.fields_dict.preview_html.$wrapper
			.find("input[data-source-row]:checked")
			.map((_, input) => input.dataset.sourceRow)
			.get();
	}

	function getPreviewHtml(rows) {
		const body = rows.map((row) => `
			<tr>
				<td><input type="checkbox" data-source-row="${escapeHtml(row.source_row)}" checked></td>
				<td>${escapeHtml(row.item_code)}</td>
				<td>${escapeHtml(row.uom || "")}</td>
				<td class="text-right">${format_currency(row.old_net_rate)}</td>
				<td class="text-right">${format_currency(row.new_net_rate)}</td>
				<td class="text-right">${format_currency(row.new_gross_rate)}</td>
			</tr>
		`).join("");

		return `
			<p class="text-muted">
				${__("This will change official Item Master purchase rates for future packing and pricing calculations. The action is audited with your user name.")}
			</p>
			<table class="table table-bordered">
				<thead>
					<tr>
						<th style="width: 40px"></th>
						<th>${__("Item")}</th>
						<th>${__("UOM")}</th>
						<th class="text-right">${__("Old Excl. VAT")}</th>
						<th class="text-right">${__("New Excl. VAT")}</th>
						<th class="text-right">${__("New Incl. VAT")}</th>
					</tr>
				</thead>
				<tbody>${body}</tbody>
			</table>
		`;
	}

	function hasSellPriceFields(frm) {
		const grid = frm.fields_dict.items?.grid;
		return Boolean(grid?.fields_map?.custom_upd_sell_price);
	}

	function toggleReturnedQtyColumn(frm) {
		const grid = frm.fields_dict.items?.grid;
		const fieldname = frm.doctype === "Purchase Receipt" ? "returned_qty" : "custom_returned_stock_qty";
		const field = grid?.fields_map[fieldname];
		const hidden = Boolean(frm.doc.is_return);
		if (field && Boolean(field.hidden) !== hidden) {
			grid.update_docfield_property(fieldname, "hidden", hidden);
		}
	}

	function toggleSellPriceColumns(frm) {
		if (!hasSellPriceFields(frm)) return;
		const grid = frm.fields_dict.items.grid;
		const update = (field, property, value) => {
			const current = grid.fields_map[field]?.[property];
			const same = typeof value === "boolean" ? current != null && Boolean(current) === value : current === value;
			if (!same) grid.update_docfield_property(field, property, value);
		};

		const show = Boolean(frm.doc.custom_allow_selling_price);
		const fields = [
			"custom_cur_sell_rate",
			"custom_new_sell_rate",
			"custom_new_sell_incl",
		];
		if (frm.doctype !== "Purchase Receipt") {
			fields.push("custom_sell_margin");
		}

		fields.forEach((fieldname) => {
			update(fieldname, "hidden", !show);
		});
		update("custom_new_sell_rate", "read_only", !show);
		update("custom_new_sell_rate", "depends_on", "");
		update("custom_new_sell_incl", "read_only", !show);
		update("custom_new_sell_incl", "depends_on", "");
		if (frm.doctype === "Purchase Receipt") {
			update("custom_sell_margin", "hidden", true);
		}
	}

	function sellingRateKey(frm, row) {
		return JSON.stringify([frm.doc.company, row.item_code, row.uom]);
	}

	function refreshAllRows(frm) {
		if (!hasSellPriceFields(frm)) return;
		if (frm.doc.docstatus !== 0) return;
		if (!frm.doc.custom_allow_selling_price) return;
		(frm.doc.items || []).forEach((row) => {
			if (row.item_code && !flt(row.custom_cur_sell_rate) &&
				!frm.__retail_loaded_selling_rates?.has(sellingRateKey(frm, row))) {
				fetchCurrentSellingRate(frm, row.doctype, row.name);
			} else {
				updateMargin(frm, row.doctype, row.name);
			}
		});
	}

	async function setAllSellPriceUpdates(frm, value) {
		const rows = frm.doc.items || [];
		for (const row of rows) {
			if (!row.item_code) continue;
			if (value && !flt(row.custom_cur_sell_rate)) {
				await fetchCurrentSellingRate(frm, row.doctype, row.name);
			}
			const values = { custom_upd_sell_price: value };
			if (value && !flt(row.custom_new_sell_rate)) {
				values.custom_new_sell_rate = flt(row.custom_cur_sell_rate);
			}
			await frappe.model.set_value(row.doctype, row.name, values);
			await updateInclusiveRate(frm, row.doctype, row.name);
			updateMargin(frm, row.doctype, row.name);
		}
		frm.refresh_field("items");
	}

	function setRowSellPriceUpdate(frm, cdt, cdn, hasSellingPrice) {
		const row = locals[cdt]?.[cdn];
		if (!row || row.__retail_sell_price_syncing) return;
		if (Boolean(row.custom_upd_sell_price) !== hasSellingPrice) {
			frappe.model.set_value(cdt, cdn, "custom_upd_sell_price", hasSellingPrice ? 1 : 0);
		}
	}

	async function fetchCurrentSellingRate(frm, cdt, cdn) {
		if (frm.doc.docstatus !== 0) return;

		const row = locals[cdt]?.[cdn];
		if (!row?.item_code || !frappe.meta.has_field(cdt, "custom_cur_sell_rate")) return;
		const itemCode = row.item_code;
		const uom = row.uom;
		const request = row.__retail_selling_request = (row.__retail_selling_request || 0) + 1;

		const lookup = {
			method: "retail.domains.purchase.selling_price.get_standard_selling_rate",
			args: {
				item_code: itemCode,
				uom,
			},
		};
		// Selling VAT does not depend on the price response. Read both together so
		// full-form item/UOM changes do not pay for two serial network round trips.
		const [response, vatRate] = await Promise.all([
			purchaseRead(frm, lookup),
			getSellingVatRate(frm, row),
		]);
		if (locals[cdt]?.[cdn] !== row || row.item_code !== itemCode || row.uom !== uom ||
			row.__retail_selling_request !== request) return;
		const rate = flt(response.message);
		// Zero is a loaded price too. Saving must not refetch every zero-price
		// row; a reload or explicit Item/UOM edit still performs a fresh lookup.
		(frm.__retail_loaded_selling_rates ||= new Set()).add(sellingRateKey(frm, row));
		const values = { custom_cur_sell_rate: rate };
		if (row.custom_upd_sell_price && !flt(row.custom_new_sell_rate)) {
			values.custom_new_sell_rate = rate;
		}
		await frappe.model.set_value(cdt, cdn, values);
		await updateInclusiveRate(frm, cdt, cdn, vatRate);
		updateMargin(frm, cdt, cdn);
	}

	async function updateInclusiveRate(frm, cdt, cdn, preparedVatRate) {
		if (frm.doc.docstatus !== 0) return;

		const row = locals[cdt]?.[cdn];
		if (!row || row.__retail_sell_price_syncing || !frappe.meta.has_field(cdt, "custom_new_sell_incl")) return;

		const exclusiveRate = flt(row.custom_new_sell_rate || row.custom_cur_sell_rate);
		const itemCode = row.item_code, uom = row.uom;
		const vatRate = preparedVatRate ?? await getSellingVatRate(frm, row);
		if (locals[cdt]?.[cdn] !== row || row.item_code !== itemCode || row.uom !== uom ||
			exclusiveRate !== flt(row.custom_new_sell_rate || row.custom_cur_sell_rate)) return;

		row.__retail_sell_price_syncing = true;
		try {
			await frappe.model.set_value(cdt, cdn, {
				custom_new_sell_incl: flt(exclusiveRate * (1 + vatRate / 100), 2),
			});
		} finally {
			row.__retail_sell_price_syncing = false;
		}
	}

	async function updateExclusiveRate(frm, cdt, cdn) {
		if (frm.doc.docstatus !== 0) return;

		const row = locals[cdt]?.[cdn];
		if (!row || row.__retail_sell_price_syncing || !frappe.meta.has_field(cdt, "custom_new_sell_incl")) return;

		const inclusiveRate = flt(row.custom_new_sell_incl);
		const itemCode = row.item_code, uom = row.uom;
		const vatRate = await getSellingVatRate(frm, row);
		if (locals[cdt]?.[cdn] !== row || row.item_code !== itemCode || row.uom !== uom ||
			inclusiveRate !== flt(row.custom_new_sell_incl)) return;

		const divisor = 1 + vatRate / 100;
		row.__retail_sell_price_syncing = true;
		try {
			await frappe.model.set_value(cdt, cdn, {
				custom_new_sell_rate: divisor ? flt(inclusiveRate / divisor, 2) : inclusiveRate,
			});
		} finally {
			row.__retail_sell_price_syncing = false;
		}
	}

	async function getSellingVatRate(frm, row) {
		const itemCode = row?.item_code;
		if (!itemCode) return 0;

		const request = {
			method: "retail.domains.purchase.selling_price.get_item_selling_vat_rate",
			args: { item_code: itemCode },
		};
		const response = await purchaseRead(frm, request);
		return flt(response.message) || getPurchaseFormVatRate(frm, row);
	}

	function purchaseRead(frm, request) {
		const prepared = frm.__retail_active_pi_panel?.lookup(request);
		if (prepared) return prepared;
		return frm.__quick_receipt?.lookup(request)
			|| window.retail?.transaction_items?.purchaseRead?.(frm, request)
			|| frappe.call(request);
	}

	function getPurchaseFormVatRate(frm, row) {
		const taxRate = getRowItemTaxRate(row);
		if (taxRate) return taxRate;

		const rates = (frm.doc.taxes || []).map((tax) => flt(tax.rate)).filter((rate) => rate);
		const uniqueRates = [...new Set(rates)];
		if (uniqueRates.length === 1) return uniqueRates[0];

		const amount = flt(row?.amount || row?.net_amount || flt(row?.qty) * flt(row?.rate));
		const taxAmount = flt(frm.doc.total_taxes_and_charges);
		return amount && taxAmount ? flt((taxAmount / amount) * 100, 3) : 0;
	}

	function getRowItemTaxRate(row) {
		if (!row?.item_tax_rate) return 0;

		try {
			const rates = Object.values(JSON.parse(row.item_tax_rate)).map((rate) => flt(rate)).filter((rate) => rate);
			const uniqueRates = [...new Set(rates)];
			return uniqueRates.length === 1 ? uniqueRates[0] : 0;
		} catch (e) {
			return 0;
		}
	}

	function updateMargin(frm, cdt, cdn) {
		if (frm.doc.docstatus !== 0) return;

		const row = locals[cdt]?.[cdn];
		if (!row || !frappe.meta.has_field(cdt, "custom_new_sell_rate")) return;

		const sellingRate = flt(row.custom_new_sell_rate || row.custom_cur_sell_rate);
		const purchaseRate = flt(row.rate || row.net_rate);
		const margin = sellingRate ? sellingRate - purchaseRate : 0;
		const marginPercent = sellingRate ? (margin / sellingRate) * 100 : 0;
		const values = {
			custom_sell_margin: flt(margin, 2),
			custom_sell_margin_pct: flt(marginPercent, 3),
		};
		if (row.custom_sell_margin === values.custom_sell_margin && row.custom_sell_margin_pct === values.custom_sell_margin_pct) return;
		frappe.model.set_value(cdt, cdn, values);
	}

	function confirmSellPriceUpdates(frm) {
		if (frm.__retail_sell_price_confirmed) return;
		if (!frm.doc.custom_allow_selling_price) return;

		const rows = (frm.doc.items || []).filter(
			(row) => row.custom_upd_sell_price
				&& flt(row.custom_new_sell_rate) > 0
				&& flt(row.custom_new_sell_rate) !== flt(row.custom_cur_sell_rate)
		);
		if (!rows.length) return;

		frappe.validated = false;
		frappe.confirm(
			__("Update Standard Selling price for {0} selected item row(s)?", [rows.length]),
			() => {
				frm.__retail_sell_price_confirmed = true;
				frm.savesubmit();
			}
		);
	}

	function escapeHtml(value) {
		if (frappe.utils?.escape_html) return frappe.utils.escape_html(String(value || ""));
		return String(value || "").replace(/[&<>"']/g, (char) => ({
			"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
		})[char]);
	}
})();
