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
    await call('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1100, deviceScaleFactor: 1, mobile: false });


    await call('Page.navigate', {url: process.env.RETAIL_URL + '/app/item'});
    await wait('!!window.frappe?.ui?.form?.ItemQuickEntryForm');
    await evaluate(`void frappe.new_doc('Item', {}, null, null, true)`);
    await wait('!!frappe.quick_entry?.dialog?.fields_dict?.custom_barcode && !!frappe.quick_entry.barcode_settings');
    await sleep(800);
    let quick = await evaluate(`({barcode:frappe.quick_entry.dialog.get_value('custom_barcode'), button:frappe.quick_entry.dialog.fields_dict.custom_barcode.$wrapper.find('.retail-generate-barcode:visible').length})`);
    assert.ok(!quick.barcode, JSON.stringify(quick));
    assert.equal(quick.button, 1);
    await evaluate(`void frappe.quick_entry.dialog.fields_dict.custom_barcode.$wrapper.find('.retail-generate-barcode').click()`);
    await wait(`!!frappe.quick_entry.dialog.get_value('custom_barcode')`);
    assert.match(await evaluate(`frappe.quick_entry.dialog.get_value('custom_barcode')`), /^\d{13}$/);
    await evaluate(`frappe.quick_entry.dialog.set_value('custom_scale_item', 1)`);
    await sleep(600);
    assert.ok(!await evaluate(`frappe.quick_entry.dialog.get_value('custom_barcode')`));
    await evaluate(`void frappe.quick_entry.dialog.fields_dict.custom_barcode.$wrapper.find('.retail-generate-barcode').click()`);
    await wait(`String(frappe.quick_entry.dialog.get_value('custom_barcode')).length === 7`);
    await evaluate(`void frappe.quick_entry.dialog.hide()`);
    await evaluate(`(async () => {const doc=frappe.model.get_new_doc('Item'); await frappe.set_route('Form','Item',doc.name);})()`);
    await wait(`cur_frm?.doctype === 'Item' && cur_frm.is_new() && !!cur_frm._retail_barcode_settings`);
    await sleep(1200);
    const blank = await evaluate(`({barcode:cur_frm.doc.custom_barcode,button:cur_frm.fields_dict.custom_barcode.$wrapper.find('.retail-generate-barcode:visible').length})`);
    assert.ok(!blank.barcode, JSON.stringify(blank));
    assert.equal(blank.button,1);
    const layout = await evaluate(`(() => {
        const wrapper=cur_frm.fields_dict.custom_barcode.$wrapper;
        const button=wrapper.find('.retail-generate-barcode')[0];
        const label=wrapper.find('.control-label')[0].getBoundingClientRect();
        const rect=button.getBoundingClientRect();
        const style=getComputedStyle(button);
        return {gap:rect.left-label.right, sameLine:rect.top<label.bottom && rect.bottom>label.top,
            color:style.color,background:style.backgroundColor,border:style.borderColor};
    })()`);
    assert.ok(layout.sameLine, JSON.stringify(layout));
    assert.ok(layout.gap >= 7 && layout.gap <= 15, JSON.stringify(layout));
    assert.equal(layout.color, 'rgb(37, 99, 235)');
    assert.equal(layout.background, 'rgb(239, 245, 255)');
    const screenshot = await call('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync('/tmp/barcode-button-layout.png',Buffer.from(screenshot.data,'base64'));
    await evaluate(`void cur_frm.fields_dict.custom_barcode.$wrapper.find('.retail-generate-barcode').click()`);
    await wait(`String(cur_frm.doc.custom_barcode || '').length === 13`);
    await evaluate(`cur_frm.set_value('custom_scale_item',1)`);
    await sleep(500);
    assert.ok(!await evaluate(`cur_frm.doc.custom_barcode`));
    await evaluate(`void cur_frm.fields_dict.custom_barcode.$wrapper.find('.retail-generate-barcode').click()`);
    await wait(`String(cur_frm.doc.custom_barcode || '').length === 7`);
    await evaluate(`(async()=>{const row=cur_frm.add_child('custom_retail_packing_detail',{packing_uom:'Box',conversion_factor:10}); cur_frm.refresh_field('custom_retail_packing_detail'); await cur_frm.script_manager.trigger('packing_uom',row.doctype,row.name);})()`);
    await sleep(800);
    await evaluate(`void cur_frm.fields_dict.custom_retail_packing_detail.tab?.set_active()`);
    const pack=await evaluate(`({barcode:cur_frm.doc.custom_retail_packing_detail[0].barcode,button:cur_frm.fields_dict.custom_retail_packing_detail.grid.wrapper.find('.retail-generate-barcode:visible').length})`);
    assert.ok(!pack.barcode,JSON.stringify(pack));
    assert.equal(pack.button,1,JSON.stringify(pack));
    await evaluate(`void cur_frm.fields_dict.custom_retail_packing_detail.grid.wrapper.children('.retail-generate-barcode').click()`);
    await wait(`String(cur_frm.doc.custom_retail_packing_detail[0].barcode || '').length === 13`);
    const manual = await evaluate(`({master:cur_frm.doc.custom_barcode,packing:cur_frm.doc.custom_retail_packing_detail[0].barcode})`);
    assert.notEqual(manual.master,manual.packing);
    await evaluate(`(async()=>{const row=cur_frm.add_child('custom_retail_packing_detail',{packing_uom:'Box',conversion_factor:20});cur_frm.refresh_field('custom_retail_packing_detail');await cur_frm.script_manager.trigger('packing_uom',row.doctype,row.name);})()`);
    await evaluate(`void cur_frm.fields_dict.custom_retail_packing_detail.grid.wrapper.children('.retail-generate-barcode').click()`);
    await wait(`String(cur_frm.doc.custom_retail_packing_detail[1].barcode || '').length===13`);
    const bulk=await evaluate(`cur_frm.doc.custom_retail_packing_detail.map(row=>row.barcode)`);
    assert.equal(bulk[0],manual.packing);
    assert.notEqual(bulk[0],bulk[1]);
    await evaluate(`(async()=>{cur_frm.doc.__unsaved=0; await frappe.set_route('Form','Retail Settings','Retail Settings');})()`);
    await wait(`cur_frm?.doctype==='Retail Settings'`);
    await evaluate(`(async()=>{await cur_frm.set_value({auto_generate_barcode:1,auto_generate_packing_barcode:1});await cur_frm.save();})()`);
    await evaluate(`(async()=>{const doc=frappe.model.get_new_doc('Item');await frappe.set_route('Form','Item',doc.name);})()`);
    await wait(`cur_frm?.doctype==='Item' && String(cur_frm.doc.custom_barcode || '').length===13`);
    assert.equal(await evaluate(`cur_frm.fields_dict.custom_barcode.$wrapper.find('.retail-generate-barcode').length`),0);
    await evaluate(`(async()=>{const row=cur_frm.add_child('custom_retail_packing_detail',{packing_uom:'Box',conversion_factor:10});cur_frm.refresh_field('custom_retail_packing_detail');await cur_frm.script_manager.trigger('packing_uom',row.doctype,row.name);})()`);
    await wait(`String(cur_frm.doc.custom_retail_packing_detail[0].barcode || '').length===13`);
    assert.equal(await evaluate(`cur_frm.fields_dict.custom_retail_packing_detail.grid.wrapper.find('.retail-generate-barcode').length`),0);
    console.log(JSON.stringify({quick,blank,layout,pack,manual,bulk,automatic:true,errors}));
    assert.equal(errors.length,0,JSON.stringify(errors));
})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{
    socket?.close();
    const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await exited;
    await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
});
