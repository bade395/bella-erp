(function(){
'use strict';
if(window.__bellaIdentityEnhancements)return;
window.__bellaIdentityEnhancements=true;
function digits(v){return String(v||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d));}
function clean(v){return String(v||'').replace(/[|¦]/g,' ').replace(/^[\s:：؛,.\-]+|[\s:：؛,.\-]+$/g,'').replace(/\s+/g,' ').trim();}
const labelPatterns={
 name:/(?:الاسم\s*(?:بالكامل)?|اسم\s*(?:حامل|صاحب)\s*(?:الهوية|الإقامة)|full\s*name|name)\s*[:：\-]?/i,
 id:/(?:رقم\s*(?:الإقامة|الاقامة)(?:\s*(?:أو|و|\/)\s*الهوية)?|رقم\s*الهوية|identity\s*(?:card\s*)?(?:number|no\.?)|iqama\s*(?:number|no\.?)|id\s*(?:number|no\.?))\s*[:：\-]?/i,
 nationality:/(?:الجنسية|nationality)\s*[:：\-]?/i,
 issue:/(?:تاريخ\s*(?:الإصدار|الاصدار|إصدار|اصدار)|تاريخ\s*الصدور|issue\s*date|date\s*of\s*issue|issued\s*on)\s*[:：\-]?/i,
 expiry:/(?:تاريخ\s*(?:الانتهاء|انتهاء|الصلاحية)|انتهاء\s*(?:الإقامة|الاقامة|الصلاحية)|valid\s*until|expiry\s*date|expiration\s*date|date\s*of\s*expiry)\s*[:：\-]?/i
};
const anyLabel=new RegExp(Object.values(labelPatterns).map(x=>x.source).join('|'),'i');
function labeledValues(lines,pattern,maxNext=2){
 const out=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i],match=line.match(pattern);if(!match)continue;
  const tailRaw=line.slice((match.index||0)+match[0].length);
  const nextLabels=Object.values(labelPatterns).map(p=>{const m=tailRaw.match(p);return m?m.index:-1;}).filter(i=>i>=0);
  const tail=clean(tailRaw.slice(0,nextLabels.length?Math.min(...nextLabels):tailRaw.length));
  if(tail)out.push(tail);
  else for(let j=i+1;j<Math.min(lines.length,i+1+maxNext);j++){
   if(anyLabel.test(lines[j]))break;
   const value=clean(lines[j]);if(value)out.push(value);
  }
 }
 return out;
}
function validDateText(value){
 const s=digits(value).replace(/\s/g,'').replace(/[.]/g,'/').replace(/-/g,'/');
 const m=s.match(/^(\d{1,4})\/(\d{1,2})\/(\d{2,4})$/);
 if(!m)return '';
 let a=Number(m[1]),b=Number(m[2]),c=Number(m[3]);
 if(m[1].length===4){if(a<1300||a>2100||b<1||b>12||c<1||c>31)return '';return a+'/'+String(b).padStart(2,'0')+'/'+String(c).padStart(2,'0');}
 if(c<1000||c>2100||a<1||a>31||b<1||b>12)return '';
 return String(a).padStart(2,'0')+'/'+String(b).padStart(2,'0')+'/'+c;
}
function datesFrom(values){
 const out=[];
 for(const value of values){
  const normalized=digits(value),matches=normalized.match(/\d{1,4}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{2,4}/g)||[];
  for(const match of matches){const date=validDateText(match);if(date)out.push(date);}
  const compact=normalized.match(/\b\d{8}\b/g)||[];
  for(const match of compact){const date=Number(match.slice(0,4))>=1300?validDateText(match.slice(0,4)+'/'+match.slice(4,6)+'/'+match.slice(6)):validDateText(match.slice(0,2)+'/'+match.slice(2,4)+'/'+match.slice(4));if(date)out.push(date);}
  const monthMap={jan:1,january:1,feb:2,february:2,mar:3,march:3,apr:4,april:4,may:5,jun:6,june:6,jul:7,july:7,aug:8,august:8,sep:9,sept:9,september:9,oct:10,october:10,nov:11,november:11,dec:12,december:12};
  const english=normalized.match(/\b(\d{1,2})\s+([a-z]{3,9})\s+(\d{4})\b/i)||normalized.match(/\b([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/i);
  if(english){const dayFirst=/^\d/.test(english[1]),day=Number(dayFirst?english[1]:english[2]),monthName=String(dayFirst?english[2]:english[1]).toLowerCase(),month=monthMap[monthName],year=Number(english[3]);if(month&&day>=1&&day<=new Date(year,month,0).getDate()&&year>=1601&&year<=2100)out.push(String(day).padStart(2,'0')+'/'+String(month).padStart(2,'0')+'/'+year);}
 }
 return [...new Set(out)];
}
function extract(rawText,priorityText){
 const raw=String(rawText||'').replace(/\r/g,'\n'),priority=String(priorityText||'').replace(/\r/g,'\n');
 const all=priority+'\n'+raw,lines=all.split(/\n+/).map(x=>clean(digits(x))).filter(Boolean);
 const nameValues=labeledValues(lines,labelPatterns.name,3),nameCandidates=[];
 for(const value of nameValues){
  const name=clean(value.replace(/[^\u0600-\u06FFa-zA-Z\s'-]/g,' '));
  if(name.split(/\s+/).length>=2&&!anyLabel.test(name)&&!nameCandidates.includes(name))nameCandidates.push(name);
 }
 if(!nameCandidates.length){
  const nameNoise=/(?:المملكة|العربية|السعودية|بطاقة|هوية|إقامة|اقامة|رقم|تاريخ|الجنسية|وزارة|الداخلية|الميلاد|birth|identity|national|iqama|kingdom|saudi|arabia|expiry|issue|date|number)/i;
  for(const line of lines.slice(0,7)){
   const candidate=clean(line.replace(/[^\u0600-\u06FFa-zA-Z\s'-]/g,' '));
   if(candidate.split(/\s+/).length>=2&&candidate.length<=70&&!anyLabel.test(candidate)&&!nameNoise.test(candidate)&&!/\d{3}/.test(candidate)&&!nameCandidates.includes(candidate))nameCandidates.push(candidate);
  }
 }
 const idCandidates=[];
 for(const value of labeledValues(lines,labelPatterns.id,3)){
  const groups=digits(value).match(/(?:^|\D)([12]\d{9})(?:\D|$)/g)||[];
  for(const group of groups){const id=group.replace(/\D/g,'');if(id.length===10&&!idCandidates.includes(id))idCandidates.push(id);}
 }
 // Label-less fallback is limited to a ten-digit ID line near the printed name area.
 if(!idCandidates.length){
  for(let i=0;i<Math.min(lines.length,10);i++){const n=digits(lines[i]).replace(/\D/g,'');if(/^[12]\d{9}$/.test(n))idCandidates.push(n);}
 }
 const nationalityCandidates=[];
 for(const value of labeledValues(lines,labelPatterns.nationality,2)){
  const candidate=clean(value.replace(/^[\d\s:：\-]+/,''));
  if(candidate&&candidate.length<=45&&/[a-z\u0600-\u06FF]/i.test(candidate)&&!anyLabel.test(candidate)&&!/\d{5}/.test(candidate))nationalityCandidates.push(candidate);
 }
 const issueCandidates=datesFrom(labeledValues(lines,labelPatterns.issue,2));
 const expiryCandidates=datesFrom(labeledValues(lines,labelPatterns.expiry,2));
 const unique=a=>[...new Set(a)];
 const names=unique(nameCandidates),ids=unique(idCandidates),nationalities=unique(nationalityCandidates);
 return{name:names[0]||'',nameCandidates:names,nationalId:ids[0]||'',idCandidates:ids,nationality:nationalities[0]||'',nationalityCandidates:nationalities,issueDate:issueCandidates[0]||'',issueDateCandidates:issueCandidates,expiryDate:expiryCandidates[0]||'',expiryCandidates,lines};
}
window.extractStaffIdentityFields=extract;
function ensureFields(){
 const form=document.getElementById('staffForm');if(!form)return;
 const expiry=form.querySelector('[name="expiryDate"]');
 if(expiry&&!form.querySelector('[name="issueDate"]')){const input=document.createElement('input');input.className=expiry.className;input.name='issueDate';input.placeholder='تاريخ إصدار الهوية / الإقامة';input.autocomplete='off';expiry.parentNode.insertBefore(input,expiry);}
 try{staffFieldLabels.issueDate='تاريخ إصدار الهوية / الإقامة';}catch(e){}
 const expiryChoice=document.getElementById('identityOcrExpiryChoice');
 if(expiryChoice&&!document.getElementById('identityOcrIssueChoice')){
  const label=document.createElement('label');label.className='block text-xs font-bold';label.textContent='اختار تاريخ الإصدار الصحيح';
  const select=document.createElement('select');select.id='identityOcrIssueChoice';select.className='field mt-1 bg-white';
  select.addEventListener('change',()=>{const field=form.querySelector('[name="issueDate"]');if(field)field.value=select.value;});
  label.appendChild(select);expiryChoice.closest('label').after(label);
 }
}
function fillIssueChoice(values){
 const select=document.getElementById('identityOcrIssueChoice');if(!select)return;
 select.innerHTML='';const first=document.createElement('option');first.value='';first.textContent='لم يتم العثور على تاريخ إصدار واضح';select.appendChild(first);
 [...new Set(values||[])].forEach(value=>{const option=document.createElement('option');option.value=value;option.textContent=value;select.appendChild(option);});
 if(values?.length===1){select.value=values[0];const field=document.querySelector('#staffForm [name="issueDate"]');if(field)field.value=values[0];}
}
const originalAnalyze=window.analyzeStaffIdentity;
if(typeof originalAnalyze==='function'){
 window.analyzeStaffIdentity=async function(){
  await originalAnalyze.apply(this,arguments);
  ensureFields();
  if(window.__bellaGeminiIdentityAnalysis)return;
  const raw=document.getElementById('identityOcrRaw')?.textContent||'';
  const fields=extract(raw,'');
  const clearAmbiguous=(id,name,count)=>{if(count>1){const select=document.getElementById(id);if(select)select.selectedIndex=0;const input=document.querySelector('#staffForm [name="'+name+'"]');if(input)input.value='';}};
  clearAmbiguous('identityOcrNameChoice','name',fields.nameCandidates.length);
  clearAmbiguous('identityOcrIdChoice','nationalId',fields.idCandidates.length);
  clearAmbiguous('identityOcrNationalityChoice','nationality',fields.nationalityCandidates.length);
  clearAmbiguous('identityOcrExpiryChoice','expiryDate',fields.expiryCandidates.length);
  fillIssueChoice(fields.issueDateCandidates);
  const extra=document.getElementById('identityOcrExtraPreview');
  if(extra)extra.textContent='الجنسية: '+(fields.nationality||'غير محددة')+' — تاريخ الإصدار: '+(fields.issueDate||'غير محدد')+' — تاريخ الانتهاء: '+(fields.expiryDate||'غير محدد');
 };
}
document.addEventListener('DOMContentLoaded',ensureFields);
ensureFields();
})();