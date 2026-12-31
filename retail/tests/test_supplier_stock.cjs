const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const frappe = {query_reports: {'Slow Moving Items': {
    filters: [
        {fieldname: 'supplier', fieldtype: 'Link'},
        {fieldname: 'only_with_stock', fieldtype: 'Check'},
    ],
    formatter: value => value,
}}};
const source = fs.readFileSync(path.join(__dirname,
    '../retail_app/report/supplier_stock/supplier_stock.js'), 'utf8');
vm.runInNewContext(source.replace(/^\{% include .* %\}\s*/, ''), {frappe, __: text => text});

(async () => {
    const report = frappe.query_reports['Supplier Stock'];
    for (const fieldname of ['item_code', 'supplier']) {
        const filter = report.filters.find(field => field.fieldname === fieldname);
        let finishTitle;
        let refreshed = false;
        const control = {
            value: 'new-id',
            set_link_title(value) {
                assert.equal(value, 'new-id');
                return new Promise(resolve => {finishTitle = resolve;});
            },
            df: {onchange() {refreshed = true;}},
        };
        const changed = filter.change.call(control);
        assert.equal(refreshed, false, 'Do not read the old Link input');
        finishTitle();
        await changed;
        assert.equal(refreshed, true, 'Refresh after the Link input updates');
        refreshed = false;
        let input = 'old title';
        await filter.change.call({
            value: '',
            set_link_title() {throw new Error('Do not fetch a title for an empty Link');},
            set_input_value(value) {input = value;},
            df: {onchange() {refreshed = true;}},
        });
        assert.equal(input, '');
        assert.equal(refreshed, true, 'Refresh when the Link is cleared');
    }
    let clearHandler;
    let selected = 'old-id';
    const link = {
        df: {fieldtype: 'Link'},
        change() {throw new Error('Keyboard changes must use native Link validation');},
        $link_clear: {
            off() {return this;},
            on(event, callback) {clearHandler = callback;},
        },
        set_value(value) {selected = value;},
    };
    report.onload({filters: [link, {df: {fieldtype: 'Check'}}]});
    assert.equal(link.change, undefined);
    clearHandler();
    assert.equal(selected, '', 'The clear button must clear the selected Link value');
    assert.equal(report.filters.find(field => field.fieldname === 'only_with_stock').change, undefined);
    assert.equal(report.formatter(20, null, {fieldname: 'sold_qty'}, {shared_suppliers: 'A, B'}), '');
    console.log('Supplier Stock: Link refresh timing and shared sales formatting passed.');
})().catch(error => {console.error(error); process.exitCode = 1;});
