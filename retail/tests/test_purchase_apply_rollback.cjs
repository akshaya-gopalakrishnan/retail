const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../public/js/forms/purchase_invoice_item_panel.js'),'utf8');
const method=source.slice(source.indexOf('\t\tasync apply() {'),source.indexOf('\t\tasync applyChanges() {'));
function setup(doctype='Purchase Invoice') {
 const doc={doctype,name:'unsaved',__islocal:1,__unsaved:1,items:[{name:'one',qty:1,rate:10,discount_percentage:4,batch_no:'manual'}],taxes:[{name:'tax',rate:5}],grand_total:10.5};
 let freezes=0,restores=0;
 const controls={qty:{get_value:()=>4,set_input(v){this.input=v;}}};
 const frm={doc,__retail_vat_tax_key:'validated',refresh_fields(){}};
 const frappe={after_ajax:fn=>fn(),dom:{freeze(){freezes++;},unfreeze(){freezes--; }},model:{sync(snapshot){restores++;for(const k of Object.keys(doc))delete doc[k];Object.assign(doc,JSON.parse(JSON.stringify(snapshot)));}}};
 const context=vm.createContext({frappe,clearTimeout,__:s=>s});
 const Panel=vm.runInContext('(class {'+method+'})',context);
 const panel=Object.assign(new Panel(),{frm,controls,generation:1,draft:null,name:'one',dirtyFields:new Set(['qty']),flushFocused:async()=>{},sync(){}});
 return {doc,frm,panel,controls,get freezes(){return freezes;},get restores(){return restores;}};
}
test('failed native work restores earlier manual values, taxes and FOC children and rethrows original error',async()=>{
 const h=setup(),before=JSON.stringify(h.doc),error=new Error('VAT request failed');
 h.panel.applyChanges=async()=>{h.doc.items[0].qty=4;h.doc.items[0].rate=2.5;h.doc.items.push({name:'foc',rate:0});h.doc.taxes=[];h.doc.grand_total=0;h.panel.draft=null;h.panel.name='changed';h.panel.dirtyFields.clear();h.frm.__retail_vat_tax_key='partial';throw error;};
 await assert.rejects(h.panel.apply(),e=>e===error);
 assert.equal(JSON.stringify(h.doc),before);assert.equal(h.panel.name,'one');assert.deepEqual([...h.panel.dirtyFields],['qty']);assert.equal(h.controls.qty.input,4);assert.equal(h.frm.__retail_vat_tax_key,'validated');assert.equal(h.panel.error,error);assert.equal(h.freezes,0);
});
test('failed addition restores preview quantity and preserves it on a successful retry',async()=>{
 const h=setup();h.panel.draft={row:{item_code:'SKU',qty:2},message:{vat_tax:null}};
 let fail=true;
 h.panel.applyChanges=async()=>{h.doc.items[0].qty+=h.panel.draft.row.qty;h.panel.draft=null;if(fail)throw new Error('503');return 'done';};
 await assert.rejects(h.panel.apply(),/503/);assert.equal(h.doc.items[0].qty,1);assert.equal(h.panel.draft.row.qty,2);
 fail=false;assert.equal(await h.panel.apply(),'done');assert.equal(h.doc.items[0].qty,3);assert.equal(h.restores,1);assert.equal(h.freezes,0);
});
test('success keeps native results and does not restore or recalculate',async()=>{
 const h=setup();h.panel.applyChanges=async()=>{h.doc.items[0].qty=4;h.doc.grand_total=42;return 'native';};
 assert.equal(await h.panel.apply(),'native');assert.equal(h.doc.grand_total,42);assert.equal(h.restores,0);assert.equal(h.freezes,0);
});
test('other forms and no-op PI apply retain their original path',async()=>{
 for(const dt of ['Purchase Receipt','Purchase Order','Sales Invoice','Purchase Invoice']){
  const h=setup(dt);h.panel.dirtyFields.clear();h.panel.applyChanges=async()=>7;
  assert.equal(await h.panel.apply(),7);assert.equal(h.restores,0);assert.equal(h.freezes,0);
 }
});
