const crypto = require("crypto");
const { getPool } = require("../lib/db");

const attempts = new Map();
const allowedPayments = new Set(["نقدي", "مدى", "تحويل بنكي", "بطاقة ائتمانية", "تطبيق توصيل"]);

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const now = Date.now();
  const limit = attempts.get(ip) || { count: 0, resetAt: now + 10 * 60 * 1000 };
  if (now > limit.resetAt) { limit.count = 0; limit.resetAt = now + 10 * 60 * 1000; }
  if (limit.count >= 60) return res.status(429).json({ error: "تم تجاوز عدد التسجيلات المسموح به مؤقتاً. حاول بعد قليل." });

  const body = typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch { return null; } })() : req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) return res.status(400).json({ error: "بيانات الفاتورة غير صحيحة." });
  const date = String(body.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + "T00:00:00Z"))) {
    return res.status(400).json({ error: "تاريخ البيع غير صحيح." });
  }
  if (!allowedPayments.has(String(body.paymentMethod || ""))) return res.status(400).json({ error: "طريقة الدفع غير صحيحة." });
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 30) {
    return res.status(400).json({ error: "أضف صنفاً واحداً على الأقل، وبحد أقصى 30 صنفاً." });
  }

  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const state = await client.query("SELECT payload FROM bella_app_state WHERE id = $1 FOR UPDATE", ["main"]);
    if (!state.rowCount) {
      await client.query("ROLLBACK");
      return res.status(503).json({ error: "النظام غير جاهز لاستقبال المبيعات حالياً." });
    }
    const payload = state.rows[0].payload || {};
    const menu = Array.isArray(payload.menuItems) ? payload.menuItems : [];
    const items = [];
    for (const submitted of body.items) {
      const menuItem = menu.find(item => item && String(item.id) === String(submitted.menuItemId || ""));
      const quantity = Number(submitted.quantity);
      if (!menuItem || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1000) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "يوجد صنف غير صالح أو كمية غير صحيحة. حدّث المنيو وحاول مرة أخرى." });
      }
      const unitPrice = Number(menuItem.price);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "سعر أحد الأصناف غير صالح في المنيو." });
      }
      items.push({
        menuItemId: String(menuItem.id),
        itemName: String(menuItem.name),
        category: String(menuItem.category || "أصناف المنيو"),
        quantity,
        unitPrice,
        total: Math.round(quantity * unitPrice * 100) / 100
      });
    }
    const amount = Math.round(items.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
    const id = crypto.randomUUID();
    const invoiceNo = "BR-" + Date.now() + "-" + crypto.randomBytes(2).toString("hex").toUpperCase();
    const sale = {
      id, type: "income", date, paymentMethod: String(body.paymentMethod),
      desc: "فاتورة بيع عبر رابط الكاشير",
      category: items.length === 1 ? items[0].itemName : "فاتورة متعددة الأصناف",
      itemName: items.length === 1 ? items[0].itemName : "عدة أصناف",
      menuCategory: items.length === 1 ? items[0].category : "متعدد",
      items, amount, invoiceNo, stockConsumption: {}
    };
    await client.query(
      "UPDATE bella_app_state SET payload = jsonb_set(COALESCE(payload, '{}'::jsonb), '{transactions}', COALESCE(payload->'transactions', '[]'::jsonb) || $1::jsonb, true), version = version + 1, updated_at = now() WHERE id = $2",
      [JSON.stringify([sale]), "main"]
    );
    await client.query("COMMIT");
    limit.count += 1;
    attempts.set(ip, limit);
    return res.status(201).json({ ok: true, invoiceNo, amount, itemCount: items.length });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    console.error("Bella cashier sale API error:", error);
    return res.status(500).json({ error: "تعذر تسجيل الفاتورة. حاول مرة أخرى." });
  } finally {
    client.release();
  }
};
