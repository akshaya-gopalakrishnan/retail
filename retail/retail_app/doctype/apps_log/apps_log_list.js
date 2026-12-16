frappe.listview_settings["Apps Log"] = {
    add_fields: ["status"],
    hide_name_column: false,
    get_indicator(doc) {
        const colors = {Success: "green", Failed: "red", Duplicate: "blue", Pending: "orange"};
        return [__(doc.status), colors[doc.status] || "gray", "status,=," + doc.status];
    },
};
