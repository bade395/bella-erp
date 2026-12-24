const { getPool } = require("../lib/db");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  try {
    const result = await getPool().query(
      "SELECT payload->'menuItems' AS menu_items FROM bella_app_state WHERE id = $1",
      ["main"]
    );
    if (!result.rowCount) return res.status(503).json({ error: "قائمة المنيو غير متاحة حالياً." });
    const items = Array.isArray(result.rows[0].menu_items) ? result.rows[0].menu_items : [];
    return res.status(200).json({
      items: items
        .filter(item => item && item.id && item.name && Number.isFinite(Number(item.price)) && Number(item.price) >= 0)
        .map(item => ({
          id: String(item.id), name: String(item.name), category: String(item.category || ""),
          price: Number(item.price), menuSection: item.menuSection === "foods" ? "foods" : "bellaRose",
          ...(typeof item.description === "string" ? { description: item.description } : {}),
          ...(typeof item.imageUrl === "string" ? { imageUrl: item.imageUrl } : {}),
          ...(typeof item.image === "string" ? { image: item.image } : {})
        }))
    });
  } catch (error) {
    console.error("Bella cashier menu API error:", error);
    return res.status(500).json({ error: "تعذر تحميل المنيو." });
  }
};
