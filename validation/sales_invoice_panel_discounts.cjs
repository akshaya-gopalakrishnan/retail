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
        const result = await call('Runtime.evaluate', {expression:'Promise.race([eval('+JSON.stringify(expression)+'),new Promise((_,reject)=>setTimeout(()=>reject(Error("Timed out: "+JSON.stringify({stage:window.discountStage,name:window.cur_frm?.doc?.name,busy:window.panel?.busy,dirty:[...(window.panel?.dirtyFields||[])],dialogs:frappe.ui.open_dialogs?.map(d=>d.title)}))),20000))])', awaitPromise: true, returnByValue: true});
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

    await evaluate('cur_frm.set_value("ignore_pricing_rule",1)');
    const close=(actual,expected,label)=>assert(Math.abs(actual-expected)<0.011,label+': '+actual+' != '+expected);
    const state=()=>evaluate('(()=>{const r=panel.row();return {rate:r.rate,incl:r.custom_rate_including_vat,amount:r.amount,total:r.custom_amount_including_vat,vat:r.custom_vat_amount,percent:r.discount_percentage,discount:r.discount_amount};})()');
    const edit=async(field,value)=>{
        await evaluate('panel.controls['+JSON.stringify(field)+'].set_focus();document.activeElement.select();true');
        await call('Input.insertText',{text:String(value)});
        await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
        await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
        await evaluate('(async()=>{await panel.queue;if(panel.error)throw panel.error;return true;})()');
    };
    await evaluate('(async()=>{await panel.run(()=>panel.add({item_code:testItem.name}));if(panel.error)throw panel.error;await panel.controls.qty.set_value(2);return true;})()');
    await edit('rate',80);await edit('discount_percentage',10);
    let value=await state();close(value.rate,72,'10% of entered 80');close(value.incl,75.6,'inclusive unit');close(value.amount,144,'exclusive amount');close(value.total,151.2,'inclusive amount');close(value.vat,7.2,'VAT');
    console.log(JSON.stringify({enteredExcl80Discount10:value}));
    await edit('discount_percentage',20);value=await state();close(value.rate,64,'discount change uses stable base');
    // Discount Amount is the final field. Set it without Enter to inspect preview,
    // then terminal Enter must commit the same price to the table.
    await evaluate('panel.controls.discount_amount.set_value(5)');value=await state();close(value.rate,75,'amount discount from entered 80');close(value.discount,5,'per-unit amount');close(value.percent,6.25,'matching percent');close(value.total,157.5,'incl total after amount discount');
    await edit('discount_percentage',0);value=await state();close(value.rate,80,'zero restores entered base');
    await edit('custom_rate_including_vat',84);await edit('discount_percentage',10);value=await state();close(value.rate,72,'inclusive entry base');close(value.incl,75.6,'inclusive discount result');
    await edit('custom_amount_including_vat',168);await edit('discount_percentage',10);value=await state();close(value.rate,72,'inclusive amount entry base');close(value.total,151.2,'inclusive amount discount');
    await edit('amount',160);await edit('discount_percentage',10);value=await state();close(value.rate,72,'exclusive amount entry base');
    // Force a real header-context refresh while the explicitly entered base and discount are staged.
    await evaluate('panel.controls.qty.set_value(3)');
    await evaluate('cur_frm.set_value("ignore_pricing_rule",0)');
    await evaluate('(async()=>{await panel.refreshDraftContext();return true;})()');value=await state();close(value.rate,72,'context refresh does not compound discount');
    await evaluate('panel.controls.qty.set_value(2)');
    await evaluate('cur_frm.set_value("ignore_pricing_rule",1)');
    await evaluate('(async()=>{await panel.run(()=>panel.apply());if(panel.error)throw panel.error;return true;})()');
    let row=await evaluate('(()=>{const r=cur_frm.doc.items.find(r=>r.item_code);return {rate:r.rate,incl:r.custom_rate_including_vat,discount:r.discount_amount,percent:r.discount_percentage,base:r.rate_with_margin,priceList:r.price_list_rate};})()');
    close(row.rate,72,'committed rate');close(row.base,80,'native entered base');close(row.percent,10,'native percentage');close(row.discount,8,'native discount amount');console.log(JSON.stringify({committed:row}));
    // Start with a manually edited grid rate below the catalogue price.
    await evaluate(`(async()=>{
        const r=cur_frm.doc.items.find(r=>r.item_code);
        await frappe.model.set_value(r.doctype,r.name,'price_list_rate',100);
        await frappe.model.set_value(r.doctype,r.name,'rate',80);await frappe.after_ajax();
        await panel.select(r.name);return true;
    })()`);
    value=await state();close(value.percent,0,'grid-entered price starts a new panel discount');
    await edit('discount_percentage',20);value=await state();close(value.rate,64,'discount equal to the old catalogue discount still uses entered rate');
    await edit('discount_percentage',10);value=await state();close(value.rate,72,'discount from manually entered grid rate');console.log('PASS: grid-entered rate discount preview');
    await evaluate('(async()=>{await panel.run(()=>panel.apply());if(panel.error)throw panel.error;return true;})()');
    const saved=await evaluate(`(async()=>{
        window.discountStage="initial-save";await cur_frm.save();const name=cur_frm.doc.name;console.log("Validation draft",name);
        try {
            window.discountStage="reload";await new Promise(resolve=>setTimeout(resolve,2600));await cur_frm.reload_doc();
            const r=cur_frm.doc.items.find(r=>r.item_code);
            if(Math.abs(r.rate-72)>.01||Math.abs(r.discount_percentage-10)>.01||Math.abs(r.discount_amount-8)>.01||Math.abs(r.price_list_rate-100)>.01)throw Error('Saved native discount fields differ: '+JSON.stringify(r));
            const saved={rate:r.rate,base:r.rate_with_margin,priceList:r.price_list_rate,percent:r.discount_percentage,discount:r.discount_amount,incl:r.custom_rate_including_vat,total:r.custom_amount_including_vat};
            window.discountStage="reselect";await panel.select(r.name);await panel.controls.discount_percentage.set_value(20);
            if(Math.abs(panel.row().rate-64)>.01)throw Error('Reloaded discount compounded from discounted price');
            await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
            window.discountStage="second-save";await cur_frm.save();const doc=await frappe.db.get_doc('Sales Invoice',name);
            saved.changedRate=doc.items.find(r=>r.item_code).rate;
            await panel.run(()=>panel.add({item_code:testItem.name}));if(panel.error)throw panel.error;
            await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
            saved.repeatRate=cur_frm.doc.items.find(r=>r.item_code).rate;
            saved.repeatQty=cur_frm.doc.items.find(r=>r.item_code).qty;
            return saved;
        } finally {await frappe.call({method:'frappe.client.delete',args:{doctype:'Sales Invoice',name}});cur_frm.doc.__unsaved=0;}
    })()`);
    close(saved.rate,72,'saved rate');close(saved.base,80,'saved base');close(saved.priceList,100,'catalogue price retained');close(saved.changedRate,64,'saved updated discount');close(saved.repeatRate,64,'repeated entry retains entered price and discount');close(saved.repeatQty,3,'repeated entry increments quantity');console.log(JSON.stringify({saved}));
    assert.deepEqual(errors,[]);
    console.log('PASS: entered exclusive/inclusive rates and amounts, stable percentage/amount discounts, context refresh, grid-edited base, native VAT and save/reload.');
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
