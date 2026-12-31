const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
global.frappe={utils:{escape_html:s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;')},datetime:{str_to_user:s=>s,now_datetime:()=>''},session:{user:'Administrator'}};
global.__=s=>s;global.format_number=(v,_,p)=>Number(v).toFixed(p);
vm.runInThisContext(fs.readFileSync('apps/frappe/frappe/public/js/frappe/microtemplate.js','utf8'));
const columns=[['party','Data'],['advance','Currency'],['invoiced','Currency'],['paid','Currency'],['credit_note','Currency'],['outstanding','Currency'],['range1','Currency']].map(([fieldname,fieldtype])=>({fieldname,fieldtype,label:fieldname}));
const data=[{party:'S-1',advance:0,invoiced:600,paid:100,credit_note:0,outstanding:500,currency:'AED'},{party:'S-2',advance:0,invoiced:0,paid:15,credit_note:0,outstanding:-15,currency:'AED'},{is_total_row:1,invoiced:600,paid:115,credit_note:0,outstanding:485}];
const report={columns,get_filter_values:()=>({report_date:'2026-12-30',company:'Company'}),get_filter:()=>null,retail_print_company:{default_currency:'AED'},retail_print_parties:{'S-1':{supplier_name:'Supplier One',tax_id:'100123456789003'},'S-2':{supplier_name:'Supplier Two',tax_id:''}}};
const render=frappe.template.compile(fs.readFileSync('apps/retail/retail/templates/report_print_formats/accounts_payable_summary.html','utf8'));
for(const orientation of ['Portrait','Landscape']) {
 const html=render({report,data,columns,print_settings:{orientation,include_filters:0}});
 assert(html.includes('Supplier One'));assert(html.includes('100123456789003'));assert(html.includes('Not recorded'));assert(html.includes('-15.00'));assert(html.includes('485.00'));assert(!html.includes('Ageing Summary'));assert(!html.includes('range1'));assert(!html.includes('data-report-filters'));
 console.log('Accounts Payable Summary '+orientation+': party/TRN, credits, native totals and no ageing passed');
}
