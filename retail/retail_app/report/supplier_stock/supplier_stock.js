{% include "retail/retail_app/report/slow_moving_items/slow_moving_items.js" %}

frappe.query_reports["Supplier Stock"] = {
    ...frappe.query_reports["Slow Moving Items"],
    onload(report) {
        frappe.query_reports["Slow Moving Items"].onload?.(report);
        for (const filter of report.filters) {
            if (filter.df.fieldtype !== "Link") continue;
            // QueryReport copies df.change onto the control too. Keep it only
            // on df so keyboard changes validate and store the new value first.
            delete filter.change;
            filter.$link_clear?.off("click.supplierStock").on("click.supplierStock", () => {
                // Clearing the visible input alone leaves the selected Link value
                // active, so its title can be restored on focus.
                filter.set_value("");
            });
        }
    },
    filters: [{
        fieldname: "item_code",
        label: __("Item"),
        fieldtype: "Link",
        options: "Item",
    }, {
        fieldname: "only_shared_suppliers",
        label: __("Only Shared Suppliers"),
        fieldtype: "Check",
        default: 0,
    }, ...frappe.query_reports["Slow Moving Items"].filters.map(filter => ({
        ...filter,
        ...(["max_net_qty", "limit"].includes(filter.fieldname) ? { default: 0 } : {}),
    }))].map(filter => ({
        ...filter,
        ...(filter.fieldtype === "Link" ? {
            async change() {
                // Link titles load asynchronously. Let the input finish updating
                // before QueryReport compares filters and reads their values.
                if (this.value) {
                    await this.set_link_title(this.value);
                } else {
                    this.set_input_value("");
                }
                return this.df.onchange?.();
            },
        } : {}),
    })),
    formatter(value, row, column, data, default_formatter) {
        if (column.fieldname === "sold_qty" && data?.shared_suppliers) return "";
        return frappe.query_reports["Slow Moving Items"].formatter(
            value, row, column, data, default_formatter
        );
    },
};
