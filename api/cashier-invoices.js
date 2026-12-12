const { getPool } = require("../lib/db");
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  try {
    await getPool().query("CREATE TABLE IF NOT EXISTS bella_cashier_open_invoices (id UUID PRIMARY KEY, owner_key UUID NOT NULL, invoice_no TEXT NOT NULL, payload JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    const result = await getPool().query("SELECT payload FROM bella_cashier_open_invoices ORDER BY updated_at DESC");
    return res.status(200).json({ invoices: result.rows.map(row => row.payload).filter(x => x && x.status === "open") });
  } catch (error) {
    console.error("Bella cashier invoices API error:", error);
    return res.status(500).json({ error: "تعذر تحميل الفواتير المفتوحة." });
  }
};