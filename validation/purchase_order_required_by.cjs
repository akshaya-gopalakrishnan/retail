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
        const result = await call('Runtime.evaluate', {expression: `Promise.race([(${expression}),new Promise((_,reject)=>setTimeout(()=>reject(Error('Browser step timeout: '+window.dateStage+' '+JSON.stringify(frappe.msg_dialog?.$body?.text()))),25000))])`, awaitPromise: true, returnByValue: true});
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
    await call('Page.navigate',{url:base+'/app/purchase-order/new-purchase-order'});
    await wait('window.cur_frm?.doc?.doctype === "Purchase Order" && Boolean(cur_frm.__pi_item_panel)');
    const result=await evaluate(`(async()=>{
        window.panel=cur_frm.__pi_item_panel;
        const supplier=(await frappe.db.get_list('Supplier',{fields:['name'],limit:1}))[0].name;
        const warehouse=(await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1}))[0].name;
        const header=frappe.datetime.add_days(frappe.datetime.get_today(),2),custom=frappe.datetime.add_days(header,7);
        await cur_frm.set_value({supplier,set_warehouse:warehouse,schedule_date:header});
        await new Promise(resolve=>frappe.after_ajax(resolve));
        if(!panel.controls.schedule_date || !panel.controls.schedule_date.$input.is(':visible'))throw Error('Required By missing');
        await panel.run(()=>panel.add({search_value:'AJB123',barcode:'AJB123'},true));
        await panel.controls.rate.set_value(20);
        await panel.controls.schedule_date.set_value('');
        window.dateStage='apply';await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
        let rows=cur_frm.doc.items.filter(r=>r.item_code);
        if(rows.length!==1 || rows[0].schedule_date!==header)throw Error('Blank date did not inherit header');
        const first=rows[0].name;
        await panel.run(()=>panel.add({search_value:'AJB123',barcode:'AJB123'},true));
        await panel.controls.rate.set_value(20);
        await panel.controls.schedule_date.set_value(custom);
        window.dateStage='apply';await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
        rows=cur_frm.doc.items.filter(r=>r.item_code);
        if(rows.length!==2 || rows[0].schedule_date!==header || rows[1].schedule_date!==custom)throw Error('Different required dates merged or overwritten: '+JSON.stringify({dates:rows.map(r=>r.schedule_date),custom,}));
        await panel.select(rows[1].name);
        await panel.controls.schedule_date.set_value('');
        const expected=cur_frm.doc.schedule_date;
        window.dateStage='apply';await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
        if(rows[1].schedule_date!==expected)throw Error('Clearing existing date failed header fallback');
        await panel.select(rows[1].name);await panel.controls.schedule_date.set_value(custom);
        window.dateStage='apply';await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
        window.dateStage='save';await cur_frm.save();
        const name=cur_frm.doc.name;
        try {
            const saved=await frappe.db.get_doc('Purchase Order',name);
            const dates=saved.items.filter(r=>r.item_code).map(r=>r.schedule_date);
            if(dates[0]!==header || dates[1]!==custom)throw Error('Saved dates differ: '+JSON.stringify(dates));
            return {header,custom,dates,docstatus:saved.docstatus};
        }finally{await frappe.call({method:'frappe.client.delete',args:{doctype:'Purchase Order',name}});cur_frm.doc.__unsaved=0;}
    })()`);
    console.log('PASS PO Required By: blank inherits header, custom date kept on separate item row, existing date can reset to header, save/reload',JSON.stringify(result));
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
