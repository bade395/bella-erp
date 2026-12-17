(function () {
  'use strict';
  if (window.__bellaThermalPrintLoaded) return;
  window.__bellaThermalPrintLoaded = true;
  let lastCompletedReceipt = null;
  const $ = id => document.getElementById(id);
  const logoUrl = 'https://www.bella-roses.com/assets/bella-roses-logo-transparent.png';
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = value => new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value)||0) + ' <span class="bella-riyal-symbol"><img src="https://www.sama.gov.sa/ar-sa/Currency/Documents/Saudi_Riyal_Symbol-2.svg" alt="⃁" style="width:1em;height:1em;object-fit:contain;vertical-align:-.14em"></span>';
  function localDateTime(value) {
    const d = value ? new Date(value) : new Date();
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('ar-SA-u-nu-latn',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true,timeZone:'Asia/Riyadh'}).format(d);
  }
  function fromForm(invoiceNo) {
    const items = typeof getLines === 'function' ? getLines().filter(x => String(x.itemName||'').trim() && Number(x.quantity)>0 && Number.isFinite(Number(x.unitPrice)) && Number(x.unitPrice)>=0).map(x => ({...x,total:Math.round(Number(x.quantity)*Number(x.unitPrice)*100)/100})) : [];
    return {invoiceNo,date:$('saleDate') && $('saleDate').value || '',createdAt:window.__bellaLastReceiptAt || new Date().toISOString(),paymentMethod:$('paymentMethod') && $('paymentMethod').value || '',tableNumber:$('tableNumber') && $('tableNumber').value || '',items,amount:items.reduce((a,x)=>a+x.total,0),status:'مكتملة'};
  }
  function printReceipt(receipt) {
    if (!receipt || !Array.isArray(receipt.items) || !receipt.items.length) { if (typeof notify === 'function') notify('لا توجد بنود صالحة للطباعة.'); return; }
    const width = String($('thermalWidth') && $('thermalWidth').value || '80') === '58' ? 58 : 80;
    const total = Math.round(receipt.items.reduce((sum,x)=>sum+(Number(x.total)||Number(x.quantity||1)*Number(x.unitPrice||0)),0)*100)/100;
    const vat = Math.round(total*15/115*100)/100, beforeVat = Math.round((total-vat)*100)/100;
    const rows = receipt.items.map(x => '<tr><td>'+esc(x.itemName||'صنف')+'</td><td>'+esc(x.quantity)+'</td><td>'+money(x.unitPrice)+'</td><td>'+money(x.total||Number(x.quantity)*Number(x.unitPrice))+'</td></tr>').join('');
    const dateTime = localDateTime(receipt.createdAt);
    const html = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>فاتورة '+esc(receipt.invoiceNo)+'</title><style>@page{size:'+width+'mm auto;margin:0}*{box-sizing:border-box}html,body{width:'+width+'mm;margin:0;padding:0;background:#fff;color:#111;font:10px Tahoma,Arial,sans-serif;direction:rtl}.receipt{width:100%;padding:2mm}.head{text-align:center}.logo{display:block;max-width:34mm;max-height:17mm;object-fit:contain;margin:0 auto 4px}.brand{font-size:16px;font-weight:900}.sub{font-size:8px;margin-top:2px}.rule{border:0;border-top:1px dashed #333;margin:6px 0}.meta{display:flex;justify-content:space-between;gap:4px;margin:4px 0;font-size:9px}.meta b{text-align:left}.title{text-align:center;font-weight:900;font-size:12px;margin:7px 0}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:8px}th,td{padding:4px 1px;border-bottom:1px dashed #aaa;text-align:center;overflow-wrap:anywhere}th:first-child,td:first-child{text-align:right;width:34%}th:nth-child(2),td:nth-child(2){width:10%}th:nth-child(3),td:nth-child(3){width:27%}th:nth-child(4),td:nth-child(4){width:29%}.total{display:flex;justify-content:space-between;font-weight:900;margin:5px 0}.grand{font-size:13px;border-top:1px solid #111;padding-top:5px}.foot{text-align:center;font-size:8px;line-height:1.8;margin-top:9px}@media print{html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><main class="receipt"><header class="head"><img class="logo" src="'+logoUrl+'" onerror="this.style.display=\'none\'" alt="Bella Roses"><div class="brand">BELLA ROSES</div><div class="sub">LOUNGE &amp; CAFÉ</div><div class="sub">www.bella-roses.com</div></header><hr class="rule"><div class="title">فاتورة بيع</div><div class="meta"><span>رقم الطلب</span><b>'+esc(receipt.invoiceNo||'—')+'</b></div><div class="meta"><span>تاريخ ووقت الإضافة</span><b>'+esc(dateTime)+'</b></div><div class="meta"><span>تاريخ البيع</span><b>'+esc(receipt.date||'—')+'</b></div><div class="meta"><span>طريقة الدفع</span><b>'+esc(receipt.paymentMethod||'—')+'</b></div>'+(receipt.tableNumber?'<div class="meta"><span>الطاولة</span><b>'+esc(receipt.tableNumber)+'</b></div>':'')+'<hr class="rule"><table><thead><tr><th>الصنف</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead><tbody>'+rows+'</tbody></table><hr class="rule"><div class="meta"><span>الإجمالي قبل الضريبة</span><b>'+money(beforeVat)+'</b></div><div class="meta"><span>ضريبة القيمة المضافة المضمنة 15%</span><b>'+money(vat)+'</b></div><div class="total grand"><span>الإجمالي شامل الضريبة</span><span>'+money(total)+'</span></div><div class="meta"><span>الحالة</span><b>'+esc(receipt.status==='open'?'مفتوحة':'مكتملة')+'</b></div><hr class="rule"><footer class="foot">شكرًا لزيارتكم Bella Roses<br>نسعد بخدمتكم دائمًا</footer></main><script>window.onload=function(){var imgs=[].slice.call(document.images);Promise.all(imgs.map(function(i){return i.complete?Promise.resolve():new Promise(function(r){i.onload=i.onerror=r;setTimeout(r,1500);});})).then(function(){setTimeout(function(){window.focus();window.print();},250);});};<\/script></body></html>';
    const popup = window.open('', '_blank');
    if (!popup) { if (typeof notify === 'function') notify('اسمح بالنوافذ المنبثقة لطباعة الفاتورة.'); return; }
    popup.document.open(); popup.document.write(html); popup.document.close();
  }
  window.printThermalReceipt = printReceipt;
  function addControls() {
    const complete = $('completeSale'); if (!complete) return;
    const actions = complete.parentElement;
    if (!$('thermalWidth')) {
      const select=document.createElement('select'); select.id='thermalWidth'; select.className='field'; select.style.width='auto'; select.setAttribute('aria-label','مقاس الطابعة الحرارية');
      select.innerHTML='<option value="80">80mm</option><option value="58">58mm</option>'; actions.insertBefore(select,complete.nextSibling);
    }
    const button=$('thermalPrintBtn');
    if (button && !button.dataset.thermalBound) {
      button.disabled=false; button.addEventListener('click',function(){const draft=fromForm('مسودة');printReceipt(draft.items.length?draft:lastCompletedReceipt);}); button.dataset.thermalBound='1';
    }
  }
  const oldNotify=window.notify;
  if (typeof oldNotify==='function') window.notify=function(message,type){
    if(type==='success' && String(message||'').startsWith('تم إكمال الفاتورة ')){
      const no=String(message).match(/تم إكمال الفاتورة\s+([^\s]+)/);
      lastCompletedReceipt=fromForm(no?no[1]:'—');
      lastCompletedReceipt.createdAt=window.__bellaLastReceiptAt||new Date().toISOString();
    }
    return oldNotify.apply(this,arguments);
  };
  addControls();
})();