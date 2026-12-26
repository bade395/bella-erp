const crypto = require("crypto");
const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");

function publicInvoice(sale) {
  const items = Array.isArray(sale.items) ? sale.items : [];
  return {
    invoiceNo: String(sale.invoiceNo || "—"),
    date: String(sale.date || ""),
    createdAt: sale.createdAt || sale.completedAt || null,
    paymentMethod: String(sale.paymentMethod || "—"),
    tableNumber: String(sale.tableNumber || ""),
    desc: String(sale.desc || ""),
    status: String(sale.status || "مكتملة"),
    updatedAt: sale.updatedAt || sale.modifiedAt || sale.lastModifiedAt || null,
    subtotal: Number(sale.subtotal ?? items.reduce((sum, item) => sum + Number(item.total || Number(item.quantity || 0) * Number(item.unitPrice || 0)), 0)),
    discountAmount: Number(sale.discountAmount || 0),
    amount: Number(sale.amount || 0),
    items: items.map(item => ({
      itemName: String(item.itemName || "صنف"),
      quantity: Number(item.quantity || 0),
      unitPrice: Number(item.unitPrice || 0),
      total: Number(item.total ?? Number(item.quantity || 0) * Number(item.unitPrice || 0))
    }))
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  try {
    const db = getPool();
    await db.query("CREATE TABLE IF NOT EXISTS bella_public_invoice_tokens (token TEXT PRIMARY KEY, invoice_id TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now())");

    if (req.method === "POST") {
      if (!verifySession(req)) return res.status(401).json({ error: "يجب تسجيل الدخول إلى النظام لإنشاء رمز الفاتورة." });
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const invoiceId = String(body?.invoiceId || "").trim();
      if (!invoiceId || invoiceId.length > 100) return res.status(400).json({ error: "رقم الفاتورة غير صحيح." });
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

    if (req.method === "GET") {
      const token = String(req.query?.t || "").trim();
      if (!/^[a-f0-9]{64}$/.test(token)) return res.status(404).json({ error: "رابط الفاتورة غير صالح أو غير متاح." });
      const tokenRow = await db.query("SELECT invoice_id FROM bella_public_invoice_tokens WHERE token = $1", [token]);
      if (!tokenRow.rowCount) return res.status(404).json({ error: "الفاتورة غير متاحة أو تم حذفها." });
      const state = await db.query("SELECT payload FROM bella_app_state WHERE id = $1", ["main"]);
      const transactions = Array.isArray(state.rows[0]?.payload?.transactions) ? state.rows[0].payload.transactions : [];
      const sale = transactions.find(item => String(item?.id || "") === String(tokenRow.rows[0].invoice_id) && item?.type === "income");
      if (!sale) return res.status(404).json({ error: "الفاتورة غير متاحة أو تم حذفها." });
      return res.status(200).json({ invoice: publicInvoice(sale) });
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    console.error("Bella public invoice verification error:", error);
    return res.status(500).json({ error: "تعذر تحميل بيانات الفاتورة حالياً." });
  }
};
