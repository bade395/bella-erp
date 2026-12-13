const { getPool } = require("../lib/db");

const allowedOrigin = "https://washna-qr-menu.vercel.app";

module.exports = async function handler(req, res) {
  const origin = req.headers.origin || "";
  if (origin === allowedOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  res.setHeader("CDN-Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  try {
    const db = getPool();
    const result = await db.query("SELECT payload, version, updated_at FROM bella_app_state WHERE id = $1", ["main"]);
    const payload = result.rows[0]?.payload || {};
    const items = Array.isArray(payload.menuItems) ? payload.menuItems : [];
    const menuItems = items
      .filter(item => item && typeof item.name === "string" && item.name.trim())
      .map(item => ({
        id: String(item.id || ""),
        name: item.name.trim(),
        category: String(item.category || "أصناف متنوعة").trim(),
        price: Number(item.price) || 0,
        ...(typeof item.description === "string" ? { description: item.description } : {}),
        ...(typeof item.image === "string" ? { image: item.image } : {}),
        ...(typeof item.imageUrl === "string" ? { imageUrl: item.imageUrl } : {})
      }));

    return res.status(200).json({
      source: "Bella ERP",
      version: Number(result.rows[0]?.version || 0),
      updatedAt: result.rows[0]?.updated_at || null,
      count: menuItems.length,
      menuItems
    });
  } catch (error) {
    console.error("Bella public menu API error:", error);
    return res.status(500).json({ error: "تعذر تحميل منيو Bella Rose" });
  }
};
