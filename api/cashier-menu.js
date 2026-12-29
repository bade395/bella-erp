const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");
const crypto = require("crypto");

const PROJECT_ID = "6afac57c0019b2ee5fa0";
const BUCKET_ID = "menu_images";
const APPWRITE_ENDPOINT = "https://fra.cloud.appwrite.io/v1";
async function appwriteMenuRequest(path, options = {}) {
  const key = process.env.APPWRITE_MENU_IMAGES_API_KEY;
  if (!key) throw new Error("Menu image storage is not configured.");
  const response = await fetch(APPWRITE_ENDPOINT + path, { ...options, headers: { "X-Appwrite-Project": PROJECT_ID, "X-Appwrite-Key": key, ...(options.headers || {}) } });
  const text = await response.text(); let payload = {};
  try { payload = text ? JSON.parse(text) : {}; } catch {}
  if (!response.ok) throw new Error(payload.message || "تعذر التعامل مع مخزن صور المنيو.");
  return payload;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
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
      const fileId = crypto.randomUUID(), form = new FormData();
      form.set("fileId", fileId);
      form.set("file", new Blob([buffer], { type: mimeType }), fileName);
      await appwriteMenuRequest("/storage/buckets/" + BUCKET_ID + "/files", { method: "POST", body: form });
      const imageUrl = APPWRITE_ENDPOINT + "/storage/buckets/" + BUCKET_ID + "/files/" + fileId + "/view?project=" + PROJECT_ID;
      return res.status(201).json({ ok: true, fileId, imageUrl });
    }
    if (req.method === "DELETE") {
      if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const fileId = String(body?.fileId || "").trim();
      if (!fileId || !/^[a-zA-Z0-9._-]{1,36}$/.test(fileId)) return res.status(400).json({ error: "معرّف الصورة غير صحيح." });
      await appwriteMenuRequest("/storage/buckets/" + BUCKET_ID + "/files/" + encodeURIComponent(fileId), { method: "DELETE" });
      return res.status(200).json({ ok: true });
    }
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
        .map(item => ({
          id: String(item.id), name: String(item.name), category: String(item.category || ""),
          price: Number(item.price), menuSection: String(item.menuSection || "bellaRose"),
          ...(typeof item.description === "string" ? { description: item.description } : {}),
          ...(item.imageFileId
            ? { imageUrl: "https://bella-menu-assets.pages.dev/assets/menu/" + encodeURIComponent(String(item.id)) + ".webp" }
            : typeof item.imageUrl === "string" ? { imageUrl: item.imageUrl } : {}),
          ...(typeof item.image === "string" ? { image: item.image } : {})
        }))
    });
  } catch (error) {
    console.error("Bella cashier menu API error:", error);
    return res.status(500).json({ error: "تعذر تحميل المنيو." });
  }
};

module.exports.config = { api: { bodyParser: { sizeLimit: "5.8mb" } } };
