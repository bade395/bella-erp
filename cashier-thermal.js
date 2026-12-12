(function(){
'use strict';
if(window.__bellaThermalPrintLoaded)return;
window.__bellaThermalPrintLoaded=true;
let lastCompletedReceipt=null;
const $=id=>document.getElementById(id);
const logoUrl='https://www.bella-roses.com/assets/bella-roses-logo-transparent.png';
function addControls(){
 const complete=$('completeSale');if(!complete)return;
 const actions=complete.parentElement;
 if(!$('thermalWidth')){
  const select=document.createElement('select');select.id='thermalWidth';select.className='field';select.style.width='auto';select.setAttribute('aria-label','مقاس الطابعة الحرارية');
  select.innerHTML='<option value="80">80mm</option><option value="58">58mm</option>';
  actions.insertBefore(select,complete.nextSibling);
 }
 const thermalButton=$('thermalPrintBtn');
 if(thermalButton){
  thermalButton.textContent='طباعة';
  thermalButton.type='button';
  thermalButton.disabled=false;
  if(!thermalButton.dataset.thermalBound){
   thermalButton.addEventListener('click',()=>{const draft=receiptFromForm('مسودة');printThermalReceipt(draft.items.length?draft:lastCompletedReceipt);});
   thermalButton.dataset.thermalBound='1';
  }
 }else{
  const button=document.createElement('button');button.id='thermalPrintBtn';button.type='button';button.className='btn soft';button.textContent='طباعة';button.disabled=false;
  button.addEventListener('click',()=>{const draft=receiptFromForm('مسودة');printThermalReceipt(draft.items.length?draft:lastCompletedReceipt);});
  actions.insertBefore(button,$('reloadMenu'));
 }
}
function receiptFromForm(invoiceNo){
 const items=typeof getLines==='function'?getLines().filter(x=>String(x.itemName||'').trim()&&Number(x.quantity)>0&&Number.isFinite(Number(x.unitPrice))&&Number(x.unitPrice)>=0).map(x=>({...x,total:Math.round(Number(x.quantity||0)*Number(x.unitPrice||0)*100)/100})):[];
 const amount=Math.round(items.reduce((sum,x)=>sum+x.total,0)*100)/100;
 return{invoiceNo,date:$('saleDate')?.value||'',paymentMethod:$('paymentMethod')?.value||'',tableNumber:$('tableNumber')?.value||'',desc:$('saleDesc')?.value||'',items,amount,status:'مكتملة'};
}
const originalNotify=window.notify;
if(typeof originalNotify==='function'){
 window.notify=function(message,type){
  if(type==='success'&&String(message||'').startsWith('تم إكمال الفاتورة ')){
   const match=String(message).match(/تم إكمال الفاتورة\s+([^\s]+)/);
   lastCompletedReceipt=receiptFromForm(match?.[1]||'—');
   if($('thermalPrintBtn'))$('thermalPrintBtn').disabled=false;
  }
  return originalNotify.apply(this,arguments);
 };
}
function escHtml(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function fmt(n){return new Intl.NumberFormat('ar-SA',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n)||0)+' ر.س';}
function printThermalReceipt(receipt){
 if(!receipt||!Array.isArray(receipt.items)||!receipt.items.length){if(typeof notify==='function')notify('لا توجد بنود صالحة للطباعة.');return;}
 const width=String($('thermalWidth')?.value||'80')==='58'?58:80,inner=width-4;
 const total=Math.round(receipt.items.reduce((sum,x)=>sum+(Number(x.total)||Number(x.quantity||1)*Number(x.unitPrice||0)),0)*100)/100;
 const includedVat=Math.round((total*15/115)*100)/100,base=Math.round((total-includedVat)*100)/100;
 const rows=receipt.items.map(item=>{
  const qty=Number(item.quantity)||1,unit=Number(item.unitPrice)||0,line=Math.round((Number(item.total)||qty*unit)*100)/100;
  return '<tr><td class="item">'+escHtml(item.itemName||'صنف')+'</td><td>'+qty+'</td><td>'+fmt(unit)+'</td><td>'+fmt(line)+'</td></tr>';
 }).join('');
 const date=receipt.date?new Date(receipt.date+'T00:00:00').toLocaleDateString('ar-SA',{year:'numeric',month:'2-digit',day:'2-digit'}):'—';
 const html='<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>فاتورة '+escHtml(receipt.invoiceNo||'')+'</title><style>'+
 '@page{size:'+width+'mm 200mm;margin:0}*{box-sizing:border-box}html,body{width:'+width+'mm!important;max-width:'+width+'mm!important;min-width:'+width+'mm!important;margin:0!important;padding:0!important;background:#fff!important;color:#111;font-family:Tahoma,Arial,sans-serif;font-size:10px;direction:rtl}body{padding:2mm!important;display:flex;justify-content:center;align-items:flex-start}.receipt{display:block;width:100%;max-width:100%;margin:0 auto}.head{text-align:center}.logo{display:block;max-width:34mm;max-height:17mm;object-fit:contain;margin:0 auto 4px}.brand{font-size:16px;font-weight:900;letter-spacing:.2px}.sub{font-size:8px;margin-top:2px}.rule{border:0;border-top:1px dashed #333;margin:6px 0}.meta{display:flex;justify-content:space-between;gap:4px;margin:3px 0;font-size:9px}.meta b{overflow-wrap:anywhere;text-align:left}.title{text-align:center;font-weight:900;font-size:12px;margin:7px 0}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:8px}th,td{padding:4px 1px;border-bottom:1px dashed #aaa;text-align:center;overflow-wrap:anywhere;vertical-align:top}th{font-weight:900;border-bottom:1px solid #222}th:first-child,td:first-child{text-align:right;width:34%}th:nth-child(2),td:nth-child(2){width:10%}th:nth-child(3),td:nth-child(3){width:27%}th:nth-child(4),td:nth-child(4){width:29%}tr,.totals,.total,.foot{break-inside:avoid;page-break-inside:avoid}.totals{margin-top:7px}.total{display:flex;justify-content:space-between;gap:5px;font-weight:900;margin:4px 0}.grand{font-size:13px;border-top:1px solid #111;padding-top:5px}.foot{text-align:center;font-size:8px;line-height:1.8;margin-top:9px}.muted{font-size:8px;color:#444}@media print{html,body{margin:0!important;padding:0!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}button{display:none!important}}'+
 '</style></head><body data-width="'+width+'"><main class="receipt"><header class="head"><img class="logo" src="'+logoUrl+'" alt="Bella Roses" onerror="this.style.display=\'none\'"><div class="brand">BELLA ROSES</div><div class="sub">LOUNGE &amp; CAFÉ</div><div class="sub">www.bella-roses.com</div></header><hr class="rule"><div class="title">فاتورة بيع</div><div class="meta"><span>رقم الطلب</span><b>'+escHtml(receipt.invoiceNo||'—')+'</b></div><div class="meta"><span>التاريخ</span><b>'+escHtml(date)+'</b></div><div class="meta"><span>طريقة الدفع</span><b>'+escHtml(receipt.paymentMethod||'—')+'</b></div>'+(receipt.tableNumber?'<div class="meta"><span>رقم الطاولة</span><b>'+escHtml(receipt.tableNumber)+'</b></div>':'')+'<hr class="rule"><table><thead><tr><th>الصنف</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead><tbody>'+rows+'</tbody></table><hr class="rule"><div class="meta"><span>الإجمالي قبل الضريبة</span><b>'+fmt(base)+'</b></div><div class="meta"><span>ضريبة القيمة المضافة المضمنة 15%</span><b>'+fmt(includedVat)+'</b></div><div class="total grand"><span>الإجمالي شامل الضريبة</span><span>'+fmt(total)+'</span></div><div class="meta"><span>حالة الطلب</span><b>'+escHtml(receipt.status==='open'?'مفتوحة':(receipt.status||'مكتملة'))+'</b></div><hr class="rule"><footer class="foot">شكرًا لزيارتكم Bella Roses<br>نسعد بخدمتكم دائمًا</footer></main><script>(async()=>{const width=document.body.dataset.width||'80';const waitForImages=()=>Promise.all(Array.from(document.images).map(img=>{if(img.complete)return Promise.resolve();return new Promise(resolve=>{img.onload=img.onerror=resolve;setTimeout(resolve,1800);});}));await waitForImages();requestAnimationFrame(()=>requestAnimationFrame(()=>{const receipt=document.querySelector('.receipt');const px=receipt?receipt.getBoundingClientRect().height:document.body.scrollHeight;const height=Math.max(45,Math.ceil(px*25.4/96+8));let page=document.getElementById('thermalPageSize');if(!page){page=document.createElement('style');page.id='thermalPageSize';document.head.appendChild(page);}page.textContent='@page{size:'+width+'mm '+height+'mm;margin:0}@media print{html,body{width:'+width+'mm!important;max-width:'+width+'mm!important;margin:0!important;padding:0!important}body{display:flex!important;justify-content:center!important;align-items:flex-start!important}.receipt{width:100%!important;margin:0 auto!important}}';setTimeout(()=>window.print(),180);}));})();<\/script></body></html>';
 const w=window.open('','_blank');if(!w){if(typeof notify==='function')notify('اسمح بالنوافذ المنبثقة لطباعة الفاتورة');return;}
 w.document.open();w.document.write(html);w.document.close();
}
window.printThermalReceipt=printThermalReceipt;
const originalPopulateForm=window.populateForm;
if(typeof originalPopulateForm==='function'){window.populateForm=function(invoice){const result=originalPopulateForm.apply(this,arguments);if($('thermalPrintBtn'))$('thermalPrintBtn').disabled=false;return result;};}
const originalRenderOpen=window.renderOpenInvoices;
if(typeof originalRenderOpen==='function'){
 window.renderOpenInvoices=function(){
  originalRenderOpen.apply(this,arguments);
  const host=$('openInvoices');if(!host||!Array.isArray(window.openInvoices)&&typeof openInvoices==='undefined')return;
  host.querySelectorAll('[data-edit]').forEach(button=>{
   const line=button.closest('.line'),actions=line?.querySelector('.actions');if(!actions||actions.querySelector('[data-thermal]'))return;
   const id=button.dataset.edit,invoice=(typeof openInvoices!=='undefined'?openInvoices:[]).find(x=>String(x.id)===String(id));if(!invoice)return;
   const print=document.createElement('button');print.type='button';print.className='btn soft';print.dataset.thermal='1';print.textContent='طباعة';print.addEventListener('click',()=>printThermalReceipt(invoice));actions.appendChild(print);
  });
 };
}
addControls();
})();