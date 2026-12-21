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


    await call('Page.navigate',{url:base+'/app/sales-order/new-sales-order'});
    await wait('window.cur_frm?.doc?.doctype === "Sales Order" && Boolean(cur_frm.__pi_item_panel)');
    const results=[];
    for(const doctype of ['Sales Order','Quotation']){
        if(doctype==='Quotation'){
            await evaluate('cur_frm.doc.__unsaved=0;frappe.new_doc("Quotation");true');
            await wait('window.cur_frm?.doc?.doctype === "Quotation" && Boolean(cur_frm.__pi_item_panel)');
        }
        const setup=await evaluate(`(async()=>{
            window.panel=cur_frm.__pi_item_panel;
            const customers=await frappe.db.get_list('Customer',{fields:['name'],limit:1});
            const values={ignore_pricing_rule:1};
            if(cur_frm.doc.doctype==='Quotation')Object.assign(values,{quotation_to:'Customer',party_name:customers[0].name});
            else {
                values.customer=customers[0].name;values.delivery_date=frappe.datetime.add_days(frappe.datetime.get_today(),7);
                const warehouses=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1});
                values.set_warehouse=warehouses[0].name;
            }
            await cur_frm.set_value(values);await frappe.after_ajax();await new Promise(resolve=>setTimeout(resolve,1500));
            panel.bindScanner();
            const f=cur_frm.fields_dict.scan_barcode;
            f.$input.val('w1');f.$input[0].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
            await panel.queue;if(panel.error)throw panel.error;
            return {controls:Object.keys(panel.controls),item:panel.row().item_code,rows:cur_frm.doc.items.filter(r=>r.item_code).length,scanVisible:f.$wrapper.is(':visible')};
        })()`);
        assert.equal(setup.item,'I-1');assert.equal(setup.rows,0);assert(setup.scanVisible);
        assert(setup.controls.includes('discount_percentage'));assert(!setup.controls.includes('custom_new_sell_rate'));
        assert.equal(setup.controls.includes('delivery_date'),doctype==='Sales Order');
        const preview=await evaluate(`(async()=>{
            await panel.controls.qty.set_value(5);await panel.controls.custom_rate_including_vat.set_value(84);await panel.controls.discount_percentage.set_value(10);
            if(panel.controls.delivery_date)await panel.controls.delivery_date.set_value(frappe.datetime.add_days(frappe.datetime.get_today(),10));
            return {rate:panel.row().rate,incl:panel.row().custom_rate_including_vat,amount:panel.row().amount,total:panel.row().custom_amount_including_vat,percent:panel.row().discount_percentage};
        })()`);
        assert.equal(preview.rate,72);assert.equal(preview.incl,75.6);assert.equal(preview.amount,360);assert.equal(preview.total,378);assert.equal(preview.percent,10);
        // Terminal Enter must commit the preview to the native items table.
        await evaluate('panel.controls.discount_amount.set_focus();true');
        await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
        await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
        const committed=await evaluate(`(async()=>{
            await panel.queue;if(panel.error)throw panel.error;await frappe.after_ajax();
            const r=cur_frm.doc.items.find(r=>r.item_code);
            return {qty:r.qty,rate:r.rate,percent:r.discount_percentage,incl:r.custom_rate_including_vat,date:r.delivery_date,cleared:!panel.row(),focusScan:document.activeElement===cur_frm.fields_dict.scan_barcode.$input[0]};
        })()`);
        assert.equal(committed.qty,5);assert.equal(committed.rate,72);assert.equal(committed.percent,10);assert.equal(committed.incl,75.6);assert(committed.cleared);assert(committed.focusScan);
        if(doctype==='Sales Order')assert.equal(committed.date,await evaluate('frappe.datetime.add_days(frappe.datetime.get_today(),10)'));
        const existing=await evaluate(`(async()=>{
            const r=cur_frm.doc.items.find(r=>r.item_code);await panel.select(r.name);
            await panel.controls.discount_percentage.set_value(20);await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
            return {rate:r.rate,incl:r.custom_rate_including_vat,percent:r.discount_percentage,date:r.delivery_date};
        })()`);
        assert.equal(existing.rate,64);assert.equal(existing.incl,67.2);assert.equal(existing.percent,20);
        const persisted=await evaluate(`(async()=>{
            const f=cur_frm.fields_dict.scan_barcode;
            for(let i=0;i<2;i++){f.$input.val('w1');f.$input[0].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));}
            await panel.queue;if(panel.error)throw panel.error;
            if(panel.row().qty!==2)throw Error('Repeated scans did not stage Qty 2');
            await panel.controls.rate.set_value(40);
            await cur_frm.save();const name=cur_frm.doc.name;
            try {
                const saved=await frappe.db.get_doc(cur_frm.doc.doctype,name);
                return {doctype:saved.doctype,status:saved.docstatus,rows:saved.items.filter(r=>r.item_code).map(r=>({qty:r.qty,rate:r.rate,date:r.delivery_date,percent:r.discount_percentage})),saved:!cur_frm.is_new()};
            } finally {await frappe.call({method:'frappe.client.delete',args:{doctype:cur_frm.doc.doctype,name}});cur_frm.doc.__unsaved=0;}
        })()`);
        assert(persisted.saved);assert.equal(persisted.status,0);
        if(doctype==='Sales Order'){
            assert.equal(persisted.rows.length,2);assert.equal(persisted.rows[0].qty,5);assert.equal(persisted.rows[0].rate,64);
            assert.equal(persisted.rows[1].qty,2);assert.equal(persisted.rows[1].rate,40);assert.notEqual(persisted.rows[0].date,persisted.rows[1].date);
        }else{assert.equal(persisted.rows.length,1);assert.equal(persisted.rows[0].qty,7);assert.equal(persisted.rows[0].rate,40);}
        results.push({doctype,setup,preview,committed,existing,persisted});console.log(JSON.stringify(results.at(-1)));
        await evaluate('panel.wrapper[0].scrollIntoView({block:"center"});true');
        const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync('/tmp/'+doctype.toLowerCase().replaceAll(' ','-')+'-item-panel.png',Buffer.from(shot.data,'base64'));
    }
    assert.deepEqual(errors,[]);console.log('PASS: Sales Order and Quotation panels, barcode repeats, discount/VAT preview, terminal Enter, existing-row edit, delivery dates, pending-entry save and draft cleanup.');
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
