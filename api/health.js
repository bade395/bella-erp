const { getPool } = require("../lib/db");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "GET") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!process.env.DATABASE_URL) {
    return res.status(503).json({ ok: false, database: "not_configured", error: "DATABASE_URL is not configured" });
  }
  try {
    const pool = getPool();
    const result = await pool.query(
      "SELECT 1 AS connected, to_regclass('public.bella_app_state') IS NOT NULL AS state_table_ready"
    );
    return res.status(200).json({
      ok: true,
      database: "connected",
      stateTable: result.rows[0]?.state_table_ready ? "ready" : "missing"
    });
  } catch (error) {
    console.error("Bella Neon health check failed:", error);
    return res.status(503).json({
      ok: false,
      database: "unavailable",
      error: "Neon connection or application state table check failed"
    });
  }
};
