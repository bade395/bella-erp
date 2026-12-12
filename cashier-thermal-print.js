(function(){
'use strict';
if(window.__bellaThermalPrintLoaded)return;window.__bellaThermalPrintLoaded=true;
let lastReceipt=null,receiptWidth='80';
const $=id=>document.getElementById(id);
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function money(v){return (Number(v)||0).toLocaleString('ar-SA',{minimumFractionDigits:2,maximumFractionDigits:2})+' ر.س';}
function install(){
 const actions=document.querySelector('.actions');if(!actions||$('printReceiptBtn'))return;
 const controls=document.createElement('div');controls.id='thermalPrintControls';controls.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px';
 controls.innerHTML='<label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:800">عرض الورق<select id="receiptWidth" class="field" style="width:auto;padding:7px 10px"><option value="80">80 مم</option><option value="58">58 مم</option></select></label><button class="btn primary" type="button" id="printReceiptBtn" disabled>🖨 طباعة فاتورة الطلب</button><span id="printReceiptHint" class="small">تظهر الطباعة بعد إكمال الفاتورة.</span>';
 actions.insertAdjacentElement('afterend',controls);
 $('receiptWidth').addEventListener('change',e=>receiptWidth=e.target.value);
 $('printReceiptBtn').addEventListener('click',printLastReceipt);
}
function receiptHtml(r){
 const width=receiptWidth==='58'?58:80,inner=width-8;
 const rows=r.items.map(x=>'<div class="item"><div class="name">'+esc(x.itemName)+'</div><div class="line"><span>'+Number(x.quantity).toLocaleString('ar-SA')+' × '+money(x.unitPrice)+'</span><b>'+money(Number(x.quantity)*Number(x.unitPrice))+'</b></div></div>').join('');
 return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>فاتورة '+esc(r.invoiceNo)+'</title><style>@page{size:'+width+'mm auto;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;width:'+width+'mm;background:#fff;color:#000;font-family:Arial,Tahoma,sans-serif}body{padding:3mm 2mm;font-size:11px;line-height:1.45}.receipt{width:'+inner+'mm;margin:0 auto}.center{text-align:center}.brand{font-size:17px;font-weight:900;letter-spacing:.5px}.sub{font-size:9px;margin-top:1px}.rule{border:0;border-top:1px dashed #000;margin:7px 0}.meta{display:flex;justify-content:space-between;gap:5px;margin:2px 0}.items{margin-top:5px}.item{padding:4px 0;border-bottom:1px dashed #aaa}.name{font-weight:700;overflow-wrap:anywhere}.line{display:flex;justify-content:space-between;gap:4px;font-size:10px;margin-top:2px}.total{display:flex;justify-content:space-between;font-size:14px;font-weight:900;margin-top:7px}.foot{font-size:9px;text-align:center;margin-top:10px}.no-break{white-space:nowrap}@media print{html,body{width:'+width+'mm!important;margin:0!important;padding:0!important}.receipt{width:'+inner+'mm!important}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><main class="receipt"><div class="center"><div class="brand">BELLA ROSE</div><div class="sub">LOUNGE &amp; CAFÉ</div><div class="sub">فاتورة طلب / نقطة بيع</div></div><hr class="rule"><div class="meta"><span>رقم الفاتورة</span><b>'+esc(r.invoiceNo)+'</b></div><div class="meta"><span>التاريخ</span><b>'+esc(r.date)+'</b></div><div class="meta"><span>الطاولة</span><b>'+(esc(r.tableNumber||'—'))+'</b></div><div class="meta"><span>طريقة الدفع</span><b>'+esc(r.paymentMethod)+'</b></div><hr class="rule"><div class="items">'+rows+'</div><hr class="rule"><div class="total"><span>الإجمالي</span><span class="no-break">'+money(r.amount)+'</span></div>'+(r.desc?'<div class="foot">ملاحظات: '+esc(r.desc)+'</div>':'')+'<div class="foot">شكرًا لزيارتكم — نتمنى لكم وقتًا سعيدًا</div></main><script>window.onload=()=>setTimeout(()=>window.print(),250);window.onafterprint=()=>window.close();<\/script></body></html>';
}
function printLastReceipt(){
 if(!lastReceipt){alert('لا توجد فاتورة مكتملة للطباعة حتى الآن.');return;}
 const w=window.open('','_blank','width=420,height=700');if(!w){alert('اسمح بالنوافذ المنبثقة لطباعة الفاتورة.');return;}
 w.document.open();w.document.write(receiptHtml(lastReceipt));w.document.close();
}
const originalSubmit=window.submitInvoice;
if(typeof originalSubmit==='function'){
 window.submitInvoice=async function(status,draftId){
  const snapshot={date:$('saleDate').value,paymentMethod:$('paymentMethod').value,tableNumber:$('tableNumber').value.trim(),desc:$('saleDesc').value,items:typeof getLines==='function'?getLines().map(x=>({...x})):[],amount:Number(String($('total').textContent).replace(/[^\d.]/g,''))||0};
  const result=await originalSubmit(status,draftId);
  if(status==='completed'){
   const note=$('notice')?.textContent||'';
   if(note.includes('تم إكمال الفاتورة')){
    const match=note.match(/فاتورة\s+([A-Z0-9-]+)/i);
    snapshot.invoiceNo=match?match[1]:'غير محدد';snapshot.amount=typeof getLines==='function'?snapshot.items.reduce((s,x)=>s+Number(x.quantity||0)*Number(x.unitPrice||0),0):snapshot.amount;
    lastReceipt=snapshot;
    if($('printReceiptBtn'))$('printReceiptBtn').disabled=false;
    if($('printReceiptHint'))$('printReceiptHint').textContent='تم حفظ الطلب. يمكنك طباعة الفاتورة الحرارية الآن.';
   }
  }
  return result;
 };
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install);else install();
})();