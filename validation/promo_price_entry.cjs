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
let addRequests = null;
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
        if(addRequests && msg.method==='Network.requestWillBeSent' && ['XHR','Fetch'].includes(msg.params.type)) { const path=new URL(msg.params.request.url).pathname; if(!path.startsWith('/socket.io'))addRequests.push(path); }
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

    await call('Page.navigate', {url: base + '/app/promo-price/new-promo-price'});
    await wait('window.cur_frm?.doc?.doctype === "Promo Price" && !!cur_frm._promo_entry');
    // Use the changed source directly as well, so cached form scripts cannot hide failures.
    const source = fs.readFileSync(path.join(__dirname, '../retail/public/js/forms/promo_price.js'), 'utf8');
    await evaluate(`frappe._retail_promo_entry_registered = false;
        frappe.ui.form.handlers['Promo Price'] = {};
        frappe.ui.form.handlers['Promo Price Item'] = {};` + source + ";true");
    await evaluate("cur_frm.script_manager.trigger('refresh').then(()=>true)");
    const result = await evaluate(`(async()=>{
        const frm=cur_frm;
        const barcodes=await frappe.db.get_list('Item',{fields:['name','custom_barcode'],filters:{custom_barcode:['!=','']},limit:1});
        const barcode=barcodes[0].custom_barcode;
        const input=frm.fields_dict.scan_barcode.$input;
        let calls=0;const original=frappe.call;
        frappe.call=function(opts,...args){if(opts?.method==='retail.promotions.promo_price.get_item_for_promo_price') calls++;return original.call(this,opts,...args)};
        const before=frm.doc.products.filter(row=>row.item).length;
        const start=performance.now();
        input.val(barcode);
        frm.doc.scan_barcode=barcode;
        const change=frm.script_manager.trigger('scan_barcode');
        input.val(barcode);
        input.trigger($.Event('keydown',{key:'Enter'}));
        await change;
        await new Promise(resolve=>setTimeout(resolve,100));
        await frm._promo_entry.pending;
        const lookupMs=Math.round(performance.now()-start);
        if(calls!==1)throw Error('Duplicate lookup: '+calls);
        if(frm.doc.products.filter(row=>row.item).length!==before)throw Error('Scan committed prematurely');
        const e=frm._promo_entry;
        if(!e.data.item)throw Error('Entry not loaded '+JSON.stringify({data:e.data,key:e.pendingKey,loading:e.loading,barcode,calls,scope:frm.doc.promotion_scope}));
        await e.controls.promo_price_including_tax.set_value(12);
        await e.change;
        if(!e.info.promo_price.text().includes(e.data.promo_price.toFixed(2)))throw Error('Promo summary does not update');
        const expectedMargin=(100*(e.data.promo_price-e.data.purchase_price*e.data.qty)/e.data.promo_price).toFixed(2)+'%';
        if(e.info.gross_margin.text()!==expectedMargin)throw Error('Margin preview incorrect');
        await e.controls.promo_price_including_tax.set_value(0);
        await e.change;
        async function checkDiscountPreview() {
            const incl=flt(e.data.current_price_including_tax*(1-e.data.discount_percent/100),2);
            const excl=flt(e.data.current_price*(1-e.data.discount_percent/100),2);
            if(flt(e.controls.promo_price_including_tax.get_value())!==incl)throw Error('Inclusive discount preview differs from table');
            if(!e.info.promo_price.text().endsWith(excl.toFixed(2)))throw Error('Exclusive discount preview differs from table');
            if(flt(e.data.promo_price)||flt(e.data.promo_price_including_tax))throw Error('Preview overwrote fixed promotion inputs');
        }
        await e.controls.discount_amount.set_value(5);
        await e.change;
        await checkDiscountPreview();
        await e.controls.qty.set_value(2);
        await e.change;
        await checkDiscountPreview();
        await e.controls.discount_amount.set_value(0);
        await e.change;
        await e.controls.qty.set_value(1);
        await e.change;
        await e.controls.discount_percent.set_value(100);
        await e.change;
        await checkDiscountPreview();
        if(e.info.gross_margin.text()!=='—')throw Error('Zero price margin must not divide by zero');
        await e.controls.discount_percent.set_value(0);
        await e.change;
        e.controls.discount_percent.set_input(10);
        await e.controls.discount_percent.df.onchange();
        await checkDiscountPreview();
        const addStart=performance.now();
        const panel=e.wrapper[0];
        if(panel.scrollWidth>panel.clientWidth+1)throw Error('Panel scrolls horizontally');
        if(e.wrapper.find('.promo-entry-row').length!==1)throw Error('Expected one entry row');
        if(e.wrapper.find('.promo-entry-info-value').length!==6)throw Error('Expected six summary values');
        if(e.barcode.text()!==barcode)throw Error('Barcode not shown below Item');
        e.controls.discount_percent.$input[0].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',altKey:true,bubbles:true,cancelable:true}));
        await new Promise(resolve=>setTimeout(resolve,50));
        if(frm.doc.products.filter(row=>row.item).length!==before+1)throw Error('Alt+Enter failed '+JSON.stringify({data:e.data,loading:e.loading,adding:e.adding,dialogs:frappe.ui.open_dialogs?.length,visible:e.wrapper.is(':visible'),connected:e.wrapper[0].isConnected,registered:!!frappe._promo_entry_shortcut,inputConnected:e.controls.discount_percent.$input[0].isConnected,handler:String(frappe._promo_entry_shortcut).slice(0,450)}));
        e.button.click();
        const addMs=Math.round(performance.now()-addStart);
        if(frm.doc.products.filter(row=>row.item).length!==before+1)throw Error('Add duplicated or missing '+JSON.stringify({before,after:frm.doc.products.length,data:e.data,loading:e.loading,version:e.version,key:e.pendingKey,calls,perm:frm.perm}));
        if(!frm.is_dirty())throw Error('Not dirty');
        const row=frm.doc.products.at(-1);
        await frm.script_manager.trigger('refresh');
        if(!frm.doc.products.includes(row))throw Error('Refresh lost row');
        if(row.discount_percent!==10)throw Error('Discount lost');
        const grid=frm.fields_dict.products.grid;
        let active=grid.grid_rows_by_docname[row.name];
        active.activate();
        async function checkInline(percent, amount) {
            active=grid.grid_rows_by_docname[row.name];
            active.activate();
            for(const [field,expected] of Object.entries({
                promo_price:flt(row.current_price*(1-percent/100),2),
                promo_price_including_tax:flt(row.current_price_including_tax*(1-percent/100),2)
            })) {
                const control=active.on_grid_fields_dict[field];
                if(!control?.$input?.length)throw Error('Missing inline control: '+field);
                if(flt(control.get_value())!==expected)throw Error('Inline preview '+field+': '+control.get_value()+' expected '+expected);
                if(!control.$input.prop('disabled'))throw Error('Discount preview is editable');
            }
            if(flt(row.promo_price)||flt(row.promo_price_including_tax))throw Error('Inline preview changed stored fixed prices');
            if(flt(row.discount_amount)!==amount)throw Error('Discount amount changed');
        }
        await checkInline(10,flt(row.current_price_including_tax*.1,2));
        await frappe.model.set_value(row.doctype,row.name,'discount_percent',25);
        await checkInline(25,flt(row.current_price_including_tax*.25,2));
        await frappe.model.set_value(row.doctype,row.name,'discount_percent',0);
        await frappe.model.set_value(row.doctype,row.name,'discount_amount',flt(row.current_price_including_tax*.2,2));
        await checkInline(row.discount_percent,row.discount_amount);
        await frappe.model.set_value(row.doctype,row.name,'discount_amount',0);
        await frappe.model.set_value(row.doctype,row.name,'discount_percent',100);
        await checkInline(100,row.current_price_including_tax);
        await frappe.model.set_value(row.doctype,row.name,'discount_percent',0);
        await frappe.model.set_value(row.doctype,row.name,'promo_price_including_tax',12);
        active=grid.grid_rows_by_docname[row.name];active.activate();
        if(flt(active.on_grid_fields_dict.promo_price_including_tax.get_value())!==12)throw Error('Fixed price preview regressed');
        if(active.on_grid_fields_dict.promo_price_including_tax.$input.prop('disabled'))throw Error('Fixed price is locked');
        await frappe.model.set_value(row.doctype,row.name,'promo_price_including_tax',0);
        await frappe.model.set_value(row.doctype,row.name,'discount_percent',10);
        if(calls!==1)throw Error('Add made extra lookups');
        frappe.call=original;
        return {lookupMs,addMs,calls,rowsAdded:1,dirty:frm.is_dirty(),refreshPreserved:true,compactRows:1,noHorizontalScroll:true,shortcutVerified:true,summaryStripVerified:true,discountPreviewVerified:true,inlineDiscountPreviewVerified:true,columns:Object.keys(e.controls),errors:[]};
    })()`);
    result.cache=await evaluate(`(async()=>{
        const frm=cur_frm,e=frm._promo_entry,item=frm.doc.products.find(row=>row.item).item;
        let calls=0;const original=frappe.call;
        frappe.call=function(opts,...args){if(opts?.method==='retail.promotions.promo_price.get_item_for_promo_price')calls++;return original.call(this,opts,...args)};
        async function select(){e.data={};e.controls.item.value='';e.controls.item.set_input('');const start=performance.now();await e.controls.item.set_value(item);await e.change;return Math.round(performance.now()-start)}
        const firstMs=await select();
        const afterFirst=calls;
        const repeatMs=await select();
        if(calls!==afterFirst)throw Error('Repeated selection made an extra lookup');
        for(const record of frm._promo_lookup_cache.values())record.time=Date.now()-16000;
        await select();
        if(calls!==afterFirst+1)throw Error('Expired price did not refresh');
        const actual=await original({method:'retail.promotions.promo_price.get_item_for_promo_price',args:{item_code:item}});
        for(const key of ['item','uom','current_price','current_price_including_tax','purchase_price','purchase_price_including_tax','vat_rate'])if(e.data[key]!==actual.message[key])throw Error('Cached data differs: '+key);
        if(!actual.message.item_name)throw Error('Item name missing from combined lookup');
        frappe.call=original;
        return {firstMs,repeatMs,repeatRequests:0,expiryRefreshVerified:true,valuesVerified:true};
    })()`);
    // Dispatch actual Chromium keyboard input from the Item Link control.
    await evaluate(`(async()=>{
        const e=cur_frm._promo_entry;
        const item=cur_frm.doc.products.find(row=>row.item).item;
        await e.controls.item.set_value(item);
        await e.change;
        window.shortcutBefore=cur_frm.doc.products.filter(row=>row.item).length;
        e.controls.item.$input[0].focus();
        true;
    })()`);
    await pause(650);
    addRequests=[];
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,modifiers:1});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,modifiers:1});
    await wait('cur_frm.doc.products.filter(row=>row.item).length===window.shortcutBefore+1');
    assert.equal(await evaluate('document.activeElement===cur_frm.fields_dict.scan_barcode.$input[0]'),true);
    await pause(500);
    result.altEnterRequests=[...addRequests];
    assert.deepEqual(addRequests,[],'Alt+Enter made extra requests: '+JSON.stringify(addRequests));
    addRequests=null;
    result.chromiumKeyboardVerified=true;
    await evaluate(`(async()=>{const e=cur_frm._promo_entry;await e.controls.item.set_value(cur_frm.doc.products.find(row=>row.item).item);await e.change;true})()`);
    await pause(200);
    addRequests=[];
    await evaluate(`(()=>{window.plusStart=performance.now();cur_frm._promo_entry.button[0].click();window.plusMs=Math.round(performance.now()-plusStart);return true})()`);
    await pause(500);
    result.plusRequests=[...addRequests];
    result.plusMs=await evaluate('window.plusMs');
    assert.deepEqual(addRequests,[],'Plus button made extra requests: '+JSON.stringify(addRequests));
    addRequests=null;
    result.editAndClear = await evaluate(`(async()=>{
        const frm=cur_frm,e=frm._promo_entry;
        const row=frm.doc.products.find(row=>row.item),name=row.name,count=frm.doc.products.length;
        e.editButton.trigger('click');
        const dialog=frappe.ui.open_dialogs.at(-1);
        dialog.fields_dict.items.$wrapper.find('button').first().trigger('click');
        if(e.editing!==name)throw Error('Existing row not selected');
        const oldQty=flt(row.qty);
        await e.controls.qty.set_value(oldQty+1);await e.change;
        if(flt(row.qty)!==oldQty)throw Error('Edit changed row before apply');
        e.button.trigger('click');
        if(frm.doc.products.length!==count||row.name!==name||flt(row.qty)!==oldQty+1)throw Error('Update did not preserve row');
        e.editButton.trigger('click');
        frappe.ui.open_dialogs.at(-1).fields_dict.items.$wrapper.find('button').first().trigger('click');
        e.clearButton.trigger('click');
        if(e.editing||e.data.item||frm.doc.products.length!==count||flt(row.qty)!==oldQty+1)throw Error('Clear changed table');
        return true;
    })()`);
    await evaluate('cur_frm._promo_entry.wrapper[0].scrollIntoView({block:"center"});true');
    const screenshot=await call('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync('/tmp/promo-price-compact-panel.png',Buffer.from(screenshot.data,'base64'));
    console.log(JSON.stringify(result,null,2));
    assert.equal(errors.length,0,JSON.stringify(errors));
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{socket?.close();try{process.kill(-chrome.pid,'SIGTERM')}catch{}try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100})}catch{}});
