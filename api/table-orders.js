const crypto = require("crypto");
const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");
const OWNER_KEY = "b311a5e0-4c8d-4f0d-9e52-0a1b3c4d5e6f";
const hash = value => crypto.createHash("sha256").update(String(value)).digest("hex");
const bodyOf = req => typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch { return null; } })() : req.body;
const json = (res, code, data) => res.status(code).json(data);
let schemaReady = null;
async function ensureTables(db) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await db.query("CREATE TABLE IF NOT EXISTS bella_dining_tables (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), table_number TEXT NOT NULL UNIQUE, token_hash TEXT NOT NULL UNIQUE, active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
      await db.query("ALTER TABLE bella_dining_tables ADD COLUMN IF NOT EXISTS token_value TEXT");
      await db.query("CREATE INDEX IF NOT EXISTS bella_dining_tables_active_idx ON bella_dining_tables(active)");
      await db.query("CREATE TABLE IF NOT EXISTS bella_kitchen_access (id INTEGER PRIMARY KEY CHECK (id = 1), token_hash TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
      await db.query("CREATE INDEX IF NOT EXISTS bella_cashier_qr_orders_idx ON bella_cashier_open_invoices ((payload->>'source'), updated_at DESC)");
      await db.query("CREATE TABLE IF NOT EXISTS bella_operations_settings (id INTEGER PRIMARY KEY CHECK (id=1),settings JSONB NOT NULL DEFAULT '{}'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
      await db.query("CREATE TABLE IF NOT EXISTS bella_operations_access (station TEXT PRIMARY KEY CHECK (station IN ('barista','shisha','waiter','weshna','hala')),token_hash TEXT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
      await db.query("ALTER TABLE bella_operations_access DROP CONSTRAINT IF EXISTS bella_operations_access_station_check");
      await db.query("ALTER TABLE bella_operations_access ADD CONSTRAINT bella_operations_access_station_check CHECK (station IN ('barista','shisha','waiter','weshna','hala'))");
      await db.query("CREATE TABLE IF NOT EXISTS bella_operations_orders (id UUID PRIMARY KEY,invoice_no TEXT NOT NULL,payload JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
      await db.query("CREATE INDEX IF NOT EXISTS bella_operations_orders_updated_idx ON bella_operations_orders(updated_at DESC)");
      await db.query("CREATE TABLE IF NOT EXISTS bella_operations_handover (order_id TEXT PRIMARY KEY,action TEXT NOT NULL CHECK(action IN ('closed','cancelled')),updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    })().catch(error => { schemaReady = null; throw error; });
  }
  return schemaReady;
}

const OPS_DEFAULTS={baristaCategories:["المشروبات الساخنة","القهوة الباردة","المشروبات البارده","العصائر الطازجة","الميلك شيك","موهيتو وشاي مثلج","المشروبات الغازية والمياه"],shishaCategories:["الشيشه","عرض الشيشه"],targets:{barista:10,shisha:10,waiter:5}};
function normalizeOpsSettings(raw={}){return {baristaCategories:Array.isArray(raw.baristaCategories)?raw.baristaCategories:OPS_DEFAULTS.baristaCategories,shishaCategories:Array.isArray(raw.shishaCategories)?raw.shishaCategories:OPS_DEFAULTS.shishaCategories,targets:{...OPS_DEFAULTS.targets,...(raw.targets||{})},screenLinks:raw.screenLinks&&typeof raw.screenLinks==="object"?raw.screenLinks:{}};}
async function getOpsSettings(db){const [state,saved]=await Promise.all([db.query("SELECT payload->'menuItems' AS menu_items,payload->'menuSections' AS menu_sections FROM bella_app_state WHERE id=$1",["main"]),db.query("SELECT settings FROM bella_operations_settings WHERE id=1")]),menu=Array.isArray(state.rows[0]?.menu_items)?state.rows[0].menu_items:[],categories=[...new Set(menu.map(x=>String(x?.category||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ar"));return {categories,settings:normalizeOpsSettings(saved.rows[0]?.settings||{}),menuItems:menu,menuSections:Array.isArray(state.rows[0]?.menu_sections)?state.rows[0].menu_sections:[]};}
async function getOpsRuntimeSettings(db){const [saved,state]=await Promise.all([db.query("SELECT settings FROM bella_operations_settings WHERE id=1"),db.query("SELECT payload->'menuItems' AS menu_items,payload->'menuSections' AS menu_sections FROM bella_app_state WHERE id=$1",["main"])]);return {...normalizeOpsSettings(saved.rows[0]?.settings||{}),menuItems:Array.isArray(state.rows[0]?.menu_items)?state.rows[0].menu_items:[],menuSections:Array.isArray(state.rows[0]?.menu_sections)?state.rows[0].menu_sections:[]};}
function isShishaDrinkCombo(item){const n=String(item?.itemName||item?.name||"").replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/\s+/g," ").trim();return n.includes("شيشه")&&n.includes("مشروب");}
function opsStationFor(item,s){if(isShishaDrinkCombo(item))return "combo";const linked=Array.isArray(s.menuItems)?s.menuItems.find(x=>String(x?.id||"")===String(item?.menuItemId||"")||(!item?.menuItemId&&String(x?.name||"").trim()===String(item?.itemName||item?.name||"").trim())):null;const sectionId=String(item?.menuSection||linked?.menuSection||"");const section=Array.isArray(s.menuSections)?s.menuSections.find(x=>String(x?.id||"")===sectionId):null;const normalize=v=>String(v||"").replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/[ًٌٍَُِّْـ]/g,"").replace(/\s+/g," ").trim().toLowerCase();const sectionName=normalize(section?.name||sectionId);if(sectionId==="foods"||["المأكولات","الماكولات","منيو المأكولات","منيو الماكولات"].includes(sectionName))return "weshna";if(["المأكولات 2","الماكولات 2","ماكولات ٢","مأكولات ٢","المأكولات٢","الماكولات٢"].some(n=>sectionName.includes(normalize(n))))return "hala";const categories=[item?.category,item?.menuCategory,item?.section,item?.categoryName,linked?.category,linked?.section,linked?.categoryName].map(x=>String(x||"").trim()).filter(Boolean);const normalized=categories.map(normalize);if(normalized.some(n=>/ماكول|مأكول|food/.test(n)))return "weshna";return categories.some(x=>s.shishaCategories.includes(x))?"shisha":categories.some(x=>s.baristaCategories.includes(x))?"barista":"kitchen";}
function makeOpsState(x,p){return {status:x?.status||"new",arrivedAt:x?.arrivedAt||p.createdAt||p.updatedAt||new Date().toISOString(),startedAt:x?.startedAt||null,preparedAt:x?.preparedAt||null,receivedAt:x?.receivedAt||null,servedAt:x?.servedAt||null,startedBy:x?.startedBy||"",preparedBy:x?.preparedBy||"",receivedBy:x?.receivedBy||"",servedBy:x?.servedBy||"",events:Array.isArray(x?.events)?x.events:[]};}
function opsInitialState(p,s){const items=Array.isArray(p?.items)?p.items:[],old=Array.isArray(p?.operations)?p.operations:[];return items.map((item,i)=>{const x=old[i]||{},station=opsStationFor(item,s),state=x.station&&x.station!==station?{}:x;if(station==="combo"){const prior=state.stations||{};return {station,stations:{shisha:makeOpsState(prior.shisha||state,p),barista:makeOpsState(prior.barista||{},p)}};}return {station,...makeOpsState(state,p)};});}
function opsStationState(o,station){if(o?.station==="combo"){o.stations=o.stations||{};o.stations[station]=o.stations[station]||makeOpsState({},{});return o.stations[station];}return o;}
const SHORT_SCREEN_KEYS={barista:"bella-short-barista-v1",shisha:"bella-short-shisha-v1",waiter:"bella-short-waiter-v1",weshna:"bella-short-weshna-v1",hala:"bella-short-hala-v1"};
async function operationsAccess(db,station,token){if(!["barista","shisha","waiter","weshna","hala"].includes(station))return false;if(SHORT_SCREEN_KEYS[station]&&String(token||"")===SHORT_SCREEN_KEYS[station])return true;if(String(token||"").length<30)return false;const r=await db.query("SELECT 1 FROM bella_operations_access WHERE station=$1 AND token_hash=$2",[station,hash(token)]);return r.rowCount>0;}
async function getKitchenOrders(db,date){const [op,done,ho,hd,cfg]=await Promise.all([
 db.query("SELECT payload FROM bella_cashier_open_invoices WHERE payload->>'status'='open' AND COALESCE(payload->>'kitchenStatus','new')<>'prepared' ORDER BY updated_at ASC"),
 db.query("SELECT payload FROM bella_operations_orders WHERE COALESCE(payload->>'kitchenStatus','new')<>'prepared' ORDER BY created_at ASC"),
 db.query("SELECT payload,COALESCE(payload->>'kitchenPreparedAt',updated_at::text) prepared_at FROM bella_cashier_open_invoices WHERE payload->>'kitchenStatus'='prepared' AND ((COALESCE(payload->>'kitchenPreparedAt',updated_at::text))::timestamptz AT TIME ZONE 'Asia/Riyadh')::date=COALESCE($1::date,(now() AT TIME ZONE 'Asia/Riyadh')::date) ORDER BY (COALESCE(payload->>'kitchenPreparedAt',updated_at::text))::timestamptz DESC",[date]),
 db.query("SELECT payload,COALESCE(payload->>'kitchenPreparedAt',updated_at::text) prepared_at FROM bella_operations_orders WHERE payload->>'kitchenStatus'='prepared' AND ((COALESCE(payload->>'kitchenPreparedAt',updated_at::text))::timestamptz AT TIME ZONE 'Asia/Riyadh')::date=COALESCE($1::date,(now() AT TIME ZONE 'Asia/Riyadh')::date) ORDER BY (COALESCE(payload->>'kitchenPreparedAt',updated_at::text))::timestamptz DESC",[date]),getOpsSettings(db)]);
 const only=p=>({...p,items:(Array.isArray(p.items)?p.items:[]).filter(i=>opsStationFor(i,cfg.settings)==="kitchen")});
 return {orders:[...op.rows.map(x=>x.payload),...done.rows.map(x=>x.payload)].map(only).filter(x=>x.items.length),historyDate:date||null,history:[...ho.rows,...hd.rows].map(x=>({...only(x.payload),kitchenPreparedAt:x.payload.kitchenPreparedAt||x.prepared_at})).filter(x=>x.items.length)};
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    const db = getPool();
    await ensureTables(db);
    if(req.method==="GET"&&req.query?.action==="operations-settings"){if(!verifySession(req))return json(res,401,{error:"يلزم تسجيل دخول الإدارة."});return json(res,200,await getOpsSettings(db));}
    if(req.method==="GET"&&req.query?.action==="shift-operations"){
      if(!verifySession(req))return json(res,401,{error:"يلزم تسجيل دخول الإدارة."});
      const [settings,open,done,hidden]=await Promise.all([getOpsRuntimeSettings(db),db.query("SELECT payload FROM bella_cashier_open_invoices WHERE payload->>'status'='open' ORDER BY updated_at ASC"),db.query("SELECT payload FROM bella_operations_orders ORDER BY created_at ASC"),db.query("SELECT order_id,action FROM bella_operations_handover")]);
      const tx=await db.query("SELECT payload->'transactions' AS transactions FROM bella_app_state WHERE id=$1",["main"]),sales=Array.isArray(tx.rows[0]?.transactions)?tx.rows[0].transactions:[],completed=new Set(sales.filter(x=>x?.cashierOrder===true).flatMap(x=>[String(x.id||""),String(x.invoiceNo||"")]).filter(Boolean)),actions=new Map(hidden.rows.map(x=>[String(x.order_id),x.action])),unique=new Map();
      for(const p of [...open.rows.map(x=>x.payload),...done.rows.map(x=>x.payload)]){if(!p?.id||completed.has(String(p.id))||completed.has(String(p.invoiceNo)))continue;unique.set(String(p.id),p);}
      const orders=[...unique.values()].map(p=>{const ops=opsInitialState(p,settings),stations=[...new Set(ops.map(x=>x.station==="combo"?"البارستا / الشيشة":({barista:"البارستا",shisha:"الشيشة",weshna:"مطبخ وشنه",hala:"هلا كباب",waiter:"الويتر",kitchen:"المطبخ"}[x.station]||x.station)))];return {...p,handoverAction:actions.get(String(p.id))||"",stations,items:(p.items||[]).map((x,i)=>({...x,operationStatus:ops[i]?.status||"new"}))};}).sort((a,b)=>new Date(a.createdAt||0)-new Date(b.createdAt||0));
      const now=new Date(),parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit",weekday:"short",hourCycle:"h23"}).formatToParts(now),part=k=>parts.find(x=>x.type===k)?.value||"",hour=Number(part("hour")),minute=Number(part("minute")),weekday=part("weekday"),minutes=hour*60+minute,end=(["Thu","Fri","Sat"].includes(weekday)?240:120),due=minutes>=1200||minutes<end;
      return json(res,200,{orders,serverTime:now.toISOString(),due,shiftEnd:minutes>=1200?"20:00":(end===240?"04:00":"02:00"),businessDate:new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Riyadh"}).format(now)});
    }
    if(req.method==="GET"&&req.query?.action==="operations-orders"){
      const station=String(req.query?.station||""),access=String(req.query?.access||"");if(!(await operationsAccess(db,station,access))&&!verifySession(req))return json(res,401,{error:"رابط شاشة التشغيل غير صالح أو انتهت صلاحيته."});
      const [settings,open,completed,state,hidden]=await Promise.all([getOpsRuntimeSettings(db),db.query("SELECT payload FROM bella_cashier_open_invoices WHERE payload->>'status'='open' ORDER BY updated_at ASC"),db.query("SELECT payload FROM bella_operations_orders ORDER BY created_at ASC"),db.query("SELECT payload->'transactions' AS transactions FROM bella_app_state WHERE id=$1",["main"]),db.query("SELECT order_id FROM bella_operations_handover")]);const completedSales=Array.isArray(state.rows[0]?.transactions)?state.rows[0].transactions:[],completedIds=new Set(completedSales.filter(x=>x?.cashierOrder===true).flatMap(x=>[String(x.id||""),String(x.invoiceNo||"")]).filter(Boolean)),hiddenIds=new Set(hidden.rows.map(x=>String(x.order_id))),all=[...open.rows.map(x=>x.payload).filter(x=>!hiddenIds.has(String(x.id||""))),...completed.rows.map(x=>x.payload).filter(x=>!completedIds.has(String(x.id||""))&&!completedIds.has(String(x.invoiceNo||""))&&!hiddenIds.has(String(x.id||"")))],orders=[];
      let pending=0,ready=0,overdue=0,waitingWaiter=0;const now=Date.now(),target=Number(settings.targets[station]||10);
      for(const p of all){const states=opsInitialState(p,settings),items=(Array.isArray(p.items)?p.items:[]).map((item,index)=>{const base=states[index],route=station==="waiter"?"barista":station;if(base.station!==station&&base.station!=="combo"&&!(station==="waiter"&&["barista","weshna","hala"].includes(base.station)))return null;if(base.station==="combo"&&!["barista","shisha","waiter"].includes(station))return null;return {...item,_lineIndex:index,_ops:base.station==="combo"?opsStationState(base,route):base};}).filter(Boolean).filter(item=>station==="waiter"?["prepared","received"].includes(item._ops.status):(station==="barista"?["new","preparing","prepared"].includes(item._ops.status):station==="shisha"?["new","preparing","prepared"].includes(item._ops.status):station==="weshna"||station==="hala"?["new","preparing","prepared"].includes(item._ops.status):["new","preparing"].includes(item._ops.status)));
       if(!items.length)continue;items.forEach(item=>{const o=item._ops;if(["new","preparing"].includes(o.status))pending++;if(o.status==="prepared")ready++;if(station==="waiter"&&o.status==="prepared")waitingWaiter++;const since=station==="waiter"?(o.preparedAt||o.arrivedAt):(o.arrivedAt||p.createdAt);const isTimed=station==="waiter"?["prepared","received"].includes(o.status):["new","preparing"].includes(o.status);if(isTimed&&since&&(now-new Date(since).getTime())/60000>target)overdue++;});orders.push({...p,items});}
      orders.sort((a,b)=>new Date(a.createdAt||0)-new Date(b.createdAt||0));return json(res,200,{station,orders,settings,summary:{pending,ready,overdue,waitingWaiter},serverTime:new Date().toISOString()});
    }
    if (req.method === "GET" && req.query?.action === "tables") {
      if (!verifySession(req) && String(req.query?.cashierKey || "") !== OWNER_KEY) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة." });
      const result = await db.query("SELECT id, table_number AS \"tableNumber\", active, token_value AS token, created_at AS \"createdAt\" FROM bella_dining_tables ORDER BY CASE WHEN table_number ~ '^[0-9]+$' THEN 0 ELSE 1 END, CASE WHEN table_number ~ '^[0-9]+$' THEN table_number::integer ELSE NULL END, CASE WHEN table_number LIKE 'خارجي %' THEN substring(table_number from '[0-9]+$')::integer ELSE NULL END, table_number");
      for (const row of result.rows) {
        if (!row.token) {
          const token = crypto.randomBytes(32).toString("base64url");
          await db.query("UPDATE bella_dining_tables SET token_hash = $2, token_value = $3, updated_at = now() WHERE id = $1", [row.id, hash(token), token]);
          row.token = token;
        }
      }
      return json(res, 200, { tables: result.rows });
    }
    if (req.method === "GET" && req.query?.action === "table") {
      const token = String(req.query?.token || "");
      if (token.length < 30 || token.length > 100) return json(res, 400, { error: "رمز الطاولة غير صحيح." });
      const table = await db.query("SELECT table_number FROM bella_dining_tables WHERE token_hash = $1 AND active = true", [hash(token)]);
      return table.rowCount ? json(res, 200, { tableNumber: table.rows[0].table_number }) : json(res, 403, { error: "رمز الطاولة غير صالح أو موقوف." });
    }
    if (req.method === "GET" && req.query?.action === "orders") {
      if(String(req.query?.station||"")==="kitchen"){const requested=String(req.query?.date||""),d=/^\d{4}-\d{2}-\d{2}$/.test(requested)?requested:null,access=String(req.query?.access||"");let allowed=verifySession(req);if(!allowed&&access.length>=30&&access.length<=100){const link=await db.query("SELECT 1 FROM bella_kitchen_access WHERE id=1 AND token_hash=$1",[hash(access)]);allowed=link.rowCount>0;}if(!allowed)return json(res,401,{error:"الرابط غير صالح أو انتهت صلاحيته."});return json(res,200,await getKitchenOrders(db,d));}
      const access = String(req.query?.access || "");
      let allowed = verifySession(req);
      if (!allowed && access.length >= 30 && access.length <= 100) {
        const link = await db.query("SELECT 1 FROM bella_kitchen_access WHERE id = 1 AND token_hash = $1", [hash(access)]);
        allowed = link.rowCount > 0;
      }
      if (!allowed) return json(res, 401, { error: "الرابط غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا من الإدارة." });
      const result = await db.query("SELECT payload FROM bella_cashier_open_invoices WHERE payload->>'status' = 'open' AND COALESCE(payload->>'kitchenStatus', 'new') <> 'prepared' ORDER BY updated_at ASC");
      const requestedDate = String(req.query?.date || "");
      const historyDate = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : null;
      const history = await db.query("SELECT payload, COALESCE(payload->>'kitchenPreparedAt', updated_at::text) AS kitchen_prepared_at FROM bella_cashier_open_invoices WHERE payload->>'kitchenStatus' = 'prepared' AND ((COALESCE(payload->>'kitchenPreparedAt', updated_at::text))::timestamptz AT TIME ZONE 'Asia/Riyadh')::date = COALESCE($1::date, (now() AT TIME ZONE 'Asia/Riyadh')::date) ORDER BY (COALESCE(payload->>'kitchenPreparedAt', updated_at::text))::timestamptz DESC", [historyDate]);
      return json(res, 200, {
        orders: result.rows.map(r => ({ ...r.payload, kitchenStatus: r.payload.kitchenStatus || 'new' })),
        historyDate: historyDate || null,
        history: history.rows.map(r => ({ ...r.payload, kitchenPreparedAt: r.payload.kitchenPreparedAt || r.kitchen_prepared_at }))
      });
    }
    if (req.method === "POST") {
      const body = bodyOf(req);
      if (!body || typeof body !== "object") return json(res, 400, { error: "البيانات غير صحيحة." });
      if(body.action==="bulk-operations-handover"){
        if(!verifySession(req))return json(res,401,{error:"يلزم تسجيل دخول الإدارة."});
        const action=String(body.operation||""),ids=Array.isArray(body.orderIds)?[...new Set(body.orderIds.map(String))]:[];
        if(!["closed","cancelled","restore"].includes(action)||!ids.length||ids.length>500)return json(res,400,{error:"حدد طلبًا واحدًا على الأقل وإجراءً صحيحًا."});
        if(action==="restore"){await db.query("DELETE FROM bella_operations_handover WHERE order_id=ANY($1::text[])",[ids]);}
        else{for(const id of ids)await db.query("INSERT INTO bella_operations_handover(order_id,action,updated_at) VALUES($1,$2,now()) ON CONFLICT(order_id) DO UPDATE SET action=EXCLUDED.action,updated_at=now()",[id,action]);}
        return json(res,200,{ok:true,updated:ids.length,operation:action});
      }
      if(body.action==="save-operations-links"){
        if(!verifySession(req))return json(res,401,{error:"يلزم تسجيل دخول الإدارة."});
        const stations=["barista","shisha","waiter","weshna","hala"],screenLinks={};
        for(const station of stations){const value=String(body.screenLinks?.[station]||"").trim();if(!value||value.length>500)return json(res,400,{error:"أدخل رابطًا صحيحًا لكل شاشة."});let parsed;try{parsed=new URL(value);}catch{return json(res,400,{error:"أحد روابط الشاشات غير صحيح."});}if(!["https:","http:"].includes(parsed.protocol))return json(res,400,{error:"يجب أن يبدأ الرابط بـ http:// أو https://"});screenLinks[station]=parsed.toString();}
        const cur=await getOpsSettings(db),settings={...cur.settings,screenLinks};
        await db.query("INSERT INTO bella_operations_settings(id,settings,updated_at) VALUES(1,$1::jsonb,now()) ON CONFLICT(id) DO UPDATE SET settings=EXCLUDED.settings,updated_at=now()",[JSON.stringify(settings)]);
        return json(res,200,{ok:true,screenLinks});
      }
      if(body.action==="save-operations-settings"){
        if(!verifySession(req))return json(res,401,{error:"يلزم تسجيل دخول الإدارة."});const cur=await getOpsSettings(db),valid=new Set(cur.categories),baristaCategories=[...new Set((Array.isArray(body.baristaCategories)?body.baristaCategories:[]).map(String))],shishaCategories=[...new Set((Array.isArray(body.shishaCategories)?body.shishaCategories:[]).map(String))];
        if(baristaCategories.some(x=>!valid.has(x))||shishaCategories.some(x=>!valid.has(x))||shishaCategories.some(x=>baristaCategories.includes(x)))return json(res,400,{error:"تحقق من التصنيفات؛ لا يمكن إسناد التصنيف لأكثر من قسم."});
        const targets={};for(const s of ["barista","shisha","waiter"]){const n=Number(body.targets?.[s]);if(!Number.isInteger(n)||n<1||n>180)return json(res,400,{error:"زمن القسم يجب أن يكون من 1 إلى 180 دقيقة."});targets[s]=n;}
        const settings={...cur.settings,baristaCategories,shishaCategories,targets};await db.query("INSERT INTO bella_operations_settings(id,settings,updated_at) VALUES(1,$1::jsonb,now()) ON CONFLICT(id) DO UPDATE SET settings=EXCLUDED.settings,updated_at=now()",[JSON.stringify(settings)]);return json(res,200,{ok:true,settings,categories:cur.categories});
      }
      if(body.action==="create-operations-link"){
        if(!verifySession(req))return json(res,401,{error:"يلزم تسجيل دخول الإدارة."});const station=String(body.station||"");if(!["barista","shisha","waiter","weshna","hala"].includes(station))return json(res,400,{error:"القسم غير صحيح."});const shortPaths={barista:"/barista",shisha:"/shisha",waiter:"/waiter",weshna:"/washna",hala:"/hala-kebab"};return json(res,200,{ok:true,station,url:shortPaths[station]});
      }
      if(body.action==="operations-status"){
        const station=String(body.station||""),id=String(body.id||""),status=String(body.status||""),access=String(body.access||"");if(!["barista","shisha","waiter","weshna","hala"].includes(station)||!/^[0-9a-f-]{36}$/i.test(id))return json(res,400,{error:"بيانات تحديث الطلب غير صحيحة."});if(!(await operationsAccess(db,station,access))&&!verifySession(req))return json(res,401,{error:"رابط شاشة التشغيل غير صالح."});
        const employeeName=String(body.employeeName||"").trim().slice(0,80);if(!employeeName)return json(res,400,{error:"اكتب اسم الموظف قبل تسجيل الحركة."});const indexes=Array.isArray(body.lineIndexes)?[...new Set(body.lineIndexes.map(Number))]:[];if(!indexes.length||indexes.some(x=>!Number.isInteger(x)||x<0||x>29))return json(res,400,{error:"لم يتم تحديد أصناف صالحة."});
        const client=await db.connect();try{await client.query("BEGIN");let table="bella_cashier_open_invoices",found=await client.query("SELECT payload FROM bella_cashier_open_invoices WHERE id=$1 AND payload->>'status'='open' FOR UPDATE",[id]);if(!found.rowCount){table="bella_operations_orders";found=await client.query("SELECT payload FROM bella_operations_orders WHERE id=$1 FOR UPDATE",[id]);}if(!found.rowCount){await client.query("ROLLBACK");return json(res,404,{error:"الطلب غير موجود."});}
          const p=found.rows[0].payload,runtimeSettings=await getOpsRuntimeSettings(client),ops=opsInitialState(p,runtimeSettings),items=Array.isArray(p.items)?p.items:[],now=new Date().toISOString();
          {
            const actionable=(o)=>{if(station==="waiter"){const route=["weshna","hala"].includes(o.station)?o.station:"barista",state=o.station==="combo"?opsStationState(o,route):o;return ["barista","weshna","hala","combo"].includes(o.station)&&["prepared","received"].includes(state.status)&&status==="served";}
              if(station==="shisha"){const state=o.station==="combo"?opsStationState(o,"shisha"):o;return (o.station==="shisha"||o.station==="combo")&&["new","preparing","prepared"].includes(state.status)&&status==="served";}
              const state=o.station==="combo"?opsStationState(o,"barista"):o;
              if(station==="barista")return (o.station==="barista"||o.station==="combo")&&((status==="preparing"&&state.status==="new")||(status==="prepared"&&["new","preparing"].includes(state.status)));
              return o.station===station&&((status==="preparing"&&state.status==="new")||(status==="prepared"&&["new","preparing"].includes(state.status)));
            };
            const expected=ops.map((o,i)=>actionable(o)?i:-1).filter(i=>i>=0),actual=[...indexes].sort((a,b)=>a-b);
            if(expected.length!==actual.length||expected.some((i,n)=>i!==actual[n])){await client.query("ROLLBACK");return json(res,400,{error:"يجب تحديث جميع أصناف الطلب التابعة لهذه الشاشة معًا."});}
          }
          for(const i of indexes){const o=ops[i];if(!o||!items[i]){await client.query("ROLLBACK");return json(res,400,{error:"الصنف المحدد غير موجود."});}const route=station==="waiter"?(["weshna","hala"].includes(o.station)?o.station:"barista"):station;if(o.station!==route&&!(o.station==="combo"&&["barista","shisha"].includes(route))){await client.query("ROLLBACK");return json(res,403,{error:"الصنف لا يتبع هذه الشاشة."});}const target=o.station==="combo"?opsStationState(o,route):o;const valid=station==="waiter"?((["prepared","received"].includes(target.status)&&status==="served")):station==="shisha"?(["new","preparing","prepared"].includes(target.status)&&status==="served"):((target.status==="new"&&status==="preparing")||(status==="prepared"&&["new","preparing"].includes(target.status)));if(!valid){await client.query("ROLLBACK");return json(res,409,{error:"تغيرت حالة الصنف؛ حدّث الشاشة."});}if(status==="prepared"&&!target.startedAt){target.startedAt=now;target.startedBy=employeeName;}target.status=status;target.events.push({at:now,action:status,employee:employeeName});if(status==="preparing"){target.startedAt=now;target.startedBy=employeeName;}if(status==="prepared"){target.preparedAt=now;target.preparedBy=employeeName;}if(status==="received"){target.receivedAt=now;target.receivedBy=employeeName;}if(status==="served"){target.servedAt=now;target.servedBy=employeeName;}}
          p.operations=ops;if(ops.some(x=>x.station==="barista"||x.station==="combo")&&ops.filter(x=>x.station==="barista"||x.station==="combo").every(x=>(x.station==="combo"?x.stations?.barista?.status:x.status)==="served"))p.baristaCycleCompletedAt=now;if(table==="bella_cashier_open_invoices")await client.query("UPDATE bella_cashier_open_invoices SET payload=$2::jsonb,updated_at=now() WHERE id=$1",[id,JSON.stringify(p)]);else await client.query("UPDATE bella_operations_orders SET payload=$2::jsonb,updated_at=now() WHERE id=$1",[id,JSON.stringify(p)]);await client.query("COMMIT");return json(res,200,{ok:true,order:p});
        }catch(e){try{await client.query("ROLLBACK")}catch{}throw e}finally{client.release();}
      }
      if (body.action === "create-kitchen-link") {
        if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة." });
        return json(res, 200, { ok: true, url: "/kitchen-weshna" });
      }
      if (body.action === "create-table-range") {
        if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة." });
        const created = [];
        const skipped = [];
        for (let number = 1; number <= 42; number++) {
          const token = crypto.randomBytes(32).toString("base64url");
          const result = await db.query('INSERT INTO bella_dining_tables (table_number, token_hash, token_value) VALUES ($1, $2, $3) ON CONFLICT (table_number) DO NOTHING RETURNING id, table_number AS "tableNumber", active', [String(number), hash(token), token]);
          if (result.rowCount) created.push(result.rows[0]);
          else skipped.push(String(number));
        }
        for (let number = 1; number <= 6; number++) {
          const tableNumber = "خارجي " + number;
          const token = crypto.randomBytes(32).toString("base64url");
          const result = await db.query('INSERT INTO bella_dining_tables (table_number, token_hash, token_value) VALUES ($1, $2, $3) ON CONFLICT (table_number) DO NOTHING RETURNING id, table_number AS "tableNumber", active', [tableNumber, hash(token), token]);
          if (result.rowCount) created.push(result.rows[0]);
          else skipped.push(tableNumber);
        }
        return json(res, 200, { ok: true, created, skipped, totalCreated: created.length, totalSkipped: skipped.length });
      }
      if (body.action === "create-table" || body.action === "toggle-table" || body.action === "rotate-token") {
        if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة." });
        if (body.action === "create-table") {
          const number = String(body.tableNumber || "").trim().slice(0, 24);
          if (!number) return json(res, 400, { error: "اكتب رقم الطاولة." });
          const token = crypto.randomBytes(32).toString("base64url");
          const result = await db.query("INSERT INTO bella_dining_tables (table_number, token_hash, token_value) VALUES ($1, $2, $3) ON CONFLICT (table_number) DO NOTHING RETURNING id, table_number AS \"tableNumber\", active", [number, hash(token), token]);
          if (!result.rowCount) return json(res, 409, { error: "رقم الطاولة موجود بالفعل." });
          return json(res, 201, { table: result.rows[0], token });
        }
        const id = String(body.id || "");
        if (!/^[0-9a-f-]{36}$/i.test(id)) return json(res, 400, { error: "معرّف الطاولة غير صحيح." });
        if (body.action === "toggle-table") {
          const result = await db.query("UPDATE bella_dining_tables SET active = NOT active, updated_at = now() WHERE id = $1 RETURNING id, table_number AS \"tableNumber\", active", [id]);
          return result.rowCount ? json(res, 200, { table: result.rows[0] }) : json(res, 404, { error: "الطاولة غير موجودة." });
        }
        const token = crypto.randomBytes(32).toString("base64url");
        const result = await db.query("UPDATE bella_dining_tables SET token_hash = $2, token_value = $3, updated_at = now() WHERE id = $1 RETURNING id, table_number AS \"tableNumber\", active", [id, hash(token), token]);
        return result.rowCount ? json(res, 200, { table: result.rows[0], token }) : json(res, 404, { error: "الطاولة غير موجودة." });
      }
      if (body.action === "submit-order") {
        const token = String(body.token || "");
        if (token.length < 30 || token.length > 100) return json(res, 400, { error: "رمز الطاولة غير صحيح." });
        const tableResult = await db.query("SELECT id, table_number FROM bella_dining_tables WHERE token_hash = $1 AND active = true", [hash(token)]);
        if (!tableResult.rowCount) return json(res, 403, { error: "رمز الطاولة غير صالح أو موقوف. اطلب المساعدة من الموظف." });
        if (!Array.isArray(body.items) || !body.items.length || body.items.length > 30) return json(res, 400, { error: "أضف صنفًا واحدًا على الأقل." });
        const state = await db.query("SELECT payload FROM bella_app_state WHERE id = $1", ["main"]);
        const menu = Array.isArray(state.rows[0]?.payload?.menuItems) ? state.rows[0].payload.menuItems : [];
        const items = [];
        for (const line of body.items) {
          const item = menu.find(x => x && String(x.id) === String(line.id));
          const quantity = Number(line.quantity);
          if (!item || !Number.isFinite(quantity) || quantity <= 0 || quantity > 50) return json(res, 400, { error: "يوجد صنف أو كمية غير صالحة. حدّث المنيو وحاول مجددًا." });
          const unitPrice = Number(item.price);
          if (!Number.isFinite(unitPrice) || unitPrice < 0) return json(res, 400, { error: "سعر أحد الأصناف غير صالح." });
          items.push({ menuItemId: String(item.id), itemName: String(item.name).slice(0,120), category: String(item.category || "").slice(0,80), quantity, unitPrice, total: Math.round(quantity * unitPrice * 100) / 100 });
        }
        const amount = Math.round(items.reduce((sum, x) => sum + x.total, 0) * 100) / 100;
        const id = crypto.randomUUID();
        const invoiceNo = "QR-" + Date.now().toString(36).toUpperCase() + "-" + crypto.randomBytes(2).toString("hex").toUpperCase();
        const createdAt = new Date().toISOString();
        const payload = { id, status: "open", source: "qr-table", kitchenStatus: "new", invoiceNo, date: createdAt.slice(0,10), createdAt, updatedAt: createdAt, paymentMethod: "بانتظار الكاشير", tableNumber: tableResult.rows[0].table_number, tableId: tableResult.rows[0].id, desc: String(body.note || "طلب QR من العميل").trim().slice(0,240), items, amount };
        await db.query("INSERT INTO bella_cashier_open_invoices (id, owner_key, invoice_no, payload, updated_at) VALUES ($1, $2, $3, $4::jsonb, now())", [id, OWNER_KEY, invoiceNo, JSON.stringify(payload)]);
        return json(res, 201, { ok: true, invoiceNo, tableNumber: payload.tableNumber, amount });
      }
      if (body.action === "kitchen-status") {
        const access = String(body.access || "");
        let allowed = verifySession(req);
        if (!allowed && access.length >= 30 && access.length <= 100) {
          const link = await db.query("SELECT 1 FROM bella_kitchen_access WHERE id = 1 AND token_hash = $1", [hash(access)]);
          allowed = link.rowCount > 0;
        }
        if (!allowed) return json(res, 401, { error: "الرابط غير صالح أو انتهت صلاحيته." });
        if (!["preparing", "prepared"].includes(String(body.status))) return json(res, 400, { error: "حالة التحضير غير صحيحة." });

        const sql=body.status==="prepared"?"UPDATE %T SET payload=jsonb_set(payload,'{kitchenStatus}',to_jsonb('prepared'::text),true)||jsonb_build_object('kitchenPreparedAt',now(),'updatedAt',now()),updated_at=now() WHERE id=$1%S RETURNING payload":"UPDATE %T SET payload=jsonb_set(payload,'{kitchenStatus}',to_jsonb('preparing'::text),true)||jsonb_build_object('updatedAt',now()),updated_at=now() WHERE id=$1%S RETURNING payload";
        let result=await db.query(sql.replace("%T","bella_cashier_open_invoices").replace("%S"," AND payload->>'status'='open'"),[String(body.id)]);
        if(!result.rowCount)result=await db.query(sql.replace("%T","bella_operations_orders").replace("%S",""),[String(body.id)]);
        return result.rowCount?json(res,200,{ok:true,order:result.rows[0].payload}):json(res,404,{error:"الطلب غير موجود أو تم إغلاقه."});
      }
      return json(res, 400, { error: "الإجراء غير معروف." });
    }
    return json(res, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error("Bella QR table orders API error:", error);
    return json(res, 500, { error: "تعذر تنفيذ الطلب حاليًا. حاول مرة أخرى." });
  }
};
