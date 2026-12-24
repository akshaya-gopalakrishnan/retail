frappe.query_reports["Company Monthly Sales"] = {
    filters: [
        {fieldname: "company", label: __("Company"), fieldtype: "Link", options: "Company",
            default: frappe.defaults.get_user_default("Company"), reqd: 1},
        {fieldname: "month", label: __("Date Within Month"), fieldtype: "Date",
            default: frappe.datetime.get_today(), reqd: 1},
    ],
};
