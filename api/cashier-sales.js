const crypto = require("crypto");
const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");

const attempts = new Map();
const allowedPayments = new Set(["مدى", "فيزا", "نقدي", "نقدي + مدى"]);
const orderFingerprint = value => JSON.stringify({
  date: String(value?.date || ""),
  paymentMethod: String(value?.paymentMethod || ""),
  tableNumber: String(value?.tableNumber || ""),
  desc: String(value?.desc || ""),
  items: (Array.isArray(value?.items) ? value.items : []).map(item => ({
    menuItemId: String(item.menuItemId || ""),
    itemName: String(item.itemName || ""),
    category: String(item.category || ""),
    quantity: Number(item.quantity || 0),
    unitPrice: Number(item.unitPrice || 0),
    note: String(item.note || "")
  }))
});
const describeOrderChanges = (before, after) => {
  const changes = [];
  if (String(before?.paymentMethod || "") !== String(after?.paymentMethod || "")) changes.push("تغيير طريقة الدفع: " + (before?.paymentMethod || "غير محدد") + " ← " + (after?.paymentMethod || "غير محدد"));
  const key = item => String(item?.menuItemId || item?.itemName || "").trim();
  const summarize = items => {
    const map = new Map();
    (Array.isArray(items) ? items : []).forEach(item => {
      const k = key(item); if (!k) return;
      const row = map.get(k) || { name: String(item.itemName || "صنف"), quantity: 0, unitPrice: Number(item.unitPrice || 0), note: String(item.note || "") };
      row.quantity += Number(item.quantity || 0); row.unitPrice = Number(item.unitPrice || 0); map.set(k, row);
    });
    return map;
  };
  const oldItems = summarize(before?.items), newItems = summarize(after?.items);
  const added = [], removed = [], quantities = [], prices = [];
  for (const k of new Set([...oldItems.keys(), ...newItems.keys()])) {
    const oldItem = oldItems.get(k), newItem = newItems.get(k);
    if (!oldItem && newItem) added.push(newItem);
    else if (oldItem && !newItem) removed.push(oldItem);
    else if (oldItem && newItem) {
      if (oldItem.quantity !== newItem.quantity) quantities.push(newItem.name + ": " + oldItem.quantity + " → " + newItem.quantity);
      if (oldItem.unitPrice !== newItem.unitPrice) prices.push(newItem.name + ": " + oldItem.unitPrice + " → " + newItem.unitPrice);
      if (String(oldItem.note || "") !== String(newItem.note || "")) changes.push("تعديل ملاحظة الصنف: " + newItem.name);
    }
  }
  if (added.length) changes.push(...added.map(item => "إضافة صنف: " + item.name + " — الكمية " + item.quantity + " — السعر " + item.unitPrice + " ر.س."));
  if (removed.length) changes.push(...removed.map(item => "حذف صنف: " + item.name + " — الكمية " + item.quantity + " — السعر " + item.unitPrice + " ر.س."));
  if (quantities.length) changes.push(...quantities.map(value => "الكمية — " + value.replace(" ← ", " → ")));
  if (prices.length) changes.push(...prices.map(value => "السعر — " + value.replace(" ← ", " → ")));
  if (String(before?.tableNumber || "") !== String(after?.tableNumber || "")) changes.push("تغيير رقم الطاولة");
  if (String(before?.date || "") !== String(after?.date || "")) changes.push("تغيير تاريخ الطلب");
  if (String(before?.desc || "") !== String(after?.desc || "")) changes.push("تعديل وصف الطلب");
  return changes;
};


function publicInvoice(sale) {
  const items = Array.isArray(sale.items) ? sale.items : [];
  return {
    invoiceNo: String(sale.invoiceNo || "—"), date: String(sale.date || ""),
    createdAt: sale.createdAt || sale.completedAt || null,
    paymentMethod: String(sale.paymentMethod || "—"), tableNumber: String(sale.tableNumber || ""),
    desc: String(sale.desc || ""), status: String(sale.status || "مكتملة"),
    updatedAt: sale.updatedAt || sale.modifiedAt || sale.lastModifiedAt || null,
    subtotal: Number(sale.subtotal ?? items.reduce((sum, item) => sum + Number(item.total || Number(item.quantity || 0) * Number(item.unitPrice || 0)), 0)),
    discountAmount: Number(sale.discountAmount || 0), amount: Number(sale.amount || 0),
    items: items.map(item => ({ itemName: String(item.itemName || "صنف"), quantity: Number(item.quantity || 0), unitPrice: Number(item.unitPrice || 0), total: Number(item.total ?? Number(item.quantity || 0) * Number(item.unitPrice || 0)) }))
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "GET" && req.query?.verify) {
    try {
      const token = String(req.query.verify || "").trim();
      if (!/^[a-f0-9]{64}$/.test(token)) return res.status(404).json({ error: "رابط الفاتورة غير صالح أو غير متاح." });
      const db = getPool();
      await db.query("CREATE TABLE IF NOT EXISTS bella_public_invoice_tokens (token TEXT PRIMARY KEY, invoice_id TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now())");
      const tokenRow = await db.query("SELECT invoice_id FROM bella_public_invoice_tokens WHERE token = $1", [token]);
      if (!tokenRow.rowCount) return res.status(404).json({ error: "الفاتورة غير متاحة أو تم حذفها." });
      const state = await db.query("SELECT payload FROM bella_app_state WHERE id = $1", ["main"]);
      const transactions = Array.isArray(state.rows[0]?.payload?.transactions) ? state.rows[0].payload.transactions : [];
      const sale = transactions.find(item => String(item?.id || "") === String(tokenRow.rows[0].invoice_id) && item?.type === "income");
      if (!sale) return res.status(404).json({ error: "الفاتورة غير متاحة أو تم حذفها." });
      return res.status(200).json({ invoice: publicInvoice(sale) });
    } catch (error) {
      console.error("Bella public invoice lookup error:", error);
      return res.status(500).json({ error: "تعذر تحميل بيانات الفاتورة حالياً." });
    }
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const now = Date.now();
  const limit = attempts.get(ip) || { count: 0, resetAt: now + 10 * 60 * 1000 };
  if (now > limit.resetAt) { limit.count = 0; limit.resetAt = now + 10 * 60 * 1000; }
  if (limit.count >= 60) return res.status(429).json({ error: "تم تجاوز عدد التسجيلات المسموح به مؤقتاً. حاول بعد قليل." });

  const body = typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch { return null; } })() : req.body;
  if (body?.action === "createInvoiceToken") {
    if (!verifySession(req)) return res.status(401).json({ error: "يجب تسجيل الدخول إلى النظام لإنشاء رمز الفاتورة." });
    const invoiceId = String(body.invoiceId || "").trim();
    if (!invoiceId || invoiceId.length > 100) return res.status(400).json({ error: "رقم الفاتورة غير صحيح." });
    const db = getPool();
    await db.query("CREATE TABLE IF NOT EXISTS bella_public_invoice_tokens (token TEXT PRIMARY KEY, invoice_id TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    const state = await db.query("SELECT payload FROM bella_app_state WHERE id = $1", ["main"]);
    const transactions = Array.isArray(state.rows[0]?.payload?.transactions) ? state.rows[0].payload.transactions : [];
    const sale = transactions.find(item => String(item?.id || "") === invoiceId && item?.type === "income");
    if (!sale) return res.status(404).json({ error: "الفاتورة غير موجودة في سجل المبيعات." });
    const existing = await db.query("SELECT token FROM bella_public_invoice_tokens WHERE invoice_id = $1", [invoiceId]);
    if (existing.rowCount) return res.status(200).json({ token: existing.rows[0].token });
    const token = crypto.randomBytes(32).toString("hex");
    await db.query("INSERT INTO bella_public_invoice_tokens (token, invoice_id) VALUES ($1, $2) ON CONFLICT (invoice_id) DO NOTHING", [token, invoiceId]);
    const saved = await db.query("SELECT token FROM bella_public_invoice_tokens WHERE invoice_id = $1", [invoiceId]);
    return res.status(200).json({ token: saved.rows[0].token });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return res.status(400).json({ error: "بيانات الفاتورة غير صحيحة." });
  // Business date follows the active Bella shift in Riyadh time.
  // Thu/Fri/Sat shifts end at 04:00; all other shifts end at 02:00.
  const riyadh = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date()).reduce((parts, part) => {
    parts[part.type] = part.value; return parts;
  }, {});
  const today = riyadh.year + "-" + riyadh.month + "-" + riyadh.day;
  const [year, month, day] = today.split("-").map(Number);
  const previousDay = new Date(Date.UTC(year, month - 1, day - 1));
  const shiftEndHour = [4, 5, 6].includes(previousDay.getUTCDay()) ? 4 : 2;
  const date = Number(riyadh.hour) < shiftEndHour
    ? previousDay.getUTCFullYear() + "-" + String(previousDay.getUTCMonth() + 1).padStart(2, "0") + "-" + String(previousDay.getUTCDate()).padStart(2, "0")
    : today;
  const status = String(body.status || "completed");
  const paymentMethod = String(body.paymentMethod || "");
  if (!allowedPayments.has(paymentMethod) && !(status === "open" && paymentMethod === "بانتظار الكاشير")) {
    return res.status(400).json({ error: "اختر طريقة دفع صحيحة قبل إكمال الفاتورة." });
  }
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 30) {
    return res.status(400).json({ error: "أضف صنفاً واحداً على الأقل، وبحد أقصى 30 صنفاً." });
  }
  const ownerKey = String(body.ownerKey || "");
  if (!["open", "completed"].includes(status)) return res.status(400).json({ error: "حالة الفاتورة غير صحيحة." });
  if ((status === "open" || body.draftId) && !/^[0-9a-f-]{36}$/i.test(ownerKey)) return res.status(400).json({ error: "تعذر التحقق من سجل الكاشير." });

  const client = await getPool().connect();
  try {
    await client.query("CREATE TABLE IF NOT EXISTS bella_cashier_open_invoices (id UUID PRIMARY KEY, owner_key UUID NOT NULL, invoice_no TEXT NOT NULL, payload JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    await client.query("CREATE TABLE IF NOT EXISTS bella_cashier_order_audit (order_id UUID PRIMARY KEY, invoice_no TEXT NOT NULL, payload JSONB NOT NULL, has_changes BOOLEAN NOT NULL DEFAULT false, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    await client.query("CREATE TABLE IF NOT EXISTS bella_operations_orders (id UUID PRIMARY KEY, invoice_no TEXT NOT NULL, payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    await client.query("BEGIN");
    const state = await client.query("SELECT payload FROM bella_app_state WHERE id = $1 FOR UPDATE", ["main"]);
    if (!state.rowCount) {
      await client.query("ROLLBACK");
      return res.status(503).json({ error: "النظام غير جاهز لاستقبال المبيعات حالياً." });
    }
    const payload = state.rows[0].payload || {};
    const menu = Array.isArray(payload.menuItems) ? payload.menuItems : [];
    let linkedDraft = null;
    if (body.draftId) {
      const linkedResult = await client.query(
        "SELECT payload FROM bella_cashier_open_invoices WHERE id = $1 AND owner_key = $2 AND payload->>'status' = 'open' FOR UPDATE",
        [String(body.draftId), ownerKey]
      );
      linkedDraft = linkedResult.rows[0]?.payload || null;
      if (!linkedDraft) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "الطلب المفتوح غير موجود أو لم يعد متاحًا للتعديل." });
      }
      // Preserve the existing description when the cashier leaves it empty,
      // but always honor the table number currently submitted by the cashier.
      body.tableNumber = String(body.tableNumber ?? linkedDraft.tableNumber ?? "").trim();
      body.desc = body.desc || linkedDraft.desc;
    }
    const items = [];
    for (const submitted of body.items) {
      const menuItem = submitted.menuItemId ? menu.find(item => item && String(item.id) === String(submitted.menuItemId)) : null;
      const quantity = Number(submitted.quantity);
      const itemName = String(menuItem?.name || submitted.itemName || "").trim().slice(0, 120);
      const unitPrice = Number(submitted.unitPrice);
      if (!itemName || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1000 ||
          !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1000000 ||
          (submitted.menuItemId && !menuItem)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "يوجد صنف غير صالح أو كمية أو سعر غير صحيح." });
      }
      items.push({
        ...(menuItem ? { menuItemId: String(menuItem.id) } : {}),
        itemName,
        category: String(menuItem?.category || submitted.category || "بيع يدوي").trim().slice(0, 80),
        note: String(submitted.note || "").trim().slice(0, 240),
        quantity,
        unitPrice,
        total: Math.round(quantity * unitPrice * 100) / 100
      });
    }
    const amount = Math.round(items.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
    const id = crypto.randomUUID();
    // Keep cashier invoice numbers short: BR- followed by four random uppercase letters/digits.
    // Check completed and open orders before accepting a code to avoid collisions.
    let invoiceNo = linkedDraft?.invoiceNo || "";
    if (!invoiceNo) {
      const usedInvoiceNumbers = new Set((Array.isArray(payload.transactions) ? payload.transactions : []).map(item => String(item?.invoiceNo || "").toUpperCase()));
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const code = Array.from({ length: 4 }, () => "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[crypto.randomInt(36)]).join("");
        const candidate = "BR-" + code;
        if (usedInvoiceNumbers.has(candidate)) continue;
        const duplicate = await client.query("SELECT 1 FROM bella_cashier_open_invoices WHERE invoice_no = $1 LIMIT 1", [candidate]);
        if (!duplicate.rowCount) { invoiceNo = candidate; break; }
      }
      if (!invoiceNo) throw new Error("تعذر إنشاء رقم فاتورة فريد، حاول مرة أخرى.");
    }
    const createdAt = linkedDraft?.createdAt || new Date().toISOString();
    const sale = {
      id, type: "income", status: "مكتملة", cashierOrder: true, date, createdAt, completedAt: new Date().toISOString(), paymentMethod: String(body.paymentMethod),
      desc: String(body.desc || "فاتورة بيع عبر رابط الكاشير").trim().slice(0, 240),
      tableNumber: String(body.tableNumber || "").trim().slice(0, 20),
      category: items.length === 1 ? items[0].itemName : "فاتورة متعددة الأصناف",
      itemName: items.length === 1 ? items[0].itemName : "عدة أصناف",
      menuCategory: items.length === 1 ? items[0].category : "متعدد",
      items, amount, invoiceNo, stockConsumption: {},
      ...(linkedDraft?.source ? { source: linkedDraft.source } : {}),
      ...(linkedDraft?.tableId ? { tableId: linkedDraft.tableId } : {})
    };

    const preserveLinkedOperations = Boolean(linkedDraft && orderFingerprint(linkedDraft) === orderFingerprint(sale));
    if (preserveLinkedOperations) {
      sale.kitchenStatus = linkedDraft.kitchenStatus || "new";
      if (Array.isArray(linkedDraft.operations)) sale.operations = linkedDraft.operations;
      if (linkedDraft.kitchenPreparedAt) sale.kitchenPreparedAt = linkedDraft.kitchenPreparedAt;
      if (linkedDraft.baristaCycleCompletedAt) sale.baristaCycleCompletedAt = linkedDraft.baristaCycleCompletedAt;
    } else {
      sale.kitchenStatus = "new";
    }

    if (status === "open") {
      const draftId = body.draftId ? String(body.draftId) : id;
      const existing = body.draftId
        ? await client.query("SELECT invoice_no, payload FROM bella_cashier_open_invoices WHERE id = $1 AND owner_key = $2 AND payload->>'status' = 'open' FOR UPDATE", [draftId, ownerKey])
        : { rows: [] };
      if (body.draftId && !existing.rowCount) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "الطلب المفتوح غير موجود أو لم يعد متاحًا للحفظ." });
      }
      const priorPayload = existing.rows[0]?.payload || linkedDraft || null;
      const draftInvoiceNo = existing.rows[0]?.invoice_no || priorPayload?.invoiceNo || invoiceNo;
      const createdAt = priorPayload?.createdAt || new Date().toISOString();
      const draft = {
        ...(priorPayload || {}),
        id: draftId, status: "open", invoiceNo: draftInvoiceNo, date, createdAt,
        paymentMethod: String(body.paymentMethod), tableNumber: sale.tableNumber,
        desc: sale.desc, items, amount, updatedAt: new Date().toISOString(),
        ...(priorPayload?.source === "qr-table" ? { kitchenStatus: "new" } : {})
      };
      if (priorPayload && orderFingerprint(priorPayload) !== orderFingerprint(draft)) {
        delete draft.operations;
        delete draft.baristaCycleCompletedAt;
        delete draft.kitchenPreparedAt;
        draft.kitchenStatus = "new";
      }
      await client.query("INSERT INTO bella_cashier_open_invoices (id, owner_key, invoice_no, payload, updated_at) VALUES ($1, $2, $3, $4::jsonb, now()) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, invoice_no = EXCLUDED.invoice_no, updated_at = now()", [draftId, ownerKey, draftInvoiceNo, JSON.stringify(draft)]);
      const auditResult = await client.query("SELECT payload, has_changes FROM bella_cashier_order_audit WHERE order_id = $1 FOR UPDATE", [draftId]);
      const priorAudit = auditResult.rows[0]?.payload || {};
      const actualChanges = priorPayload ? describeOrderChanges(priorAudit.current || priorPayload.current || priorPayload.original || priorPayload, draft) : [];
      const changed = actualChanges.length > 0;
      const events = Array.isArray(priorAudit.events) ? priorAudit.events.slice() : [];
      if (changed) events.push({ at: new Date().toISOString(), action: "تعديل الطلب", changes: actualChanges });
      const hasChanges = Boolean(auditResult.rows[0]?.has_changes || changed);
      const auditPayload = {
        ...priorAudit, orderId: draftId, invoiceNo: draftInvoiceNo, status: "open", hasChanges,
        original: priorAudit.original || priorPayload || draft, current: draft, events,
        updatedAt: new Date().toISOString()
      };
      await client.query(
        "INSERT INTO bella_cashier_order_audit (order_id, invoice_no, payload, has_changes, updated_at) VALUES ($1, $2, $3::jsonb, $4, now()) ON CONFLICT (order_id) DO UPDATE SET invoice_no = EXCLUDED.invoice_no, payload = EXCLUDED.payload, has_changes = EXCLUDED.has_changes, updated_at = now()",
        [draftId, draftInvoiceNo, JSON.stringify(auditPayload), hasChanges]
      );
      await client.query("COMMIT");
      limit.count += 1; attempts.set(ip, limit);
      return res.status(201).json({ ok: true, id: draftId, invoiceNo: draftInvoiceNo, amount, status: "open", createdAt });
    }

    // Apply the same recipe-based stock consumption used by the main sales form.
    const inventoryItems = Array.isArray(payload.inventoryItems) ? payload.inventoryItems : [];
    const inventoryMovements = Array.isArray(payload.inventoryMovements) ? payload.inventoryMovements : [];
    const recipes = payload.menuRecipes && typeof payload.menuRecipes === "object" ? payload.menuRecipes : {};
    const grouped = {};
    items.forEach(line => { if (line.menuItemId) grouped[line.menuItemId] = (grouped[line.menuItemId] || 0) + line.quantity; });
    const unitFactor = (unit, stockUnit) => {
      const u = String(unit || "").replace(/\\s/g, "").toLowerCase();
      const st = String(stockUnit || "").replace(/\\s/g, "").toLowerCase();
      const grams = ["جرام", "غرام", "جم", "g"], kgs = ["كجم", "كيلو", "كيلوجرام", "kg"];
      const mls = ["مل", "ملليلتر", "ml"], liters = ["لتر", "l"];
      if ((grams.includes(u) || kgs.includes(u)) && (grams.includes(st) || kgs.includes(st))) return (kgs.includes(u) ? 1000 : 1) / (kgs.includes(st) ? 1000 : 1);
      if ((mls.includes(u) || liters.includes(u)) && (mls.includes(st) || liters.includes(st))) return (liters.includes(u) ? 1000 : 1) / (liters.includes(st) ? 1000 : 1);
      if (["حبة", "عدد", "قطعة", "عبوة"].includes(u) && ["حبة", "عدد", "قطعة", "عبوة"].includes(st)) return 1;
      return u === st ? 1 : null;
    };
    const consume = (item, quantity) => {
      item.batches = Array.isArray(item.batches) ? item.batches : [];
      const tracked = item.batches.reduce((sum, batch) => sum + Number(batch.quantity || 0), 0);
      const untracked = Math.max(0, Number(item.stock || 0) - tracked);
      if (untracked > 0) item.batches.push({ quantity: untracked, expiryDate: "" });
      item.batches.sort((a, b) => String(a.expiryDate || "9999-12-31").localeCompare(String(b.expiryDate || "9999-12-31")));
      let left = quantity;
      for (const batch of item.batches) {
        if (left <= 0) break;
        const take = Math.min(left, Number(batch.quantity || 0));
        batch.quantity = Number(batch.quantity || 0) - take;
        left -= take;
      }
      item.batches = item.batches.filter(batch => Number(batch.quantity || 0) > 0.000001);
      item.stock = Math.max(0, Number(item.stock || 0) - quantity);
    };
    for (const [menuId, quantity] of Object.entries(grouped)) {
      const parts = recipes[menuId];
      if (!Array.isArray(parts) || !parts.length || payload.menuRecipeStatus?.[menuId] === "draft" || quantity <= 0) continue;
      for (const part of parts) {
        const item = inventoryItems.find(x => x.id === part.inventoryItemId);
        const factor = item ? unitFactor(part.unit, item.unit) : null;
        if (!item || factor === null) continue;
        const required = Number(part.quantity) * factor * quantity;
        if (!(required > 0)) continue;
        const deducted = Math.min(Number(item.stock || 0), required);
        if (deducted > 0) consume(item, deducted);
        inventoryMovements.push({
          id: crypto.randomUUID(), itemId: item.id, type: "صرف مبيعات",
          quantity: deducted, expectedQuantity: required,
          shortage: Math.max(0, required - deducted), date,
          reason: "استهلاك مبيعات " + invoiceNo + " — " + (items.find(x => x.menuItemId === menuId)?.itemName || menuId)
        });
      }
      sale.stockConsumption[menuId] = true;
    }

    // Automatically create one expense per external ready-food supplier for this completed invoice.
    const recipeMeta = payload.menuRecipeMeta && typeof payload.menuRecipeMeta === "object" ? payload.menuRecipeMeta : {};
    const supplierLines = new Map();
    for (const [menuId, quantity] of Object.entries(grouped)) {
      const meta = recipeMeta[menuId] || {};
      const supplierName = String(meta.readySource || "");
      if (meta.productType !== "ready" || !["مطعم وشنه", "مطعم هلا كباب"].includes(supplierName) || !(quantity > 0)) continue;
      const discountPercent = Number(meta.supplierDiscountPercent ?? (supplierName === "مطعم وشنه" ? 20 : 25));
      if (!(discountPercent > 0 && discountPercent < 100)) continue;
      const sourceLine = items.find(item => String(item.menuItemId || "") === String(menuId));
      const sourceUnitPrice = Number(sourceLine?.unitPrice ?? meta.readyUnitPrice ?? 0);
      if (!(sourceUnitPrice > 0)) continue;
      const unitPrice = Math.round(sourceUnitPrice * (1 - discountPercent / 100) * 100) / 100;
      const lineAmount = Math.round(quantity * unitPrice * 100) / 100;
      if (!supplierLines.has(supplierName)) supplierLines.set(supplierName, []);
      supplierLines.get(supplierName).push({
        description: String(meta.readyItemName || sourceLine?.itemName || "صنف مأكولات"),
        quantity, unitPrice, total: lineAmount,
        menuItemId: String(meta.readyMenuItemId || menuId),
        sourceMenuItemId: String(menuId),
        sourceUnitPrice,
        supplierDiscountPercent: discountPercent
      });
    }
    const readyExpenses = [];
    for (const [supplierName, lines] of supplierLines.entries()) {
      const suffix = supplierName === "مطعم وشنه" ? "weshna" : "hala-kebab";
      const expenseId = "ready-settlement-" + String(sale.id) + "-" + suffix;
      const expenseAmount = Math.round(lines.reduce((sum, item) => sum + Number(item.total || 0), 0) * 100) / 100;
      const priorExpense = (Array.isArray(payload.transactions) ? payload.transactions : []).find(item => String(item?.id || "") === expenseId);
      const discountPercent = Number(lines[0]?.supplierDiscountPercent || 0);
      const expense = {
        ...(priorExpense || {}),
        id: expenseId, type: "expense", date,
        createdAt: priorExpense?.createdAt || new Date().toISOString(),
        category: "مصروفات تشغيلية – مطاعم متعاونة",
        paymentMethod: "نقدي", fundingSource: "إيراد المبيعات",
        restaurantName: supplierName,
        desc: "فاتورة " + invoiceNo + " — طاولة " + (sale.tableNumber || "غير محددة") + " — الطلب " + (sale.desc || invoiceNo) + " — تسوية مأكولات " + supplierName + " (خصم مورد " + discountPercent + "%)",
        items: lines, subtotal: expenseAmount, discountAmount: 0, amount: expenseAmount,
        readySettlement: true, readySettlementMode: "invoice", sourceSaleId: sale.id,
        sourceMenuItemIds: lines.map(item => item.sourceMenuItemId),
        supplierDiscountPercent: discountPercent
      };
      readyExpenses.push(expense);
      sale.readyExpenseSettlements = sale.readyExpenseSettlements || {};
      lines.forEach(item => { sale.readyExpenseSettlements[item.sourceMenuItemId] = expenseId; });
      if (supplierName === "مطعم وشنه") sale.readyExpenseSettlementId = expenseId;
    }
    // Automatically route any "بقشيش" line on the sales invoice to operating expenses.
    // The stable invoice-based ID makes retries idempotent and prevents duplicate tip expenses.
    const tipLines = items.filter(item => /بقشيش|\\btip\\b/i.test(String(item.itemName || "") + " " + String(item.category || "")));
    const tipAmount = Math.round(tipLines.reduce((sum, item) => sum + Number(item.total || 0), 0) * 100) / 100;
    const tipExpense = tipAmount > 0 ? {
      id: "invoice-tip-" + String(sale.id),
      type: "expense",
      date,
      createdAt: sale.completedAt,
      category: "صرف بقشيش",
      paymentMethod: "نقدي",
      fundingSource: "إيراد المبيعات",
      desc: "صرف بقشيش تلقائي من فاتورة " + invoiceNo + " — طاولة " + (sale.tableNumber || "غير محددة"),
      notes: "تم إنشاء المصروف تلقائياً من صنف البقشيش داخل فاتورة المبيعات.",
      tipAmount,
      amount: tipAmount,
      items: tipLines.map(item => ({
        description: item.itemName,
        itemName: item.itemName,
        quantity: Number(item.quantity || 0),
        unitPrice: Number(item.unitPrice || 0),
        total: Number(item.total || 0)
      })),
      sourceSaleId: sale.id,
      automaticTipExpense: true
    } : null;
    if (body.draftId) await client.query("DELETE FROM bella_cashier_open_invoices WHERE id = $1 AND owner_key = $2", [String(body.draftId), ownerKey]);
    if (body.draftId && linkedDraft) {
      const priorAuditState = await client.query("SELECT has_changes FROM bella_cashier_order_audit WHERE order_id = $1", [String(body.draftId)]);
      if (Boolean(priorAuditState.rows[0]?.has_changes) || describeOrderChanges(linkedDraft, sale).length > 0) {
        sale.updatedAt = new Date().toISOString();
      }
    }
    sale.kitchenStatus = sale.kitchenStatus || "new";
    await client.query("INSERT INTO bella_operations_orders(id,invoice_no,payload,created_at,updated_at) VALUES($1,$2,$3::jsonb,now(),now()) ON CONFLICT(id) DO UPDATE SET payload=EXCLUDED.payload,updated_at=now()",[sale.id,sale.invoiceNo,JSON.stringify(sale)]);
    const nextTransactions = [...(Array.isArray(payload.transactions) ? payload.transactions : []), sale];
    for (const autoExpense of [...readyExpenses, ...(tipExpense ? [tipExpense] : [])]) {
      const existingExpenseIndex = nextTransactions.findIndex(item => String(item?.id || "") === String(autoExpense.id));
      if (existingExpenseIndex >= 0) nextTransactions[existingExpenseIndex] = autoExpense;
      else nextTransactions.push(autoExpense);
    }
    const updatedPayload = { ...payload, transactions: nextTransactions, inventoryItems, inventoryMovements };
    await client.query(
      "UPDATE bella_app_state SET payload = $1::jsonb, version = version + 1, updated_at = now() WHERE id = $2",
      [JSON.stringify(updatedPayload), "main"]
    );
    if (body.draftId) {
      const auditResult = await client.query("SELECT payload, has_changes FROM bella_cashier_order_audit WHERE order_id = $1 FOR UPDATE", [String(body.draftId)]);
      const priorAudit = auditResult.rows[0]?.payload || {};
      const actualChanges = linkedDraft ? describeOrderChanges(priorAudit.current || linkedDraft, sale) : [];
      const changedNow = actualChanges.length > 0;
      const events = Array.isArray(priorAudit.events) ? priorAudit.events.slice() : [];
      if (changedNow) events.push({ at: new Date().toISOString(), action: "تعديل قبل الإكمال", changes: actualChanges });
      const hasChanges = Boolean(auditResult.rows[0]?.has_changes || changedNow);
      const auditPayload = {
        ...priorAudit, orderId: String(body.draftId), invoiceNo, status: "completed", hasChanges,
        original: priorAudit.original || linkedDraft || sale, current: sale, events,
        completedAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      };
      await client.query(
        "INSERT INTO bella_cashier_order_audit (order_id, invoice_no, payload, has_changes, updated_at) VALUES ($1, $2, $3::jsonb, $4, now()) ON CONFLICT (order_id) DO UPDATE SET invoice_no = EXCLUDED.invoice_no, payload = EXCLUDED.payload, has_changes = EXCLUDED.has_changes, updated_at = now()",
        [String(body.draftId), invoiceNo, JSON.stringify(auditPayload), hasChanges]
      );
    }
    await client.query("COMMIT");
    limit.count += 1;
    attempts.set(ip, limit);
    return res.status(201).json({ ok: true, invoiceNo, amount, itemCount: items.length, createdAt });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    console.error("Bella cashier sale API error:", error);
    return res.status(500).json({ error: "تعذر تسجيل الفاتورة. حاول مرة أخرى." });
  } finally {
    client.release();
  }
};
