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


    const press=async (key,shift=false)=>{
        await call('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode:13,modifiers:shift?8:0});
        await call('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:13,modifiers:shift?8:0});
        await evaluate('(async()=>{await panel.queue;if(panel.error)throw panel.error;return true;})()');
    };
    await call('Page.navigate',{url:base+'/app/sales-invoice/new-sales-invoice'});
    await wait('window.cur_frm?.doc?.doctype === "Sales Invoice" && Boolean(cur_frm.__pi_item_panel)');
    const results=[];
    for(const doctype of ['Sales Invoice','Purchase Invoice','Purchase Receipt','Purchase Order']){
        if(doctype!=='Sales Invoice'){
            await evaluate('cur_frm.doc.__unsaved=0;frappe.new_doc('+JSON.stringify(doctype)+');true');
            await wait('window.cur_frm?.doc?.doctype === '+JSON.stringify(doctype)+' && Boolean(cur_frm.__pi_item_panel)');
        }
        await evaluate(`(async()=>{
            window.panel=cur_frm.__pi_item_panel;
            const party=cur_frm.doc.doctype==='Sales Invoice'?'Customer':'Supplier';
            const parties=await frappe.db.get_list(party,{fields:['name'],limit:1});
            const warehouses=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1});
            const values={set_warehouse:warehouses[0].name,ignore_pricing_rule:1};
            values[party==='Customer'?'customer':'supplier']=parties[0].name;
            if(cur_frm.doc.doctype!=='Purchase Receipt')values.update_stock=0;
            if(cur_frm.fields_dict.custom_allow_selling_price)values.custom_allow_selling_price=0;
            if(cur_frm.doc.doctype==='Purchase Order')values.schedule_date=frappe.datetime.get_today();
            await cur_frm.set_value(values);await frappe.after_ajax();await new Promise(resolve=>setTimeout(resolve,1500));
            panel.bindScanner();await panel.run(()=>panel.add({search_value:'AJB123',barcode:'AJB123'},true));if(panel.error)throw panel.error;
            await panel.controls.qty.set_value(2);await panel.controls.rate.set_value(37);
            window.entryInputs=()=>[panel.search,...Object.values(panel.controls)].filter(c=>!c.df.read_only&&c.$input?.[0]&&!c.$input[0].disabled&&!c.$input[0].readOnly&&c.$input[0].getClientRects().length)
                .sort((a,b)=>a.$input[0].getBoundingClientRect().top-b.$input[0].getBoundingClientRect().top||a.$input[0].getBoundingClientRect().left-b.$input[0].getBoundingClientRect().left);
            panel.controls.qty.set_focus();return true;
        })()`);
        const order=await evaluate('entryInputs().map(c=>c.df.fieldname)');
        const first=order.indexOf('qty');
        for(let i=first;i<order.length;i++){
            assert.equal(await evaluate('entryInputs().find(c=>c.$input[0]===document.activeElement)?.df.fieldname'),order[i],doctype+' Enter focus');
            if(order[i]==='qty'||order[i]==='rate'){
                await evaluate('document.activeElement.select();true');
                await call('Input.insertText',{text:order[i]==='qty'?'5':'40'});
            }
            await press('Enter');
            if(order[i]==='qty'||order[i]==='rate'){
                const entered=await evaluate('({qty:panel.row()?.qty,rate:panel.row()?.rate,amount:panel.row()?.amount})');
                assert.equal(entered.qty,5,doctype+' typed Qty must survive Enter');
                assert.equal(entered.rate,order[i]==='qty'?37:40,doctype+' Enter must retain the entered rate');
                assert.equal(entered.amount,order[i]==='qty'?185:200);
            }
            if(i+1<order.length)assert.equal(await evaluate('entryInputs().find(c=>c.$input[0]===document.activeElement)?.df.fieldname'),order[i+1]);
        }
        const committed=await evaluate(`(()=>{const row=cur_frm.doc.items.find(r=>r.item_code);return {qty:row.qty,rate:row.rate,amount:row.amount,cleared:!panel.row(),focusScan:document.activeElement===cur_frm.fields_dict.scan_barcode.$input[0]};})()`);
        assert.equal(committed.qty,5);assert.equal(committed.rate,40);assert.equal(committed.amount,200);assert(committed.cleared);assert(committed.focusScan);
        results.push({doctype,order,...committed});
        console.log(JSON.stringify(results.at(-1)));
        await evaluate('(async()=>{await panel.select(cur_frm.doc.items.find(r=>r.item_code).name);panel.controls.qty.set_focus();document.activeElement.select();return true;})()');
        await call('Input.insertText',{text:'6'});await press('Enter');
        assert.equal(await evaluate('panel.controls.qty.get_value()'),6,doctype+' existing row Qty retains typed value');
        await evaluate('panel.controls.rate.set_focus();document.activeElement.select();true');
        await call('Input.insertText',{text:'45'});await press('Enter');
        assert.equal(await evaluate('panel.controls.rate.get_value()'),45,doctype+' existing row rate retains typed value');
        await evaluate('entryInputs().at(-1).set_focus();true');await press('Enter');
        const updated=await evaluate('(()=>{const r=cur_frm.doc.items.find(r=>r.item_code);return {qty:r.qty,rate:r.rate,amount:r.amount};})()');
        assert.equal(updated.qty,6);assert.equal(updated.rate,45);assert.equal(updated.amount,270);
        console.log(JSON.stringify({doctype,existingRow:updated}));
    }
    // Quick Entry uses the same navigation and terminal Enter behavior.
    await evaluate('cur_frm.doc.__unsaved=0;frappe.new_doc("Purchase Invoice");true');
    await wait('window.cur_frm?.doc?.doctype === "Purchase Invoice" && Boolean(cur_frm.__pi_item_panel)');
    await evaluate(`(async()=>{
        const suppliers=await frappe.db.get_list('Supplier',{fields:['name'],limit:1});
        await cur_frm.set_value({supplier:suppliers[0].name,update_stock:0,custom_allow_selling_price:0});await frappe.after_ajax();await new Promise(resolve=>setTimeout(resolve,1500));
        Array.from(document.querySelectorAll('.custom-actions button')).find(b=>b.textContent.trim()==='Quick Entry'&&b.getClientRects().length).click();return true;
    })()`);
    await wait('cur_frm.__quick_receipt?.dialog.$wrapper.is(":visible") && Boolean(cur_frm.__quick_receipt.itemPanel)');
    await pause(800);
    await evaluate(`(async()=>{
        window.panel=cur_frm.__quick_receipt.itemPanel;
        await panel.run(()=>panel.add({search_value:'AJB123',barcode:'AJB123'},true));if(panel.error)throw panel.error;
        await panel.controls.qty.set_value(2);await panel.controls.rate.set_value(37);panel.controls.qty.set_focus();return true;
    })()`);
    const quickOrder=await evaluate('entryInputs().map(c=>c.df.fieldname)');
    assert.equal(quickOrder.at(-1),'custom_amount_including_vat');
    for(let i=quickOrder.indexOf('qty');i<quickOrder.length;i++){
        assert.equal(await evaluate('entryInputs().find(c=>c.$input[0]===document.activeElement)?.df.fieldname'),quickOrder[i]);
        if(i===quickOrder.length-1){
            await evaluate('document.activeElement.select();true');await call('Input.insertText',{text:'84'});
        }
        await press('Enter');
    }
    const quick=await evaluate('({qty:cur_frm.doc.items.find(r=>r.item_code).qty,rate:cur_frm.doc.items.find(r=>r.item_code).rate,cleared:!panel.row(),focusScan:document.activeElement===cur_frm.__quick_receipt.dialog.get_field("scan").$input[0]})');
    assert.equal(quick.qty,2);assert.equal(quick.rate,40);assert(quick.cleared);assert(quick.focusScan);
    console.log(JSON.stringify({quickEntry:quick}));assert.deepEqual(errors,[]);
    console.log('PASS: Enter advances over editable visible fields and terminal Enter commits in SI, PI, PR, PO and purchase Quick Entry.');
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
