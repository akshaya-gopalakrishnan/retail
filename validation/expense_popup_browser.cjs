// Real Chromium/CDP check; the Python harness supplies a temporary session.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('../../frappe/node_modules/ws');
const assert = require('node:assert/strict');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'retail-sidebar-chrome-'));
const chrome = spawn('/home/adler/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome', [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0',
    '--autoplay-policy=no-user-gesture-required',
    '--host-resolver-rules=MAP retail-test.localhost 127.0.0.1', '--no-proxy-server',
    '--user-data-dir=' + profile,
], { stdio: ['ignore','ignore','pipe'] });
let chromeErrors='';chrome.stderr.on('data',chunk=>{chromeErrors+=chunk.toString()});
let socket;
(async () => {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
    if (!fs.existsSync(portFile)) throw new Error('Chromium startup failed: '+chromeErrors.slice(-1800));
    const [port, endpoint] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
    socket = new WebSocket('ws://127.0.0.1:' + port + endpoint);
    await new Promise(resolve => socket.once('open', resolve));
    let id = 0;
    const pending = new Map();
    const errors = [];
    const failedRequests = [];
    socket.on('message', bytes => {
        const message = JSON.parse(bytes);
        if (message.id) {
            const callback = pending.get(message.id);
            pending.delete(message.id);
            if (message.error) callback.reject(new Error(JSON.stringify(message.error)));
            else callback.resolve(message.result);
        }
        if (message.method === 'Runtime.exceptionThrown') {
            const detail = message.params.exceptionDetails;
            errors.push({ text: detail.exception?.description || detail.text, url: detail.url, line: detail.lineNumber });
        }
        if (message.method === 'Page.javascriptDialogOpening') {
            send('Page.handleJavaScriptDialog', { accept: true }, message.sessionId).catch(error => console.error(error));
        }
        if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
            failedRequests.push({ url: message.params.response.url, status: message.params.response.status });
        }
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const next = ++id;
        pending.set(next, { resolve, reject });
        socket.send(JSON.stringify({ id: next, method, params, sessionId }));
    });
    const target = await send('Target.createTarget', { url: 'about:blank' });
    const session = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
    const call = (method, params) => send(method, params, session);
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', { expression: 'globalThis.__retailCdpValue = (' + expression + ')', awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
    };
    const wait = async expression => {
        for (let i = 0; i < 60; i++) {
            if (errors.length) throw new Error(JSON.stringify(errors));
            if (await evaluate(expression)) return;
            await sleep(500);
        }
        const state = await evaluate('({ route: window.frappe?.get_route?.(), user: window.frappe?.session?.user, selection: window.frappe?.boot?.retail_sidebar_selection, allowed: window.frappe?.boot?.allowed_workspaces?.map(page => page.name), list: window.cur_list?.doctype })');
        throw new Error('Timed out waiting for ' + expression + ' ' + JSON.stringify({ state, failedRequests, errors }));
    };
    await call('Runtime.enable');
    await call('Page.enable');
    await call('Network.enable');
    await call('Network.setCacheDisabled', { cacheDisabled: true });
    await call('Network.setCookie', { name: 'sid', value: process.env.RETAIL_SID, url: process.env.RETAIL_URL });
    await call('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });


    const fixture=JSON.parse(process.env.RETAIL_EXPENSE_FIXTURE);
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'window.__retail_local_draft_recovery_booted=true;'});
    await call('Page.navigate',{url:process.env.RETAIL_URL+'/app/retail-expense-entry/new-retail-expense-entry'});
    await wait('window.cur_frm?.doctype === "Retail Expense Entry" && $(".retail-expense-modal:visible").length === 1');
    await evaluate(`(async()=>{
        const fixture=${JSON.stringify(fixture)};
        await cur_frm.set_value('company',fixture.company);
        await cur_frm.set_value('cost_center',fixture.cost_center);
        await cur_frm.set_value('remarks',fixture.tag);
        const row=cur_frm.doc.items[0] || cur_frm.add_child('items');
        await frappe.model.set_value(row.doctype,row.name,'expense_head',fixture.head);
        await frappe.model.set_value(row.doctype,row.name,'tax_inclusive',1);
        await frappe.model.set_value(row.doctype,row.name,'amount',1000);
        window.paymentDefaults=[];
        for (const [mode,account,amount] of [[fixture.cash_mode,fixture.cash,400],[fixture.bank_mode,fixture.bank,600]]) {
            const payment=cur_frm.add_child('payments');
            await frappe.model.set_value(payment.doctype,payment.name,'mode_of_payment',mode);
            const expected=1000-(cur_frm.doc.payments.slice(0,-1).reduce((sum,p)=>sum+flt(p.amount),0));
            if(flt(payment.amount)!==expected)throw Error('Wrong default payment: '+payment.amount+' expected '+expected);
            window.paymentDefaults.push(payment.amount);
            await frappe.model.set_value(payment.doctype,payment.name,'paid_from',account);
            await frappe.model.set_value(payment.doctype,payment.name,'reference_no','POPUP-CHECK');
            await frappe.model.set_value(payment.doctype,payment.name,'reference_date',frappe.datetime.get_today());
            await frappe.model.set_value(payment.doctype,payment.name,'amount',amount);
        }
        cur_frm.refresh_fields();
    })()`);
    const defaults=await evaluate(`(async()=>{
        const fixture=${JSON.stringify(fixture)};
        const first=cur_frm.doc.payments[0],second=cur_frm.doc.payments[1],item=cur_frm.doc.items[0];
        await frappe.model.set_value(first.doctype,first.name,'mode_of_payment',fixture.bank_mode);
        if(first.amount!==400)throw Error('Manual partial payment was overwritten');
        await frappe.model.set_value(first.doctype,first.name,'mode_of_payment',fixture.cash_mode);
        await frappe.model.set_value(first.doctype,first.name,'paid_from',fixture.cash);
        if(first.amount!==400)throw Error('Manual partial payment was overwritten');
        const extra=cur_frm.add_child('payments');
        await frappe.model.set_value(extra.doctype,extra.name,'mode_of_payment',fixture.cash_mode);
        if(flt(extra.amount)!==0)throw Error('Already-paid expense received an extra payment');
        cur_frm.doc.payments=cur_frm.doc.payments.filter(p=>p.name!==extra.name);
        frappe.model.clear_doc(extra.doctype,extra.name);
        await frappe.model.set_value(item.doctype,item.name,'amount',572.70);
        await frappe.model.set_value(first.doctype,first.name,'amount',100);
        await frappe.model.set_value(second.doctype,second.name,'amount',0);
        await frappe.model.set_value(second.doctype,second.name,'mode_of_payment',null);
        await frappe.model.set_value(second.doctype,second.name,'mode_of_payment',fixture.bank_mode);
        if(second.amount!==472.7 || cur_frm.doc.outstanding!==0)throw Error('Wrong decimal remaining balance');
        const decimalRemainder=second.amount;
        await frappe.model.set_value(item.doctype,item.name,'amount',1000);
        await frappe.model.set_value(first.doctype,first.name,'amount',400);
        await frappe.model.set_value(second.doctype,second.name,'amount',600);
        cur_frm.refresh_fields();
        return {first:window.paymentDefaults[0],second:window.paymentDefaults[1],manualAmountPreserved:true,fullyPaidDefault:0,decimalRemainder};
    })()`);
    console.log(JSON.stringify({paymentDefaults:defaults}));
    async function click(point) {
        await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
        await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
    }
    const modeCell=await evaluate(`(()=>{const r=cur_frm.fields_dict.payments.grid.grid_rows[0].columns.mode_of_payment[0].getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    await click(modeCell);
    await wait('cur_frm.fields_dict.payments.grid.grid_rows[0].on_grid_fields_dict.mode_of_payment?.$input?.is(":visible")');
    await evaluate('cur_frm.fields_dict.payments.grid.grid_rows[0].on_grid_fields_dict.mode_of_payment.$input[0].select()');
    await call('Input.insertText',{text:fixture.cash_mode});
    await wait(`cur_frm.fields_dict.payments.grid.grid_rows[0].on_grid_fields_dict.mode_of_payment.awesomplete.ul.querySelector('[role=option]')?.textContent.includes(${JSON.stringify(fixture.cash_mode)})`);
    const dropdown=await evaluate(`(()=>{
        const list=cur_frm.fields_dict.payments.grid.grid_rows[0].on_grid_fields_dict.mode_of_payment.awesomplete.ul;
        const rect=list.getBoundingClientRect();const option=list.querySelector('[role=option]').getBoundingClientRect();
        return {portal:list.parentElement.classList.contains('retail-expense-suggestions'),top:rect.top,bottom:rect.bottom,viewport:innerHeight,
            x:option.x+option.width/2,y:option.y+option.height/2};
    })()`);
    assert.ok(dropdown.portal);assert.ok(dropdown.top>=0);assert.ok(dropdown.bottom<=dropdown.viewport);
    await click({x:dropdown.x,y:dropdown.y});
    await wait('$(".retail-expense-suggestions").length === 0');
    console.log(JSON.stringify({paymentDropdown:dropdown}));
    const vatIndicator=await evaluate(`(()=>{const el=document.querySelector('.retail-expense-main input.disabled-selected');return el && {image:getComputedStyle(el).backgroundImage,color:getComputedStyle(el).backgroundColor};})()`);
    assert.ok(vatIndicator?.image.includes('svg'));
    assert.notEqual(vatIndicator.color,'rgb(255, 255, 255)');
    const geometry = async () => evaluate(`(()=>{
        const root=document.querySelector('.retail-expense-modal');
        const box=root.querySelector('.modal-content').getBoundingClientRect();
        const body=root.querySelector('.modal-body');
        const header=root.querySelector('.modal-header').getBoundingClientRect();
        const footer=root.querySelector('.retail-expense-bottom').getBoundingClientRect();
        const table=root.querySelector('.retail-expense-main .grid-body');
        return {width:innerWidth,height:innerHeight,dialog:{top:box.top,bottom:box.bottom,width:box.width},
            body:{height:body.clientHeight,scroll:body.scrollHeight},header:{top:header.top,bottom:header.bottom},
            footer:{top:footer.top,bottom:footer.bottom},rows:{height:table.clientHeight,scroll:table.scrollHeight,top:table.scrollTop}};
    })()`);
    const alignment = async () => evaluate(`(()=>{
        return ['items','payments'].map(name=>{
            const grid=cur_frm.fields_dict[name].grid;
            let maxError=0;const columns=[];const samples=[];
            for(const [df] of grid.visible_columns){
                const head=grid.wrapper.find('.grid-heading-row [data-fieldname="'+df.fieldname+'"]').get(0);
                if(!head)continue;
                const h=head.getBoundingClientRect();
                for(const row of grid.grid_rows){
                    const cell=row.columns[df.fieldname]?.get(0);
                    if(!cell || !cell.offsetWidth)continue;
                    const r=cell.getBoundingClientRect();
                    maxError=Math.max(maxError,Math.abs(h.left-r.left),Math.abs(h.right-r.right));
                    if(samples.length<8)samples.push({field:df.fieldname,hl:h.left,hr:h.right,rl:r.left,rr:r.right});
                }
                columns.push(df.fieldname);
            }
            return {table:name,maxError,columns,samples,gutter:grid.wrapper.find('.form-grid')[0].style.getPropertyValue('--expense-scrollbar-width')};
        });
    })()`);
    const layouts=[];
    for (const [width,height] of [[1600,900],[1280,800],[1024,768]]) {
        await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        await sleep(300);
        const layout=await geometry();
        assert.ok(layout.dialog.top>=0,JSON.stringify(layout));
        assert.ok(layout.dialog.bottom<=height+1,JSON.stringify(layout));
        assert.ok(layout.footer.bottom<=height-8,JSON.stringify(layout));
        assert.ok(layout.body.scroll<=layout.body.height+2,JSON.stringify(layout));
        assert.ok(layout.rows.height>=140,JSON.stringify(layout));
        const aligned=await alignment();
        aligned.forEach(table=>assert.ok(table.maxError<1,JSON.stringify(table)));
        layout.alignment=aligned;
        layouts.push(layout);
        if(width===1280) await call('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync('/tmp/retail-expense-popup-1280.png',Buffer.from(r.data,'base64')));
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
    await sleep(200);
    await call('Page.captureScreenshot',{format:'png'}).then(r=>fs.writeFileSync('/tmp/retail-expense-popup.png',Buffer.from(r.data,'base64')));
    await evaluate(`(()=>{
        window.originalExpenseRows=cur_frm.doc.items.slice();
        window.originalPayments=cur_frm.doc.payments.slice();
        for(let i=0;i<5;i++)cur_frm.add_child('payments',{mode_of_payment:${JSON.stringify(fixture.cash_mode)},paid_from:${JSON.stringify(fixture.cash)},amount:1});
        cur_frm.refresh_field('payments');
        for(let i=0;i<25;i++)cur_frm.add_child('items',{expense_head:${JSON.stringify(fixture.head)},amount:1});
        cur_frm.refresh_field('items');
    })()`);
    await sleep(100);
    const overflowAlignment=await alignment();
    overflowAlignment.forEach(table=>assert.ok(table.maxError<1,JSON.stringify(table)));
    const before=await geometry();
    await evaluate(`(()=>{const box=document.querySelector('.retail-expense-main .grid-body');box.scrollTop=box.scrollHeight;box.dispatchEvent(new Event('scroll'));})()`);
    const after=await geometry();
    assert.ok(after.rows.scroll>after.rows.height,JSON.stringify(after));
    assert.ok(after.rows.top>0,JSON.stringify(after));
    assert.equal(before.header.top,after.header.top);
    assert.equal(before.footer.bottom,after.footer.bottom);
    await evaluate(`(()=>{
        const extraPayments=cur_frm.doc.payments.filter(row=>!window.originalPayments.includes(row));
        cur_frm.doc.payments=window.originalPayments;
        extraPayments.forEach(row=>frappe.model.clear_doc(row.doctype,row.name));
        cur_frm.refresh_field('payments');
        const extra=cur_frm.doc.items.filter(row=>!window.originalExpenseRows.includes(row));
        cur_frm.doc.items=window.originalExpenseRows;
        extra.forEach(row=>frappe.model.clear_doc(row.doctype,row.name));
        cur_frm.refresh_field('items');
    })()`);
    await evaluate(`$('.retail-expense-modal [data-expense-action="Save & Close"]').trigger('click')`);
    await wait('frappe.get_route()[0] === "List" && $(".retail-expense-modal:visible").length === 0');
    const saved=await evaluate(`frappe.db.get_list('Retail Expense Entry',{filters:{remarks:${JSON.stringify(fixture.tag)}},fields:['name','grand_total','total_paid','docstatus']})`);
    assert.equal(saved.length,1);assert.equal(saved[0].grand_total,1000);assert.equal(saved[0].total_paid,1000);assert.equal(saved[0].docstatus,0);
    await evaluate(`frappe.set_route('Form','Retail Expense Entry',${JSON.stringify(saved[0].name)})`);
    await wait('$(".retail-expense-modal:visible").length === 1');
    await evaluate(`(async()=>{
        const row=cur_frm.doc.items[0];await frappe.model.set_value(row.doctype,row.name,'amount',1050);
        const payment=cur_frm.doc.payments[1];await frappe.model.set_value(payment.doctype,payment.name,'amount',650);
    })()`);
    await evaluate(`$('.retail-expense-modal [data-expense-action="Save & New"]').trigger('click')`);
    await wait('cur_frm.is_new() && $(".retail-expense-modal:visible").length === 1');
    const changed=await evaluate(`frappe.db.get_value('Retail Expense Entry',${JSON.stringify(saved[0].name)},['grand_total','total_paid'])`);
    assert.equal(changed.message.grand_total,1050);assert.equal(changed.message.total_paid,1050);
    await call('Emulation.setDeviceMetricsOverride',{width:780,height:600,deviceScaleFactor:1,mobile:false});
    await sleep(200);
    const mobile=await geometry();
    assert.ok(mobile.dialog.bottom<=601,JSON.stringify(mobile));
    assert.ok(await evaluate('getComputedStyle(document.querySelector(".retail-expense-modal .modal-body")).overflowY === "auto"'));
    await evaluate(`(()=>{const body=document.querySelector('.retail-expense-modal .modal-body');body.scrollTop=body.scrollHeight;})()`);
    const mobileScrolled=await geometry();
    assert.ok(mobileScrolled.footer.bottom<=mobileScrolled.dialog.bottom,JSON.stringify(mobileScrolled));
    assert.equal(mobile.header.top,mobileScrolled.header.top);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({overflowAlignment,layouts,scrolling:{before,after},saveAndClose:true,reopenDraft:true,saveAndNew:true,mobile,errors,failedRequests}));
})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{
    socket?.close();
    const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await exited;
    await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
});
