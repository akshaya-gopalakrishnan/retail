const fs=require('fs'),vm=require('vm'),assert=require('assert');
global.frappe={utils:{escape_html:s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;')},datetime:{str_to_user:s=>s,now_datetime:()=>''},session:{user:'Administrator'}};
global.__=s=>s;global.format_number=(v,_,p)=>Number(v).toFixed(p);
vm.runInThisContext(fs.readFileSync('apps/frappe/frappe/public/js/frappe/microtemplate.js','utf8'));
for(const slug of ['general_ledger','accounts_payable']) {
const columns=[['posting_date','Date'],['party','Data'],['voucher_no','Data'],['due_date','Date'],['invoiced','Currency'],['paid','Currency'],['credit_note','Currency'],['outstanding','Currency'],['debit','Currency'],['credit','Currency'],['range1','Currency']].map(([fieldname,fieldtype])=>({fieldname,fieldtype,label:fieldname}));
const data=slug==='general_ledger'?[{account:'Opening',debit:0,credit:500,balance:-500},{posting_date:'2026-12-30',account:'Payable',voucher_no:'PI-1',remarks:'<script>',credit:100,balance:-600},{account:'Total',debit:0,credit:100,balance:-100},{account:'Closing',debit:0,credit:600,balance:-600}]:[{posting_date:'2026-12-30',party:'Supplier A',voucher_no:'PI-1',invoiced:600,paid:0,credit_note:0,outstanding:600,range1:600},{party:'Total',bold:1,invoiced:600,paid:0,credit_note:0,outstanding:600,range1:600}];
const filters={company:'Local Company',from_date:'2026-01-01',to_date:'2026-12-30'};
const report={columns,get_filter_values:()=>filters,get_filter:()=>null,retail_print_company:{default_currency:'AED'}};
const template=fs.readFileSync(`apps/retail/retail/templates/report_print_formats/${slug}.html`,'utf8');
const html=frappe.template.compile(template)({report,data,columns,print_settings:{orientation:slug==='general_ledger'?'Portrait':'Landscape',include_filters:1}});
assert(html.includes('No.'));assert(html.includes('PI-1'));assert(!html.includes('<script>'));if(slug==='general_ledger')assert(html.includes('600.00 Cr'));else { assert(!html.includes('Subtotal')); assert(html.includes('600.00')); assert(!html.includes('Ageing Summary')); assert(!html.includes('retail-payable-detail')); assert(!html.includes('reference-type')); assert(!html.includes('Supplier / Party')); };
fs.writeFileSync(`/tmp/${slug}-preview.html`,`<html><style>${fs.readFileSync(`apps/retail/retail/templates/report_print_formats/${slug}.css`)}</style><div class="print-format">${html}</div></html>`);
console.log(slug+': native Frappe template rendering passed');
}
