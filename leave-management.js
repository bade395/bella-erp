(()=>{'use strict';
if(window.__bellaLeaveModule)return;window.__bellaLeaveModule=true;
const $=id=>document.getElementById(id);
const escv=v=>typeof esc==='function'?esc(String(v??'')):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const localToday=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const round=n=>Math.round((Number(n)||0)*100)/100;
const dateObj=s=>{const [y,m,d]=String(s||'').split('-').map(Number);return y&&m&&d?new Date(Date.UTC(y,m-1,d)):null;};
const iso=d=>d.toISOString().slice(0,10);
const dayDiff=(a,b)=>{const x=dateObj(a),y=dateObj(b);return x&&y?Math.round((y-x)/86400000):0;};
const daysInclusive=(a,b)=>Math.max(0,dayDiff(a,b)+1);
function addYears(date,years){const d=dateObj(date);if(!d)return '';const y=d.getUTCFullYear()+years,m=d.getUTCMonth(),day=d.getUTCDate();const last=new Date(Date.UTC(y,m+1,0)).getUTCDate();return iso(new Date(Date.UTC(y,m,Math.min(day,last))));}
function store(){if(typeof data==='undefined')throw new Error('بيانات النظام غير جاهزة');data.staff=Array.isArray(data.staff)?data.staff:[];data.staffLeaves=Array.isArray(data.staffLeaves)?data.staffLeaves:[];data.staffLeaveBalances=Array.isArray(data.staffLeaveBalances)?data.staffLeaveBalances:[];}
function employee(id){return(data.staff||[]).find(x=>String(x.id)===String(id));}
function hireDate(e){return e?.startDate||e?.hireDate||e?.joiningDate||e?.employmentDate||'';}
function annualRateAt(e,date){return date>=addYears(hireDate(e),5)?30:21;}
function accrual(e,asOf=localToday()){
 const h=hireDate(e);if(!h||h>asOf)return 0;
 let cursor=h,total=0,serviceYear=0;
 while(cursor<asOf&&serviceYear<80){
  const anniversary=addYears(h,serviceYear+1),end=anniversary<asOf?anniversary:asOf;
  const span=dayDiff(cursor,anniversary),elapsed=dayDiff(cursor,end);
  if(span<=0||elapsed<=0)break;
  total+=(elapsed/span)*annualRateAt(e,cursor);cursor=end;serviceYear++;
 }
 return round(total);
}
function approvedAnnual(id,excludeId){return data.staffLeaves.filter(x=>String(x.employeeId)===String(id)&&x.status==='approved'&&x.type==='annual'&&String(x.id)!==String(excludeId||'')).reduce((s,x)=>s+Number(x.days||daysInclusive(x.start,x.end)),0);}
function balance(e,excludeId){const manual=data.staffLeaveBalances.find(x=>String(x.employeeId)===String(e.id));const earned=accrual(e),opening=Number(manual?.opening||0),used=approvedAnnual(e.id,excludeId);return{earned,opening,used,remaining:round(opening+earned-used),entitlement:localToday()>=addYears(hireDate(e),5)?30:21};}
const TYPES={annual:'سنوية',sick:'مرضية',maternity:'ولادة',marriage:'زواج',bereavement:'وفاة',iddah:'عدة وفاة الزوج',newborn:'مولود جديد / أبوة',hajj:'حج',exam:'اختبارات',unpaid:'بدون راتب',extra:'إجازة إضافية — سياسة Bella Roses',chairman:'إجازة ممنوحة من رئيس مجلس الإدارة'};
const STATUSES={pending:'بانتظار الاعتماد',approved:'معتمدة',rejected:'مرفوضة',cancelled:'ملغاة'};
function ensurePage(){
 let p=$('leaves');
 if(!p){p=document.createElement('section');p.id='leaves';p.className='page hiddenpage';const staff=$('staff');if(staff?.parentElement)staff.insertAdjacentElement('afterend',p);else document.querySelector('main.main')?.appendChild(p);}
 p.innerHTML='<div class="panel p-5 mb-4"><div class="flex flex-wrap items-center justify-between gap-3"><div><div class="text-xs font-black tracking-widest text-amber-700">BELLA ROSES · HUMAN RESOURCES</div><h1 class="text-2xl font-black mt-1">إدارة الإجازات</h1><p class="muted text-sm mt-1">إدارة الطلبات والأرصدة والاعتمادات وفق نظام العمل السعودي</p></div><button class="btn primary" id="leaveAdd" type="button">＋ تسجيل طلب إجازة</button></div></div><div id="leaveSummary" class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4"></div><div class="panel p-4 mb-4"><div class="flex flex-wrap items-center justify-between gap-2 mb-3"><h2 class="font-black text-lg">أرصدة الإجازات السنوية</h2><span class="muted text-xs">الاستحقاق يتراكم من تاريخ التعيين</span></div><div class="tablewrap" id="leaveBalances"></div><p class="muted text-xs mt-3">21 يومًا عن كل سنة خدمة، وترتفع إلى 30 يومًا بعد إكمال خمس سنوات خدمة متصلة. يُحسب الاستحقاق تدريجيًا، ويُخصم المستخدم بعد اعتماد الإجازة السنوية فقط.</p></div><div class="panel p-4"><div class="flex flex-wrap justify-between gap-2 mb-3"><h2 class="font-black text-lg">طلبات الإجازات</h2><select id="leaveFilter" class="field" style="max-width:190px"><option value="all">كل الحالات</option><option value="pending">بانتظار الاعتماد</option><option value="approved">معتمدة</option><option value="rejected">مرفوضة</option><option value="cancelled">ملغاة</option></select></div><div class="tablewrap" id="leaveRequests"></div></div>';
}
function modal(){
 if($('leaveModal'))return;
 const m=document.createElement('div');m.id='leaveModal';m.className='fixed inset-0 bg-black/40 z-[75] hidden items-center justify-center p-3';
 m.innerHTML='<div class="panel p-5 w-full max-w-2xl max-h-[92vh] overflow-y-auto"><div class="flex justify-between mb-4"><h3 class="font-black text-xl" id="leaveModalTitle">تسجيل طلب إجازة</h3><button type="button" id="leaveClose">✕</button></div><form id="leaveForm" class="grid grid-cols-1 md:grid-cols-2 gap-3"><input type="hidden" name="id"><label class="text-sm font-bold">الموظف<select class="field mt-1" name="employeeId" required></select></label><label class="text-sm font-bold">نوع الإجازة<select class="field mt-1" name="type">__TYPE_OPTIONS__</select></label><label class="text-sm font-bold">أثر الإجازة على الراتب<select class="field mt-1" name="payType" required><option value="paid">إجازة مدفوعة — لا تخصم من الراتب</option><option value="unpaid">إجازة بدون راتب — تخصم أيامها</option><option value="review">يتطلب تحديد الأثر المالي</option></select></label><label class="text-sm font-bold">من تاريخ<input class="field mt-1" type="date" name="start" required></label><label class="text-sm font-bold">إلى تاريخ<input class="field mt-1" type="date" name="end" required></label><label class="text-sm font-bold md:col-span-2">ملاحظات / مرجع الموافقة<textarea class="field mt-1" name="notes" rows="2" maxlength="1000"></textarea></label><div class="md:col-span-2 text-xs muted" id="leaveTypeHint"></div><div class="md:col-span-2 flex justify-end gap-2"><button type="button" class="btn soft" id="leaveCancel">إلغاء</button><button class="btn primary" type="submit">حفظ الطلب</button></div></form></div>';
 m.innerHTML=m.innerHTML.replace('__TYPE_OPTIONS__',Object.entries(TYPES).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join(''));
 document.body.appendChild(m);const close=()=>{m.classList.add('hidden');m.classList.remove('flex');};
 $('leaveClose').onclick=$('leaveCancel').onclick=close;$('leaveForm').elements.type.onchange=()=>{const t=$('leaveForm').elements.type.value,p=$('leaveForm').elements.payType;p.value=t==='unpaid'?'unpaid':t==='extra'?'review':'paid';hint();};$('leaveForm').onsubmit=saveRequest;
}
function hint(){
 const t=$('leaveForm').elements.type.value,el=$('leaveTypeHint');
 const msg={annual:'تُحتسب المدة بالأيام التقويمية، ويُخصم الرصيد بعد الاعتماد فقط. اختر هل الإجازة مدفوعة أم بدون راتب.',chairman:'قرار رئيس مجلس الإدارة: لا تُخصم من رصيد الإجازة السنوية ولا من الراتب، وتُسجل مدفوعة دائمًا.',extra:'إجازة إضافية وفق سياسة Bella Roses: لا تُخصم من رصيد الإجازة السنوية. يجب تحديد هل هي مدفوعة أم بدون راتب قبل اعتماد الطلب.',sick:'إجازة مرضية: لا تُخصم من رصيد الإجازة السنوية. تُراجع المستندات والاستحقاق المالي النظامي قبل اعتماد أثرها على الراتب.',maternity:'إجازة ولادة: تُسجل مستقلة عن الرصيد السنوي، وتُراجع المستندات والمدة النظامية قبل الاعتماد.',unpaid:'إجازة بدون راتب: لا تُخصم من رصيد الإجازة السنوية، ويُسجل أثرها المالي وفق الاعتماد.',hajj:'إجازة حج: تُسجل مستقلة عن الرصيد السنوي، مع التحقق من شروط الاستحقاق النظامية.',exam:'إجازة اختبارات: تُسجل مستقلة عن الرصيد السنوي مع إرفاق ما يثبت مواعيد الاختبارات.'};
 el.textContent=(msg[t]||'تُسجل الإجازة بنوعها ومرجعها، ولا يُخصم رصيد الإجازة السنوية إلا في الإجازة السنوية المعتمدة.')+' الأثر المالي المحدد هنا هو الذي سيُطبق تلقائيًا في مسير الرواتب.';
}
function open(id){
 store();modal();const f=$('leaveForm');f.reset();f.elements.id.value='';
 f.elements.employeeId.innerHTML='<option value="">اختر الموظف</option>'+(data.staff||[]).map(e=>'<option value="'+escv(e.id)+'">'+escv(e.name||'موظف بدون اسم')+'</option>').join('');
 f.elements.start.value=localToday();f.elements.end.value=localToday();
 const old=data.staffLeaves.find(x=>String(x.id)===String(id));
 if(old){for(const k of ['id','employeeId','type','start','end','notes'])f.elements[k].value=old[k]??'';f.elements.payType.value=old.payType||(old.type==='unpaid'?'unpaid':old.type==='extra'?'review':'paid');}else{f.elements.payType.value=f.elements.type.value==='extra'?'review':'paid';}
 $('leaveModalTitle').textContent=old?'تعديل طلب إجازة':'تسجيل طلب إجازة';hint();$('leaveModal').classList.remove('hidden');$('leaveModal').classList.add('flex');
}
function saveRequest(ev){
 ev.preventDefault();try{
 const f=ev.currentTarget,fd=new FormData(f),id=String(fd.get('id')||''),e=employee(fd.get('employeeId')),start=String(fd.get('start')),end=String(fd.get('end')),type=String(fd.get('type'));
 if(!e){toast('اختر موظفًا صحيحًا');return;}if(!start||!end||end<start){toast('تحقق من تاريخ بداية ونهاية الإجازة');return;}
 if(type==='annual'&&!hireDate(e)){toast('سجل تاريخ تعيين الموظف في ملفه الوظيفي أولًا');return;}
 const days=daysInclusive(start,end),old=data.staffLeaves.find(x=>String(x.id)===id),payType=String(fd.get('payType')||'');
 if(!['paid','unpaid','review'].includes(payType)){toast('حدد الأثر المالي للإجازة');return;}if(type==='unpaid'&&payType!=='unpaid'){toast('نوع الإجازة بدون راتب يجب أن يسجل كإجازة بدون راتب');return;}if(type==='chairman'&&payType!=='paid'){toast('إجازة رئيس مجلس الإدارة لا تخصم من الراتب');return;}if(type==='extra'&&payType==='review'&&old?.status==='approved'){toast('حدد هل الإجازة الإضافية مدفوعة أم بدون راتب قبل اعتمادها');return;}
 if(old?.status==='approved'&&!confirm('هذا الطلب معتمد بالفعل. هل تريد تعديل المدة أو البيانات مع إعادة التحقق من الرصيد؟'))return;
 if(type==='annual'&&balance(e,id).remaining<days){toast('الرصيد السنوي المتاح غير كافٍ');return;}
 const rec={...(old||{}),id:id||(crypto.randomUUID?.()||String(Date.now())),employeeId:String(e.id),type,start,end,days,payType,notes:String(fd.get('notes')||'').trim(),status:old?.status||'pending',createdAt:old?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};
 if(old)Object.assign(old,rec);else data.staffLeaves.push(rec);
 save();render();$('leaveModal').classList.add('hidden');$('leaveModal').classList.remove('flex');toast('تم حفظ طلب الإجازة');
 }catch(err){console.error('Bella leave save error',err);toast('تعذر حفظ الطلب؛ راجع بيانات النظام وحاول مرة أخرى');}
}
function approve(id,status){
 const x=data.staffLeaves.find(v=>String(v.id)===String(id));if(!x)return;
 if(status==='approved'&&!['paid','unpaid'].includes(x.payType||(x.type==='unpaid'?'unpaid':x.type==='extra'?'review':'paid'))){toast('حدد الأثر المالي للإجازة من تعديل الطلب قبل الاعتماد');return;}if(status==='approved'&&x.type==='chairman'&&x.payType==='unpaid'){toast('إجازة رئيس مجلس الإدارة لا تخصم من الراتب');return;}if(status==='approved'&&x.type==='unpaid'&&x.payType!=='unpaid'){toast('الإجازة بدون راتب يجب أن تسجل بدون راتب');return;}
 if(status==='approved'&&x.type==='annual'){const e=employee(x.employeeId);if(!e||!hireDate(e)||balance(e,id).remaining<Number(x.days||daysInclusive(x.start,x.end))){toast('لا يمكن الاعتماد: الرصيد السنوي غير كافٍ أو تاريخ التعيين غير مسجل');return;}}
 const action=status==='approved'?'اعتماد':status==='rejected'?'رفض':'إلغاء الاعتماد';
 if(!confirm('تأكيد '+action+' طلب الإجازة؟'))return;
 x.payType=x.payType||(x.type==='unpaid'?'unpaid':x.type==='extra'?'review':'paid');x.status=status;x.reviewedAt=new Date().toISOString();x.reviewedBy='إدارة الموارد البشرية';x.updatedAt=x.reviewedAt;
 save();render();toast('تم '+action+' الطلب');
}
function deleteRejectedLeave(id){
 const index=data.staffLeaves.findIndex(v=>String(v.id)===String(id));
 if(index<0||data.staffLeaves[index].status!=='rejected')return;
 const x=data.staffLeaves[index],name=employee(x.employeeId)?.name||'الموظف';
 if(!confirm('حذف طلب الإجازة المرفوض للموظف '+name+' ('+(TYPES[x.type]||x.type)+') نهائيًا؟ لا يمكن التراجع عن الحذف.'))return;
 data.staffLeaves.splice(index,1);save();render();toast('تم حذف طلب الإجازة المرفوض');
}
window.bellaLeaveDecision=approve;window.bellaDeleteRejectedLeave=deleteRejectedLeave;
function setOpening(id){
 const e=employee(id);if(!e)return;const row=data.staffLeaveBalances.find(x=>String(x.employeeId)===String(id)),current=Number(row?.opening||0);
 const raw=prompt('أدخل الرصيد الافتتاحي للإجازة السنوية بالأيام:',String(current));if(raw===null)return;
 const n=Number(String(raw).replace(',','.'));if(!Number.isFinite(n)||n<0){toast('أدخل رقمًا صحيحًا غير سالب');return;}
 let target=row;if(!target){target={employeeId:String(id),opening:0};data.staffLeaveBalances.push(target);}target.opening=round(n);target.updatedAt=new Date().toISOString();save();render();toast('تم تحديث الرصيد الافتتاحي');
}
function render(){
 store();const es=data.staff||[],bs=es.map(balance),req=data.staffLeaves;
 const pending=req.filter(x=>x.status==='pending').length,active=req.filter(x=>x.status==='approved'&&x.start<=localToday()&&x.end>=localToday()).length,daysUsed=req.filter(x=>x.status==='approved'&&x.type==='annual').reduce((s,x)=>s+Number(x.days||daysInclusive(x.start,x.end)),0);
 $('leaveSummary').innerHTML=[['عدد الموظفين',es.length],['طلبات بانتظار الاعتماد',pending],['إجازات قائمة اليوم',active],['أيام سنوية مستخدمة',Number(daysUsed.toFixed(2)).toLocaleString('en-US')]].map(x=>'<div class="panel p-4"><div class="muted text-xs">'+x[0]+'</div><div class="font-black text-2xl mt-2">'+x[1]+'</div></div>').join('');
 $('leaveBalances').innerHTML='<table><thead><tr><th>الموظف</th><th>تاريخ التعيين</th><th>الاستحقاق السنوي الحالي</th><th>المكتسب حتى اليوم</th><th>رصيد افتتاحي</th><th>المستخدم</th><th>المتبقي</th><th>إجراء</th></tr></thead><tbody>'+bs.map((b,i)=>'<tr><td>'+escv(es[i].name||'—')+'</td><td>'+escv(hireDate(es[i])||'غير مسجل')+'</td><td>'+(hireDate(es[i])?(localToday()>=addYears(hireDate(es[i]),5)?30:21):'—')+' يوم</td><td>'+b.earned.toLocaleString('en-US',{maximumFractionDigits:2})+'</td><td>'+b.opening.toLocaleString('en-US',{maximumFractionDigits:2})+'</td><td>'+b.used.toLocaleString('en-US',{maximumFractionDigits:2})+'</td><td><b>'+b.remaining.toLocaleString('en-US',{maximumFractionDigits:2})+' يوم</b></td><td><button type="button" class="btn soft text-xs" data-leave-opening="'+escv(es[i].id)+'">تعديل الرصيد الافتتاحي</button></td></tr>').join('')+'</tbody></table>';
 const filter=$('leaveFilter')?.value||'all',list=req.filter(x=>filter==='all'||x.status===filter).slice().sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
 $('leaveRequests').innerHTML=list.length?'<table><thead><tr><th>الموظف</th><th>النوع</th><th>الفترة</th><th>المدة</th><th>الحالة</th><th>ملاحظات</th><th>الإجراءات</th></tr></thead><tbody>'+list.map(x=>'<tr><td>'+escv(employee(x.employeeId)?.name||'—')+'</td><td>'+escv(TYPES[x.type]||x.type)+'</td><td>'+escv(x.start)+' — '+escv(x.end)+'</td><td>'+Number(x.days||daysInclusive(x.start,x.end))+' يوم</td><td>'+escv(STATUSES[x.status]||x.status)+'</td><td>'+escv(x.notes||'—')+'</td><td class="space-x-1">'+(x.status==='pending'?'<button type="button" class="btn greenbtn text-xs" data-leave-action="approved" data-id="'+escv(x.id)+'" onclick="window.bellaLeaveDecision(\''+escv(x.id)+'\',\'approved\')">اعتماد</button><button type="button" class="btn soft text-xs" data-leave-action="rejected" data-id="'+escv(x.id)+'" onclick="window.bellaLeaveDecision(\''+escv(x.id)+'\',\'rejected\')">رفض</button>':'')+(x.status!=='approved'?'<button class="btn soft text-xs" data-leave-edit="'+escv(x.id)+'">تعديل</button>':'<button class="btn soft text-xs" data-leave-action="cancelled" data-id="'+escv(x.id)+'">إلغاء الاعتماد</button>')+(x.status==='rejected'?'<button type="button" class="btn soft text-xs text-red-700" onclick="window.bellaDeleteRejectedLeave(\''+escv(x.id)+'\')">حذف الطلب</button>':'')+'</td></tr>').join('')+'</tbody></table>':'<p class="muted text-sm p-4">لا توجد طلبات إجازات.</p>';
}
function bind(){
 const nav=document.querySelector('.navbtn[data-page="leaves"]');
 if(nav){nav.type='button';nav.onclick=()=>{if(typeof window.nav==='function')window.nav('leaves');};}
 $('leaveAdd').onclick=()=>open();$('leaveFilter').onchange=render;
 $('leaveBalances').addEventListener('click',e=>{const b=e.target.closest('[data-leave-opening]');if(b)setOpening(b.dataset.leaveOpening);});
 $('leaveRequests').addEventListener('click',e=>{const a=e.target.closest('[data-leave-action]'),edit=e.target.closest('[data-leave-edit]');if(a)approve(a.dataset.id,a.dataset.leaveAction);if(edit)open(edit.dataset.leaveEdit);});
}
try{store();ensurePage();modal();bind();render();
 const oldRender=window.render;
 if(typeof oldRender==='function'&&!window.__bellaLeaveRenderWrapped){window.__bellaLeaveRenderWrapped=true;window.render=function(){const out=oldRender.apply(this,arguments);try{render();}catch(e){console.error('Leave render failed',e);}return out;};}
}catch(err){console.error('Bella leave module initialization failed',err);const p=$('leaves');if(p){const box=document.createElement('p');box.className='panel p-4';box.textContent='تعذر تحميل بيانات إدارة الإجازات. أعد فتح القسم بعد اكتمال تحميل بيانات النظام.';p.appendChild(box);}}
})();

/* Bella ERP — shared shift-based business date */
(function(){
 'use strict';
 const timeZone='Asia/Riyadh';
 function partsAt(value){
  return new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(value||new Date()).reduce((out,part)=>{out[part.type]=part.value;return out;},{});
 }
 function businessDate(value){
  const parts=partsAt(value),today=parts.year+'-'+parts.month+'-'+parts.day;
  const [year,month,day]=today.split('-').map(Number),previous=new Date(Date.UTC(year,month-1,day-1));
  const closingHour=[4,5,6].includes(previous.getUTCDay())?4:2;
  if(Number(parts.hour)<closingHour)return previous.getUTCFullYear()+'-'+String(previous.getUTCMonth()+1).padStart(2,'0')+'-'+String(previous.getUTCDate()).padStart(2,'0');
  return today;
 }
 window.bellaBusinessDate=businessDate;
 if(typeof window.opsToday==='function')window.opsToday=()=>businessDate();
 if(typeof window.setOpsReportToday==='function'){
  window.setOpsReportToday=function(){
   const today=businessDate(),input=document.getElementById('opsReportDate');if(!input)return;
   input.value=today;
   const month=document.getElementById('opsReportMonth');if(month)month.value=today.slice(0,7);
   const range=document.getElementById('opsReportRange');if(range)range.textContent='تاريخ التشغيل المحدد: '+today;
   input.dispatchEvent(new Event('change',{bubbles:true}));
   if(typeof window.updateOpsWeeklyRangeLabel==='function')window.updateOpsWeeklyRangeLabel(true);
   if(typeof window.updateOpsMonthlyRangeLabel==='function')window.updateOpsMonthlyRangeLabel();
   if(typeof window.renderOpsDailyCalendar==='function')window.renderOpsDailyCalendar();
  };
 }
 if(typeof window.setFinanceToday==='function'){
  window.setFinanceToday=function(){
   const today=businessDate(),from=document.getElementById('financeFrom'),to=document.getElementById('financeTo');
   if(from)from.value=today;if(to)to.value=today;
   if(typeof window.renderFinance==='function')window.renderFinance();
  };
 }
 if(typeof window.renderFinance==='function'&&!window.__bellaBusinessDateFinanceWrapped){
  window.__bellaBusinessDateFinanceWrapped=true;
  const original=window.renderFinance;
  window.renderFinance=function(){
   const today=businessDate(),from=document.getElementById('financeFrom'),to=document.getElementById('financeTo');
   if(from&&!from.value)from.value=today.slice(0,7)+'-01';
   if(to&&!to.value)to.value=today;
   return original.apply(this,arguments);
  };
 }
 if(document.getElementById('opsReportDate'))window.setOpsReportToday();
})();
