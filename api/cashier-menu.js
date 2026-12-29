const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");
const crypto = require("crypto");

const ASSET_BASE = "https://bella-menu-assets.pages.dev/assets/menu/";
const DB_PREFIX = "db_";

module.exports = async function handler(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!["GET", "POST", "DELETE"].includes(req.method)) return res.status(405).json({ error: "Method not allowed" });
  try {
    if (req.method === "POST") {
      if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const itemId = String(body?.itemId || "").trim();
      const fileName = String(body?.fileName || "menu-item.webp").trim().slice(0, 180);
      const mimeType = String(body?.mimeType || "").toLowerCase();
      const encoded = String(body?.data || "").replace(/^data:[^;]+;base64,/, "");
      if (!itemId || !encoded) return res.status(400).json({ error: "بيانات الصورة غير مكتملة." });
      if (!["image/webp", "image/jpeg", "image/png", "image/avif"].includes(mimeType)) return res.status(415).json({ error: "يسمح بصور WEBP وJPG وPNG وAVIF فقط." });
      const buffer = Buffer.from(encoded, "base64");
      if (!buffer.length || buffer.length > 4 * 1024 * 1024) return res.status(413).json({ error: "الحد الأقصى لحجم الصورة بعد الضغط 4 ميجابايت." });
      const fileId = DB_PREFIX + crypto.randomUUID();
      await getPool().query(
        "INSERT INTO bella_menu_image_files (id, mime_type, file_size, file_data) VALUES ($1, $2, $3, $4)",
        [fileId, mimeType, buffer.length, buffer]
      );
      const oldFileId = String(body?.oldFileId || "");
      if (oldFileId.startsWith(DB_PREFIX)) {
        await getPool().query("DELETE FROM bella_menu_image_files WHERE id = $1", [oldFileId]);
      }
      const imageUrl = "/api/cashier-menu?image=" + encodeURIComponent(fileId);
      return res.status(201).json({ ok: true, fileId, imageUrl, fileName });
    }

    if (req.method === "DELETE") {
      if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const fileId = String(body?.fileId || "").trim();
      if (!fileId) return res.status(400).json({ error: "معرّف الصورة غير صحيح." });
      if (fileId.startsWith(DB_PREFIX)) {
        await getPool().query("DELETE FROM bella_menu_image_files WHERE id = $1", [fileId]);
      }
      return res.status(200).json({ ok: true });
    }

    const imageId = String(req.query?.image || "");
    if (imageId) {
      if (!imageId.startsWith(DB_PREFIX) || !/^db_[a-f0-9-]{36}$/i.test(imageId)) return res.status(400).end();
      const image = await getPool().query(
        "SELECT mime_type, file_data FROM bella_menu_image_files WHERE id = $1",
        [imageId]
      );
      if (!image.rowCount) return res.status(404).end();
      res.setHeader("Content-Type", image.rows[0].mime_type);
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("Content-Length", image.rows[0].file_data.length);
      return res.status(200).send(image.rows[0].file_data);
    }

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    const result = await getPool().query(
      "SELECT payload->'menuItems' AS menu_items, payload->'menuSections' AS menu_sections FROM bella_app_state WHERE id = $1",
      ["main"]
    );
    if (!result.rowCount) return res.status(503).json({ error: "قائمة المنيو غير متاحة حالياً." });
    const items = Array.isArray(result.rows[0].menu_items) ? result.rows[0].menu_items : [];
    const builtins = [{ id: "bellaRose", name: "بيلا روز · القسم الأساسي" }, { id: "foods", name: "المأكولات" }];
    const storedSections = Array.isArray(result.rows[0].menu_sections) ? result.rows[0].menu_sections : [];
    const menuSections = [...builtins, ...storedSections.filter(section => section && typeof section.id === "string" && typeof section.name === "string" && section.name.trim())].filter((section, index, all) => all.findIndex(item => item.id === section.id) === index);
    return res.status(200).json({
      menuSections,
      items: items
        .filter(item => item && item.id && item.name && Number.isFinite(Number(item.price)) && Number(item.price) >= 0)
        .map(item => {
          const imageId = String(item.imageFileId || "");
          const imageUrl = imageId.startsWith(DB_PREFIX)
            ? "/api/cashier-menu?image=" + encodeURIComponent(imageId)
            : imageId
              ? ASSET_BASE + encodeURIComponent(String(item.id)) + ".webp"
              : typeof item.imageUrl === "string" ? item.imageUrl : "";
          return {
            id: String(item.id), name: String(item.name), category: String(item.category || ""),
            price: Number(item.price), menuSection: String(item.menuSection || "bellaRose"),
            ...(typeof item.description === "string" ? { description: item.description } : {}),
            ...(imageUrl ? { imageUrl } : {}),
            ...(typeof item.image === "string" ? { image: item.image } : {})
          };
        })
    });
  } catch (error) {
    console.error("Bella cashier menu API error:", error);
    if (req.method === "GET" && req.query?.image) return res.status(500).end();
    return res.status(500).json({ error: "تعذر تحميل المنيو." });
  }
};

module.exports.config = { api: { bodyParser: { sizeLimit: "5.8mb" } } };
