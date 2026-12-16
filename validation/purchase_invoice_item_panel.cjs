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
    await call('Page.navigate', {url: base + '/app/purchase-receipt/new-purchase-receipt'});
    await wait('window.cur_frm?.doc?.doctype === "Purchase Receipt" && window.retail?.purchase_packing_search');


    await evaluate('cur_frm.doc.__unsaved=0;frappe.new_doc("Purchase Invoice");true');
    await wait('cur_frm?.doc?.doctype === "Purchase Invoice" && Boolean(cur_frm.__pi_item_panel)');
    await evaluate(`(async()=>{
        window.panel=cur_frm.__pi_item_panel;
        const suppliers=await frappe.db.get_list('Supplier',{fields:['name'],limit:1});
        const warehouses=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1});
        await cur_frm.set_value({supplier:suppliers[0].name,set_warehouse:warehouses[0].name,custom_allow_selling_price:1,update_stock:0});
        await new Promise(resolve=>frappe.after_ajax(resolve));await new Promise(resolve=>setTimeout(resolve,1500));
        panel.bindScanner();
        window.findScrollRoot=element=>{for(let p=element.parentElement;p;p=p.parentElement){if(/auto|scroll/.test(getComputedStyle(p).overflowY)&&p.scrollHeight>p.clientHeight+2)return p;}return document.scrollingElement;};
        window.pageScrollRoot=findScrollRoot(panel.wrapper[0]);return true;
    })()`);
    const settingsLayout=await evaluate(`(async()=>{
        await cur_frm.set_value('update_stock',1);await new Promise(resolve=>frappe.after_ajax(resolve));
        const fields=cur_frm.fields_dict,form=name=>fields[name].$wrapper.closest('form')[0];
        const result={warehousesWithBarcode:form('scan_barcode')===form('set_warehouse')&&form('scan_barcode')===form('rejected_warehouse'),
            checksSeparate:form('update_stock')!==form('scan_barcode')&&form('update_stock')===form('custom_allow_selling_price')};
        await cur_frm.set_value('update_stock',0);await new Promise(resolve=>frappe.after_ajax(resolve));return result;
    })()`);
    assert(settingsLayout.warehousesWithBarcode);assert(settingsLayout.checksSeparate);
    console.log('PASS: barcode and warehouses together, checkboxes in opposite column');
    await pause(1800); // Let the Update Stock refresh finish before measuring scan scroll.
    const results=[];
    const scan=await evaluate(`(async()=>{
        performance.clearResourceTimings();
        const field=cur_frm.fields_dict.scan_barcode;
        field.$input[0].focus({preventScroll:true});pageScrollRoot.scrollTop=Math.min(500,pageScrollRoot.scrollHeight-pageScrollRoot.clientHeight-10);
        const scrollBefore=pageScrollRoot.scrollTop;
        for(const key of ['Enter','Tab','j','m','Enter','Enter']) {
            field.$input.val('AJB123');
            field.$input[0].dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:['j','m'].includes(key),bubbles:true,cancelable:true}));
            // A second suffix/change delivery must see the consumed empty input.
            cur_frm.cscript.barcode_scanner.process_scan();
        }
        await panel.queue;if(panel.error)throw panel.error;
        return {scrollBefore,scrollAfter:pageScrollRoot.scrollTop,qty:panel.row()?.qty,item:panel.row()?.item_code,uom:panel.row()?.uom,factor:panel.row()?.conversion_factor,
            realRows:cur_frm.doc.items.filter(r=>r.item_code).length,duplicateScanner:panel.wrapper.find('[data-fieldname="panel_scan"]').length,
            requests:performance.getEntriesByType('resource').filter(r=>r.name.includes('/api/')).map(r=>r.name.replace(location.origin,''))};
    })()`);
    console.log(JSON.stringify({label:'six-scans-preview',...scan}));results.push({label:'six-scans-preview',...scan});
    assert(scan.scrollBefore>0);assert.equal(scan.scrollAfter,scan.scrollBefore);assert.equal(scan.qty,6);assert.equal(scan.realRows,0);assert.equal(scan.duplicateScanner,0);assert.equal(scan.uom,'Box-10');assert.equal(scan.factor,10);
    assert.equal(scan.requests.filter(r=>r.includes('line_fill.fill_line')).length,1);
    assert(await evaluate('document.activeElement === cur_frm.fields_dict.scan_barcode.$input[0]'), 'Scan must retain scanner focus');
    const press = async key => {
        await call('Input.dispatchKeyEvent', {type:'keyDown',key,code:key,windowsVirtualKeyCode:({Tab:9,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40})[key]});
        await call('Input.dispatchKeyEvent', {type:'keyUp',key,code:key});
        await pause(150);
    };
    await evaluate('panel.controls.qty.set_focus();true');
    await press('Tab');
    assert(await evaluate('document.activeElement === cur_frm.fields_dict.scan_barcode.$input[0]'), 'Qty Tab must focus scanner');
    await evaluate('panel.controls.qty.set_focus();true');
    await press('ArrowRight');
    assert(await evaluate('document.activeElement === panel.controls.custom_foc_qty.$input[0]'), 'Right must skip read-only UOM');
    await press('ArrowLeft');
    assert(await evaluate('document.activeElement === panel.controls.qty.$input[0]'), 'Left must focus Qty');
    await press('ArrowDown');
    assert(await evaluate('Object.values(panel.controls).some(c=>c.$input?.[0]===document.activeElement && c.$input[0].getBoundingClientRect().top>panel.controls.qty.$input[0].getBoundingClientRect().top+8)'), 'Down must focus editable field below');
    await press('ArrowUp');
    assert(await evaluate('document.activeElement.getBoundingClientRect().top < panel.info[0].getBoundingClientRect().top'), 'Up must return to main row');
    console.log('PASS: actual browser keyboard navigation');
    const preview=await evaluate(`(async()=>{
        await panel.controls.qty.set_value(7);await panel.controls.rate.set_value(20);
        panel.wrapper[0].scrollIntoView({block:'center'});
        return {qty:panel.row().qty,amount:panel.row().amount,rate:panel.row().rate,realRows:cur_frm.doc.items.filter(r=>r.item_code).length,
            height:Math.round(panel.wrapper[0].getBoundingClientRect().height),inputHeight:panel.controls.qty.$input[0].getBoundingClientRect().height};
    })()`);
    assert.equal(preview.qty,7);assert.equal(preview.rate,20);assert.equal(preview.amount,140);assert.equal(preview.realRows,0);assert.equal(preview.inputHeight,36);
    results.push({label:'detached-preview',...preview});
    const serialPanel=await evaluate(`(async()=>{
        const control=panel.controls.serial_no,old=panel.row().serial_no;
        const dirty=new Set(panel.dirtyFields);
        const tracking=panel.draft.message.item,originalFlags=[tracking.has_batch_no,tracking.has_serial_no];
        tracking.has_batch_no=0;tracking.has_serial_no=0;panel.sync(true);
        const nonTrackedReadOnly=panel.controls.batch_no.df.read_only&&control.df.read_only;
        tracking.has_batch_no=1;tracking.has_serial_no=1;panel.sync(true);
        const trackedWritable=!panel.controls.batch_no.df.read_only&&!control.df.read_only;
        await control.set_value(['PANEL-SERIAL-1','PANEL-SERIAL-2'].join(String.fromCharCode(10)));panel.sync(true);
        const result={nonTrackedReadOnly,trackedWritable,multiline:control.$input[0].tagName==='TEXTAREA',value:control.get_value(),
            batchVisible:panel.controls.batch_no.$wrapper[0].getClientRects().length>0,
            serialVisible:control.$wrapper[0].getClientRects().length>0,
            label:panel.barcode.text()};
        const row=panel.row(),qty=row.qty,foc=row.custom_foc_qty,factor=row.conversion_factor,master=panel.draft.message.item,enabled=master.has_serial_no;
        row.qty=2;row.custom_foc_qty=2;row.conversion_factor=1;master.has_serial_no=1;
        control.$input.val(['S1','S2','S3','S4','S5'].join(String.fromCharCode(10))).trigger('input');
        result.limited=control.$input.val()===['S1','S2','S3','S4'].join(String.fromCharCode(10));
        result.grown=control.$input[0].getBoundingClientRect().height>36;
        const originalThrow=frappe.throw;frappe.throw=message=>{throw new Error(message);};
        try {
            let blocked=false;try{panel.validateSerials({...row,serial_no:'S1'},master);}catch(error){blocked=true;}
            result.requiresExact=blocked;
            panel.validateSerials({...row,serial_no:['S1','S2','S3','S4'].join(String.fromCharCode(10))},master);
            master.has_serial_no=0;panel.validateSerials({...row,serial_no:'S1'},master);
            control.$input.val(['S1','S2','S3'].join(String.fromCharCode(10))).trigger('input');
            result.nonSerialUnrestricted=control.$input.val().split(String.fromCharCode(10)).length===3;
        } finally {frappe.throw=originalThrow;master.has_serial_no=enabled;row.qty=qty;row.custom_foc_qty=foc;row.conversion_factor=factor;}
        panel.row().serial_no=old;panel.dirtyFields=dirty;panel.sync(true);
        result.collapsed=control.$input[0].getBoundingClientRect().height===36;
        [tracking.has_batch_no,tracking.has_serial_no]=originalFlags;panel.sync(true);
        return result;
    })()`);
    assert(serialPanel.nonTrackedReadOnly);assert(serialPanel.trackedWritable);
    assert(serialPanel.limited);assert(serialPanel.grown);assert(serialPanel.requiresExact);assert(serialPanel.nonSerialUnrestricted);assert(serialPanel.collapsed);
    assert(serialPanel.multiline);assert.equal(serialPanel.value,'PANEL-SERIAL-1\nPANEL-SERIAL-2');
    assert(serialPanel.batchVisible);assert(serialPanel.serialVisible);assert(serialPanel.label.startsWith('Barcode:'));
    console.log('PASS: visible Batch/Serial fields, multiline serial entry and Barcode label');
    const trackingLayout=await evaluate(`(()=>{
        const stock=cur_frm.doc.update_stock,item=panel.draft.message.item;
        const flags=[item.has_batch_no,item.has_serial_no];
        cur_frm.doc.update_stock=1;item.has_batch_no=1;item.has_serial_no=1;panel.sync(true);
        const rect=c=>c.$input[0].getBoundingClientRect();
        const tops=['batch_no','serial_no','qty','custom_foc_qty','rate','custom_rate_including_vat'].map(k=>rect(panel.controls[k]).top);
        const order=['qty','custom_foc_qty','batch_no','serial_no'].map(k=>rect(panel.controls[k]).left);
        const result={sameLine:tops.every(top=>Math.abs(top-tops[0])<2),order:order.every((left,index)=>index===0||order[index-1]<left),overflow:panel.wrapper[0].scrollWidth>panel.wrapper[0].clientWidth};
        cur_frm.doc.update_stock=stock;[item.has_batch_no,item.has_serial_no]=flags;panel.sync(true);return result;
    })()`);
    assert(trackingLayout.sameLine);assert(trackingLayout.order);assert(!trackingLayout.overflow);
    console.log('PASS: reference Batch / Serial / Qty layout');
    let shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync('/tmp/pi-promo-style-full.png',Buffer.from(shot.data,'base64'));
    // Reproduce a header/default update after selecting the item, before Alt+Enter.
    await evaluate('cur_frm.doc.ignore_pricing_rule=cur_frm.doc.ignore_pricing_rule ? 0 : 1;true');
    const commit=await evaluate(`(async()=>{
        pageScrollRoot.scrollTop=Math.min(650,pageScrollRoot.scrollHeight-pageScrollRoot.clientHeight-10);const scrollBefore=pageScrollRoot.scrollTop;
        cur_frm.fields_dict.scan_barcode.$input[0].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',altKey:true,bubbles:true,cancelable:true}));
        await panel.queue;if(panel.error)throw panel.error;
        await new Promise(resolve=>frappe.after_ajax(resolve));await new Promise(resolve=>setTimeout(resolve,1200));
        const r=cur_frm.doc.items.find(r=>r.item_code==='I-54');
        if(!r)throw Error(JSON.stringify({rows:cur_frm.doc.items.map(r=>({item:r.item_code,name:r.name})),draft:Boolean(panel.draft),busy:panel.busy,error:String(panel.error),dialogs:frappe.ui.open_dialogs?.length,keys:Boolean(frappe._retail_pi_panel_keys)}));
        return {scrollBefore,scrollAfter:pageScrollRoot.scrollTop,qty:r.qty,rate:r.rate,amount:r.amount,pending:Boolean(panel.draft),cleared:!panel.row(),focusScan:document.activeElement===cur_frm.fields_dict.scan_barcode.$input[0]};
    })()`);
    console.log(JSON.stringify({label:'alt-enter-commit',...commit}));results.push({label:'alt-enter-commit',...commit});
    assert(commit.scrollBefore>0);assert.equal(commit.scrollAfter,commit.scrollBefore);assert.equal(commit.qty,7);assert.equal(commit.rate,20);assert.equal(commit.amount,140);assert(!commit.pending);assert(commit.cleared);assert(commit.focusScan);
    const again=await evaluate(`(async()=>{
        const f=cur_frm.fields_dict.scan_barcode;f.$input.val('AJB123');f.value='AJB123';
        await cur_frm.cscript.barcode_scanner.process_scan();await panel.queue;if(panel.error)throw panel.error;
        const before=cur_frm.doc.items.find(r=>r.item_code==='I-54').qty;
        await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
        const row=cur_frm.doc.items.find(r=>r.item_code==='I-54');
        await panel.select(row.name);await panel.controls.rate.set_value(30);await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
        await frappe.model.set_value(row.doctype,row.name,'qty',9);await new Promise(resolve=>setTimeout(resolve,1300));
        await panel.select(row.name);
        return {before,qty:row.qty,rate:row.rate,amount:row.amount,panelQty:panel.controls.qty.get_value(),rows:cur_frm.doc.items.filter(r=>r.item_code).length};
    })()`);
    assert.equal(again.before,7);assert.equal(again.rows,1);assert.equal(again.qty,9);assert.equal(again.rate,30);assert.equal(again.amount,270);assert.equal(again.panelQty,9);
    results.push({label:'camera-path-merge-and-table-sync',...again});
    const pickerResult=await evaluate(`(()=>{
        panel.clear();panel.selectorButton[0].click();
        const firstRow=panel.picker.children().first()[0]===panel.pickerSearch[0];
        panel.pickerSearch.val('not-an-added-item').trigger('input');const empty=panel.pickerList.find('button').length===0;
        panel.pickerSearch.val('AJB123').trigger('input');
        return {firstRow,empty,matches:panel.pickerList.find('button').length,focus:document.activeElement===panel.pickerSearch[0]};
    })()`);
    assert(pickerResult.firstRow);assert(pickerResult.empty);assert.equal(pickerResult.matches,1);assert(pickerResult.focus);
    await press('Enter');
    await wait('panel.row()?.item_code === "I-54" && panel.picker.prop("hidden")');
    assert(await evaluate('document.activeElement===panel.controls.qty.$input[0]'));
    await evaluate('panel.clear();true');
    console.log('PASS: existing-item dropdown search by barcode, empty results, keyboard selection and Qty focus');
    await call('Emulation.setDeviceMetricsOverride',{width:1440,height:700,deviceScaleFactor:1,mobile:false});
    await evaluate('Array.from(document.querySelectorAll(".custom-actions button")).find(b=>b.textContent.trim()==="Quick Entry" && b.getClientRects().length).click()');
    await wait('cur_frm.__quick_receipt?.dialog.$wrapper.is(":visible") && Boolean(cur_frm.__quick_receipt.itemPanel)');
    await pause(700); // Wait for the modal shown handler to finish its initial Supplier focus.
    await evaluate('cur_frm.__quick_receipt.itemPanel.controls.qty.set_focus();true');
    await press('ArrowRight');
    assert(await evaluate('document.activeElement === cur_frm.__quick_receipt.itemPanel.controls.custom_foc_qty.$input[0]'), 'Quick Entry Right must skip UOM');
    await press('ArrowLeft');
    assert(await evaluate('document.activeElement === cur_frm.__quick_receipt.itemPanel.controls.qty.$input[0]'), 'Quick Entry Left must focus Qty');
    await press('Tab');
    assert(await evaluate('document.activeElement === cur_frm.__quick_receipt.dialog.get_field("scan").$input[0]'), 'Quick Entry Qty Tab must focus scanner');
    console.log('PASS: actual Quick Entry keyboard navigation');
    const quick=await evaluate(`(async()=>{
        const entry=cur_frm.__quick_receipt;await entry.queue;const p=entry.itemPanel,f=entry.dialog.get_field('scan');
        const body=findScrollRoot(p.wrapper[0]);body.scrollTop=Math.min(180,body.scrollHeight-body.clientHeight-10);const scrollBefore=body.scrollTop;
        f.$input.val('AJB123');f.$input[0].dispatchEvent(new KeyboardEvent('keydown',{key:'j',ctrlKey:true,bubbles:true,cancelable:true}));
        await p.queue;if(p.error)throw p.error;
        await p.controls.qty.set_value(2);await p.controls.rate.set_value(40);
        const before=cur_frm.doc.items.find(r=>r.item_code==='I-54').qty;
        p.applyButton.trigger('click');await p.queue;if(p.error)throw p.error;await entry.settle();
        const row=cur_frm.doc.items.find(r=>r.item_code==='I-54');
        return {scrollBefore,scrollAfter:body.scrollTop,before,qty:row.qty,rate:row.rate,amount:row.amount,tableQty:entry.rows.get(row.name).controls.qty.get_value(),cleared:!p.row()};
    })()`);
    console.log(JSON.stringify({label:'quick-entry',...quick}));results.push({label:'quick-entry',...quick});
    assert(quick.scrollBefore>0);assert.equal(quick.scrollAfter,quick.scrollBefore);assert.equal(quick.before,9);assert.equal(quick.qty,11);assert.equal(quick.rate,40);assert.equal(quick.amount,440);assert.equal(quick.tableQty,11);assert(quick.cleared);
    shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync('/tmp/pi-promo-style-quick.png',Buffer.from(shot.data,'base64'));
    const persisted=await evaluate(`(async()=>{
        const entry=cur_frm.__quick_receipt,p=entry.itemPanel;
        await p.search.__retail_select_packing({item_code:'I-54',uom:'Box-10',barcode:'AJB123'});if(p.error)throw p.error;
        if(!p.draft || cur_frm.doc.items.find(r=>r.item_code==='I-54').qty!==11)throw Error('Packing search must stage the item');
        await cur_frm.set_value({bill_no:'PI-PANEL-STYLE-'+Date.now(),bill_date:cur_frm.doc.posting_date});
        await entry.save(false);
        if(cur_frm.is_new() || cur_frm.is_dirty())throw Error('Draft save did not finish');
        const name=cur_frm.doc.name;
        try {
            const saved=await frappe.db.get_doc('Purchase Invoice',name),row=saved.items.find(r=>r.item_code==='I-54');
            return {saved:true,qty:row.qty,amount:row.amount,rate:row.rate,docstatus:saved.docstatus};
        } finally {await frappe.call({method:'frappe.client.delete',args:{doctype:'Purchase Invoice',name}});cur_frm.doc.__unsaved=0;}
    })()`);
    assert.equal(persisted.qty,12);assert.equal(persisted.rate,40);assert.equal(persisted.amount,480);assert.equal(persisted.docstatus,0);
    results.push({label:'save-pending-and-delete-draft',...persisted});
    fs.writeFileSync('/tmp/pi-promo-style-results.json',JSON.stringify({results,errors},null,2));assert.deepEqual(errors,[]);
    console.log('Promo-style PI panel: shared scanner, staged scans, keyboard commit, grid edits, Quick Entry and save passed.');
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
