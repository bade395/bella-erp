const crypto=require("crypto");
const {getPool}=require("../lib/db");
const {verifySession}=require("../lib/auth");
const hash=s=>crypto.createHash("sha256").update(s).digest("hex");
const secret=()=>process.env.BELLA_EMPLOYEE_SESSION_SECRET||process.env.BELLA_SESSION_SECRET||"";
const cookieName="bella_employee_session";
function cookie(req,name){for(const p of String(req.headers.cookie||"").split(";")){const i=p.indexOf("=");if(i>0&&p.slice(0,i).trim()===name){try{return decodeURIComponent(p.slice(i+1).trim())}catch{return""}}}return""}
function sign(payload){const p=Buffer.from(JSON.stringify(payload)).toString("base64url");return p+"."+crypto.createHmac("sha256",secret()).update(p).digest("base64url")}
function verify(req){try{if(!secret())return null;const [p,s]=cookie(req,cookieName).split(".");if(!p||!s)return null;const expected=crypto.createHmac("sha256",secret()).update(p).digest("base64url");if(s.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(s),Buffer.from(expected)))return null;const v=JSON.parse(Buffer.from(p,"base64url").toString("utf8"));return v.exp>Date.now()?v:null}catch{return null}}
function setCookie(res,value,maxAge){res.setHeader("Set-Cookie",cookieName+"="+encodeURIComponent(value)+"; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age="+maxAge)}
function body(req){if(typeof req.body==="string"){try{return JSON.parse(req.body)}catch{return{}}}return req.body||{}}
function id(){return crypto.randomUUID?crypto.randomUUID():crypto.randomBytes(16).toString("hex")}
async function schema(db){
 await db.query("CREATE TABLE IF NOT EXISTS bella_employee_accounts(employee_id text PRIMARY KEY,username text NOT NULL UNIQUE,password_salt text NOT NULL,password_hash text NOT NULL,active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now())");
 await db.query("CREATE TABLE IF NOT EXISTS bella_attendance_tokens(employee_id text PRIMARY KEY,employee_name text NOT NULL,token_hash text NOT NULL UNIQUE,active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now())");
 await db.query("ALTER TABLE bella_attendance_tokens ADD COLUMN IF NOT EXISTS token_value text");
 await db.query("ALTER TABLE bella_employee_accounts ADD COLUMN IF NOT EXISTS short_code text");
 await db.query("ALTER TABLE bella_employee_accounts ADD COLUMN IF NOT EXISTS password_encrypted text");
 await db.query("CREATE UNIQUE INDEX IF NOT EXISTS bella_employee_accounts_short_code_uq ON bella_employee_accounts(short_code) WHERE short_code IS NOT NULL");
}
function credentialKey(){return crypto.createHash("sha256").update(String(process.env.BELLA_SESSION_SECRET||"")).digest();}
function encryptPassword(value){if(!value)return null;const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv("aes-256-gcm",credentialKey(),iv),encrypted=Buffer.concat([cipher.update(String(value),"utf8"),cipher.final()]);return [iv.toString("base64url"),cipher.getAuthTag().toString("base64url"),encrypted.toString("base64url")].join(".");}
function decryptPassword(value){try{if(!value)return "";const [iv,tag,data]=String(value).split(".");const decipher=crypto.createDecipheriv("aes-256-gcm",credentialKey(),Buffer.from(iv,"base64url"));decipher.setAuthTag(Buffer.from(tag,"base64url"));return Buffer.concat([decipher.update(Buffer.from(data,"base64url")),decipher.final()]).toString("utf8");}catch{return "";}}
async function state(db,lock=false){const q=await db.query("SELECT payload FROM bella_app_state WHERE id='main'"+(lock?" FOR UPDATE":""));return q.rows[0]?.payload||{}}
function safeEmployee(e){const fields=["id","name","employeeNo","nationalId","nationality","phone","email","department","job","contractType","hireDate","startDate","shiftPeriod","shiftStart","shiftEnd","breakMinutes","workingDays","restDays","basicSalary","salary","housingAllowance","transportAllowance","otherAllowance","fixedDeduction","status","suspensionDate"];const o={};for(const k of fields)if(e[k]!==undefined)o[k]=e[k];return o}
function days(a,b){const x=new Date(a+"T00:00:00Z"),y=new Date(b+"T00:00:00Z");return Math.round((y-x)/86400000)+1}
function profilePayload(payload,employee,attendanceToken){
 const eid=String(employee.id),att=payload.attendance||{},records=[];
 for(const [date,byEmployee] of Object.entries(att))if(byEmployee&&byEmployee[eid]){const r=typeof byEmployee[eid]==="string"?{status:byEmployee[eid]}:byEmployee[eid];records.push({date,...r})}
 records.sort((a,b)=>b.date.localeCompare(a.date));
 const now=new Date(),parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Riyadh",year:"numeric",month:"2-digit"}).formatToParts(now),month=parts.find(x=>x.type==="year").value+"-"+parts.find(x=>x.type==="month").value;
 const leave=(payload.staffLeaves||[]).filter(x=>String(x.employeeId)===eid).sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
 for(const l of leave.filter(x=>x.status==="approved"&&x.start&&x.end)){
  const cursor=new Date(l.start+"T00:00:00Z"),end=new Date(l.end+"T00:00:00Z");
  for(let d=new Date(cursor);d<=end;d.setUTCDate(d.getUTCDate()+1)){
   const date=d.toISOString().slice(0,10),existing=records.find(x=>x.date===date),payType=l.type==="chairman"?"paid":l.payType||(l.type==="unpaid"?"unpaid":l.type==="extra"?"review":"paid");
   if(existing){existing.status="إجازة";existing.leaveType=l.type;existing.payType=payType;existing.note="إجازة معتمدة"+(l.type?" — "+l.type:"");}
   else records.push({date,status:"إجازة",leaveType:l.type,payType,note:"إجازة معتمدة"+(l.type?" — "+l.type:"")});
  }
 }
 records.sort((a,b)=>b.date.localeCompare(a.date));
 const monthRecords=records.filter(x=>x.date.startsWith(month));
 const adjustments=(payload.staffAdjustments||[]).filter(x=>String(x.employeeId)===eid).sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")));
 const hire=employee.startDate||employee.hireDate||employee.joiningDate||employee.employmentDate||"",todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Riyadh",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now),today=todayParts.find(x=>x.type==="year").value+"-"+todayParts.find(x=>x.type==="month").value+"-"+todayParts.find(x=>x.type==="day").value;
 const dt=v=>{const p=String(v||"").split("-").map(Number);return p.length===3&&p.every(Boolean)?Date.UTC(p[0],p[1]-1,p[2]):NaN},diff=(a,b)=>Math.round((dt(b)-dt(a))/86400000),addYear=(v,n)=>{const p=String(v||"").split("-").map(Number),d=new Date(Date.UTC(p[0]+n,p[1]-1,p[2]));return d.toISOString().slice(0,10)};
 let accrued=0,cursor=hire,year=0;if(hire&&hire<=today){while(cursor<today&&year<80){const anniversary=addYear(hire,year+1),end=anniversary<today?anniversary:today,span=diff(cursor,anniversary),elapsed=diff(cursor,end);if(span<=0||elapsed<=0)break;accrued+=elapsed/span*(cursor>=addYear(hire,5)?30:21);cursor=end;year++;}}
 const opening=Number((payload.staffLeaveBalances||[]).find(x=>String(x.employeeId)===eid)?.opening||0),used=leave.filter(x=>x.type==="annual"&&x.status==="approved").reduce((sum,x)=>sum+Number(x.days||0),0);
 return {employee:safeEmployee(employee),attendance:records,attendanceSummary:{month,present:monthRecords.filter(x=>x.status!=="إجازة"&&(["حاضر","متأخر"].includes(x.status)||x.checkIn)).length,late:monthRecords.filter(x=>x.status==="متأخر").length,absent:monthRecords.filter(x=>x.status==="غائب").length,leave:monthRecords.filter(x=>x.status==="إجازة").length,records:monthRecords.length},leaveBalance:{accrued:Math.round(accrued*100)/100,opening,used,remaining:Math.round((opening+accrued-used)*100)/100},leaves:leave,adjustments,attendanceUrl:attendanceToken?"/employee-attendance.html?t="+encodeURIComponent(attendanceToken):null};
}
const attempts=new Map();
module.exports=async(req,res)=>{
 res.setHeader("Cache-Control","no-store");res.setHeader("Content-Type","application/json; charset=utf-8");
 if(!["GET","POST"].includes(req.method))return res.status(405).json({error:"Method not allowed"});
 const b=body(req),action=String(req.query?.action||b.action||""),db=getPool();
 try{await schema(db);
  if(action==="portalAccounts"){
   if(req.method!=="GET"||!verifySession(req))return res.status(401).json({error:"غير مصرح"});
   const payload=await state(db),staff=Array.isArray(payload.staff)?payload.staff:[],q=await db.query("SELECT employee_id,username,short_code,active,password_encrypted FROM bella_employee_accounts ORDER BY username");
   for(const account of q.rows){if(!account.short_code){account.short_code=crypto.randomBytes(5).toString("base64url").slice(0,7);await db.query("UPDATE bella_employee_accounts SET short_code=$2 WHERE employee_id=$1",[account.employee_id,account.short_code]);}}
   const byId=new Map(q.rows.map(x=>[String(x.employee_id),x]));
   return res.status(200).json({employees:staff.map(e=>{const a=byId.get(String(e.id));return {id:String(e.id),name:String(e.name||"موظف"),job:String(e.job||""),phone:String(e.phone||""),status:String(e.status||""),username:a?.username||"",shortCode:a?.short_code||"",active:!!a?.active,hasAccount:!!a};}).sort((a,b)=>a.name.localeCompare(b.name,"ar"))});
  }
  if(action==="whatsappCredentials"){
   if(req.method!=="POST"||!verifySession(req))return res.status(401).json({error:"غير مصرح"});
   const eid=String(b.employeeId||"");
   const payload=await state(db),employee=(payload.staff||[]).find(x=>String(x.id)===eid);
   if(!employee)return res.status(404).json({error:"الموظف غير موجود"});
   const q=await db.query("SELECT username,short_code,active,password_salt,password_hash,password_encrypted FROM bella_employee_accounts WHERE employee_id=$1",[eid]);
   if(!q.rowCount||!q.rows[0].active)return res.status(404).json({error:"حساب الموظف غير مفعّل"});
   const account=q.rows[0];let password=decryptPassword(account.password_encrypted);
   if(!password){
    password=crypto.randomBytes(12).toString("base64url");
    const salt=account.password_salt||crypto.randomBytes(16).toString("hex");
    const passwordHash=crypto.scryptSync(password,salt,64).toString("hex");
    await db.query("UPDATE bella_employee_accounts SET password_salt=$2,password_hash=$3,password_encrypted=$4,updated_at=now() WHERE employee_id=$1",[eid,salt,passwordHash,encryptPassword(password)]);
   }
   if(!account.short_code){account.short_code=crypto.randomBytes(5).toString("base64url").slice(0,7);await db.query("UPDATE bella_employee_accounts SET short_code=$2 WHERE employee_id=$1",[eid,account.short_code]);}
   return res.status(200).json({ok:true,name:String(employee.name||"موظف"),phone:String(employee.phone||""),username:account.username,password,shortCode:account.short_code});
  }
  if(action==="deletePortal"){
   if(req.method!=="POST"||!verifySession(req))return res.status(401).json({error:"غير مصرح"});
   const eid=String(b.employeeId||"");if(!eid)return res.status(400).json({error:"رقم الموظف غير صحيح"});
   await db.query("DELETE FROM bella_employee_accounts WHERE employee_id=$1",[eid]);
   await db.query("UPDATE bella_attendance_tokens SET active=false WHERE employee_id=$1",[eid]);
   return res.status(200).json({ok:true});
  }
  if(action==="credentials"){
   if(req.method!=="POST"||!verifySession(req))return res.status(401).json({error:"غير مصرح"});
   const eid=String(b.employeeId||""),username=String(b.username||"").trim().toLowerCase(),password=String(b.password||""),enabled=b.enabled!==false;
   const payload=await state(db),employee=(payload.staff||[]).find(x=>String(x.id)===eid);
   if(!employee)return res.status(404).json({error:"الموظف غير موجود"});
   if(employee.status==="موقوف"&&enabled)return res.status(409).json({error:"لا يمكن تفعيل بوابة موظف موقوف"});
   if(!enabled){await db.query("UPDATE bella_employee_accounts SET active=false,updated_at=now() WHERE employee_id=$1",[eid]);await db.query("UPDATE bella_attendance_tokens SET active=false WHERE employee_id=$1",[eid]);return res.status(200).json({ok:true,active:false})}
   if(!/^[a-zA-Z0-9._-]{3,40}$/.test(username))return res.status(400).json({error:"اسم المستخدم يجب أن يكون 3 أحرف على الأقل ويحتوي على أحرف إنجليزية أو أرقام أو . _ -"});
   const existing=await db.query("SELECT employee_id FROM bella_employee_accounts WHERE username=$1 AND employee_id<>$2",[username,eid]);if(existing.rowCount)return res.status(409).json({error:"اسم المستخدم مستخدم لموظف آخر"});
   const old=await db.query("SELECT password_salt,short_code FROM bella_employee_accounts WHERE employee_id=$1",[eid]);
   if(!old.rowCount&&password.length<8)return res.status(400).json({error:"كلمة المرور لأول مرة يجب ألا تقل عن 8 أحرف"});
   if(password&&password.length<8)return res.status(400).json({error:"كلمة المرور يجب ألا تقل عن 8 أحرف"});
   const salt=old.rows[0]?.password_salt||crypto.randomBytes(16).toString("hex"),passwordHash=password?crypto.scryptSync(password,salt,64).toString("hex"):null,passwordEncrypted=password?encryptPassword(password):null,shortCode=old.rows[0]?.short_code||crypto.randomBytes(5).toString("base64url").slice(0,7);
   if(old.rowCount){await db.query("UPDATE bella_employee_accounts SET username=$2,active=true,short_code=$5,updated_at=now(),password_salt=CASE WHEN $3::text IS NULL THEN password_salt ELSE $4 END,password_hash=CASE WHEN $3::text IS NULL THEN password_hash ELSE $3 END,password_encrypted=COALESCE($6,password_encrypted) WHERE employee_id=$1",[eid,username,passwordHash,password? salt:null,shortCode,passwordEncrypted]);}
   else await db.query("INSERT INTO bella_employee_accounts(employee_id,username,password_salt,password_hash,active,short_code,password_encrypted) VALUES($1,$2,$3,$4,true,$5,$6)",[eid,username,salt,passwordHash,shortCode,passwordEncrypted]);
   const token=crypto.randomBytes(32).toString("base64url");
   await db.query("INSERT INTO bella_attendance_tokens(employee_id,employee_name,token_hash,token_value,active) VALUES($1,$2,$3,$4,true) ON CONFLICT(employee_id) DO UPDATE SET employee_name=EXCLUDED.employee_name,token_hash=EXCLUDED.token_hash,token_value=EXCLUDED.token_value,active=true,created_at=now()",[eid,String(employee.name||"موظف"),hash(token),token]);
   return res.status(200).json({ok:true,username,shortCode,portalUrl:"/p/"+shortCode,attendanceUrl:"/employee-attendance.html?t="+encodeURIComponent(token)});
  }
  if(action==="login"){
   if(req.method!=="POST")return res.status(405).json({error:"Method not allowed"});
   const ip=String(req.headers["x-forwarded-for"]||"unknown").split(",")[0],rec=attempts.get(ip)||{n:0,until:Date.now()+15*60*1000};if(Date.now()>rec.until){rec.n=0;rec.until=Date.now()+15*60*1000}if(rec.n>=8)return res.status(429).json({error:"محاولات كثيرة. حاول بعد 15 دقيقة."});
   const username=String(b.username||"").trim().toLowerCase(),code=String(b.code||"").trim(),password=String(b.password||"");const q=await db.query("SELECT employee_id,password_salt,password_hash FROM bella_employee_accounts WHERE active=true AND (($1<>'' AND username=$1) OR ($2<>'' AND short_code=$2))",[username,code]);
   if(!q.rowCount){rec.n++;attempts.set(ip,rec);return res.status(401).json({error:"اسم المستخدم أو كلمة المرور غير صحيحة"})}
   const row=q.rows[0],given=crypto.scryptSync(password,row.password_salt,64).toString("hex");if(!crypto.timingSafeEqual(Buffer.from(given,"hex"),Buffer.from(row.password_hash,"hex"))){rec.n++;attempts.set(ip,rec);return res.status(401).json({error:"اسم المستخدم أو كلمة المرور غير صحيحة"})}
   const payload=await state(db),employee=(payload.staff||[]).find(x=>String(x.id)===String(row.employee_id));if(!employee||employee.status==="موقوف")return res.status(403).json({error:"حساب الموظف موقوف أو غير متاح"});
   attempts.delete(ip);setCookie(res,sign({employeeId:String(row.employee_id),exp:Date.now()+12*60*60*1000}),12*60*60);return res.status(200).json({ok:true});
  }
  if(action==="logout"){setCookie(res,"",0);return res.status(200).json({ok:true})}
  const session=verify(req);if(!session)return res.status(401).json({error:"انتهت الجلسة. سجل الدخول مرة أخرى."});
  if(req.method==="GET"){
   const payload=await state(db),employee=(payload.staff||[]).find(x=>String(x.id)===String(session.employeeId));if(!employee||employee.status==="موقوف")return res.status(403).json({error:"حساب الموظف غير متاح"});
   const t=await db.query("SELECT token_value FROM bella_attendance_tokens WHERE employee_id=$1 AND active=true",[String(employee.id)]);
   return res.status(200).json(profilePayload(payload,employee,t.rows[0]?.token_value||null));
  }
  const client=await db.connect();try{
   await client.query("BEGIN");const payload=await state(client,true),employee=(payload.staff||[]).find(x=>String(x.id)===String(session.employeeId));if(!employee||employee.status==="موقوف"){await client.query("ROLLBACK");return res.status(403).json({error:"حساب الموظف غير متاح"})}
   if(action==="leave"){
    const start=String(b.start||""),end=String(b.end||""),type=String(b.type||"annual"),allowed=["annual","sick","maternity","marriage","bereavement","iddah","newborn","hajj","exam","unpaid","extra","chairman"];
    if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||end<start||!allowed.includes(type)){await client.query("ROLLBACK");return res.status(400).json({error:"راجع نوع الإجازة والتواريخ"})}
    const leaves=payload.staffLeaves=Array.isArray(payload.staffLeaves)?payload.staffLeaves:[],overlap=leaves.some(x=>String(x.employeeId)===String(employee.id)&&["pending","approved"].includes(x.status)&&start<=x.end&&end>=x.start);if(overlap){await client.query("ROLLBACK");return res.status(409).json({error:"لديك طلب إجازة متداخل مع هذه الفترة"})}
    leaves.push({id:id(),employeeId:String(employee.id),type,start,end,days:days(start,end),notes:String(b.notes||"").slice(0,1000),status:"pending",createdAt:new Date().toISOString(),source:"بوابة الموظف"});
   }else if(action==="advance"){
    const amount=Number(b.amount),installments=Math.max(1,Math.min(24,Number(b.installments)||1));if(!Number.isFinite(amount)||amount<=0||amount>100000){await client.query("ROLLBACK");return res.status(400).json({error:"أدخل مبلغ سلفة صحيح"})}
    payload.staffAdjustments=Array.isArray(payload.staffAdjustments)?payload.staffAdjustments:[];
    payload.staffAdjustments.push({id:id(),employeeId:String(employee.id),kind:"advance",amount,date:new Date().toISOString().slice(0,10),startMonth:new Date().toISOString().slice(0,7),installments,installmentAmount:Math.round(amount/installments*100)/100,fundingSource:"بانتظار تحديد الإدارة",reason:String(b.reason||"طلب سلفة من بوابة الموظف").slice(0,500),notes:String(b.notes||"").slice(0,500),status:"pending",createdAt:new Date().toISOString(),source:"بوابة الموظف"});
   }else{await client.query("ROLLBACK");return res.status(400).json({error:"إجراء غير معروف"})}
   await client.query("UPDATE bella_app_state SET payload=$1::jsonb,version=version+1,updated_at=now() WHERE id='main'",[JSON.stringify(payload)]);await client.query("COMMIT");return res.status(200).json({ok:true});
  }catch(e){await client.query("ROLLBACK");throw e}finally{client.release()}
 }catch(e){console.error("Bella employee portal API:",e);return res.status(500).json({error:"تعذر تنفيذ الطلب حاليًا"})}
};
module.exports.config={api:{bodyParser:{sizeLimit:"1mb"}}};