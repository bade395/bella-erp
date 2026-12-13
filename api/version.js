const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });

  try {
    const db = getPool();
    const result = await db.query(
      "SELECT version, updated_at FROM bella_app_state WHERE id = $1",
      ["main"]
    );
    const row = result.rows[0];
    return res.status(200).json({
      version: Number(row?.version || 0),
      updatedAt: row?.updated_at || null
    });
  } catch (error) {
    console.error("Bella version API error:", error);
    return res.status(500).json({ error: "تعذر التحقق من تحديثات البيانات." });
  }
};
