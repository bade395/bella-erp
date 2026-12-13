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
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
  res.setHeader("CDN-Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  res.setHeader("Vary", "Origin");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  try {
    const db = getPool();
    const result = await db.query("SELECT payload, version, updated_at FROM bella_app_state WHERE id = $1", ["main"]);
    const row = result.rows[0] || {};
    const etag = `"bella-menu-${Number(row.version || 0)}-${row.updated_at ? new Date(row.updated_at).getTime() : 0}"`;
    res.setHeader("ETag", etag);
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
    const payload = row.payload || {};
    const items = Array.isArray(payload.menuItems) ? payload.menuItems : [];
    // QR menu intentionally excludes the five beverage groups requested for this standalone menu.
    const excludedCategoryTerms = [
      "المشروبات الغازية",
      "موهيتو",
      "كوكتيل",
      "العصائر الطازجة",
      "المشروبات الساخنة",
      "القهوة الباردة",
      "قهوة مثلجة"
    ];
    const menuItems = items
      .filter(item => item && typeof item.name === "string" && item.name.trim())
      .filter(item => !excludedCategoryTerms.some(term => String(item.category || "").includes(term)))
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
