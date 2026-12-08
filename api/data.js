const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");

const emptyState = () => ({ transactions: [], staff: [], suppliers: [], menuItems: [], attendance: {}, managerPlan: { completed: {}, notes: "" } });
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
  if (req.method !== "GET" && req.method !== "PUT") return res.status(405).json({ error: "Method not allowed" });
  try {
    const db = getPool();
    if (req.method === "GET") {
      const result = await db.query("SELECT payload, version, updated_at FROM bella_app_state WHERE id = $1", ["main"]);
      if (!result.rowCount) return res.status(200).json({ data: emptyState(), empty: true, version: 0 });
      return res.status(200).json({ data: result.rows[0].payload, empty: false, version: Number(result.rows[0].version), updatedAt: result.rows[0].updated_at });
    }
    const raw = req.body;
    const body = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!body || typeof body !== "object" || Array.isArray(body)) return res.status(400).json({ error: "Invalid data" });
    const payload = {
      transactions: Array.isArray(body.transactions) ? body.transactions : [],
      staff: Array.isArray(body.staff) ? body.staff : [],
      suppliers: Array.isArray(body.suppliers) ? body.suppliers : [],
      menuItems: Array.isArray(body.menuItems) ? body.menuItems : [],
      attendance: body.attendance && typeof body.attendance === "object" && !Array.isArray(body.attendance) ? body.attendance : {},
      managerPlan: body.managerPlan && typeof body.managerPlan === "object" && !Array.isArray(body.managerPlan) ? {
        completed: body.managerPlan.completed && typeof body.managerPlan.completed === "object" && !Array.isArray(body.managerPlan.completed) ? body.managerPlan.completed : {},
        notes: typeof body.managerPlan.notes === "string" ? body.managerPlan.notes.slice(0, 20000) : ""
      } : { completed: {}, notes: "" }
    };
    if (Buffer.byteLength(JSON.stringify(payload), "utf8") > 2 * 1024 * 1024) return res.status(413).json({ error: "Data exceeds 2 MB" });
    const result = await db.query(
      "INSERT INTO bella_app_state (id, payload) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, version = bella_app_state.version + 1, updated_at = now() RETURNING version, updated_at",
      ["main", JSON.stringify(payload)]
    );
    return res.status(200).json({ ok: true, version: Number(result.rows[0].version), updatedAt: result.rows[0].updated_at });
  } catch (error) {
    console.error("Bella data API error:", error);
    return res.status(500).json({ error: "تعذر حفظ البيانات على الخادم." });
  }
};
