// Real Chromium validation; credentials come only from the temporary Python harness.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const WebSocket = require('../../frappe/node_modules/ws');
const assert = require('node:assert/strict');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-packing-chrome-'));
const chrome = spawn('/home/adler/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome', [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0',
    '--autoplay-policy=no-user-gesture-required',
    '--host-resolver-rules=MAP retail-test.localhost 127.0.0.1', '--no-proxy-server', '--user-data-dir=' + profile
], {stdio: 'ignore', detached: true});
let socket;
(async () => {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await pause(100);
    const [port, endpoint] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
    socket = new WebSocket('ws://127.0.0.1:' + port + endpoint);
    await new Promise(resolve => socket.once('open', resolve));
    let id = 0;
    const pending = new Map();
    const errors = [];
    socket.on('message', bytes => {
        const msg = JSON.parse(bytes);
        if (msg.id) {
            const waiter = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) waiter.reject(new Error(JSON.stringify(msg.error)));
            else waiter.resolve(msg.result);
        }
        if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const next = ++id; pending.set(next, {resolve, reject});
        socket.send(JSON.stringify({id: next, method, params, sessionId}));
    });
    const target = await send('Target.createTarget', {url: 'about:blank'});
    const session = (await send('Target.attachToTarget', {targetId: target.targetId, flatten: true})).sessionId;
    const call = (method, params) => send(method, params, session);
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
    };
    const wait = async expression => {
        for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await pause(300); }
        throw new Error('Timeout: ' + expression + '; ' + JSON.stringify(errors));
    };
    const base = process.env.RETAIL_URL;
    await call('Network.enable'); await call('Runtime.enable'); await call('Page.enable');
    await call('Network.setCookie', {name: 'sid', value: process.env.RETAIL_SID, url: base});
    await call('Emulation.setDeviceMetricsOverride', {width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false});
    // Disable unrelated browser draft-recovery prompts in this isolated test profile.
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'window.__retail_local_draft_recovery_booted=true;'});
    await call('Page.navigate', {url: base + '/app/purchase-order/new-purchase-order'});
    await wait('window.cur_frm?.doc?.doctype === "Purchase Order" && window.retail?.purchase_packing_search');


    const results=[];
    for (const latency of [0,150]) for (let trial=0;trial<3;trial++) {
        await call('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
        await evaluate('cur_frm.doc.__unsaved=0;frappe.new_doc("Purchase Order");true');
        await wait('cur_frm?.doc?.doctype==="Purchase Order" && cur_frm.is_new()');
        await evaluate(`(async()=>{
            const supplier=(await frappe.db.get_list('Supplier',{fields:['name'],limit:1}))[0].name;
            const warehouse=(await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1}))[0].name;
            await cur_frm.set_value({supplier,set_warehouse:warehouse,schedule_date:frappe.datetime.add_days(frappe.datetime.get_today(),1)});
            await new Promise(resolve=>frappe.after_ajax(resolve));await new Promise(resolve=>setTimeout(resolve,1500));
            window.gridTestRow=cur_frm.doc.items.find(row=>!row.item_code)||cur_frm.add_child('items');
            cur_frm.refresh_field('items');cur_frm.fields_dict.items.grid.grid_rows_by_docname[gridTestRow.name].toggle_view(true);return true;
        })()`);
        await wait('cur_frm.fields_dict.items.grid.grid_rows_by_docname[gridTestRow.name].grid_form?.fields_dict.item_code?.$input?.length');
        await evaluate('window.gridTestControl=cur_frm.fields_dict.items.grid.grid_rows_by_docname[gridTestRow.name].grid_form.fields_dict.item_code;gridTestControl.set_focus();true');
        await pause(100);
        await call('Network.emulateNetworkConditions',{offline:false,latency,downloadThroughput:-1,uploadThroughput:-1});
        const result=await evaluate(`(async()=>{
            performance.clearResourceTimings();let paints=0;const grid=cur_frm.fields_dict.items.grid,original=grid.refresh;
            grid.refresh=function(...args){paints++;return original.apply(this,args);};
            const start=performance.now();
            try {if(gridTestControl.__retail_select_packing) await gridTestControl.__retail_select_packing({item_code:'I-54',uom:'Nos'}); else await gridTestControl.set_value('I-54');
                await new Promise(resolve=>frappe.after_ajax(resolve));
                const elapsed=performance.now()-start;
                return {elapsed,paints,item:gridTestRow.item_code,qty:gridTestRow.qty,uom:gridTestRow.uom,factor:gridTestRow.conversion_factor,
                    rate:gridTestRow.rate,amount:gridTestRow.amount,schedule:gridTestRow.schedule_date,requests:performance.getEntriesByType('resource').filter(r=>r.name.includes('/api/')).map(r=>r.name.replace(location.origin,''))};
            } finally {grid.refresh=original;}
        })()`);
        assert.equal(result.item,'I-54');assert.equal(result.uom,'Nos');assert.equal(result.factor,1);
        results.push({latency,trial,...result});console.log(JSON.stringify(results.at(-1)));
    }
    fs.writeFileSync(process.env.RETAIL_GRID_RESULTS||'/tmp/purchase-order-grid-profile.json',JSON.stringify({results,errors},null,2));
    assert.deepEqual(errors,[]);
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
