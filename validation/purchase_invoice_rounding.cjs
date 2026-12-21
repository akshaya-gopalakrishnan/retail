// Real Chromium/CDP check; the Python harness supplies a temporary session.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('../../frappe/node_modules/ws');
const assert = require('node:assert/strict');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'retail-sidebar-chrome-'));
const chrome = spawn('/home/adler/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome', [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0',
    '--autoplay-policy=no-user-gesture-required',
    '--host-resolver-rules=MAP retail-test.localhost 127.0.0.1', '--no-proxy-server',
    '--user-data-dir=' + profile,
], { stdio: 'ignore' });
let socket;
(async () => {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
    const [port, endpoint] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
    socket = new WebSocket('ws://127.0.0.1:' + port + endpoint);
    await new Promise(resolve => socket.once('open', resolve));
    let id = 0;
    const pending = new Map();
    const errors = [];
    const failedRequests = [];
    socket.on('message', bytes => {
        const message = JSON.parse(bytes);
        if (message.id) {
            const callback = pending.get(message.id);
            pending.delete(message.id);
            if (message.error) callback.reject(new Error(JSON.stringify(message.error)));
            else callback.resolve(message.result);
        }
        if (message.method === 'Runtime.exceptionThrown') {
            const detail = message.params.exceptionDetails;
            errors.push({ text: detail.exception?.description || detail.text, url: detail.url, line: detail.lineNumber });
        }
        if (message.method === 'Page.javascriptDialogOpening') {
            send('Page.handleJavaScriptDialog', { accept: true }, message.sessionId).catch(error => console.error(error));
        }
        if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
            failedRequests.push({ url: message.params.response.url, status: message.params.response.status });
        }
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const next = ++id;
        pending.set(next, { resolve, reject });
        socket.send(JSON.stringify({ id: next, method, params, sessionId }));
    });
    const target = await send('Target.createTarget', { url: 'about:blank' });
    const session = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
    const call = (method, params) => send(method, params, session);
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', { expression: 'globalThis.__retailCdpValue = (' + expression + ')', awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
    };
    const wait = async expression => {
        for (let i = 0; i < 120; i++) {
            if (await evaluate(expression)) return;
            await sleep(500);
        }
        const state = await evaluate('({ route: window.frappe?.get_route?.(), user: window.frappe?.session?.user, selection: window.frappe?.boot?.retail_sidebar_selection, allowed: window.frappe?.boot?.allowed_workspaces?.map(page => page.name), list: window.cur_list?.doctype })');
        throw new Error('Timed out waiting for ' + expression + ' ' + JSON.stringify({ state, failedRequests, errors }));
    };
    await call('Runtime.enable');
    await call('Page.enable');
    await call('Network.enable');
    await call('Network.setCacheDisabled', { cacheDisabled: true });
    await call('Network.setCookie', { name: 'sid', value: process.env.RETAIL_SID, url: process.env.RETAIL_URL });
    await call('Emulation.setDeviceMetricsOverride', { width: 1819, height: 1100, deviceScaleFactor: 1, mobile: false });



    await call('Page.navigate',{url:process.env.RETAIL_URL+'/app/purchase-invoice/PI-106'});
    await wait('window.cur_frm?.doc?.name === "PI-106" && !!cur_frm.fields_dict.custom_manual_rounding');
    await sleep(1000);
    // Copy into an unsaved form: never edit the original invoice.
    await evaluate(`(async () => {
        const doc = frappe.model.copy_doc(cur_frm.doc);
        doc.docstatus = 0;
        await frappe.set_route('Form', 'Purchase Invoice', doc.name);
    })()`);
    await wait('window.cur_frm?.doc?.__islocal && !!cur_frm.cscript.__retail_manual_rounding');
    await evaluate('cur_frm.cscript.calculate_taxes_and_totals()');
    await sleep(2500);
    await wait('!frappe.request.ajax_count');
    // Use real browser input events, including pauses between decimal digits.
    await evaluate(`cur_frm.set_value('custom_manual_rounding', 1)`);
    await evaluate(`(() => {const input = cur_frm.fields_dict.custom_manual_rounded_total.$input[0];
        input.scrollIntoView({block:'center'}); input.focus(); input.select();})()`);
    await call('Input.dispatchKeyEvent', {type:'keyDown',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    await call('Input.dispatchKeyEvent', {type:'keyUp',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    for (const char of '13.50') {
        await call('Input.dispatchKeyEvent', {type:'keyDown',key:char,text:char});
        await call('Input.dispatchKeyEvent', {type:'keyUp',key:char});
        await evaluate('cur_frm.cscript.calculate_taxes_and_totals()');
        await sleep(650);
        console.log('TYPING', char, JSON.stringify(await evaluate(`({input:cur_frm.fields_dict.custom_manual_rounded_total.$input.val(),
            model:cur_frm.doc.custom_manual_rounded_total, focused:document.activeElement?.dataset?.fieldname,
            selection:[cur_frm.fields_dict.custom_manual_rounded_total.$input[0].selectionStart,cur_frm.fields_dict.custom_manual_rounded_total.$input[0].selectionEnd], enabled:cur_frm.doc.custom_manual_rounding, inside:cur_frm.fields_dict.custom_manual_rounded_total.inside_change_event})`)));
    }
    await evaluate('cur_frm.fields_dict.custom_manual_rounded_total.$input[0].blur()');
    await sleep(600);
    assert.equal(await evaluate('cur_frm.doc.custom_manual_rounded_total'), 13.5);
    assert.equal(await evaluate('cur_frm.doc.rounded_total'), 13.5);
    const snapshots = [];
    for (const discount of [0, 1.25]) {
        await evaluate(`cur_frm.set_value('discount_amount', ${discount})`);
        await evaluate('cur_frm.cscript.calculate_taxes_and_totals()');
        await sleep(1500);
        await wait('!frappe.request.ajax_count');
        for (const target of [91, 90, 91.5, 93]) {
            await sleep(800);
            await wait('!frappe.request.ajax_count');
            const state = await evaluate(`(async () => {
                await cur_frm.set_value('custom_manual_rounding', 1);
                const calls = [];
                const nativeCall = frappe.call;
                frappe.call = function (...args) { calls.push({method: args[0]?.method || args[0], stack: new Error().stack}); return nativeCall.apply(this, args); };
                const start = performance.now();
                await cur_frm.set_value('custom_manual_rounded_total', ${target});
                const elapsed = performance.now() - start;
                frappe.call = nativeCall;
                return {rounded: cur_frm.doc.rounded_total, outstanding: cur_frm.doc.outstanding_amount,
                    grand: cur_frm.doc.grand_total, adjustment: cur_frm.doc.rounding_adjustment,
                    basis: cur_frm.doc.custom_manual_rounding_basis, elapsed,
                    extraRequests: calls.length, calls,
                    visible: cur_frm.fields_dict.custom_manual_rounded_total.$wrapper.is(':visible'),
                    position: cur_frm.meta.fields.map(f => f.fieldname).filter(n => ['grand_total','custom_manual_rounding','custom_manual_rounded_total'].includes(n))};
            })()`);
            assert.equal(state.rounded, target);
            assert.equal(state.outstanding, target);
            assert.equal(state.extraRequests, 0);
            assert(state.visible);
            assert.deepEqual(state.position, ['grand_total','custom_manual_rounding','custom_manual_rounded_total']);
            console.log(JSON.stringify({discount,target,rounded:state.rounded,outstanding:state.outstanding,grand:state.grand,elapsed:state.elapsed,extraRequests:state.extraRequests,calls:state.calls,position:state.position}));
            snapshots.push(await evaluate('JSON.parse(JSON.stringify(cur_frm.doc))'));
            // A complete native recalculation must retain a confirmed amount.
            await evaluate('cur_frm.cscript.calculate_taxes_and_totals()');
            assert.equal(await evaluate('cur_frm.doc.rounded_total'), target);
        }
    }
    fs.writeFileSync(process.env.RETAIL_SNAPSHOT, JSON.stringify(snapshots));
    await evaluate(`cur_frm.set_value('discount_amount', 2)`);
    await evaluate('cur_frm.cscript.calculate_taxes_and_totals()');
    assert.equal(await evaluate('cur_frm.doc.custom_manual_rounding'), 0);
    console.log('Changed discount cleared manual rounding');
    // The paid purchase is prepared completely without saving.
    await sleep(1200);
    await wait('!frappe.request.ajax_count');
    await evaluate(`cur_frm.set_value('is_paid', 1)`);
    const initialPaid = await evaluate(`({paid:cur_frm.doc.paid_amount,
        payable:cur_frm.doc.rounded_total || cur_frm.doc.grand_total,
        outstanding:cur_frm.doc.outstanding_amount, required:cur_frm.fields_dict.cash_bank_account.df.reqd})`);
    assert.equal(initialPaid.paid, initialPaid.payable);
    assert.equal(initialPaid.outstanding, 0);
    assert(initialPaid.required);
    await evaluate(`cur_frm.set_value('mode_of_payment', ${JSON.stringify(process.env.RETAIL_MOP)})`);
    await wait(`cur_frm.doc.cash_bank_account === ${JSON.stringify(process.env.RETAIL_CASH_ACCOUNT)}`);
    await evaluate(`cur_frm.set_value('custom_manual_rounding', 1)`);
    await evaluate(`cur_frm.set_value('custom_manual_rounded_total', 2)`);
    assert.equal(await evaluate('cur_frm.doc.use_company_roundoff_cost_center'), 1);
    const roundedPaid = await evaluate(`({paid:cur_frm.doc.paid_amount, rounded:cur_frm.doc.rounded_total,
        grand:cur_frm.doc.grand_total, adjustment:cur_frm.doc.rounding_adjustment,
        outstanding:cur_frm.doc.outstanding_amount})`);
    assert.equal(roundedPaid.paid, 2);
    assert.equal(roundedPaid.rounded, 2);
    assert.equal(roundedPaid.outstanding, 0);
    assert.equal(Math.round(roundedPaid.adjustment * 100), Math.round((2-roundedPaid.grand)*100));
    await evaluate(`cur_frm.set_value('paid_amount', 1)`);
    await evaluate(`cur_frm.set_value('custom_manual_rounded_total', 3)`);
    assert.equal(await evaluate('cur_frm.doc.paid_amount'), 1);
    assert.equal(await evaluate('cur_frm.doc.outstanding_amount'), 2);
    await evaluate(`cur_frm.set_value('is_paid', 0)`);
    assert.equal(await evaluate('cur_frm.doc.paid_amount'), 0);
    assert.equal(await evaluate('cur_frm.doc.outstanding_amount'), 3);
    await evaluate(`cur_frm.set_value('is_paid', 1)`);
    assert.equal(await evaluate('cur_frm.doc.paid_amount'), 3);
    assert.equal(await evaluate('cur_frm.doc.outstanding_amount'), 0);
    console.log('Paid preview before save, MOP account lookup, rounding preview, partial payment and toggle checks passed');
    const headerLayout = await evaluate(`(() => {
        const names = ['mode_of_payment','cash_bank_account','paid_amount'];
        const anchor = cur_frm.fields_dict.is_paid.$wrapper[0];
        const group = cur_frm.fields_dict.paid_amount.$wrapper.closest('.retail-pi-header-payment')[0];
        const rect = element => {const r=element.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,bottom:r.bottom};};
        return {group:group ? rect(group) : null, anchor:rect(anchor),
            controls:names.map(name => ({name,tab:cur_frm.fields_dict[name].df.tab,
                header:cur_frm.fields_dict[name].$wrapper.closest('.form-section')[0] === anchor.closest('.form-section'),
                inputs:cur_frm.$wrapper.find('input[data-fieldname="'+name+'"]').length,
                box:rect(cur_frm.fields_dict[name].$wrapper[0])}))};
    })()`);
    assert(headerLayout.group, 'Missing payment card');
    for (const field of headerLayout.controls) {
        assert(field.header, field.name + ' is outside header');
        assert.equal(field.inputs, 1, field.name + ' has duplicate inputs');
        assert(field.box.width <= headerLayout.group.width);
    }
    assert(headerLayout.group.y >= headerLayout.anchor.bottom);
    for (const paid of [0, 1, 0, 1]) {
        await evaluate(`cur_frm.set_value('is_paid', ${paid})`);
        assert.equal(await evaluate(`cur_frm.fields_dict.paid_amount.$wrapper.closest('.retail-pi-header-payment').is(':visible')`), !!paid);
        await evaluate('cur_frm.refresh_fields()');
        assert.equal(await evaluate(`cur_frm.fields_dict.paid_amount.$wrapper.closest('.retail-pi-header-payment').is(':visible')`), !!paid);
    }
    assert.equal(await evaluate(`cur_frm.$wrapper.find('.retail-pi-header-payment').length`), 1);
    const fullLayout = await evaluate(`(() => {
        const control=n=>cur_frm.fields_dict[n].$wrapper;
        const header=control('is_paid').closest('.form-section');
        const columns=header.find('> .section-body > .form-column').toArray();
        const col=n=>columns.indexOf(control(n).closest('.form-column')[0]);
        const input=cur_frm.fields_dict.scan_barcode.$input[0].getBoundingClientRect();
        const button=cur_frm._retail_history.panel.find('button')[0].getBoundingClientRect();
        return {columns:columns.length, placements:Object.fromEntries(['supplier','bill_no','bill_date','posting_date','is_paid',
            'is_subcontracted','mode_of_payment','cash_bank_account','paid_amount','update_stock',
            'custom_allow_selling_price','custom_update_item_master_rates','set_warehouse','rejected_warehouse'].map(n=>[n,col(n)])),
            scanY:input.y,buttonY:button.y, scanRow:cur_frm._retail_history.panel.parent().hasClass('retail-purchase-scan-row'),
            subtitle:cur_frm.__pi_item_panel.wrapper.find('.pi-entry-subtitle').text(),
            legacyPanel:!window.retail.PurchaseInvoiceItemPanel.toString().includes('bindSalesGridDiscounts')};
    })()`);
    if (fullLayout.columns === 4) {
        for (const name of ['supplier','bill_no','bill_date']) assert.equal(fullLayout.placements[name],0);
        assert.equal(fullLayout.placements.posting_date,1);
        for (const name of ['is_paid','is_subcontracted','mode_of_payment','cash_bank_account','paid_amount']) assert.equal(fullLayout.placements[name],2);
        for (const name of ['update_stock','custom_allow_selling_price','custom_update_item_master_rates','set_warehouse','rejected_warehouse']) assert.equal(fullLayout.placements[name],3);
        assert(fullLayout.scanRow);
        assert(Math.abs(fullLayout.scanY-fullLayout.buttonY)<6);
        assert.equal(fullLayout.subtitle,'Enter: next field. Enter on the last field: add item.');
    }
    console.log('Complete PI layout:',JSON.stringify(fullLayout));
    // Native DOM tab flow inside the header card.
    await evaluate(`cur_frm.fields_dict.mode_of_payment.$input[0].focus()`);
    await call('Input.dispatchKeyEvent', {type:'keyDown', key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    await call('Input.dispatchKeyEvent', {type:'keyUp', key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    assert.equal(await evaluate('document.activeElement.dataset.fieldname'), 'cash_bank_account');
    await call('Input.dispatchKeyEvent', {type:'keyDown', key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    await call('Input.dispatchKeyEvent', {type:'keyUp', key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    assert.equal(await evaluate('document.activeElement.dataset.fieldname'), 'paid_amount');
    await evaluate(`cur_frm.fields_dict.is_paid.$wrapper[0].scrollIntoView({block:'center'})`);
    await sleep(300);
    const screenshot = await call('Page.captureScreenshot', {format:'png',captureBeyondViewport:false});
    fs.writeFileSync('/tmp/purchase-invoice-payment-header.png', Buffer.from(screenshot.data,'base64'));
    console.log('Payment card geometry:', JSON.stringify(headerLayout));
    assert.equal(errors.length,0,JSON.stringify(errors));
})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{
    socket?.close();
    const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await exited;
    await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
});
