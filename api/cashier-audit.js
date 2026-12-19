const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
  try {
    const db = getPool();
    await db.query("CREATE TABLE IF NOT EXISTS bella_cashier_open_invoices (id UUID PRIMARY KEY, owner_key UUID NOT NULL, invoice_no TEXT NOT NULL, payload JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    await db.query("CREATE TABLE IF NOT EXISTS bella_cashier_order_audit (order_id UUID PRIMARY KEY, invoice_no TEXT NOT NULL, payload JSONB NOT NULL, has_changes BOOLEAN NOT NULL DEFAULT false, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    const [auditResult, openResult] = await Promise.all([
      db.query("SELECT payload FROM bella_cashier_order_audit ORDER BY updated_at DESC"),
      db.query("SELECT id, invoice_no, payload, updated_at FROM bella_cashier_open_invoices WHERE payload->>'status' = 'open' ORDER BY updated_at DESC")
    ]);
    const records = auditResult.rows.map(row => row.payload).filter(Boolean);
    const known = new Set(records.map(record => String(record.orderId || "")));
    for (const row of openResult.rows) {
      if (known.has(String(row.id))) continue;
      const current = row.payload || {};
      records.push({
        orderId: row.id, invoiceNo: row.invoice_no || current.invoiceNo || "", status: "open",
        hasChanges: false, original: current, current, events: [], updatedAt: row.updated_at
      });
    }
    records.sort((a, b) => String(b.updatedAt || b.completedAt || b.cancelledAt || "").localeCompare(String(a.updatedAt || a.completedAt || a.cancelledAt || "")));
    return res.status(200).json({ records });
  } catch (error) {
    console.error("Bella cashier audit API error:", error);
    return res.status(500).json({ error: "تعذر تحميل سجل طلبات الكاشير." });
  }
};
