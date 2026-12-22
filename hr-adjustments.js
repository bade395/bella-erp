(function(){
'use strict';
if(window.__bellaHrAdjustmentsLoaded)return;
window.__bellaHrAdjustmentsLoaded=true;
const monthNow=()=>new Date().toISOString().slice(0,7);
const shiftMonth=(month,offset)=>{const [y,m]=String(month||monthNow()).split('-').map(Number),d=new Date(y,(m||1)-1+(Number(offset)||0),1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');};
const monthDiff=(a,b)=>{const x=String(a||'').split('-').map(Number),y=String(b||'').split('-').map(Number);return (y[0]-x[0])*12+(y[1]-x[1]);};
const round2=n=>Math.round((Number(n)||0)*100)/100;
const BELLA_STANDARD_HOURS=10;
const BELLA_MONTH_DAYS=30;
const safe=v=>typeof esc==='function'?esc(v):String(v??'');
const moneyText=n=>typeof money==='function'?money(n):new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(round2(n))+' ⃁';
function ensureStore(){if(!Array.isArray(data.staffAdjustments))data.staffAdjustments=[];}
function employeeName(id){return data.staff.find(x=>String(x.id)===String(id))?.name||'موظف غير موجود';}
function scheduledAmount(record,index){
 const total=round2(record.amount),count=Math.max(1,Number(record.installments)||1),base=round2(record.installmentAmount||total/count);
 if(index===count-1)return round2(Math.max(0,total-base*index));
 return round2(Math.min(base,Math.max(0,total-base*index)));
}
function adjustmentForEmployee(employeeId,period){
 ensureStore();const seen=new Set();let total=0,items=[];
 for(const record of data.staffAdjustments){
  if((record.status!=='active'&&!(record.status==='cancelled'&&record.stopAfterMonth&&period<=record.stopAfterMonth))||String(record.employeeId)!==String(employeeId))continue;
  let due=0,key=String(record.id)+':'+period;
  if(seen.has(key))continue;
  if(record.kind==='advance'){
   const start=record.startMonth||String(record.date||'').slice(0,7),index=monthDiff(start,period);
   if(index>=0&&index<Math.max(1,Number(record.installments)||1))due=scheduledAmount(record,index);
   if(record.stopAfterMonth&&period>record.stopAfterMonth)due=0;
  }else if(String(record.date||'').slice(0,7)===period)due=round2(record.amount);
  if(due>0){seen.add(key);total=round2(total+due);items.push({id:record.id,kind:record.kind,amount:due,period,key});}
 }
 return{total,items};
}
function loanProgress(record,asOf=monthNow()){
 const start=record.startMonth||String(record.date||'').slice(0,7),effectiveAsOf=record.stopAfterMonth&&record.stopAfterMonth<asOf?record.stopAfterMonth:asOf,elapsed=monthDiff(start,effectiveAsOf),count=Math.max(1,Number(record.installments)||1);
 const dueCount=Math.max(0,Math.min(count,elapsed+1)),paid=Array.from({length:dueCount},(_,i)=>scheduledAmount(record,i)).reduce((a,b)=>a+b,0);
 const capped=round2(Math.min(Number(record.amount)||0,paid));
 return{paid:capped,remaining:round2(Math.max(0,Number(record.amount||0)-capped)),paidInstallments:dueCount,totalInstallments:count};
}
const originalPayrollForEmployee=window.payrollForEmployee;
if(typeof originalPayrollForEmployee==='function'&&!window.__bellaPayrollWrapped){
 window.__bellaPayrollWrapped=true;
 window.payrollForEmployee=function(employee,period){
  const base=originalPayrollForEmployee(employee,period),calculated=adjustmentForEmployee(employee.id,period),advanceDeductions=round2(calculated.items.filter(x=>x.kind==='advance').reduce((sum,x)=>sum+x.amount,0)),directDeductions=round2(calculated.items.filter(x=>x.kind==='deduction').reduce((sum,x)=>sum+x.amount,0)),extra=round2(advanceDeductions+directDeductions);
  const manualLateMinutes=data.staffAdjustments.filter(r=>r.kind==='deduction'&&r.status==='active'&&String(r.employeeId)===String(employee.id)&&r.deductionType==='تأخير'&&r.calculationType&&String(r.date||'').slice(0,7)===period).reduce((sum,r)=>sum+Math.max(0,Number(r.lateHours)||0)*60+Math.max(0,Number(r.lateMinutes)||0),0);
  const autoLate=Number(base.lateDeduction||0),remainingAutoLate=base.lateMinutes>0?round2(autoLate*Math.max(0,base.lateMinutes-manualLateMinutes)/base.lateMinutes):autoLate,lateRelief=round2(autoLate-remainingAutoLate);
  const totalExtra=extra;
  return{...base,lateDeduction:remainingAutoLate,fixedDeduction:round2(Number(base.fixedDeduction||0)+totalExtra),otherFixedDeductions:round2(Number(base.fixedDeduction||0)),totalDeductions:round2(Number(base.totalDeductions||0)-lateRelief+totalExtra),net:round2(Math.max(0,Number(base.net||0)+lateRelief-totalExtra)),adjustmentDeductions:totalExtra,advanceDeductions,directDeductions,manualLateMinutes};
 };
}
function ensurePanel(){
 let page=document.getElementById('staffAdjustments');
 if(!page){page=document.createElement('section');page.id='staffAdjustments';page.className='page hiddenpage';page.innerHTML='<div class="panel p-5 mb-4"><div class="flex flex-wrap justify-between items-center gap-3"><div><h3 class="font-black text-xl">إدارة السلف والخصومات</h3><p class="muted text-sm mt-1">سجلان مستقلان لمتابعة ما استلمه الموظف وما تم خصمه منه</p></div><div class="flex flex-wrap gap-2"><button type="button" class="btn primary" id="addStaffAdvanceBtn">＋ تسجيل سلفة</button><button type="button" class="btn soft" id="addStaffDeductionBtn">＋ تسجيل خصم</button></div></div></div>';const staffPage=document.getElementById('staff');if(staffPage?.parentElement)staffPage.insertAdjacentElement('afterend',page);else document.querySelector('main.main')?.appendChild(page);}
 let navButton=document.querySelector('.navbtn[data-page="staffAdjustments"]');if(!navButton){navButton=document.createElement('button');navButton.type='button';navButton.className='navbtn';navButton.dataset.page='staffAdjustments';navButton.innerHTML='<span class="navico">↔</span>السلف والخصومات';const payrollButton=document.querySelector('.navbtn[data-page="payroll"]');if(payrollButton)payrollButton.insertAdjacentElement('afterend',navButton);else document.getElementById('nav')?.appendChild(navButton);navButton.addEventListener('click',()=>{if(typeof nav==='function')nav('staffAdjustments');});}
 let panel=document.getElementById('staffAdjustmentsPanel');if(!panel){panel=document.createElement('section');panel.id='staffAdjustmentsPanel';panel.className='panel p-5 mt-4 space-y-4';panel.innerHTML='<div class="border-b border-rose-100 pb-3"><h3 class="font-black text-lg">متابعة مستقلة للسلف والخصومات</h3><p class="muted text-sm mt-1">لا يتم جمع السلف مع الخصومات في السجلات أو الملخصات</p></div><div id="staffAdjustmentSummary" class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3"></div><div class="panel p-4"><div class="flex justify-between items-center gap-2 mb-3"><div><h4 class="font-black">سجل السلف</h4><p class="muted text-xs mt-1">المبالغ المستلمة والأقساط والمتبقي لكل موظف</p></div><button type="button" class="btn primary text-xs" onclick="openStaffAdvanceForm()">＋ سلفة جديدة</button></div><div class="tablewrap" id="staffAdvanceTable"></div></div><div class="panel p-4"><div class="flex justify-between items-center gap-2 mb-3"><div><h4 class="font-black">سجل الخصومات</h4><p class="muted text-xs mt-1">نوع الخصم وسببه وتفاصيل الحساب والمبلغ</p></div><button type="button" class="btn primary text-xs" onclick="openStaffDeductionForm()">＋ خصم جديد</button></div><div class="tablewrap" id="staffDeductionTable"></div></div><div class="panel p-4"><h4 class="font-black mb-2">ملخص كل موظف</h4><p class="muted text-xs mb-3">أرصدة السلف منفصلة عن إجمالي الخصومات</p><div class="space-y-4"><div><h5 class="font-black text-sm mb-2">ملخص السلف لكل موظف</h5><div class="tablewrap" id="staffAdvanceEmployeeSummary"></div></div><div><h5 class="font-black text-sm mb-2">ملخص الخصومات لكل موظف</h5><div class="tablewrap" id="staffDeductionEmployeeSummary"></div></div></div></div><div class="text-xs muted">إذا كان شهر السلفة سابقًا، يبدأ الخصم منه تلقائيًا. وإذا كان راتب ذلك الشهر قد صُرف بالكامل، اختر الخصم من الشهر الحالي. قسط السلفة يحتسب مرة واحدة في الشهر المحدد، والخصم المباشر يحتسب في شهر تسجيله.</div>';page.appendChild(panel);document.getElementById('addStaffAdvanceBtn')?.addEventListener('click',()=>openStaffAdvanceForm());document.getElementById('addStaffDeductionBtn')?.addEventListener('click',()=>openStaffDeductionForm());}
 return panel;
}
function ensureModal(){
 if(document.getElementById('staffAdjustmentModal'))return;
 const modal=document.createElement('div');modal.id='staffAdjustmentModal';modal.className='fixed inset-0 bg-black/40 z-[70] hidden items-center justify-center p-3';
 modal.innerHTML='<div class="panel p-5 w-full max-w-2xl max-h-[92vh] overflow-y-auto"><div class="flex justify-between items-center mb-4"><div><h3 id="staffAdjustmentModalTitle" class="font-black text-xl">تسجيل سلفة أو خصم</h3><p class="muted text-xs mt-1">تُحفظ العملية في سجل مستقل مع تاريخ كامل للتعديلات.</p></div><button type="button" id="closeStaffAdjustmentModal">✕</button></div>'+
 '<form id="staffAdjustmentForm" class="grid grid-cols-1 md:grid-cols-2 gap-3"><input type="hidden" name="id">'+
 '<label class="text-sm font-bold">الموظف<select class="field mt-1" name="employeeId" required></select></label>'+
 '<label class="text-sm font-bold">نوع العملية<select class="field mt-1" name="kind"><option value="advance">سلفة موظف</option><option value="deduction">خصم مباشر</option></select></label>'+
 '<label class="text-sm font-bold">المبلغ (⃁)<input class="field mt-1" type="number" name="amount" min="0.01" step="0.01" required></label>'+
 '<label class="text-sm font-bold">التاريخ<input class="field mt-1" type="date" name="date" required></label>'+
 '<div id="advanceFields" class="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3"><label class="text-sm font-bold">شهر السلفة<input class="field mt-1" type="month" name="advanceMonth" required></label><label class="text-sm font-bold">آلية الخصم<select class="field mt-1" name="deductionMonthMode" required><option value="current">الخصم من الشهر الحالي</option><option value="previous">الخصم من الشهر السابق</option><option value="next">الخصم من الشهر القادم</option><option value="custom">تحديد شهر الخصم يدويًا</option></select></label><label class="text-sm font-bold">الشهر الفعلي لبداية الخصم<input class="field mt-1" type="month" name="startMonth" required></label><label class="text-sm font-bold">مصدر التمويل<select class="field mt-1" name="fundingSource" required><option value="إيراد المبيعات">إيراد المبيعات</option><option value="صاحب رأس المال">صاحب رأس المال</option></select></label><label class="text-sm font-bold">عدد الأقساط<input class="field mt-1" type="number" name="installments" min="1" max="120" step="1" value="1"></label><label class="text-sm font-bold">قيمة القسط<input class="field mt-1" type="number" name="installmentAmount" min="0.01" step="0.01" required></label></div>'+
 '<label class="text-sm font-bold" id="deductionTypeField">نوع الخصم<select class="field mt-1" name="deductionType"><option value="جزاء إداري">جزاء إداري</option><option value="تأخير">تأخير</option><option value="غياب">غياب</option><option value="تلف / عهدة">تلف / عهدة</option><option value="خصم آخر">خصم آخر</option></select></label>'+
 '<div id="deductionCalculationFields" class="md:col-span-2 hidden rounded-xl border border-rose-100 bg-rose-50/40 p-4 space-y-3"><div class="grid grid-cols-1 sm:grid-cols-2 gap-3"><label class="text-sm font-bold">طريقة الاحتساب<select class="field mt-1" name="calculationType"><option value="actual">حسب مدة الغياب / التأخير الفعلية</option><option value="quarter_day">خصم ربع يوم</option><option value="half_day">خصم نصف يوم</option><option value="full_day">خصم يوم كامل</option><option value="quarter_plus_late">ربع يوم + ساعات التأخير</option><option value="half_plus_late">نصف يوم + ساعات التأخير</option></select></label><label id="absenceDurationField" class="text-sm font-bold hidden">مدة الغياب (بالأيام)<input class="field mt-1" name="durationDays" type="number" min="0" step="0.25" value="1"></label></div><div id="lateDurationFields" class="grid grid-cols-2 gap-3"><label class="text-sm font-bold">ساعات التأخير<input class="field mt-1" name="lateHours" type="number" min="0" max="10" step="0.25" value="0"></label><label class="text-sm font-bold">دقائق إضافية<input class="field mt-1" name="lateMinutes" type="number" min="0" max="59" step="1" value="0"></label></div><div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs"><div class="rounded-lg bg-white p-3"><span class="muted">أجر اليوم</span><b id="deductionDailyRate" class="block mt-1">—</b></div><div class="rounded-lg bg-white p-3"><span class="muted">أجر الساعة (10 ساعات)</span><b id="deductionHourlyRate" class="block mt-1">—</b></div><div class="rounded-lg bg-white p-3"><span class="muted">أجر الدقيقة</span><b id="deductionMinuteRate" class="block mt-1">—</b></div></div><div class="rounded-lg bg-white border border-rose-100 p-3 flex items-center justify-between gap-3"><div><b class="block text-sm">قيمة الخصم المحسوبة</b><span id="deductionCalculationBreakdown" class="muted text-xs">اختر الموظف وطريقة الاحتساب</span></div><b id="deductionCalculatedTotal" class="text-lg text-rose-800">0.00</b></div><p class="text-xs text-rose-900">الحساب للمدة المسجلة: الراتب الشهري ÷ 30 ÷ 10 ساعات. اعتماد 10 ساعات هنا أساس حسابي ولا يثبت وحده نظامية جدول الدوام. حسم مدة الغياب/التأخير منفصل عن الجزاء التأديبي، ويجب أن يستند الجزاء إلى لائحة تنظيم العمل المعتمدة.</p></div>'+
 '<label class="text-sm font-bold md:col-span-2">السبب / الغرض<input class="field mt-1" name="reason" maxlength="180" placeholder="اكتب سبب السلفة أو تفاصيل الخصم..." required></label>'+
 '<label class="text-sm font-bold md:col-span-2">ملاحظات<textarea class="field mt-1" name="notes" rows="2" maxlength="1000" placeholder="تفاصيل إضافية (اختياري)"></textarea></label>'+
 '<div class="md:col-span-2 flex justify-end gap-2"><button type="button" class="btn soft" id="cancelStaffAdjustment">إلغاء</button><button class="btn primary" type="submit">حفظ العملية</button></div></form></div>';
 document.body.appendChild(modal);
 const close=()=>{modal.classList.add('hidden');modal.classList.remove('flex');};
 document.getElementById('closeStaffAdjustmentModal').addEventListener('click',close);
 document.getElementById('cancelStaffAdjustment').addEventListener('click',close);
 const form=document.getElementById('staffAdjustmentForm');
 form.elements.kind.addEventListener('change',toggleAdvanceFields);
 form.elements.deductionMonthMode.addEventListener('change',applyDeductionMonthMode);
 form.elements.advanceMonth.addEventListener('change',applyAdvanceMonthDefault);
 form.elements.startMonth.addEventListener('change',()=>{if(form.elements.deductionMonthMode.value!=='custom')form.elements.deductionMonthMode.value='custom';});
 form.elements.employeeId.addEventListener('change',refreshDeductionCalculation);
 form.elements.deductionType.addEventListener('change',refreshDeductionCalculation);
 form.elements.calculationType.addEventListener('change',refreshDeductionCalculation);
 ['durationDays','lateHours','lateMinutes'].forEach(name=>form.elements[name].addEventListener('input',refreshDeductionCalculation));
 form.elements.amount.addEventListener('input',()=>{if(form.elements.kind.value==='advance')recalcInstallment();});
 form.elements.installments.addEventListener('input',recalcInstallment);
 form.addEventListener('submit',saveAdjustment);
}
function applyAdvanceMonthDefault(){
 const form=document.getElementById('staffAdjustmentForm');if(!form)return;
 const advanceMonth=String(form.elements.advanceMonth.value||'');if(!advanceMonth)return;
 if(advanceMonth<monthNow()){form.elements.deductionMonthMode.value='custom';form.elements.startMonth.value=advanceMonth;}
 else if(advanceMonth===monthNow()){form.elements.deductionMonthMode.value='current';form.elements.startMonth.value=monthNow();}
 else{form.elements.deductionMonthMode.value='custom';form.elements.startMonth.value=advanceMonth;}
}
function applyDeductionMonthMode(){
 const form=document.getElementById('staffAdjustmentForm');if(!form)return;
 const offsets={current:0,previous:-1,next:1},mode=form.elements.deductionMonthMode.value;
 if(Object.prototype.hasOwnProperty.call(offsets,mode))form.elements.startMonth.value=shiftMonth(monthNow(),offsets[mode]);
}
function toggleAdvanceFields(){
 const form=document.getElementById('staffAdjustmentForm'),advance=form.elements.kind.value==='advance';
 document.getElementById('advanceFields').classList.toggle('hidden',!advance);
 form.elements.fundingSource.required=advance;form.elements.installments.required=advance;form.elements.installmentAmount.required=advance;form.elements.startMonth.required=advance;form.elements.advanceMonth.required=advance;form.elements.deductionMonthMode.required=advance;form.elements.deductionType.required=!advance;document.getElementById('deductionTypeField').classList.toggle('hidden',advance);
 document.getElementById('deductionCalculationFields').classList.toggle('hidden',advance||!['غياب','تأخير'].includes(form.elements.deductionType.value));
 if(advance&&!form.elements.installmentAmount.value)recalcInstallment();
 refreshDeductionCalculation();
}
function getDeductionCalculation(form){
 const employee=data.staff.find(x=>String(x.id)===String(form.elements.employeeId.value));
 if(!employee)return{amount:0,daily:0,hourly:0,minute:0,minutes:0,details:'اختر الموظف'};
 const gross=typeof employeeGross==='function'?Number(employeeGross(employee)||0):Number(employee.basicSalary??employee.salary??0)+Number(employee.housingAllowance||0)+Number(employee.transportAllowance||0)+Number(employee.otherAllowance||0);
 const daily=round2(gross/BELLA_MONTH_DAYS),hourly=round2(daily/BELLA_STANDARD_HOURS),minute=hourly/60;
 const type=String(form.elements.deductionType.value),mode=String(form.elements.calculationType.value||'actual');
 const days=Math.max(0,Number(form.elements.durationDays.value)||0),hours=Math.max(0,Number(form.elements.lateHours.value)||0),mins=Math.max(0,Number(form.elements.lateMinutes.value)||0);
 const lateMinutes=hours*60+mins;
 let dayFraction=0,latePart=0,fixedPart=0,amount=0,details='';
 if(mode==='actual'){
  if(type==='غياب'){dayFraction=days;latePart=daily*days;amount=latePart;details=days+' يوم غياب × '+moneyText(daily)+' = '+moneyText(latePart);}
  else{latePart=lateMinutes*minute;amount=latePart;details=lateMinutes+' دقيقة تأخير × '+moneyText(minute)+' = '+moneyText(latePart);}
 }else{
  const fractions={quarter_day:.25,half_day:.5,full_day:1,quarter_plus_late:.25,half_plus_late:.5};
  dayFraction=fractions[mode]||0;fixedPart=daily*dayFraction;amount=fixedPart;
  const plus=mode==='quarter_plus_late'||mode==='half_plus_late';
  if(plus){latePart=lateMinutes*minute;amount+=latePart;}
  details=(dayFraction*100)+'% من أجر اليوم ('+moneyText(fixedPart)+')'+(plus?' + '+lateMinutes+' دقيقة تأخير ('+moneyText(latePart)+')':'');
 }
 return{amount:round2(amount),daily,hourly,minute,minutes:mode==='actual'&&type==='تأخير'?lateMinutes:(mode==='quarter_plus_late'||mode==='half_plus_late'?lateMinutes:0),fixedPart:round2(fixedPart),durationPart:round2(latePart),details};
}
function refreshDeductionCalculation(){
 const form=document.getElementById('staffAdjustmentForm');if(!form||!form.elements.amount)return;
 const isCalc=form.elements.kind.value==='deduction'&&['غياب','تأخير'].includes(form.elements.deductionType.value);
 const box=document.getElementById('deductionCalculationFields'),amountInput=form.elements.amount;
 if(box)box.classList.toggle('hidden',!isCalc);
 const mode=form.elements.calculationType?.value||'actual',type=form.elements.deductionType?.value||'';
 document.getElementById('absenceDurationField')?.classList.toggle('hidden',!isCalc||type!=='غياب'||mode!=='actual');
 document.getElementById('lateDurationFields')?.classList.toggle('hidden',!isCalc||!(type==='تأخير'&&mode==='actual'||mode==='quarter_plus_late'||mode==='half_plus_late'));
 const calc=getDeductionCalculation(form);
 if(isCalc){amountInput.value=calc.amount.toFixed(2);amountInput.readOnly=true;amountInput.classList.add('bg-rose-50','font-black');}
 else{amountInput.readOnly=false;amountInput.classList.remove('bg-rose-50','font-black');}
 const daily=document.getElementById('deductionDailyRate'),hourly=document.getElementById('deductionHourlyRate'),minute=document.getElementById('deductionMinuteRate'),breakdown=document.getElementById('deductionCalculationBreakdown'),total=document.getElementById('deductionCalculatedTotal');
 if(daily)daily.textContent=moneyText(calc.daily);if(hourly)hourly.textContent=moneyText(calc.hourly);if(minute)minute.textContent=moneyText(calc.minute);if(breakdown)breakdown.textContent=calc.details;if(total)total.textContent=moneyText(calc.amount);
}

function recalcInstallment(){
 const form=document.getElementById('staffAdjustmentForm'),amount=Number(form.elements.amount.value)||0,count=Math.max(1,Number(form.elements.installments.value)||1);
 if(form.elements.kind.value==='advance'&&amount>0)form.elements.installmentAmount.value=(amount/count).toFixed(2);
}
function openAdjustmentForm(id){
 ensureStore();ensureModal();const form=document.getElementById('staffAdjustmentForm');form.reset();form.elements.id.value='';
 form.elements.employeeId.innerHTML='<option value="">اختر الموظف</option>'+data.staff.map(x=>'<option value="'+safe(x.id)+'">'+safe(x.name)+'</option>').join('');
 form.elements.date.value=new Date().toISOString().slice(0,10);form.elements.advanceMonth.value=monthNow();form.elements.startMonth.value=monthNow();form.elements.deductionMonthMode.value='current';form.elements.installments.value='1';
 document.getElementById('staffAdjustmentModalTitle').textContent=id?'تعديل عملية مالية':'تسجيل سلفة أو خصم';
 const old=data.staffAdjustments.find(x=>String(x.id)===String(id));
 if(old){Object.entries(old).forEach(([k,v])=>{if(form.elements[k]&&['id','employeeId','kind','amount','date','fundingSource','installments','installmentAmount','advanceMonth','deductionMonthMode','startMonth','deductionType','calculationType','durationDays','lateHours','lateMinutes','reason','notes'].includes(k))form.elements[k].value=v??'';});}
 if(old&&old.kind==='advance'&&!old.deductionMonthMode)form.elements.deductionMonthMode.value='custom';toggleAdvanceFields();refreshDeductionCalculation();document.getElementById('staffAdjustmentModal').classList.remove('hidden');document.getElementById('staffAdjustmentModal').classList.add('flex');
}
function saveAdjustment(event){
 event.preventDefault();const form=event.currentTarget,fd=new FormData(form),id=String(fd.get('id')||''),kind=String(fd.get('kind')),amount=round2(fd.get('amount')),employeeId=String(fd.get('employeeId')||''),date=String(fd.get('date')||'');
 if(!data.staff.some(x=>String(x.id)===employeeId)){toast('اختر موظفًا صحيحًا');return;}
 if(!(amount>0)||!Number.isFinite(amount)){toast('أدخل مبلغًا صحيحًا');return;}
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){toast('أدخل تاريخًا صحيحًا');return;}
 const old=id?data.staffAdjustments.find(x=>String(x.id)===id):null;
 if(id&&!old){toast('تعذر العثور على العملية المراد تعديلها');return;}
 const deductionType=kind==='deduction'?String(fd.get('deductionType')||'خصم آخر'):'';
 const calculationType=kind==='deduction'&&['غياب','تأخير'].includes(deductionType)?String(fd.get('calculationType')||'actual'):'';
 const calculation=calculationType?getDeductionCalculation(form):null;
 if(calculationType&&(!(calculation.amount>0)||!Number.isFinite(calculation.amount))){toast('أدخل مدة صحيحة ليتم حساب الخصم');return;}
 if(calculationType&&calculationType==='actual'&&deductionType==='غياب'&&!(Number(fd.get('durationDays'))>0)){toast('أدخل عدد أيام الغياب');return;}
 if(calculationType&&calculationType==='actual'&&deductionType==='تأخير'&&!(calculation.minutes>0)){toast('أدخل ساعات أو دقائق التأخير');return;}
 if(calculationType&&['quarter_plus_late','half_plus_late'].includes(calculationType)&&!(calculation.minutes>0)){toast('أدخل مدة التأخير الإضافية');return;}
 const installments=kind==='advance'?Math.max(1,Math.min(120,Number(fd.get('installments'))||1)):1;
  const advanceMonth=kind==='advance'?String(fd.get('advanceMonth')||date.slice(0,7)):'';
  const deductionMonthMode=kind==='advance'?String(fd.get('deductionMonthMode')||'current'):'';
  const startMonth=kind==='advance'?String(fd.get('startMonth')||date.slice(0,7)):'';
  if(kind==='advance'&&(!/^[0-9]{4}-[0-9]{2}$/.test(advanceMonth)||!/^[0-9]{4}-[0-9]{2}$/.test(startMonth)||!['current','previous','next','custom'].includes(deductionMonthMode))){toast('اختر شهر السلفة وشهر الخصم بصورة صحيحة');return;}
 const finalAmount=calculation?calculation.amount:amount;
 const fundingSource=kind==='advance'?String(fd.get('fundingSource')||''):'';if(kind==='advance'&&!['إيراد المبيعات','صاحب رأس المال'].includes(fundingSource)){toast('اختر مصدر تمويل السلفة');return;}const installmentAmount=kind==='advance'?round2(fd.get('installmentAmount')||amount/installments):0;
 if(kind==='advance'&&(!(installmentAmount>0)||installmentAmount>amount||installmentAmount*(installments-1)>=amount||installmentAmount*installments+0.01<amount)){toast('قيمة القسط لا تغطي مبلغ السلفة أو تتجاوز المبلغ بصورة غير منطقية');return;}
 const snapshot=old?{...old}:null,record={...(old||{}),id:id||crypto.randomUUID(),employeeId,kind,amount:finalAmount,date,fundingSource,installments,installmentAmount,advanceMonth,deductionMonthMode,startMonth,deductionType,calculationType,durationDays:calculationType?Math.max(0,Number(fd.get('durationDays'))||0):0,lateHours:calculationType?Math.max(0,Number(fd.get('lateHours'))||0):0,lateMinutes:calculationType?Math.max(0,Number(fd.get('lateMinutes'))||0):0,workHoursPerDay:calculationType?BELLA_STANDARD_HOURS:null,dailyRateAtEntry:calculation?.daily||null,hourlyRateAtEntry:calculation?.hourly||null,fixedDayPartAtEntry:calculation?.fixedPart||0,actualDurationPartAtEntry:calculation?.durationPart||0,deductionBasis:calculationType==='actual'?'حسم مدة فعلية':calculationType?'مبلغ يوم/جزء يوم وفق الاختيار':'خصم يدوي',calculationDetails:calculation?.details||'',reason:String(fd.get('reason')||'').trim(),notes:String(fd.get('notes')||'').trim(),status:old?.status||'active',createdAt:old?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};
 record.audit=Array.isArray(old?.audit)?old.audit.slice():[];
 record.audit.push({action:old?'تعديل':'إنشاء',at:new Date().toISOString(),before:snapshot,after:{employeeId,kind,amount:finalAmount,date,fundingSource,installments,installmentAmount,advanceMonth:record.advanceMonth,deductionMonthMode:record.deductionMonthMode,startMonth:record.startMonth,deductionType:record.deductionType,calculationType,durationDays:record.durationDays,lateHours:record.lateHours,lateMinutes:record.lateMinutes,workHoursPerDay:record.workHoursPerDay,dailyRateAtEntry:record.dailyRateAtEntry,hourlyRateAtEntry:record.hourlyRateAtEntry,fixedDayPartAtEntry:record.fixedDayPartAtEntry,actualDurationPartAtEntry:record.actualDurationPartAtEntry,deductionBasis:record.deductionBasis,calculationDetails:record.calculationDetails,reason:record.reason,notes:record.notes}});
 if(old)Object.assign(old,record);else data.staffAdjustments.push(record);
 save();render();renderAdjustmentPanel();document.getElementById('staffAdjustmentModal').classList.add('hidden');document.getElementById('staffAdjustmentModal').classList.remove('flex');toast(old?'تم تحديث العملية وحفظ سجل التعديل':'تم تسجيل العملية وربطها بمسير الرواتب');
}
function approveEmployeeAdvance(id){
 const record=data.staffAdjustments.find(x=>String(x.id)===String(id));if(!record||record.status!=='pending')return;
 const source=prompt('اختر مصدر تمويل السلفة المعتمدة:\\n1 = إيراد المبيعات\\n2 = صاحب رأس المال','1');if(source===null)return;
 const fundingSource=source.trim()==='1'?'إيراد المبيعات':source.trim()==='2'?'صاحب رأس المال':'';
 if(!fundingSource){toast('اختيار مصدر التمويل غير صحيح');return;}
 if(!confirm('تأكيد اعتماد السلفة بمبلغ '+moneyText(record.amount)+' من '+fundingSource+'؟'))return;
 const before=JSON.parse(JSON.stringify(record));record.status='active';record.fundingSource=fundingSource;record.advanceMonth=record.advanceMonth||String(record.date||'').slice(0,7)||monthNow();record.startMonth=record.startMonth||monthNow();record.deductionMonthMode=record.deductionMonthMode||'custom';record.approvedAt=new Date().toISOString();record.updatedAt=record.approvedAt;record.audit=Array.isArray(record.audit)?record.audit:[];record.audit.push({action:'اعتماد طلب سلفة',at:record.approvedAt,before,after:{status:record.status,fundingSource,advanceMonth:record.advanceMonth,deductionMonthMode:record.deductionMonthMode,startMonth:record.startMonth}});
 save();render();renderAdjustmentPanel();toast('تم اعتماد طلب السلفة وإضافته للسجل المالي');
}
function rejectEmployeeAdvance(id){
 const record=data.staffAdjustments.find(x=>String(x.id)===String(id));if(!record||record.status!=='pending')return;
 if(!confirm('تأكيد رفض طلب السلفة؟'))return;
 const before=JSON.parse(JSON.stringify(record));record.status='rejected';record.rejectedAt=new Date().toISOString();record.updatedAt=record.rejectedAt;record.audit=Array.isArray(record.audit)?record.audit:[];record.audit.push({action:'رفض طلب سلفة',at:record.rejectedAt,before,after:{status:record.status}});
 save();render();renderAdjustmentPanel();toast('تم رفض طلب السلفة');
}
function deleteRejectedEmployeeAdvance(id){
 const index=data.staffAdjustments.findIndex(x=>String(x.id)===String(id));
 if(index<0||data.staffAdjustments[index].kind!=='advance'||data.staffAdjustments[index].status!=='rejected')return;
 const record=data.staffAdjustments[index],name=employeeName(record.employeeId);
 if(!confirm('حذف طلب السلفة المرفوض للموظف '+name+' بمبلغ '+moneyText(record.amount)+' نهائيًا؟ لا يمكن التراجع عن الحذف.'))return;
 data.staffAdjustments.splice(index,1);save();render();renderAdjustmentPanel();toast('تم حذف طلب السلفة المرفوض');
}
window.approveEmployeeAdvance=approveEmployeeAdvance;window.rejectEmployeeAdvance=rejectEmployeeAdvance;window.deleteRejectedEmployeeAdvance=deleteRejectedEmployeeAdvance;
function cancelAdjustment(id){
 const record=data.staffAdjustments.find(x=>String(x.id)===String(id));if(!record||record.status!=='active')return;
 if(!confirm('سيتم إيقاف احتساب هذه العملية في مسيرات الرواتب القادمة. سيظل سجلها محفوظًا. هل تريد المتابعة؟'))return;
 const before=JSON.parse(JSON.stringify(record));record.status='cancelled';record.cancelledAt=new Date().toISOString();record.stopAfterMonth=monthNow();record.updatedAt=record.cancelledAt;
 record.audit=Array.isArray(record.audit)?record.audit:[];record.audit.push({action:'إلغاء',at:record.cancelledAt,before,after:{status:record.status,stopAfterMonth:record.stopAfterMonth}});
 save();render();renderAdjustmentPanel();toast('تم إيقاف العملية مع الاحتفاظ بسجلها');
}
function renderAdjustmentPanel(){
 ensureStore();const panel=ensurePanel();if(!panel)return;
 const period=document.getElementById('payrollMonth')?.value||monthNow(),active=data.staffAdjustments.filter(x=>x.status==='active'),advances=data.staffAdjustments.filter(x=>x.kind==='advance').sort((a,b)=>String(b.createdAt||b.date||'').localeCompare(String(a.createdAt||a.date||''))),deductions=data.staffAdjustments.filter(x=>x.kind==='deduction').sort((a,b)=>String(b.createdAt||b.date||'').localeCompare(String(a.createdAt||a.date||'')));
 const activeAdvances=active.filter(x=>x.kind==='advance'),activeDeductions=active.filter(x=>x.kind==='deduction'),remaining=activeAdvances.reduce((sum,x)=>sum+loanProgress(x).remaining,0),dueRows=data.staff.flatMap(e=>adjustmentForEmployee(e.id,period).items),dueDeductions=dueRows.filter(x=>x.kind==='deduction').reduce((sum,x)=>sum+x.amount,0);
 document.getElementById('staffAdjustmentSummary').innerHTML=[['سلف نشطة',activeAdvances.length],['المتبقي من السلف',moneyText(remaining)],['خصومات نشطة',activeDeductions.length],['خصومات الشهر',moneyText(dueDeductions)]].map(x=>'<div class="panel p-3"><div class="muted text-xs">'+x[0]+'</div><div class="text-lg font-black mt-2">'+x[1]+'</div></div>').join('');
 const status=x=>x.status==='active'?'نشطة':x.status==='pending'?'بانتظار الاعتماد':x.status==='rejected'?'مرفوضة':'ملغاة';
 const advanceRows=advances.map(x=>{const progress=loanProgress(x),due=adjustmentForEmployee(x.employeeId,period).items.filter(y=>y.id===x.id).reduce((a,y)=>a+y.amount,0);return '<tr><td>'+safe(employeeName(x.employeeId))+'</td><td>'+safe(x.date||'—')+'</td><td>'+safe(x.advanceMonth||String(x.date||'').slice(0,7)||'—')+'</td><td>'+safe(x.startMonth||'—')+'</td><td>'+moneyText(x.amount)+'</td><td>'+safe(x.fundingSource||'غير محدد')+'</td><td>'+moneyText(x.installmentAmount)+' × '+safe(x.installments||1)+'</td><td>'+moneyText(due)+'</td><td>'+moneyText(progress.remaining)+'</td><td>'+status(x)+'</td><td><div class="flex flex-wrap gap-1">'+(x.status==='pending'?'<button type="button" class="btn greenbtn !px-2 !py-1 text-xs" onclick="approveEmployeeAdvance(\''+safe(x.id)+'\')">اعتماد</button><button type="button" class="btn soft !px-2 !py-1 text-xs" onclick="rejectEmployeeAdvance(\''+safe(x.id)+'\')">رفض</button>':'')+'<button type="button" class="btn soft !px-2 !py-1 text-xs" onclick="openStaffAdjustmentForm(\''+safe(x.id)+'\')">تعديل</button><button type="button" class="btn soft !px-2 !py-1 text-xs" onclick="viewStaffAdjustmentHistory(\''+safe(x.id)+'\')">السجل</button>'+(x.status==='active'?'<button type="button" class="btn soft !px-2 !py-1 text-xs text-red-700" onclick="cancelStaffAdjustment(\''+safe(x.id)+'\')">إيقاف</button>':'')+(x.status==='rejected'?'<button type="button" class="btn soft !px-2 !py-1 text-xs text-red-700" onclick="deleteRejectedEmployeeAdvance(\''+safe(x.id)+'\')">حذف</button>':'')+'</div></td></tr>';});
 document.getElementById('staffAdvanceTable').innerHTML=table(['الموظف','تاريخ الصرف','شهر السلفة','شهر بداية الخصم','قيمة السلفة','مصدر التمويل','خطة الأقساط','قسط الشهر','المتبقي','الحالة','إجراء'],advanceRows);
 const deductionRows=deductions.map(x=>{const due=adjustmentForEmployee(x.employeeId,period).items.filter(y=>y.id===x.id).reduce((a,y)=>a+y.amount,0);return '<tr><td>'+safe(employeeName(x.employeeId))+'</td><td>'+safe(x.deductionType||'خصم مباشر')+'</td><td>'+safe(x.calculationDetails||x.deductionBasis||'—')+'</td><td>'+safe(x.date||'—')+'</td><td>'+moneyText(x.amount)+'</td><td>'+moneyText(due)+'</td><td>'+safe(x.reason||'—')+'</td><td>'+status(x)+'</td><td><div class="flex flex-wrap gap-1"><button type="button" class="btn soft !px-2 !py-1 text-xs" onclick="openStaffAdjustmentForm(\''+safe(x.id)+'\')">تعديل الخصم</button><button type="button" class="btn soft !px-2 !py-1 text-xs" onclick="viewStaffAdjustmentHistory(\''+safe(x.id)+'\')">السجل</button>'+(x.status==='active'?'<button type="button" class="btn soft !px-2 !py-1 text-xs text-red-700" onclick="cancelStaffAdjustment(\''+safe(x.id)+'\')">إيقاف</button>':'')+'</div></td></tr>';});
 document.getElementById('staffDeductionTable').innerHTML=table(['الموظف','نوع الخصم','تفاصيل الاحتساب','التاريخ','قيمة الخصم','المخصوم في '+period,'السبب','الحالة','إجراء'],deductionRows);
 const advanceSummaryRows=data.staff.map(employee=>{const records=advances.filter(x=>String(x.employeeId)===String(employee.id)&&['active','cancelled'].includes(x.status)),principal=records.reduce((a,x)=>a+Number(x.amount||0),0),paid=records.reduce((a,x)=>a+loanProgress(x).paid,0),left=records.reduce((a,x)=>a+loanProgress(x).remaining,0),monthAdvance=adjustmentForEmployee(employee.id,period).items.filter(x=>x.kind==='advance').reduce((a,x)=>a+x.amount,0);return '<tr><td>'+safe(employee.name)+'</td><td>'+moneyText(principal)+'</td><td>'+moneyText(paid)+'</td><td>'+moneyText(left)+'</td><td>'+moneyText(monthAdvance)+'</td></tr>';});
  const deductionSummaryRows=data.staff.map(employee=>{const records=deductions.filter(x=>String(x.employeeId)===String(employee.id)&&['active','cancelled'].includes(x.status)),allDiscounts=records.reduce((a,x)=>a+Number(x.amount||0),0),monthDeduction=adjustmentForEmployee(employee.id,period).items.filter(x=>x.kind==='deduction').reduce((a,x)=>a+x.amount,0);return '<tr><td>'+safe(employee.name)+'</td><td>'+moneyText(allDiscounts)+'</td><td>'+moneyText(monthDeduction)+'</td></tr>';});
  document.getElementById('staffAdvanceEmployeeSummary').innerHTML=table(['الموظف','إجمالي السلف','الأقساط المحتسبة','المتبقي من السلف','قسط السلف في '+period],advanceSummaryRows);
  document.getElementById('staffDeductionEmployeeSummary').innerHTML=table(['الموظف','إجمالي الخصومات المسجلة','خصومات '+period],deductionSummaryRows);
}
window.getStaffAdjustmentReportData=function(employeeId,period){
 ensureStore();const records=data.staffAdjustments.filter(x=>String(x.employeeId)===String(employeeId)),calculated=adjustmentForEmployee(employeeId,period),progress={};
 records.forEach(x=>{if(x.kind==='advance')progress[String(x.id)]=loanProgress(x);});
 return{records,items:calculated.items,total:calculated.total,progress};
};
window.printStaffAdjustmentReport=function(employeeId){
 const employee=data.staff.find(x=>String(x.id)===String(employeeId));if(!employee){toast('تعذر العثور على الموظف');return;}
 const records=data.staffAdjustments.filter(x=>String(x.employeeId)===String(employeeId)).slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))),period=document.getElementById('payrollMonth')?.value||monthNow(),items=adjustmentForEmployee(employeeId,period);
 const advanceRows=records.filter(x=>x.kind==='advance').map(x=>{const progress=loanProgress(x),due=items.items.filter(v=>String(v.id)===String(x.id)).reduce((a,v)=>a+v.amount,0);return '<tr><td>'+safe(x.date||'—')+'</td><td>'+safe(x.advanceMonth||String(x.date||'').slice(0,7)||'—')+'</td><td>'+safe(x.startMonth||'—')+'</td><td>'+moneyText(x.amount)+'</td><td>'+safe(x.installments+' قسط × '+moneyText(x.installmentAmount))+'</td><td>'+moneyText(due)+'</td><td>'+moneyText(progress.remaining)+'</td><td>'+safe(x.status==='active'?'نشطة':x.status==='pending'?'بانتظار الاعتماد':'موقوفة')+'</td><td>'+safe(x.reason||'—')+'</td><td>'+safe(x.notes||'—')+'</td></tr>';}).join('');
 const deductionRows=records.filter(x=>x.kind==='deduction').map(x=>{const due=items.items.filter(v=>String(v.id)===String(x.id)).reduce((a,v)=>a+v.amount,0);return '<tr><td>'+safe(x.deductionType||'خصم مباشر')+'</td><td>'+safe(x.calculationDetails||x.deductionBasis||'—')+'</td><td>'+safe(x.date||'—')+'</td><td>'+moneyText(x.amount)+'</td><td>'+moneyText(due)+'</td><td>'+safe(x.status==='active'?'نشط':'موقوف')+'</td><td>'+safe(x.reason||'—')+'</td><td>'+safe(x.notes||'—')+'</td></tr>';}).join('');
 const totalAdvance=records.filter(x=>x.kind==='advance').reduce((a,x)=>a+Number(x.amount||0),0),totalDeduction=records.filter(x=>x.kind==='deduction').reduce((a,x)=>a+Number(x.amount||0),0),dueAdvance=items.items.filter(x=>x.kind==='advance').reduce((a,x)=>a+x.amount,0),dueDeduction=items.items.filter(x=>x.kind==='deduction').reduce((a,x)=>a+x.amount,0);
 const w=window.open('','_blank');if(!w){toast('اسمح بالنوافذ المنبثقة لطباعة البيان');return;}
 w.document.write('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>بيان السلف والخصومات — '+safe(employee.name)+'</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Tahoma,Arial;color:#30212a;font-size:11px;line-height:1.7}.head{border-bottom:4px solid #d7b64c;padding-bottom:12px;margin-bottom:15px}.head h1{color:#641d36;margin:5px 0}.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin:14px 0}.card{border:1px solid #eadde2;border-radius:8px;padding:10px}.card b{display:block;color:#81243e;font-size:16px}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{border:1px solid #ddd;padding:7px;text-align:right;vertical-align:top}th{background:#f6e9ed;color:#69263c}.foot{margin-top:22px;border-top:1px solid #ddd;padding-top:10px;color:#75666c;font-size:9px}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style><body><header class="head"><b>BELLA ROSE | BELLA ERP</b><h1>بيان تفصيلي بالسلف والخصومات</h1><div>الموظف: '+safe(employee.name)+' | المسمى: '+safe(employee.job||'—')+' | فترة المسير: '+safe(period)+' | تاريخ الإصدار: '+new Date().toLocaleDateString('ar-SA-u-nu-latn')+'</div></header><div class="cards"><div class="card">إجمالي السلف المسجلة<b>'+moneyText(totalAdvance)+'</b></div><div class="card">إجمالي الجزاءات والخصومات<b>'+moneyText(totalDeduction)+'</b></div><div class="card">أقساط السلف هذا الشهر<b>'+moneyText(dueAdvance)+'</b></div><div class="card">الخصومات هذا الشهر<b>'+moneyText(dueDeduction)+'</b></div><div class="card">عدد العمليات<b>'+records.length+'</b></div></div><h2>سجل السلف</h2><table><thead><tr><th>تاريخ الصرف</th><th>شهر السلفة</th><th>بداية الخصم</th><th>قيمة السلفة</th><th>خطة الأقساط</th><th>القسط هذا الشهر</th><th>المتبقي</th><th>الحالة</th><th>السبب</th><th>ملاحظات</th></tr></thead><tbody>'+ (advanceRows||'<tr><td colspan="10">لا توجد سلف مسجلة.</td></tr>') +'</tbody></table><h2>سجل الخصومات</h2><table><thead><tr><th>نوع الخصم</th><th>تفاصيل الاحتساب</th><th>التاريخ</th><th>قيمة الخصم</th><th>المخصوم هذا الشهر</th><th>الحالة</th><th>السبب</th><th>ملاحظات</th></tr></thead><tbody>'+ (deductionRows||'<tr><td colspan="8">لا توجد خصومات مسجلة.</td></tr>') +'</tbody></table><div class="foot">هذا البيان مبني على عمليات السلف والجزاءات المسجلة في سجل الموارد البشرية. لا تُعتبر العملية المسجلة ملغاة مستحقة للخصم إلا وفق حالة احتسابها في المسير.</div><script>window.onload=()=>setTimeout(()=>window.print(),250)<\\/script></body></html>');
 w.document.close();if(typeof fixRiyalSymbolsInWindow==='function')fixRiyalSymbolsInWindow(w);w.focus();
};
window.openStaffAdjustmentForm=openAdjustmentForm;
 window.openStaffAdvanceForm=function(){openAdjustmentForm();const f=document.getElementById('staffAdjustmentForm');f.elements.kind.value='advance';toggleAdvanceFields();};
 window.openStaffDeductionForm=function(){openAdjustmentForm();const f=document.getElementById('staffAdjustmentForm');f.elements.kind.value='deduction';toggleAdvanceFields();};
window.cancelStaffAdjustment=cancelAdjustment;
window.viewStaffAdjustmentHistory=function(id){const record=data.staffAdjustments.find(x=>String(x.id)===String(id));if(!record)return;const history=(record.audit||[]).map((x,i)=>{const at=x.at?new Date(x.at).toLocaleString('ar-SA-u-nu-latn'):'—';return (i+1)+'. '+x.action+' — '+at+'\nقبل: '+JSON.stringify(x.before||{})+'\nبعد: '+JSON.stringify(x.after||{});}).join('\n\n');alert(history||'لا يوجد سجل تعديلات لهذه العملية.');};
const originalRender=window.render;
if(typeof originalRender==='function'&&!window.__bellaHrRenderWrapped){
 window.__bellaHrRenderWrapped=true;
 window.render=function(){const result=originalRender.apply(this,arguments);renderAdjustmentPanel();return result;};
}
const monthInput=document.getElementById('payrollMonth');
if(monthInput)monthInput.addEventListener('change',renderAdjustmentPanel);
document.querySelectorAll('.navbtn[data-page="staff"],.navbtn[data-page="payroll"]').forEach(button=>button.addEventListener('click',()=>setTimeout(renderAdjustmentPanel,0)));
ensureStore();ensureModal();renderAdjustmentPanel();
})();