const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const script = fs.readFileSync('apps/retail/retail/core_compat/accounts_payable_print.js', 'utf8');
const template = fs.readFileSync('apps/retail/retail/templates/report_print_formats/accounts_payable.html', 'utf8');
const columns = [['posting_date','Date'],['voucher_no','Data'],['due_date','Date'],['invoiced','Currency'],['paid','Currency'],['credit_note','Currency'],['outstanding','Currency'],['range1','Currency']].map(([fieldname,fieldtype])=>({fieldname,fieldtype,label:fieldname}));
(async () => {
 for (const scenario of [
  {selected: [], parties: ['SUP-1']},
  {selected: 'SUP-1', parties: ['SUP-1']},
  {selected: ['SUP-1', 'SUP-2'], parties: ['SUP-1','SUP-2']},
  {selected: [], parties: ['SUP-2']},
 ]) {
  const records = {'SUP-1': {name:'SUP-1', supplier_name:'Readable Supplier',tax_id:'100123456789003'},'SUP-2':{name:'SUP-2',supplier_name:'Other Supplier',tax_id:''}};
  const filters = {company:'Company',party_type:'Supplier',party:scenario.selected,report_date:'2026-12-30'};
  const report = {report_name:'Accounts Payable',columns,
   data:scenario.parties.map((party,i)=>({party,voucher_no:'PI-'+i,posting_date:'2026-12-30',outstanding:10,range1:10})),
   get_filter_value:key=>filters[key],get_filter_values:()=>filters,get_filter:()=>null,
   get_custom_format(){},get_print_template(){},get_menu_items(){return [];},menu_items:[],page:{clear_menu(){}},set_menu_items(){},
  };
  let metadata_calls = 0;
  const context = vm.createContext({TextEncoder,TextDecoder,Uint8Array,btoa:s=>Buffer.from(s,'binary').toString('base64'),__:s=>s,format_number:(v,_,p)=>Number(v).toFixed(p),
   frappe:{query_reports:{'Accounts Payable':{}},model:{can_write:()=>false},
    utils:{escape_html:s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;')},datetime:{str_to_user:s=>s,now_datetime:()=>''},session:{user:'Administrator'},
    db:{get_value:async()=>({message:{company_name:'Company',default_currency:'AED'}}),
     get_list:async(doctype,args)=>{ metadata_calls++; assert.equal(doctype,'Supplier'); return args.filters.name[1].map(id=>records[id]); }},
    xcall:async()=>({html:template,css:''}),
   },
  });
  vm.runInContext(fs.readFileSync('apps/frappe/frappe/public/js/frappe/microtemplate.js','utf8'),context);
  vm.runInContext(script,context);
  await context.frappe.query_reports['Accounts Payable'].onload(report);
  await report.get_custom_format({});
  assert.equal(metadata_calls,1);
  const html = context.frappe.template.compile(template)({report,data:report.data,columns,print_settings:{include_filters:0,orientation:'Portrait'}});
  for(const id of scenario.parties) {
   assert(html.includes(records[id].supplier_name));
   assert(html.includes(records[id].tax_id || 'Not recorded'));
  }
  assert(html.includes('TRN'));
  assert(!html.includes('data-report-filters'));
  if(scenario.parties.length===1) assert(html.includes('retail-payable-party-header'));
  else assert(html.includes('group-trn'));
 }
 console.log('Accounts Payable: single/multiple/unfiltered suppliers and missing TRN passed with Include Filters off');
})().catch(error=>{console.error(error);process.exitCode=1;});
