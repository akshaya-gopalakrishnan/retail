frappe.listview_settings["Item"] = frappe.listview_settings["Item"] || {};
frappe.listview_settings["Item"].add_fields = [
	...new Set([...(frappe.listview_settings["Item"].add_fields || []), "item_code"]),
];
frappe.listview_settings["Item"].formatters = {
	...(frappe.listview_settings["Item"].formatters || {}),
	custom_margin_(value, df, doc) {
		return frappe.format(value || 0, { ...df, fieldtype: "Percent" }, null, doc);
	},
};

function arrangeRetailItemFilters(listview) {
	const wrapper = listview.filter_area.standard_filters_wrapper;
	const row = (className) => {
		let element = wrapper.children(`.${className}`);
		if (!element.length) element = $("<div>").addClass(className).appendTo(wrapper);
		return element.css({ display: "flex", flexWrap: "wrap", width: "100%" });
	};
	const boxed = row("retail-item-filter-boxes");
	const checks = row("retail-item-filter-checks");
	checks.css({ alignItems: "center", columnGap: "16px" });
	const id_filter = listview.page.fields_dict.custom_document_code || listview.page.fields_dict.name;
	if (id_filter) {
		// Ten ID characters plus the input padding and clear button.
		id_filter.$wrapper.css({ flex: "0 0 132px", width: "132px", minWidth: "132px" });
		id_filter.$wrapper.find(".form-group").css("min-width", "0");
	}
	const order = ["custom_document_code", "name", "item_code", "item_name", "custom_barcode",
		"item_group", "brand", "variant_of", "custom_default_supplier", "custom_scale_item", "has_variants", "has_batch_no", "has_serial_no"];
	const rank = key => order.includes(key) ? order.indexOf(key) : order.length;
	const positions = new Map([[boxed[0], 0], [checks[0], 0]]);
	const active = document.activeElement;
	const selection = active && typeof active.selectionStart === "number"
		? [active.selectionStart, active.selectionEnd, active.selectionDirection] : null;
	Object.entries(listview.page.fields_dict)
		.sort(([a], [b]) => rank(a) - rank(b))
		.forEach(([fieldname, control]) => {
			const is_check = control.df.fieldtype === "Check";
			const target = is_check || fieldname === "custom_default_supplier" ? checks[0] : boxed[0];
			if (is_check) {
				control.$wrapper.css({ flex: "0 0 auto", width: "auto", minWidth: "0", marginBottom: "0" });
				control.$wrapper.find(".form-group").css({ minWidth: "0", marginBottom: "0" });
			}
			const position = positions.get(target);
			const element = control.$wrapper[0];
			// Reattaching even an already-positioned input blurs it in Chromium.
			if (target.children[position] !== element) {
				target.insertBefore(element, target.children[position] || null);
			}
			positions.set(target, position + 1);
		});
	// A newly added filter can require a move; retain the user's current caret.
	if (active?.isConnected && wrapper[0].contains(active) && document.activeElement === document.body) {
		active.focus({ preventScroll: true });
		if (selection) active.setSelectionRange(...selection);
	}
}

const originalRetailItemFilterRefresh = frappe.listview_settings["Item"].refresh;
frappe.listview_settings["Item"].refresh = function (listview) {
	originalRetailItemFilterRefresh?.call(this, listview);
	arrangeRetailItemFilters(listview);
};

const retail_item_previous_onload = frappe.listview_settings["Item"].onload;
frappe.listview_settings["Item"].onload = function (listview) {
	retail_item_previous_onload?.call(this, listview);
	const original_get_header_html = listview.get_header_html.bind(listview);
	listview.get_header_html = function () {
		const labels = {
			custom_sales_gross_rate: "SR inc vat",
			custom_purchase_gross_rate: "PR inc vat",
		};
		for (const column of this.columns) {
			if (labels[column.df?.fieldname]) {
				column.df = { ...column.df, label: labels[column.df.fieldname] };
			}
		}
		return original_get_header_html();
	};
	listview.render_header(true);
	const wrapper = listview.filter_area.standard_filters_wrapper;
	const brand = listview.page.fields_dict.brand || listview.page.add_field({
		fieldname: "brand",
		fieldtype: "Link",
		options: "Brand",
		label: __("Brand"),
		onchange: () => listview.filter_area.debounced_refresh_list_view(),
	}, wrapper);
	brand.$wrapper.show();
	const previous_name = listview.page.fields_dict.item_name;
	const previous_name_value = previous_name?.get_value() || "";
	previous_name?.$wrapper.remove();
	delete listview.page.fields_dict.item_name;
	const item_name = listview.page.add_field({
		fieldname: "item_name",
		fieldtype: "Autocomplete",
		label: __("Item Name"),
		condition: "like",
		ignore_validation: true,
		onchange: () => listview.filter_area.debounced_refresh_list_view(),
	}, wrapper);
	item_name.set_input(previous_name_value);
	// The server already applies LIKE, including restored wildcard filters.
	item_name.awesomplete.filter = () => true;
	// Render master names as text while retaining their exact filter values.
	item_name.awesomplete.item = suggestion => $("<li>")
		.data("item.autocomplete", { value: suggestion.value, label: suggestion.label })
		.attr("aria-selected", "false").append($("<p>").text(suggestion.label)).get(0);
	let name_request = 0;
	const suggest_names = frappe.utils.debounce(async () => {
		const sequence = ++name_request;
		const term = item_name.$input.val() || "";
		const {message: names} = await frappe.call({
			method: "retail.domains.item.desk_search.names", args: {txt: term},
			no_spinner: true,
		});
		if (sequence !== name_request || term !== item_name.$input.val()) return;
		item_name.set_data(names || []);
		if (item_name.$input.is(":focus")) item_name.awesomplete.evaluate();
	}, 200);
	item_name.$input.on("input focus", suggest_names);
	for (const [fieldname, label] of [["item_code", "Item Code"], ["custom_barcode", "Barcode"]]) {
		const control = listview.page.fields_dict[fieldname] || listview.page.add_field({
			fieldname,
			fieldtype: "Data",
			label: __(label),
			condition: "like",
			onchange: () => listview.filter_area.debounced_refresh_list_view(),
		}, wrapper);
		control.$wrapper.show();
	}
	// Keep the two lookup fields beside Item Name, before the other filters.
	const name_field = listview.page.fields_dict.item_name;
	const code = listview.page.fields_dict.item_code;
	const barcode = listview.page.fields_dict.custom_barcode;
	if (name_field) code.$wrapper.insertAfter(name_field.$wrapper);
	barcode.$wrapper.insertAfter(code.$wrapper);
	const scale = listview.page.fields_dict.custom_scale_item || listview.page.add_field({
		fieldname: "custom_scale_item",
		fieldtype: "Check",
		label: __("Scale"),
		default: 0,
		onchange: () => {
			// Saved filters are restored before this toolbar control is created.
			// Remove that duplicate so unchecking also clears a restored selection.
			listview.filter_area.filter_list.get_filter("custom_scale_item")?.remove();
			listview.filter_area.debounced_refresh_list_view();
		},
	}, wrapper);
	const saved_scale = listview.filter_area.filter_list.get_filter("custom_scale_item");
	if (saved_scale?.get_value()[2] === "=" && Number(saved_scale.get_value()[3]) === 1) {
		scale.set_value(1);
	}
	scale.$wrapper.show().insertAfter(barcode.$wrapper);
	arrangeRetailItemFilters(listview);
	listview.page.show_form();



	const original_get_args = listview.get_args.bind(listview);
	listview.get_args = function () {
		const args = original_get_args();
		const value = barcode.get_value()?.trim();
		if (!value) return args;
		const pattern = value.includes("%") ? value : `%${value}%`;
		const raw = barcode.get_value();
		const index = args.filters.findIndex(filter =>
			filter[0] === "Item" && filter[1] === "custom_barcode"
			&& filter[2] === "like" && filter[3] === (raw.includes("%") ? raw : `%${raw}%`)
		);
		if (index < 0) return args;
		args.filters.splice(index, 1);
		args.or_filters = [
			["Item", "custom_barcode", "like", pattern],
			["Item Barcode", "barcode", "like", pattern],
			["Retail Packing Detail", "barcode", "like", pattern],
		];
		args.group_by = "`tabItem`.`name`";
		return args;
	};

	const original_get_count_str = listview.get_count_str.bind(listview);
	listview.get_count_str = function () {
		const args = this.get_args();
		if (!args.or_filters) return original_get_count_str();
		return frappe.call({
			method: "frappe.desk.reportview.get_count",
			args: {
				doctype: "Item",
				filters: args.filters,
				or_filters: args.or_filters,
				distinct: true,
				limit: this.count_upper_bound,
			},
		}).then(({ message: total }) => {
			this.total_count = total;
			this.count_without_children = undefined;
			const count = total === this.count_upper_bound
				? `${format_number(total - 1, null, 0)}+`
				: format_number(total, null, 0);
			return __("{0} of {1}", [format_number(this.data.length, null, 0), count]);
		});
	};
};
