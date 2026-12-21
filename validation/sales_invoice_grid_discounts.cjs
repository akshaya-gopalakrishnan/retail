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
        const result = await call('Runtime.evaluate', {expression:'Promise.race([eval('+JSON.stringify(expression)+'),new Promise((_,reject)=>setTimeout(()=>reject(Error("Timed out: "+JSON.stringify({stage:window.discountStage,name:window.cur_frm?.doc?.name,busy:window.panel?.busy,dirty:[...(window.panel?.dirtyFields||[])],dialogs:frappe.ui.open_dialogs?.map(d=>({title:d.title,text:d.$body?.text()}))}))),20000))])', awaitPromise: true, returnByValue: true});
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


    await evaluate(`(async()=>{
        await cur_frm.set_value('ignore_pricing_rule',1);
        await panel.run(()=>panel.add({item_code:testItem.name}));if(panel.error)throw panel.error;
        await panel.controls.qty.set_value(5);await panel.controls.rate.set_value(33.33);
        await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
        window.testRow=cur_frm.doc.items.find(r=>r.item_code);
        await frappe.model.set_value(testRow.doctype,testRow.name,'price_list_rate',30);
        await frappe.model.set_value(testRow.doctype,testRow.name,'rate',33.33);
        await frappe.after_ajax();return true;
    })()`);
    const editGrid=async(field,value)=>{
        await evaluate(`(()=>{
            cur_frm.refresh_field('items');
            const gridRow=cur_frm.fields_dict.items.grid.grid_rows_by_docname[testRow.name];
            gridRow.toggle_editable_row(true);
            const field=gridRow.on_grid_fields_dict[${JSON.stringify(field)}];
            if(!field)throw Error('Grid column not editable: '+${JSON.stringify(field)});
            field.set_focus();field.$input[0].select();return true;
        })()`);
        await call('Input.insertText',{text:String(value)});
        await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        await pause(700);
        return evaluate('(async()=>{await cur_frm.__retail_grid_discount_queue;await frappe.after_ajax();const r=testRow;return {rate:r.rate,percent:r.discount_percentage,discount:r.discount_amount,base:r.rate_with_margin,incl:r.custom_rate_including_vat,qty:r.qty};})()');
    };
    const close=(actual,expected)=>assert(Math.abs(actual-expected)<0.001,actual+' != '+expected);
    let result=await editGrid('discount_percentage',10);
    console.log(JSON.stringify({grid10:result}));close(result.percent,10);close(result.base,33.33);close(result.rate,30);close(result.discount,3.33);
    result=await editGrid('discount_percentage',20);console.log(JSON.stringify({grid20:result}));close(result.percent,20);close(result.rate,26.66);close(result.base,33.33);
    result=await editGrid('discount_amount',3.33);console.log(JSON.stringify({gridAmount:result}));close(result.rate,30);close(result.base,33.33);close(result.percent,100*3.33/33.33);
    result=await editGrid('discount_percentage',10);close(result.percent,10);close(result.rate,30);
    const saved=await evaluate(`(async()=>{
        // Tabbing out of the final grid column creates a new entry row.
        // This fixture saves only the row whose discounts were exercised.
        for(const row of cur_frm.doc.items.filter(row=>row.name!==testRow.name))frappe.model.clear_doc(row.doctype,row.name);
        cur_frm.doc.items=cur_frm.doc.items.filter(row=>row.name===testRow.name);cur_frm.refresh_field('items');
        await cur_frm.save();const name=cur_frm.doc.name;
        try {
            const doc=await frappe.db.get_doc('Sales Invoice',name),r=doc.items.find(r=>r.item_code);
            return {percent:r.discount_percentage,rate:r.rate,base:r.rate_with_margin,incl:r.custom_rate_including_vat};
        } finally {await frappe.call({method:'frappe.client.delete',args:{doctype:'Sales Invoice',name}});cur_frm.doc.__unsaved=0;}
    })()`);
    console.log(JSON.stringify({saved}));close(saved.percent,10);close(saved.rate,30);close(saved.base,33.33);close(saved.incl,31.5);
    assert.deepEqual(errors,[]);
    console.log('PASS: actual grid percentage and amount entry, currency rounding, stable base and saved percentage.');
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
