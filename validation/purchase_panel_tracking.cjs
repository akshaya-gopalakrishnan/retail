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
    const doctype = process.env.RETAIL_TRACKING_DOCTYPE || 'Purchase Receipt';
    assert(['Purchase Invoice','Purchase Receipt'].includes(doctype));
    const route=doctype==='Purchase Invoice'?'purchase-invoice':'purchase-receipt';
    await call('Network.enable'); await call('Runtime.enable'); await call('Page.enable');
    await call('Network.setCookie', {name: 'sid', value: process.env.RETAIL_SID, url: base});
    await call('Emulation.setDeviceMetricsOverride', {width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false});
    // Disable unrelated browser draft-recovery prompts in this isolated test profile.
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'window.__retail_local_draft_recovery_booted=true;'});
    await call('Page.navigate', {url: base + '/app/'+route+'/new-'+route});
    await wait(`window.cur_frm?.doc?.doctype === ${JSON.stringify(doctype)} && window.retail?.purchase_packing_search`);


    await evaluate(`window.previousPurchaseName=cur_frm.doc.name;cur_frm.doc.__unsaved=0;frappe.new_doc(${JSON.stringify(doctype)});true`);
    await wait(`cur_frm?.doc?.doctype === ${JSON.stringify(doctype)} && cur_frm.doc.name!==previousPurchaseName && Boolean(cur_frm.__pi_item_panel)`);
    await evaluate(`(async()=>{
        window.panel=cur_frm.__pi_item_panel;
        const suppliers=await frappe.db.get_list('Supplier',{fields:['name'],limit:1});
        const warehouses=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1});
        await cur_frm.set_value({supplier:suppliers[0].name,set_warehouse:warehouses[0].name,custom_allow_selling_price:1});
        await new Promise(resolve=>frappe.after_ajax(resolve));await new Promise(resolve=>setTimeout(resolve,1500));
        if(cur_frm.doc.doctype==='Purchase Invoice')await cur_frm.set_value({update_stock:1,bill_no:'TRACK-CHECK-'+Date.now(),bill_date:cur_frm.doc.posting_date});
        panel.bindScanner();
        window.findScrollRoot=element=>{for(let p=element.parentElement;p;p=p.parentElement){if(/auto|scroll/.test(getComputedStyle(p).overflowY)&&p.scrollHeight>p.clientHeight+2)return p;}return document.scrollingElement;};
        window.pageScrollRoot=findScrollRoot(panel.wrapper[0]);return true;
    })()`);
    const result=await evaluate(`(async()=>{
        const serials=Array.from({length:4},(_,i)=>'TRACK-'+Date.now()+'-'+i).join(String.fromCharCode(10));
        let savedName;
        try {
            await panel.run(()=>panel.add({item_code:'I-66',uom:'Nos'}));if(panel.error)throw panel.error;
            await panel.controls.qty.set_value(3);await panel.controls.custom_foc_qty.set_value(1);
            panel.controls.serial_no.$input[0].focus();panel.controls.serial_no.$input.val(serials).trigger('input');
            panel.applyButton[0].focus();panel.applyButton[0].click();await panel.queue;if(panel.error)throw panel.error;
            const after=cur_frm.doc.items.find(r=>r.item_code==='I-66');
            if(after.serial_no!==serials||after.qty!==3)throw Error('Serial values lost on Add');
            await panel.run(()=>panel.add({item_code:'I-57',uom:'Nos'}));if(panel.error)throw panel.error;
            await panel.controls.qty.set_value(2);await panel.controls.custom_foc_qty.set_value(1);
            panel.controls.batch_no.$input[0].focus();panel.controls.batch_no.$input.val('2').trigger('input');
            panel.applyButton[0].focus();panel.applyButton[0].click();await panel.queue;if(panel.error)throw panel.error;
            if(cur_frm.doc.items.find(r=>r.item_code==='I-57').batch_no!=='2')throw Error('Batch lost on Add');
            await new Promise(resolve=>setTimeout(resolve,3500));
            if(after.qty!==3||after.custom_foc_qty!==1)throw Error('Delayed serial handler changed paid or free Qty');
            await cur_frm.save();if(cur_frm.is_new()||cur_frm.is_dirty())throw Error('Draft save failed');savedName=cur_frm.doc.name;
            const saved=await frappe.db.get_doc(cur_frm.doc.doctype,savedName);
            const clock=saved.items.find(r=>r.item_code==='I-66'&&!r.custom_foc_parent);
            const clockFree=saved.items.find(r=>r.custom_foc_parent===clock.custom_foc_key);
            const sugar=saved.items.find(r=>r.item_code==='I-57'&&!r.custom_foc_parent);
            const sugarFree=saved.items.find(r=>r.custom_foc_parent===sugar.custom_foc_key);
            if(clock.serial_no.split(String.fromCharCode(10)).length!==3||clockFree.serial_no.split(String.fromCharCode(10)).length!==1)throw Error('Saved FOC serial allocation lost');
            if(sugar.batch_no!=='2'||sugarFree.batch_no!=='2')throw Error('Saved paid/free batch lost');
            if(clockFree.rate!==0||clockFree.amount!==0||sugarFree.rate!==0||sugarFree.amount!==0)throw Error('FOC rows must have zero rate and amount');
            await cur_frm.reload_doc();
            await panel.select(clock.name);
            if(panel.controls.serial_no.get_value()!==serials)throw Error('Combined serial list did not survive reload');
            panel.clear();
            frappe.validated=true;await cur_frm.script_manager.trigger('before_submit');
            const prompt=frappe.ui.open_dialogs?.some(dialog=>dialog.title==='Enter Batch / Serial Numbers');
            if(prompt||frappe.validated===false)throw Error('Submit requested tracking details again');
            return {doctype:saved.doctype,serialsPreserved:true,paidQty:clock.qty,freeQty:clockFree.qty,paidSerials:3,freeSerials:1,batch:sugar.batch_no,freeBatch:sugarFree.batch_no,repeatedTrackingPrompt:false,docstatus:saved.docstatus};
        } finally {
            savedName ||= !cur_frm.is_new() ? cur_frm.doc.name : null;
            if(savedName)await frappe.call({method:'frappe.client.delete',args:{doctype:cur_frm.doc.doctype,name:savedName}});
            cur_frm.doc.__unsaved=0;
        }
    })()`);
    console.log(JSON.stringify(result));assert.equal(result.docstatus,0);
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
