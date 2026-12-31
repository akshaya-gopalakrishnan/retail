const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../public/js/forms/purchase_invoice_item_panel.js','utf8');
const quantitySign=source.split('\n').find(line=>line.includes('quantitySign() {'));
const lookup=source.slice(source.indexOf('\t\tlookup(request) {'),source.indexOf('\n\t\trun(action)'));
const method=source.slice(source.indexOf('\t\tasync applySalesDraft() {'),source.indexOf('\n\t\tbindSalesGridDiscounts()'));
function setup(doctype,edited){
 let finalizations=0,refreshes=0,requests=0;
 const row={doctype:doctype+' Item',name:'one',item_code:'ITEM',qty:1,rate:20};
 const frm={doc:{doctype,items:[],delivery_date:'2027-01-01'},add_child:()=>row,refresh_field:()=>refreshes++};
 const context=vm.createContext({readMethods:new Set(['retail.domains.transactions.vat.get_transaction_item_vat_rate']),flt:x=>Number(x)||0,__:x=>x,frappe:{call:async request=>{requests++;assert.equal(request.args.qty,2);return {message:{item_code:'ITEM',purchase_vat_rate:7,details:{}}};}},
 window:{retail:{purchaseLine:{lineMatch:()=>null,applyPrepared:()=>{},ready:async()=>{}},transaction_items:{flushVatTaxRows:async()=>{finalizations++;}}}}});
 const Panel=vm.runInContext('(class {'+quantitySign+lookup+method+'})',context);
 const panel=Object.assign(new Panel(),{frm,generation:0,draft:{row:{...row,qty:2},message:{},childName:'preview'},dirtyFields:new Set(edited?['rate']:[]),controls:{rate:{df:{fieldtype:'Currency'}},delivery_date:{df:{fieldtype:'Date'}}},context:()=>'',ready:async()=>{},validateSerials(){},clear(){},changed(){},focusScan(){},applyEdits:async(_,edits)=>{if(edits.length){finalizations++;refreshes++;}}});
 return {panel,context,counts:()=>({finalizations,refreshes,requests})};
}
for(const doctype of ['Sales Invoice','Sales Order','Quotation'])for(const edited of [false,true]){
 test(`${doctype}: ${edited?'manual edit':'plain add'} finalizes exactly once and still resolves final quantity pricing`,async()=>{
  const h=setup(doctype,edited);await h.panel.applySalesDraft();assert.deepEqual(h.counts(),{finalizations:1,refreshes:1,requests:1});
 });
}
test('VAT failure propagates and does not report successful completion',async()=>{
 const h=setup('Sales Invoice',true);let cleared=false;h.panel.clear=()=>{cleared=true;};h.panel.applyEdits=async()=>{throw Error('VAT unavailable');};
 await assert.rejects(h.panel.applySalesDraft(),/VAT unavailable/);assert.equal(cleared,false);
});

test('sales callbacks reuse fresh VAT only for the current commit and clean up afterward',async()=>{
 const h=setup('Sales Invoice',true);let read;
 h.context.window.retail.purchaseLine.applyPrepared=()=>{
  read=h.panel.lookup({method:'retail.domains.transactions.vat.get_transaction_item_vat_rate',args:{item_code:'ITEM',child_doctype:'Sales Invoice Item',parent_doctype:'Sales Invoice'}});
 };
 await h.panel.applySalesDraft();assert.equal((await read).message,7);
 assert.equal(h.panel.reads,null);assert.equal(h.panel.preparedPurchase,null);assert.equal(h.panel.frm.__retail_active_pi_panel,undefined);
});
test('failed sales commit releases prepared values and in-flight reads',async()=>{
 const h=setup('Sales Invoice',true);h.panel.applyEdits=async()=>{throw Error('network failure');};
 await assert.rejects(h.panel.applySalesDraft(),/network failure/);
 assert.equal(h.panel.reads,null);assert.equal(h.panel.preparedPurchase,null);assert.equal(h.panel.frm.__retail_active_pi_panel,undefined);
});
for(const flag of ['is_consolidated','return_against'])test(flag+' keeps its native VAT lookup path',async()=>{
 const h=setup('Sales Invoice',true);h.panel.frm.doc[flag]=1;
 h.context.window.retail.purchaseLine.applyPrepared=()=>assert.equal(h.panel.preparedPurchase,null);
 await h.panel.applySalesDraft();
});

function vatFixture(items){
 const h=setup('Sales Invoice',true);h.panel.frm.doc.items=items;
 h.context.window.retail.transaction_items.preparePanelVat=(_,setup)=>({setup});
 return h;
}
test('VAT bundle remaps preview identity without changing rates',()=>{
 const row={name:'new-row',item_code:'ITEM',item_tax_template:'VAT5'},h=vatFixture([row]);
 const message={vat_tax:{tax_rows:[],item_tax_rates:{preview:'{"VAT":5}'}},vat_items:[['preview','ITEM','VAT5']]};
 const result=h.panel.prepareSalesVat(message,row,'preview');
 assert.equal(result.setup.item_tax_rates['new-row'],'{"VAT":5}');assert.equal(result.setup.item_tax_rates.preview,undefined);
 assert.equal(message.vat_tax.item_tax_rates.preview,'{"VAT":5}');
});
for(const change of ['template','foc','other-item'])test(`VAT bundle rejects ${change} changes`,()=>{
 const row={name:'new-row',item_code:'ITEM',item_tax_template:'VAT5'},h=vatFixture([row]);
 const message={vat_tax:{tax_rows:[],item_tax_rates:{preview:'{}'}},vat_items:[['preview','ITEM','VAT5']]};
 if(change==='template')row.item_tax_template='VAT10';
 if(change==='foc')h.panel.frm.doc.items.push({name:'free',item_code:'FREE'});
 if(change==='other-item')row.item_code='DIFFERENT';
 assert.equal(h.panel.prepareSalesVat(message,row,'preview'),null);
});

test('SI commit uses the existing PI batch and releases it after success',async()=>{
 const h=setup('Sales Invoice',true);let active=false,batches=0;
 h.context.window.retail.transaction_items.withTrackingUpdates=async(_,commit)=>{batches++;active=true;try{return await commit();}finally{active=false;}};
 h.context.window.retail.purchaseLine.applyPrepared=()=>assert.equal(active,true);
 await h.panel.applySalesDraft();assert.equal(batches,1);assert.equal(active,false);
});
test('SI batch and prepared reads are released after a commit failure',async()=>{
 const h=setup('Sales Invoice',true);let active=false;
 h.context.window.retail.transaction_items.withTrackingUpdates=async(_,commit)=>{active=true;try{return await commit();}finally{active=false;}};
 h.panel.applyEdits=async()=>{throw Error('calculation failed');};
 await assert.rejects(h.panel.applySalesDraft(),/calculation failed/);
 assert.equal(active,false);assert.equal(h.panel.frm.__retail_active_pi_panel,undefined);
});
