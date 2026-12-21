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

    await call('Page.navigate', {url: base + '/app/sales-invoice/new-sales-invoice'});
    await wait('window.cur_frm?.doc?.doctype === "Sales Invoice" && Boolean(cur_frm.__pi_item_panel)');
    const setup = await evaluate(`(async()=>{
        window.panel=cur_frm.__pi_item_panel;
        const customers=await frappe.db.get_list('Customer',{fields:['name'],limit:1});
        const warehouses=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1});
        await cur_frm.set_value({customer:customers[0].name,set_warehouse:warehouses[0].name,update_stock:0});
        await new Promise(resolve=>frappe.after_ajax(resolve));await new Promise(resolve=>setTimeout(resolve,1200));
        panel.bindScanner();
        const items=await frappe.db.get_list('Item',{fields:['name','stock_uom'],filters:{disabled:0,is_sales_item:1,has_variants:0,has_serial_no:0,has_batch_no:0},limit:200});
        const prices=await frappe.db.get_list('Item Price',{fields:['item_code','price_list_rate','uom'],filters:{price_list:cur_frm.doc.selling_price_list,price_list_rate:['>',0]},limit:200});
        window.testItem=items.find(item=>prices.some(price=>price.item_code===item.name&&price.uom===item.stock_uom));
        if(!testItem)throw Error('No priced untracked sales item available');
        return {controls:Object.keys(panel.controls),item:testItem,labels:Object.fromEntries(Object.entries(panel.controls).map(([k,v])=>[k,v.df.label]))};
    })()`);
    console.log(JSON.stringify({setup}));
    assert.equal(setup.labels.rate,'Sales Excl. VAT');
    assert.equal(setup.labels.custom_rate_including_vat,'Sales Incl. VAT');
    assert(setup.controls.includes('discount_percentage')); assert(setup.controls.includes('discount_amount'));
    assert(!setup.controls.includes('custom_new_sell_rate'));
    const preview=await evaluate(`(async()=>{
        await panel.run(()=>panel.add({item_code:testItem.name}));if(panel.error)throw panel.error;
        await panel.controls.qty.set_value(3);await panel.controls.rate.set_value(37);
        return {qty:panel.row().qty,rate:panel.row().rate,amount:panel.row().amount,realRows:cur_frm.doc.items.filter(r=>r.item_code).length};
    })()`);
    assert.equal(preview.qty,3);assert.equal(preview.rate,37);assert.equal(preview.amount,111);assert.equal(preview.realRows,0);
    const commit=await evaluate(`(async()=>{
        panel.controls.qty.$input[0].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',altKey:true,bubbles:true,cancelable:true}));
        await panel.queue;if(panel.error)throw panel.error;
        await new Promise(resolve=>frappe.after_ajax(resolve));
        const row=cur_frm.doc.items.find(r=>r.item_code===testItem.name);
        return {qty:row.qty,rate:row.rate,amount:row.amount,cleared:!panel.row()};
    })()`);
    console.log(JSON.stringify({preview,commit}));
    assert.equal(commit.qty,3);assert.equal(commit.rate,37);assert.equal(commit.amount,111);assert(commit.cleared);
    const edited=await evaluate(`(async()=>{
        const row=cur_frm.doc.items.find(r=>r.item_code===testItem.name);
        await panel.select(row.name);await panel.controls.qty.set_value(4);await panel.controls.rate.set_value(25);
        await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
        await new Promise(resolve=>frappe.after_ajax(resolve));
        await frappe.model.set_value(row.doctype,row.name,'qty',5);
        await panel.select(row.name);panel.sync(true);
        return {qty:row.qty,rate:row.rate,amount:row.amount,panelQty:panel.controls.qty.get_value()};
    })()`);
    console.log(JSON.stringify({edited}));
    assert.equal(edited.qty,5);assert.equal(edited.rate,25);assert.equal(edited.amount,125);assert.equal(edited.panelQty,5);
    await evaluate('panel.clear();true');
    const discounted=await evaluate(`(async()=>{
        await panel.run(()=>panel.add({item_code:testItem.name}));if(panel.error)throw panel.error;
        const base=panel.row().rate_with_margin||panel.row().price_list_rate;
        await panel.controls.discount_percentage.set_value(10);
        const preview={base,rate:panel.row().rate,discount:panel.row().discount_percentage};
        await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
        const row=cur_frm.doc.items.find(r=>r.item_code===testItem.name);
        return {preview,qty:row.qty,rate:row.rate,discount:row.discount_percentage};
    })()`);
    console.log(JSON.stringify({discounted}));
    assert.equal(discounted.qty,6);assert.equal(discounted.discount,10);
    const scans=await evaluate(`(async()=>{
        const row=cur_frm.doc.items.find(r=>r.item_code===testItem.name),barcode='AJB123';
        const field=cur_frm.fields_dict.scan_barcode;
        for(let i=0;i<3;i++){
            field.$input.val(barcode);
            field.$input[0].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
        }
        await panel.queue;if(panel.error)throw panel.error;
        const result={qty:panel.row().qty,realQty:row.qty,focusQty:document.activeElement===panel.controls.qty.$input[0]};
        panel.controls.qty.$input[0].dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));
        result.focusScan=document.activeElement===field.$input[0];
        panel.clear();panel.selectorButton[0].click();panel.pickerSearch.val(testItem.name).trigger('input');
        result.matches=panel.pickerList.find('button').length;panel.closePicker();
        panel.wrapper[0].scrollIntoView({block:'center'});
        return result;
    })()`);
    console.log(JSON.stringify({scans}));assert.equal(scans.qty,3);assert.equal(scans.realQty,6);assert(scans.focusQty);assert(scans.focusScan);assert.equal(scans.matches,1);
    await call('Page.captureScreenshot' ,{format:'png'}).then(shot=>fs.writeFileSync('/tmp/sales-invoice-item-panel.png',Buffer.from(shot.data,'base64')));
    // Save must flush a pending entry. Delete the test draft after checking persisted values.
    const persisted=await evaluate(`(async()=>{
        await cur_frm.set_value('ignore_pricing_rule',1);
        await panel.run(()=>panel.add({item_code:testItem.name}));if(panel.error)throw panel.error;
        await panel.controls.qty.set_value(2);await panel.controls.rate.set_value(30);
        await cur_frm.save();
        const name=cur_frm.doc.name;
        try {
            const saved=await frappe.db.get_doc('Sales Invoice',name),row=saved.items.find(r=>r.item_code===testItem.name);
            return {saved:!cur_frm.is_new(),docstatus:saved.docstatus,qty:row.qty,rate:row.rate,amount:row.amount};
        } finally {await frappe.call({method:'frappe.client.delete',args:{doctype:'Sales Invoice',name}});cur_frm.doc.__unsaved=0;}
    })()`);
    console.log(JSON.stringify({persisted}));
    assert(persisted.saved);assert.equal(persisted.docstatus,0);assert.equal(persisted.qty,8);assert.equal(persisted.rate,30);assert.equal(persisted.amount,240);
    await evaluate('cur_frm.doc.__unsaved=0;frappe.new_doc("Purchase Invoice");true');
    await wait('cur_frm?.doc?.doctype === "Purchase Invoice" && Boolean(cur_frm.__pi_item_panel)');
    const purchase=await evaluate(`(async()=>{
        const p=cur_frm.__pi_item_panel;
        const suppliers=await frappe.db.get_list('Supplier',{fields:['name'],limit:1});
        await cur_frm.set_value({supplier:suppliers[0].name,update_stock:0});
        await new Promise(resolve=>frappe.after_ajax(resolve));await new Promise(resolve=>setTimeout(resolve,1500));
        await p.run(()=>p.add({search_value:'AJB123',barcode:'AJB123'},true));if(p.error)throw p.error;
        await p.run(()=>p.add({search_value:'AJB123',barcode:'AJB123'},true));if(p.error)throw p.error;
        await p.controls.rate.set_value(37);await p.run(()=>p.apply());if(p.error)throw p.error;
        const row=cur_frm.doc.items.find(r=>r.item_code);
        return {qty:row.qty,rate:row.rate,amount:row.amount,label:p.controls.rate.df.label};
    })()`);
    console.log(JSON.stringify({purchase}));assert.equal(purchase.qty,2);assert.equal(purchase.rate,37);assert.equal(purchase.amount,74);assert.equal(purchase.label,'Purchase Excl. VAT');
    assert.deepEqual(errors,[]);
    console.log('PASS: Sales Invoice panel preview, native commit, edits, discounts, grid sync and draft persistence.');
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
