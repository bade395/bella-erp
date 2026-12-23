const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    const db = getPool();
    await db.query("CREATE TABLE IF NOT EXISTS bella_cashier_open_invoices (id UUID PRIMARY KEY, owner_key UUID NOT NULL, invoice_no TEXT NOT NULL, payload JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    await db.query("CREATE TABLE IF NOT EXISTS bella_cashier_order_audit (order_id UUID PRIMARY KEY, invoice_no TEXT NOT NULL, payload JSONB NOT NULL, has_changes BOOLEAN NOT NULL DEFAULT false, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    if (req.method === "GET") {
      if (String(req.query?.audit || "") === "1") {
        if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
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
      }
      const result = await db.query("SELECT payload FROM bella_cashier_open_invoices ORDER BY updated_at DESC");
      return res.status(200).json({ invoices: result.rows.map(row => row.payload).filter(x => x && x.status === "open") });
    }
    if (req.method === "DELETE" && String(req.query?.audit || "") === "1") {
      if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
      const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(value => String(value || "")))] : [];
      if (ids.length) {
        if (ids.length > 200 || ids.some(id => !/^[0-9a-f-]{36}$/i.test(id))) {
          return res.status(400).json({ error: "قائمة السجلات المحددة غير صحيحة." });
        }
        const deleted = await db.query(
          "DELETE FROM bella_cashier_order_audit WHERE order_id = ANY($1::uuid[]) AND payload->>'status' <> 'open' RETURNING order_id",
          [ids]
        );
        return res.status(200).json({ ok: true, deletedCount: deleted.rowCount, deletedIds: deleted.rows.map(row => row.order_id) });
      }

      if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
      const auditId = String(req.query?.id || "");
      if (!/^[0-9a-f-]{36}$/i.test(auditId)) {
        return res.status(400).json({ error: "رقم سجل الطلب غير صحيح." });
      }
      const deleted = await db.query("DELETE FROM bella_cashier_order_audit WHERE order_id = $1 RETURNING order_id", [auditId]);
      if (!deleted.rowCount) return res.status(404).json({ error: "سجل الطلب غير موجود أو سبق حذفه." });
      return res.status(200).json({ ok: true, deletedId: auditId });
    }
    if (req.method === "DELETE") {
      const id = String(req.query?.id || "");
      const ownerKey = String(req.query?.ownerKey || "");
      if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(ownerKey)) {
        return res.status(400).json({ error: "بيانات الطلب غير صحيحة." });
      }
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        const open = await client.query(
          "SELECT payload, invoice_no FROM bella_cashier_open_invoices WHERE id = $1 AND owner_key = $2 AND payload->>'status' = 'open' FOR UPDATE",
          [id, ownerKey]
        );
        if (!open.rowCount) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "الطلب المفتوح غير موجود أو سبق إلغاؤه." });
        }
        const current = open.rows[0].payload || {};
        const auditResult = await client.query("SELECT payload, has_changes FROM bella_cashier_order_audit WHERE order_id = $1 FOR UPDATE", [id]);
        const prior = auditResult.rows[0]?.payload || {};
        const events = Array.isArray(prior.events) ? prior.events.slice() : [];
        events.push({ at: new Date().toISOString(), action: "إلغاء الطلب من الكاشير", changes: [] });
        const auditPayload = {
          ...prior, orderId: id, invoiceNo: open.rows[0].invoice_no || current.invoiceNo || "",
          status: "cancelled", hasChanges: Boolean(auditResult.rows[0]?.has_changes),
          original: prior.original || current, current, events,
          cancelledAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        };
        await client.query(
          "INSERT INTO bella_cashier_order_audit (order_id, invoice_no, payload, has_changes, updated_at) VALUES ($1, $2, $3::jsonb, $4, now()) ON CONFLICT (order_id) DO UPDATE SET invoice_no = EXCLUDED.invoice_no, payload = EXCLUDED.payload, has_changes = EXCLUDED.has_changes, updated_at = now()",
          [id, auditPayload.invoiceNo, JSON.stringify(auditPayload), auditPayload.hasChanges]
        );
        await client.query("DELETE FROM bella_cashier_open_invoices WHERE id = $1 AND owner_key = $2", [id, ownerKey]);
        await client.query("COMMIT");
        return res.status(200).json({ ok: true, cancelledId: id });
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally {
        client.release();
      }
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    console.error("Bella cashier invoices API error:", error);
    return res.status(500).json({ error: req.method === "DELETE" ? "تعذر إلغاء الطلب المفتوح." : "تعذر تحميل الطلبات المفتوحة." });
  }
};
