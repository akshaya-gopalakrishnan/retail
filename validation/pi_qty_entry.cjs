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
    console.log('browser connected');const target = await send('Target.createTarget', {url: 'about:blank'});
    const session = (await send('Target.attachToTarget', {targetId: target.targetId, flatten: true})).sessionId;
    const call = (method, params) => send(method, params, session);
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true, timeout: 30000});
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
    };
    const wait = async expression => {
        for (let i = 0; i < 40; i++) { if (await evaluate(expression)) return; await pause(300); }
        console.log(await evaluate('JSON.stringify({url:location.href,body:document.body.textContent.slice(-14000),frappe:!!window.frappe,requests:performance.getEntriesByType("resource").slice(-8).map(r=>r.name)})'));throw new Error('Timeout: ' + expression + '; ' + JSON.stringify(errors));
    };
    const base = process.env.RETAIL_URL;
    await call('Network.enable'); await call('Runtime.enable'); await call('Page.enable');
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'window.__retail_local_draft_recovery_booted=true;'});
    await call('Network.setCookie', {name: 'sid', value: process.env.RETAIL_SID, url: base});
    await call('Emulation.setDeviceMetricsOverride', {width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false});
    console.log("navigating");await call('Page.navigate', {url: base + '/app/purchase-invoice/new-purchase-invoice'});
    await wait('window.cur_frm?.doc?.doctype === "Purchase Invoice" && window.retail?.purchase_packing_search');


    console.log('purchase receipt loaded');await evaluate('cur_frm.doc.__unsaved=0;frappe.new_doc("Purchase Invoice");true');
    await wait('cur_frm?.doc?.doctype === "Purchase Invoice" && Boolean(cur_frm.__pi_item_panel)');
    console.log('invoice loaded');console.log(await evaluate(`(async()=>{
      window.panel=cur_frm.__pi_item_panel;
      const suppliers=await frappe.db.get_list('Supplier',{fields:['name'],limit:1});
      const warehouses=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1});
      await cur_frm.set_value({supplier:suppliers[0].name,set_warehouse:warehouses[0].name,custom_allow_selling_price:1,update_stock:0});
      await new Promise(resolve=>frappe.after_ajax(resolve));
      const items=await frappe.db.get_list('Item',{fields:['name'],filters:{disabled:0,is_purchase_item:1,has_variants:0,has_batch_no:0,has_serial_no:0},limit:1});
      window.code=items[0].name;window.bundleDebug=null;return {item:code};
    })()`));

    console.log(await evaluate('JSON.stringify({dialogs:frappe.ui.open_dialogs?.map(d=>({title:d.title,text:d.$wrapper?.text()?.slice(-400)}))})'));
    await pause(1200);
    const results=[];
    const press=async key=>{await call('Input.dispatchKeyEvent',{type:'keyDown',key,windowsVirtualKeyCode:key==='Enter'?13:9});await call('Input.dispatchKeyEvent',{type:'keyUp',key});};
    for(const value of ['5','5.5','0.5','500']){
      await evaluate(`(async()=>{panel.clear();frappe.model.clear_table(cur_frm.doc,'items');await panel.run(()=>panel.add({item_code:'I-54',uom:'Box-10',barcode:'AJB123'}));if(panel.error)throw panel.error;panel.controls.qty.set_focus();panel.controls.qty.$input[0].select();})()`);
      let prefix='';
      for(const key of value){
        await call('Input.dispatchKeyEvent',{type:'keyDown',key,text:key});
        await pause(160);prefix+=key;
        await evaluate('panel.sync(true);true');
        assert.equal(await evaluate('panel.controls.qty.$input.val()'),prefix,'Raw quantity must remain editable');
      }
      await pause(700);assert.equal(await evaluate('panel.controls.qty.$input.val()'),value);
      await press('Enter');
      const result=await evaluate(`(async()=>{await panel.queue;if(panel.error)throw panel.error;const preview=panel.row().qty;await panel.run(()=>panel.apply());if(panel.error)throw panel.error;const row=cur_frm.doc.items.find(r=>r.item_code);return {typed:'${value}',preview,qty:row.qty,rate:row.rate,stock_qty:row.stock_qty};})()`);
      assert.equal(result.preview,Number(value));assert.equal(result.qty,Number(value));assert.equal(result.stock_qty,Number(value)*10);results.push(result);console.log(JSON.stringify(result));
    }
    await evaluate(`(async()=>{panel.clear();await panel.run(()=>panel.add({item_code:'I-54',uom:'Box-10',barcode:'AJB123'}));panel.controls.qty.set_focus();panel.controls.qty.$input[0].select();})()`);
    await call('Input.insertText',{text:'5.5'});await pause(700);assert.equal(await evaluate('panel.controls.qty.$input.val()'),'5.5');
    await press('Tab');await pause(200);assert.equal(await evaluate('panel.row().qty'),5.5);
    await evaluate('panel.focusQty();true');
    for(const key of 'AJB123')await call('Input.dispatchKeyEvent',{type:'keyDown',key,text:key});
    console.log(await evaluate('JSON.stringify({buffer:panel.qtyScanText,raw:panel.controls.qty.$input.val(),active:document.activeElement?.dataset?.fieldname,dialogs:frappe.ui.open_dialogs?.map(d=>({title:d.title,text:d.$wrapper?.text()?.slice(-500)}))})'));
    await press('Enter');await evaluate('(async()=>{await panel.queue;if(panel.error)throw panel.error;})()');
    assert.equal(await evaluate('panel.row().qty'),6.5);
    fs.writeFileSync('/tmp/pi-qty-entry.json',JSON.stringify({results,paste:5.5,repeatScanQty:6.5,errors},null,2));assert.deepEqual(errors,[]);
    console.log('PASS: slow decimal typing, background sync, Enter, paste, Tab, stock conversion and repeated scan');
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
