const { verifySession } = require("../lib/auth");
const crypto = require("crypto");

const PROJECT_ID = "6afac57c0019b2ee5fa0";
const BUCKET_ID = "menu_images";
const ENDPOINT = "https://fra.cloud.appwrite.io/v1";
const MAX_BYTES = 4 * 1024 * 1024;

async function appwriteRequest(path, options = {}) {
  const key = process.env.APPWRITE_MENU_IMAGES_API_KEY;
  if (!key) throw new Error("Menu image storage is not configured.");
  const response = await fetch(ENDPOINT + path, {
    ...options,
    headers: {
      "X-Appwrite-Project": PROJECT_ID,
      "X-Appwrite-Key": key,
      ...(options.headers || {})
    }
  });
  const text = await response.text();
  let payload = {};
  try { payload = text ? JSON.parse(text) : {}; } catch {}
  if (!response.ok) throw new Error(payload.message || "تعذر التعامل مع مخزن صور المنيو.");
  return payload;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });

  try {
    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const itemId = String(body?.itemId || "").trim();
      const fileName = String(body?.fileName || "menu-item.webp").trim().slice(0, 180);
      const mimeType = String(body?.mimeType || "").toLowerCase();
      const encoded = String(body?.data || "").replace(/^data:[^;]+;base64,/, "");
      if (!itemId || !encoded) return res.status(400).json({ error: "بيانات الصورة غير مكتملة." });
      if (!["image/webp", "image/jpeg", "image/png", "image/avif"].includes(mimeType)) {
        return res.status(415).json({ error: "يسمح بصور WEBP وJPG وPNG وAVIF فقط." });
      }
      const buffer = Buffer.from(encoded, "base64");
      if (!buffer.length || buffer.length > MAX_BYTES) return res.status(413).json({ error: "الحد الأقصى لحجم الصورة بعد الضغط 4 ميجابايت." });

      const fileId = crypto.randomUUID();
      const form = new FormData();
      form.set("fileId", fileId);
      form.set("file", new Blob([buffer], { type: mimeType }), fileName);
      await appwriteRequest("/storage/buckets/" + BUCKET_ID + "/files", { method: "POST", body: form });

      const imageUrl = ENDPOINT + "/storage/buckets/" + BUCKET_ID + "/files/" + fileId + "/view?project=" + PROJECT_ID;
      const oldFileId = String(body?.oldFileId || "").trim();
      if (oldFileId && oldFileId !== fileId) {
        try { await appwriteRequest("/storage/buckets/" + BUCKET_ID + "/files/" + encodeURIComponent(oldFileId), { method: "DELETE" }); } catch (error) {
          console.error("Bella old menu image cleanup warning:", error.message);
        }
      }
      return res.status(201).json({ ok: true, fileId, imageUrl });
    }

    if (req.method === "DELETE") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const fileId = String(body?.fileId || "").trim();
      if (!fileId || !/^[a-zA-Z0-9._-]{1,36}$/.test(fileId)) return res.status(400).json({ error: "معرّف الصورة غير صحيح." });
      await appwriteRequest("/storage/buckets/" + BUCKET_ID + "/files/" + encodeURIComponent(fileId), { method: "DELETE" });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    console.error("Bella menu images API error:", error);
    return res.status(500).json({ error: error.message || "تعذر حفظ صورة الصنف." });
  }
};

module.exports.config = { api: { bodyParser: { sizeLimit: "5.8mb" } } };
