const crypto = require("crypto");
const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");
const OWNER_KEY = "b311a5e0-4c8d-4f0d-9e52-0a1b3c4d5e6f";
const hash = value => crypto.createHash("sha256").update(String(value)).digest("hex");
const bodyOf = req => typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch { return null; } })() : req.body;
const json = (res, code, data) => res.status(code).json(data);
async function ensureTables(db) {
  await db.query("CREATE TABLE IF NOT EXISTS bella_dining_tables (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), table_number TEXT NOT NULL UNIQUE, token_hash TEXT NOT NULL UNIQUE, active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
  await db.query("ALTER TABLE bella_dining_tables ADD COLUMN IF NOT EXISTS token_value TEXT");
  await db.query("CREATE INDEX IF NOT EXISTS bella_dining_tables_active_idx ON bella_dining_tables(active)");
  await db.query("CREATE TABLE IF NOT EXISTS bella_kitchen_access (id INTEGER PRIMARY KEY CHECK (id = 1), token_hash TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
  await db.query("CREATE INDEX IF NOT EXISTS bella_cashier_qr_orders_idx ON bella_cashier_open_invoices ((payload->>'source'), updated_at DESC)");
}
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    const db = getPool();
    await ensureTables(db);
    if (req.method === "GET" && req.query?.action === "tables") {
      if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة." });
      const result = await db.query("SELECT id, table_number AS \"tableNumber\", active, token_value AS token, created_at AS \"createdAt\" FROM bella_dining_tables ORDER BY CASE WHEN table_number ~ '^[0-9]+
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
      if (body.action === "create-kitchen-link") {
        if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة لإنشاء رابط الباريستا." });
        const token = crypto.randomBytes(32).toString("base64url");
        await db.query("INSERT INTO bella_kitchen_access (id, token_hash) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET token_hash = EXCLUDED.token_hash, updated_at = now()", [hash(token)]);
        return json(res, 200, { ok: true, url: "/kitchen.html?access=" + token });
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

        const result = body.status === "prepared"
          ? await db.query("UPDATE bella_cashier_open_invoices SET payload = jsonb_set(payload, '{kitchenStatus}', to_jsonb('prepared'::text), true) || jsonb_build_object('kitchenPreparedAt', now(), 'updatedAt', now()), updated_at = now() WHERE id = $1 AND payload->>'status' = 'open' RETURNING payload", [String(body.id)])
          : await db.query("UPDATE bella_cashier_open_invoices SET payload = jsonb_set(payload, '{kitchenStatus}', to_jsonb('preparing'::text), true) || jsonb_build_object('updatedAt', now()), updated_at = now() WHERE id = $1 AND payload->>'status' = 'open' RETURNING payload", [String(body.id)]);
        return result.rowCount ? json(res, 200, { ok: true, order: result.rows[0].payload }) : json(res, 404, { error: "الطلب غير موجود أو تم إغلاقه." });
      }
      return json(res, 400, { error: "الإجراء غير معروف." });
    }
    return json(res, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error("Bella QR table orders API error:", error);
    return json(res, 500, { error: "تعذر تنفيذ الطلب حاليًا. حاول مرة أخرى." });
  }
};
 THEN 0 ELSE 1 END, CASE WHEN table_number ~ '^[0-9]+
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
      if (body.action === "create-kitchen-link") {
        if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة لإنشاء رابط الباريستا." });
        const token = crypto.randomBytes(32).toString("base64url");
        await db.query("INSERT INTO bella_kitchen_access (id, token_hash) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET token_hash = EXCLUDED.token_hash, updated_at = now()", [hash(token)]);
        return json(res, 200, { ok: true, url: "/kitchen.html?access=" + token });
      }
      if (body.action === "create-table-range") {
        if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة." });
        const created = [];
        const skipped = [];
        for (let number = 3; number <= 42; number++) {
          const token = crypto.randomBytes(32).toString("base64url");
          const result = await db.query('INSERT INTO bella_dining_tables (table_number, token_hash, token_value) VALUES ($1, $2, $3) ON CONFLICT (table_number) DO NOTHING RETURNING id, table_number AS "tableNumber", active', [String(number), hash(token), token]);
          if (result.rowCount) created.push(result.rows[0]);
          else skipped.push(String(number));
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

        const result = body.status === "prepared"
          ? await db.query("UPDATE bella_cashier_open_invoices SET payload = jsonb_set(payload, '{kitchenStatus}', to_jsonb('prepared'::text), true) || jsonb_build_object('kitchenPreparedAt', now(), 'updatedAt', now()), updated_at = now() WHERE id = $1 AND payload->>'status' = 'open' RETURNING payload", [String(body.id)])
          : await db.query("UPDATE bella_cashier_open_invoices SET payload = jsonb_set(payload, '{kitchenStatus}', to_jsonb('preparing'::text), true) || jsonb_build_object('updatedAt', now()), updated_at = now() WHERE id = $1 AND payload->>'status' = 'open' RETURNING payload", [String(body.id)]);
        return result.rowCount ? json(res, 200, { ok: true, order: result.rows[0].payload }) : json(res, 404, { error: "الطلب غير موجود أو تم إغلاقه." });
      }
      return json(res, 400, { error: "الإجراء غير معروف." });
    }
    return json(res, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error("Bella QR table orders API error:", error);
    return json(res, 500, { error: "تعذر تنفيذ الطلب حاليًا. حاول مرة أخرى." });
  }
};
 THEN table_number::integer ELSE NULL END, CASE WHEN table_number LIKE 'خارجي %' THEN substring(table_number from '[0-9]+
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
      if (body.action === "create-kitchen-link") {
        if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة لإنشاء رابط الباريستا." });
        const token = crypto.randomBytes(32).toString("base64url");
        await db.query("INSERT INTO bella_kitchen_access (id, token_hash) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET token_hash = EXCLUDED.token_hash, updated_at = now()", [hash(token)]);
        return json(res, 200, { ok: true, url: "/kitchen.html?access=" + token });
      }
      if (body.action === "create-table-range") {
        if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة." });
        const created = [];
        const skipped = [];
        for (let number = 3; number <= 42; number++) {
          const token = crypto.randomBytes(32).toString("base64url");
          const result = await db.query('INSERT INTO bella_dining_tables (table_number, token_hash, token_value) VALUES ($1, $2, $3) ON CONFLICT (table_number) DO NOTHING RETURNING id, table_number AS "tableNumber", active', [String(number), hash(token), token]);
          if (result.rowCount) created.push(result.rows[0]);
          else skipped.push(String(number));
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

        const result = body.status === "prepared"
          ? await db.query("UPDATE bella_cashier_open_invoices SET payload = jsonb_set(payload, '{kitchenStatus}', to_jsonb('prepared'::text), true) || jsonb_build_object('kitchenPreparedAt', now(), 'updatedAt', now()), updated_at = now() WHERE id = $1 AND payload->>'status' = 'open' RETURNING payload", [String(body.id)])
          : await db.query("UPDATE bella_cashier_open_invoices SET payload = jsonb_set(payload, '{kitchenStatus}', to_jsonb('preparing'::text), true) || jsonb_build_object('updatedAt', now()), updated_at = now() WHERE id = $1 AND payload->>'status' = 'open' RETURNING payload", [String(body.id)]);
        return result.rowCount ? json(res, 200, { ok: true, order: result.rows[0].payload }) : json(res, 404, { error: "الطلب غير موجود أو تم إغلاقه." });
      }
      return json(res, 400, { error: "الإجراء غير معروف." });
    }
    return json(res, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error("Bella QR table orders API error:", error);
    return json(res, 500, { error: "تعذر تنفيذ الطلب حاليًا. حاول مرة أخرى." });
  }
};
)::integer ELSE NULL END, table_number");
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
      if (body.action === "create-kitchen-link") {
        if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة لإنشاء رابط الباريستا." });
        const token = crypto.randomBytes(32).toString("base64url");
        await db.query("INSERT INTO bella_kitchen_access (id, token_hash) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET token_hash = EXCLUDED.token_hash, updated_at = now()", [hash(token)]);
        return json(res, 200, { ok: true, url: "/kitchen.html?access=" + token });
      }
      if (body.action === "create-table-range") {
        if (!verifySession(req)) return json(res, 401, { error: "يلزم تسجيل دخول الإدارة." });
        const created = [];
        const skipped = [];
        for (let number = 3; number <= 42; number++) {
          const token = crypto.randomBytes(32).toString("base64url");
          const result = await db.query('INSERT INTO bella_dining_tables (table_number, token_hash, token_value) VALUES ($1, $2, $3) ON CONFLICT (table_number) DO NOTHING RETURNING id, table_number AS "tableNumber", active', [String(number), hash(token), token]);
          if (result.rowCount) created.push(result.rows[0]);
          else skipped.push(String(number));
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

        const result = body.status === "prepared"
          ? await db.query("UPDATE bella_cashier_open_invoices SET payload = jsonb_set(payload, '{kitchenStatus}', to_jsonb('prepared'::text), true) || jsonb_build_object('kitchenPreparedAt', now(), 'updatedAt', now()), updated_at = now() WHERE id = $1 AND payload->>'status' = 'open' RETURNING payload", [String(body.id)])
          : await db.query("UPDATE bella_cashier_open_invoices SET payload = jsonb_set(payload, '{kitchenStatus}', to_jsonb('preparing'::text), true) || jsonb_build_object('updatedAt', now()), updated_at = now() WHERE id = $1 AND payload->>'status' = 'open' RETURNING payload", [String(body.id)]);
        return result.rowCount ? json(res, 200, { ok: true, order: result.rows[0].payload }) : json(res, 404, { error: "الطلب غير موجود أو تم إغلاقه." });
      }
      return json(res, 400, { error: "الإجراء غير معروف." });
    }
    return json(res, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error("Bella QR table orders API error:", error);
    return json(res, 500, { error: "تعذر تنفيذ الطلب حاليًا. حاول مرة أخرى." });
  }
};
