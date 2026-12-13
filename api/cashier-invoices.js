const { getPool } = require("../lib/db");
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    await getPool().query("CREATE TABLE IF NOT EXISTS bella_cashier_open_invoices (id UUID PRIMARY KEY, owner_key UUID NOT NULL, invoice_no TEXT NOT NULL, payload JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    if (req.method === "GET") {
      const result = await getPool().query("SELECT payload FROM bella_cashier_open_invoices ORDER BY updated_at DESC");
      return res.status(200).json({ invoices: result.rows.map(row => row.payload).filter(x => x && x.status === "open") });
    }
    if (req.method === "DELETE") {
      const id = String(req.query?.id || "");
      const ownerKey = String(req.query?.ownerKey || "");
      if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(ownerKey)) {
        return res.status(400).json({ error: "بيانات الطلب غير صحيحة." });
      }
      const result = await getPool().query(
        "DELETE FROM bella_cashier_open_invoices WHERE id = $1 AND owner_key = $2 AND payload->>'status' = 'open' RETURNING id",
        [id, ownerKey]
      );
      if (!result.rowCount) return res.status(404).json({ error: "الطلب المفتوح غير موجود أو سبق إلغاؤه." });
      return res.status(200).json({ ok: true, cancelledId: id });
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    console.error("Bella cashier invoices API error:", error);
    return res.status(500).json({ error: req.method === "DELETE" ? "تعذر إلغاء الطلب المفتوح." : "تعذر تحميل الطلبات المفتوحة." });
  }
};
