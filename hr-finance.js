(function(){
'use strict';
if(window.__bellaHrFinanceLoaded)return;window.__bellaHrFinanceLoaded=true;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>new Intl.NumberFormat('ar-SA',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v)||0)+' ر.س';
const monthNow=()=>new Date().toISOString().slice(0,7);
const monthOf=d=>String(d||'').slice(0,7);
const getEntries=e=>Array.isArray(e.financialEntries)?e.financialEntries:[];
const totalPaid=a=>(Array.isArray(a.payments)?a.payments:[]).reduce((s,p)=>s+Number(p.amount||0),0);
function monthsBetween(a,b){const x=String(a||'').split('-').map(Number),y=String(b||'').split('-').map(Number);if(x.length<2||y.length<2||!x[0]||!y[0])return 0;return Math.max(0,(y[0]-x[0])*12+y[1]-x[1]);}
function advanceDue(a,period){
 if(a.status==='settled'||monthOf(a.startMonth)>period)return 0;
 const amount=Math.max(0,Number(a.amount||0)),installment=Math.max(0,Number(a.installmentAmount||0));
 if(!amount||!installment)return 0;
 const elapsed=monthsBetween(a.startMonth,period),scheduled=Math.min(amount,installment*(elapsed+1));
 const paidBefore=(Array.isArray(a.payments)?a.payments:[]).filter(p=>monthOf(p.date)<=period).reduce((s,p)=>s+Number(p.amount||0),0);
 return Math.max(0,Math.min(installment,scheduled-paidBefore));
}
function deductionDue(d,period){
 if(d.status==='cancelled'||monthOf(d.date)>period)return 0;
 const start=monthOf(d.date),end=d.endMonth||'9999-12';
 if(period>end)return 0;
 if(d.frequency==='monthly')return Math.max(0,Number(d.amount||0));
 return period===start?Math.max(0,Number(d.amount||0)):0;
}
const originalPayroll=window.payrollForEmployee;
if(typeof originalPayroll==='function'&&!window.__bellaPayrollWrapped){
 window.__bellaPayrollWrapped=true;
 window.payrollForEmployee=function(employee,period){
  const base=originalPayroll(employee,period),entries=getEntries(employee);
  const advances=entries.filter(x=>x.type==='advance').reduce((s,x)=>s+advanceDue(x,period),0);
  const deductions=entries.filter(x=>x.type==='deduction').reduce((s,x)=>s+deductionDue(x,period),0);
  const extra=Math.round((advances+deductions)*100)/100;
  return {...base,fixedDeduction:Number(base.fixedDeduction||0)+extra,advanceDeduction:advances,manualDeduction:deductions,hrDeductions:extra,totalDeductions:Number(base.totalDeductions||0)+extra,net:Math.max(0,Number(base.net||0)-extra)};
 };
}
function employeeById(id){return (data?.staff||[]).find(x=>String(x.id)===String(id));}
function persist(){if(typeof window.save==='function')window.save();if(typeof window.render==='function')window.render();}
function ensurePanel(){
 const fileSection=document.getElementById('staffProfileFiles')?.closest('section');
 if(!fileSection||document.getElementById('staffFinancePanel'))return;
 const html='<section id="staffFinancePanel" class="panel p-4 mt-5"><div class="flex flex-wrap justify-between items-center gap-3 mb-3"><div><h4 class="font-black">الحسابات المالية للموظف</h4><p class="text-xs muted mt-1">سجل السلف والخصومات، وجدولة الاستقطاع، ومتابعة الرصيد المتبقي ضمن مسير الرواتب.</p></div><div class="flex gap-2 flex-wrap"><button type="button" class="btn soft text-xs" onclick="bellaOpenHrEntry(\'advance\')">＋ تسجيل سلفة</button><button type="button" class="btn primary text-xs" onclick="bellaOpenHrEntry(\'deduction\')">＋ تسجيل خصم</button></div></div><div id="staffFinanceSummary" class="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3"></div><div id="staffFinanceTable" class="tablewrap"></div><div class="text-[11px] muted mt-3">السلفة تُستقطع على أقساط شهرية من تاريخ الاستقطاع المحدد، ويمكن تسجيل سداد إضافي. الخصم يمكن أن يكون لمرة واحدة أو شهريًا.</div></section>';
 fileSection.insertAdjacentHTML('beforebegin',html);
}
let activeEntryType='advance';
function ensureModal(){
 if(document.getElementById('bellaHrEntryModal'))return;
 document.body.insertAdjacentHTML('beforeend','<div id="bellaHrEntryModal" class="fixed inset-0 bg-black/50 z-[90] hidden items-center justify-center p-3"><div class="panel p-5 w-full max-w-xl max-h-[92vh] overflow-y-auto"><div class="flex justify-between items-center mb-4"><div><h3 id="bellaHrEntryTitle" class="font-black text-xl">تسجيل حركة مالية</h3><p class="muted text-xs mt-1">تُحفظ الحركة في السجل المالي للموظف وتدخل في مسير الشهر المحدد.</p></div><button type="button" onclick="bellaCloseHrEntry()">✕</button></div><form id="bellaHrEntryForm" class="grid grid-cols-1 sm:grid-cols-2 gap-3"><input type="hidden" name="id"><label class="text-xs font-bold sm:col-span-2">نوع الحركة<select class="field mt-1" name="type" id="bellaHrType" onchange="bellaHrTypeChanged()"><option value="advance">سلفة موظف</option><option value="deduction">خصم</option></select></label><label class="text-xs font-bold">المبلغ (ر.س)<input class="field mt-1" name="amount" type="number" min=".01" step=".01" required></label><label class="text-xs font-bold">تاريخ التسجيل<input class="field mt-1" name="date" type="date" required></label><label class="text-xs font-bold sm:col-span-2">البيان / السبب<input class="field mt-1" name="description" maxlength="180" required placeholder="مثال: سلفة شخصية / تلف عهدة / مخالفة"></label><div id="bellaHrAdvanceFields" class="contents"><label class="text-xs font-bold">قيمة القسط الشهري<input class="field mt-1" name="installmentAmount" type="number" min=".01" step=".01" placeholder="مثال: 500"></label><label class="text-xs font-bold">بداية الاستقطاع<input class="field mt-1" name="startMonth" type="month" required></label><p class="text-xs muted sm:col-span-2">يمكن أن يكون القسط أقل من مبلغ السلفة، وسيُحتسب آخر قسط تلقائيًا بالمبلغ المتبقي فقط.</p></div><div id="bellaHrDeductionFields" class="hidden sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3"><label class="text-xs font-bold">آلية الخصم<select class="field mt-1" name="frequency"><option value="once">مرة واحدة في شهر التسجيل</option><option value="monthly">خصم شهري متكرر</option></select></label><label class="text-xs font-bold">آخر شهر للخصم (اختياري)<input class="field mt-1" name="endMonth" type="month"></label></div><div class="sm:col-span-2 flex justify-end gap-2 pt-2"><button type="button" class="btn soft" onclick="bellaCloseHrEntry()">إلغاء</button><button class="btn primary" type="submit">حفظ الحركة المالية</button></div></form></div></div>');
 document.getElementById('bellaHrEntryForm').addEventListener('submit',saveEntry);
}
window.bellaHrTypeChanged=function(){
 const type=document.getElementById('bellaHrType').value;
 document.getElementById('bellaHrAdvanceFields').classList.toggle('hidden',type!=='advance');
 document.getElementById('bellaHrDeductionFields').classList.toggle('hidden',type!=='deduction');
 document.querySelector('#bellaHrEntryForm [name="installmentAmount"]').required=type==='advance';
 document.querySelector('#bellaHrEntryForm [name="startMonth"]').required=type==='advance';
};
window.bellaOpenHrEntry=function(type){
 const employee=employeeById(activeStaffProfileId);if(!employee)return;
 ensureModal();activeEntryType=type||'advance';
 const f=document.getElementById('bellaHrEntryForm');f.reset();f.elements.id.value='';
 f.elements.type.value=activeEntryType;f.elements.date.value=new Date().toISOString().slice(0,10);f.elements.startMonth.value=monthNow();
 document.getElementById('bellaHrEntryTitle').textContent=activeEntryType==='advance'?'تسجيل سلفة جديدة':'تسجيل خصم على الموظف';
 bellaHrTypeChanged();const m=document.getElementById('bellaHrEntryModal');m.classList.remove('hidden');m.classList.add('flex');
};
window.bellaCloseHrEntry=function(){const m=document.getElementById('bellaHrEntryModal');if(m){m.classList.add('hidden');m.classList.remove('flex');}};
function saveEntry(event){
 event.preventDefault();const employee=employeeById(window.activeStaffProfileId);if(!employee)return;
 const f=event.currentTarget,v=Object.fromEntries(new FormData(f).entries()),amount=Number(v.amount);
 if(!Number.isFinite(amount)||amount<=0){alert('أدخل مبلغًا صحيحًا أكبر من صفر.');return;}
 if(v.type==='advance'&&(!Number(v.installmentAmount)||Number(v.installmentAmount)<=0)){alert('أدخل قيمة القسط الشهري.');return;}
 if(v.type==='advance'&&Number(v.installmentAmount)>amount){alert('القسط الشهري لا يمكن أن يتجاوز مبلغ السلفة.');return;}
 if(!Array.isArray(employee.financialEntries))employee.financialEntries=[];
 employee.financialEntries.push({id:crypto.randomUUID(),type:v.type,amount:Math.round(amount*100)/100,date:v.date,description:String(v.description||'').trim(),status:'active',installmentAmount:v.type==='advance'?Math.round(Number(v.installmentAmount)*100)/100:0,startMonth:v.type==='advance'?v.startMonth:'',frequency:v.type==='deduction'?v.frequency:'once',endMonth:v.type==='deduction'?v.endMonth:''});
 persist();bellaCloseHrEntry();renderFinance(employee);
 if(typeof window.toast==='function')window.toast(v.type==='advance'?'تم تسجيل السلفة وجدولة أقساطها':'تم تسجيل الخصم بنجاح');
}
function renderFinance(employee){
 ensurePanel();const entries=getEntries(employee),advances=entries.filter(x=>x.type==='advance'),deductions=entries.filter(x=>x.type==='deduction');
 const outstanding=advances.reduce((s,x)=>s+Math.max(0,Number(x.amount||0)-totalPaid(x)),0);
 const activeDeductions=deductions.filter(x=>x.status!=='cancelled').reduce((s,x)=>s+Number(x.amount||0),0);
 const thisMonth=monthNow(),due=entries.reduce((s,x)=>s+(x.type==='advance'?advanceDue(x,thisMonth):deductionDue(x,thisMonth)),0);
 document.getElementById('staffFinanceSummary').innerHTML=[['رصيد السلف المتبقي',outstanding],['إجمالي الخصومات المسجلة',activeDeductions],['استقطاع الشهر الحالي',due]].map((x,i)=>'<div class="rounded-xl border border-rose-100 bg-rose-50/50 p-3"><div class="text-xs muted">'+x[0]+'</div><div class="font-black text-lg mt-1">'+money(x[1])+'</div></div>').join('');
 const rows=entries.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).map(x=>{
  const isAdvance=x.type==='advance',paid=totalPaid(x),remaining=Math.max(0,Number(x.amount||0)-paid),state=x.status==='cancelled'?'ملغي':x.status==='settled'||(isAdvance&&remaining<=.009)?'مسدد':'نشط';
  const detail=isAdvance?'قسط شهري: '+money(x.installmentAmount)+' · يبدأ: '+esc(x.startMonth||'—')+(paid?' · سداد إضافي: '+money(paid):''):(x.frequency==='monthly'?'شهري':'مرة واحدة')+(x.endMonth?' · حتى '+esc(x.endMonth):'');
  const actions=x.status==='cancelled'||x.status==='settled'?'':(isAdvance?'<button class="btn soft !px-2 !py-1 text-xs" onclick="bellaRecordAdvancePayment(\''+esc(x.id)+'\')">تسجيل سداد</button>':'')+' <button class="btn soft !px-2 !py-1 text-xs" onclick="bellaCancelHrEntry(\''+esc(x.id)+'\')">إلغاء</button>';
  return '<tr><td>'+esc(x.date||'—')+'</td><td><b>'+(isAdvance?'سلفة':'خصم')+'</b></td><td>'+esc(x.description||'—')+'</td><td>'+money(x.amount)+'</td><td>'+detail+'</td><td>'+(isAdvance?money(remaining):'—')+'</td><td>'+state+'</td><td><div class="flex gap-1 flex-wrap">'+actions+'</div></td></tr>';
 }).join('');
 document.getElementById('staffFinanceTable').innerHTML='<table><thead><tr><th>التاريخ</th><th>النوع</th><th>البيان</th><th>المبلغ</th><th>الجدولة</th><th>المتبقي</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody>'+(rows||'<tr><td colspan="8" class="text-center muted py-7">لا توجد سلف أو خصومات مسجلة لهذا الموظف.</td></tr>')+'</tbody></table>';
}
window.bellaRecordAdvancePayment=function(id){
 const employee=employeeById(window.activeStaffProfileId),entry=getEntries(employee).find(x=>x.id===id);if(!entry)return;
 const remaining=Math.max(0,Number(entry.amount||0)-totalPaid(entry));const raw=prompt('المبلغ المسدد الآن. الرصيد المتبقي: '+money(remaining),String(Math.min(remaining,Number(entry.installmentAmount||remaining))));if(raw===null)return;
 const amount=Number(raw);if(!Number.isFinite(amount)||amount<=0||amount>remaining){alert('قيمة السداد غير صحيحة أو أكبر من الرصيد المتبقي.');return;}
 if(!Array.isArray(entry.payments))entry.payments=[];entry.payments.push({id:crypto.randomUUID(),amount:Math.round(amount*100)/100,date:new Date().toISOString().slice(0,10)});
 if(remaining-amount<=.009)entry.status='settled';
 persist();renderFinance(employee);if(typeof window.toast==='function')window.toast('تم تسجيل السداد وتحديث رصيد السلفة');
};
window.bellaCancelHrEntry=function(id){
 const employee=employeeById(window.activeStaffProfileId),entry=getEntries(employee).find(x=>x.id===id);if(!entry)return;
 if(!confirm('سيتم إلغاء الحركة وإيقاف أي استقطاع مستقبلي لها. هل تريد المتابعة؟'))return;
 entry.status='cancelled';persist();renderFinance(employee);if(typeof window.toast==='function')window.toast('تم إلغاء الحركة المالية');
};
const oldProfile=window.openStaffProfile;
if(typeof oldProfile==='function')window.openStaffProfile=function(id){oldProfile(id);const e=employeeById(id);if(e)renderFinance(e);};
const oldRender=window.render;
if(typeof oldRender==='function')window.render=function(){oldRender();const e=employeeById(window.activeStaffProfileId);if(e&&document.getElementById('staffProfileModal')?.classList.contains('flex'))renderFinance(e);};
const oldExtract=window.extractStaffIdentityFields;
window.extractStaffIdentityFields=function(rawText,priorityText){
 const normalize=v=>String(v||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
 const all=normalize(String(priorityText||'')+'\n'+String(rawText||'')).replace(/\r/g,'\n');
 const lines=all.split(/\n+/).map(x=>x.replace(/[|¦]/g,' ').replace(/\s+/g,' ').trim()).filter(Boolean);
 const unique=a=>[...new Set(a.filter(Boolean))];
 const labelIndex=(re)=>{const out=[];for(let i=0;i<lines.length;i++)if(re.test(lines[i]))out.push(i);return out;};
 const idLabel=/(?:رقم\s*(?:الإقامة|الاقامة)\s*(?:أو|او|و|\/)\s*الهوية|رقم\s*(?:الهوية|الإقامة|الاقامة)|iqama\s*(?:number|no)|identity\s*(?:number|no))/i;
 const idValues=[];
 for(const i of labelIndex(idLabel)){for(let j=i;j<=Math.min(lines.length-1,i+4);j++){const digits=lines[j].replace(/\D/g,'');const matches=digits.match(/[12]\d{9}/g)||[];idValues.push(...matches);}}
 // The card number is also commonly printed immediately below the holder's name.
 for(const line of lines.slice(0,18)){const digits=line.replace(/\D/g,'');if(/^[12]\d{9}$/.test(digits))idValues.push(digits);}
 const nationalityRe=/(?:الجنسية|جنسيته|nationality)/i,nationality=[];
 const known=[['مصري',/مصري|مصرية|egyptian/i],['سعودي',/سعودي|سعودية|saudi/i],['هندي',/هندي|هندية|indian/i],['باكستاني',/باكستاني|باكستانية|pakistani/i],['بنجلاديشي',/بنجلاديشي|بنجلاديشية|bangladeshi/i],['فلبيني',/فلبيني|فلبينية|filipino/i],['نيبالي',/نيبالي|نيبالية|nepali/i],['سوداني',/سوداني|سودانية|sudanese/i],['يمني',/يمني|يمنية|yemeni/i],['سوري',/سوري|سورية|syrian/i],['أردني',/أردني|أردنية|jordanian/i],['لبناني',/لبناني|لبنانية|lebanese/i],['أفغاني',/أفغاني|أفغانية|afghan/i],['إثيوبي',/إثيوبي|إثيوبية|ethiopian/i],['إندونيسي',/إندونيسي|إندونيسية|indonesian/i],['سريلانكي',/سريلانكي|سريلانكية|sri lankan/i],['تركي',/تركي|تركية|turkish/i],['نيجيري',/نيجيري|نيجيرية|nigerian/i],['أوغندي',/أوغندي|أوغندية|ugandan/i],['كيني',/كيني|كينية|kenyan/i],['مغربي',/مغربي|مغربية|moroccan/i],['تونسي',/تونسي|تونسية|tunisian/i],['جزائري',/جزائري|جزائرية|algerian/i],['عراقي',/عراقي|عراقية|iraqi/i],['أمريكي',/أمريكي|أمريكية|american/i],['بريطاني',/بريطاني|بريطانية|british/i]];
 for(const i of labelIndex(nationalityRe)){const scope=lines.slice(i,Math.min(lines.length,i+3)).join(' ');for(const [name,re] of known)if(re.test(scope))nationality.push(name);}
 for(const [name,re] of known)if(re.test(all))nationality.push(name);
 const expiryRe=/(?:تاريخ\s*(?:الانتهاء|انتهاء|الصلاحية)|انتهاء\s*(?:الإقامة|الاقامة|الصلاحية)|expiry\s*date|expiration\s*date|valid\s*until|date\s*of\s*expiry)/i,dateValues=[];
 for(const i of labelIndex(expiryRe)){for(let j=i;j<=Math.min(lines.length-1,i+4);j++){const found=lines[j].match(/\d{1,4}\s*[\/.-]\s*\d{1,2}\s*[\/.-]\s*\d{2,4}/g)||[];dateValues.push(...found.map(x=>x.replace(/\s/g,'')));}}
 const nameForbidden=/(?:صاحب\s*العمل|جهة\s*العمل|الكفيل|sponsor|employer|المملكة|العربية|السعودية|هوية|وطنية|مقيم|إقامة|الاقامة|رقم|تاريخ|ميلاد|انتهاء|الجنسية|الجواز|وزارة|الداخلية|بطاقة|identity|national|date|birth|expiry|issue|number)/i;
 const topLines=normalize(priorityText||'').split(/\n+/).map(x=>x.trim()).filter(Boolean);
 const nameCandidates=[];
 const nameLabel=/(?:الاسم|اسم\s+حامل\s+الهوية|اسم\s+صاحب\s+الهوية|name)\s*[:：-]?\s*(.*)/i;
 for(let i=0;i<Math.min(topLines.length,16);i++){
  let line=topLines[i].replace(/[|¦]/g,' ').trim(),m=line.match(nameLabel),candidate=m?m[1].trim():'';
  if(!candidate&&!m&&/[\u0600-\u06FF]/.test(line)&&line.split(/\s+/).length>=2&&!/\d{3}/.test(line))candidate=line;
  if(m&&!candidate&&topLines[i+1])candidate=topLines[i+1].trim();
  candidate=candidate.replace(/[^\u0600-\u06FFa-zA-Z\s'-]/g,' ').replace(/\s+/g,' ').trim();
  if(candidate.split(/\s+/).length>=2&&!nameForbidden.test(candidate)&&!nameCandidates.includes(candidate))nameCandidates.push(candidate);
 }
 const fallback=lines.slice(0,18).filter(x=>/[\u0600-\u06FF]/.test(x)&&x.split(/\s+/).length>=2&&!nameForbidden.test(x)&&!/\d{3}/.test(x)).map(x=>x.replace(/[^\u0600-\u06FFa-zA-Z\s'-]/g,' ').replace(/\s+/g,' ').trim());
 const names=unique([...nameCandidates,...fallback]).slice(0,15),ids=unique(idValues),nationalities=unique(nationality),dates=unique(dateValues);
 return{name:names[0]||'',nameCandidates:names,nationalId:ids[0]||'',idCandidates:ids,nationality:nationalities[0]||'',nationalityCandidates:nationalities,expiryDate:dates[0]||'',expiryCandidates:dates,lines};
};
const oldPrepare=window.prepareStaffIdentityImage;
window.prepareStaffIdentityImage=async function(file){
 const image=await new Promise((resolve,reject)=>{const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);resolve(img)};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('تعذر فتح الصورة. جرّب صورة JPG أو PNG واضحة.'))};img.src=url;});
 const scale=Math.min(3.2,Math.max(1.5,2600/Math.max(image.width,image.height)));
 const canvas=document.createElement('canvas');canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
 const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.filter='grayscale(1) contrast(1.35) brightness(1.04)';ctx.drawImage(image,0,0,canvas.width,canvas.height);ctx.filter='none';
 return canvas;
};
document.addEventListener('DOMContentLoaded',function(){ensureModal();});
})();