const { getPool } = require("../lib/db");
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const ownerKey = String(req.query?.ownerKey || "");
  if (!/^[0-9a-f-]{36}$/i.test(ownerKey)) return res.status(400).json({ error: "بيانات سجل الكاشير غير صحيحة." });
  try {
    const result = await getPool().query("SELECT payload->'cashierOpenInvoices' AS invoices FROM bella_app_state WHERE id = $1", ["main"]);
    if (!result.rowCount) return res.status(503).json({ error: "سجل الفواتير غير متاح حالياً." });
    const invoices = Array.isArray(result.rows[0].invoices) ? result.rows[0].invoices : [];
    return res.status(200).json({ invoices: invoices.filter(x => x && x.ownerKey === ownerKey && x.status === "open").map(({ ownerKey: _owner, ...invoice }) => invoice) });
  } catch (error) {
    console.error("Bella cashier invoices API error:", error);
    return res.status(500).json({ error: "تعذر تحميل الفواتير المفتوحة." });
  }
};