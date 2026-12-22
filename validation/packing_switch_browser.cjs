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


    await call('Page.navigate',{url:process.env.RETAIL_URL+'/app/item/I-98'});
    await wait('window.cur_frm?.doctype === "Item" && cur_frm.doc.name === "I-98"');
    await sleep(1000);
    const result = await evaluate(`(async()=>{
        const frm=cur_frm;
        const settings=(await frappe.call({method:'frappe.client.get',args:{doctype:'Retail Settings',name:'Retail Settings'}})).message;
        const initial={boot:frappe.boot.retail_packing_price_settings,stored:{selling:settings.auto_calculate_packing_selling_price,purchase:settings.auto_calculate_packing_purchase_price}};
        await frm.set_value({custom_sales_rate_entry:105,custom_purchase_rate_entry:52.5});
        const row=frm.add_child('custom_retail_packing_detail',{conversion_factor:12,packing_uom:'BOX',selling_rate:0,purchase_rate:0});
        await frm.script_manager.trigger('custom_retail_packing_detail_add',row.doctype,row.name);
        await frappe.model.set_value(row.doctype,row.name,'conversion_factor',24);
        await new Promise(resolve=>setTimeout(resolve,500));
        const afterAdd={selling:row.selling_rate,purchase:row.purchase_rate,sellingNet:row.selling_net_rate};
        await frm.set_value('custom_sales_rate_entry',210);
        const afterUnit={selling:row.selling_rate,purchase:row.purchase_rate};
        await frappe.model.set_value(row.doctype,row.name,'selling_gross_rate',105);
        const manual={gross:row.selling_gross_rate,net:row.selling_net_rate,vat:row.selling_vat_rate};
        await frm.set_value('custom_sales_rate_entry',315);
        const preservedManual=row.selling_gross_rate;
        const listeners=frappe.realtime.socket?.listeners('retail_packing_price_settings_changed') || [];
        for (const listener of listeners) listener({auto_calculate_packing_selling_price:true,auto_calculate_packing_purchase_price:false});
        await frm.set_value('custom_sales_rate_entry',420);
        const reenabled={selling:row.selling_gross_rate,purchase:row.purchase_rate,listeners:listeners.length,hasSocket:!!frappe.realtime.socket,asyncDisabled:frappe.boot.disable_async,scripts:Array.from(document.scripts).map(s=>s.src).filter(s=>s.includes('retail_desk'))};
        for (const listener of listeners) listener({auto_calculate_packing_selling_price:false,auto_calculate_packing_purchase_price:false});
        return {initial,afterAdd,afterUnit,manual,preservedManual,reenabled};
    })()`);
    console.log(JSON.stringify({result,errors}));
    assert.equal(result.afterAdd.selling,0);
    assert.equal(result.afterUnit.selling,0);
    assert.equal(result.afterAdd.purchase,0);
    assert.equal(result.manual.gross,105);
    assert.equal(result.manual.net,Number((105/(1+result.manual.vat/100)).toFixed(2)));
    assert.equal(result.preservedManual,105);
    assert.ok(result.reenabled.listeners>0,'Realtime settings listener missing');
    assert.notEqual(result.reenabled.selling,105);
    assert.equal(result.reenabled.purchase,0);
    assert.equal(errors.length,0);
    await evaluate('cur_frm.doc.__unsaved=0');
})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{
    socket?.close();
    const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await exited;
    await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
});
