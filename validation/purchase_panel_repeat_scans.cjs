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
    const press=async key=>{await call('Input.dispatchKeyEvent',{type:'keyDown',key,windowsVirtualKeyCode:key==='Enter'?13:9});await call('Input.dispatchKeyEvent',{type:'keyUp',key});};
    for(const dt of ['Purchase Invoice','Purchase Receipt','Purchase Order']) {
        const route=dt.toLowerCase().replaceAll(' ','-');
        await call('Page.navigate',{url:base+'/app/'+route+'/new-'+route});
        await wait(`window.cur_frm?.doc?.doctype===${JSON.stringify(dt)} && Boolean(cur_frm.__pi_item_panel)`);
        await evaluate(`(async()=>{
            window.panel=cur_frm.__pi_item_panel;
            const suppliers=await frappe.db.get_list('Supplier',{fields:['name'],limit:1});
            const warehouses=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1});
            await cur_frm.set_value({supplier:suppliers[0].name,set_warehouse:warehouses[0].name});
            await new Promise(resolve=>frappe.after_ajax(resolve));panel.bindScanner();return true;
        })()`);
        await pause(1500);await evaluate('panel.focusScan();true');
        for(let n=1;n<=4;n++) {
            for (const key of 'AJB123') await call('Input.dispatchKeyEvent',{type:'keyDown',key,text:key});await press(n%2?'Enter':'Tab');
            await evaluate('(async()=>{await panel.queue;if(panel.error)throw panel.error;return true;})()');
            assert.equal(await evaluate('panel.row().qty'),n,dt+' scan '+n);
            assert(await evaluate('document.activeElement===panel.controls.qty.$input[0]'),dt+' focus');
        }
        await evaluate('panel.controls.qty.set_focus();panel.controls.qty.$input[0].select();true');
        for (const key of '12') await call('Input.dispatchKeyEvent',{type:'keyDown',key,text:key});await press('Tab');await pause(200);
        assert.equal(await evaluate('panel.row().qty'),12,dt+' typed quantity');
        await call('Input.insertText',{text:'AJB123'});await press('Enter');
        await evaluate('(async()=>{await panel.queue;if(panel.error)throw panel.error;return true;})()');
        assert.equal(await evaluate('panel.row().qty'),13,dt+' scan after typing');
        console.log('PASS '+dt+': scan Qty 1,2,3,4; typed 12; next scan 13');
        const docname=await evaluate('cur_frm.doc.name');
        await evaluate(`(async()=>{cur_frm.doc.__unsaved=0;await frappe.set_route('List',cur_frm.doc.doctype);return true;})()`);
        await wait('!panel.row()');
        assert(await evaluate('!panel.search.$input.val() && !flt(panel.controls.qty.get_value())'),dt+' leave clears panel');
        await evaluate(`(async()=>{await frappe.set_route('Form',${JSON.stringify(dt)},${JSON.stringify(docname)});return true;})()`);
        await wait(`window.cur_frm?.doc?.name===${JSON.stringify(docname)}`);
        assert(await evaluate('!cur_frm.__pi_item_panel.row()'),dt+' return stays clear');
        // Hold the actual lookup response until after navigating away.
        await evaluate(`(()=>{
            panel=cur_frm.__pi_item_panel;const original=frappe.call;
            frappe.call=function(request,...args){
                const result=original.call(this,request,...args);
                if(request.method!=='retail.domains.purchase.line_fill.fill_line')return result;
                frappe.call=original;
                return Promise.resolve(result).then(response=>new Promise(resolve=>{window.releasePanelScan=()=>resolve(response);}));
            };
            panel.run(()=>panel.add({search_value:'AJB123',barcode:'AJB123'},true));return true;
        })()`);
        await wait('Boolean(window.releasePanelScan)');
        await evaluate(`(async()=>{cur_frm.doc.__unsaved=0;await frappe.set_route('List',cur_frm.doc.doctype);await new Promise(resolve=>setTimeout(resolve,300));releasePanelScan();await panel.queue;delete window.releasePanelScan;return true;})()`);
        assert(await evaluate('!panel.row()'),dt+' late scan cannot restore panel');
        console.log('PASS '+dt+': leaving/returning clears panel; late scan discarded');
    }
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
