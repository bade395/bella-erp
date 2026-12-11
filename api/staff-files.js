const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");
const crypto = require("crypto");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
  const db = getPool();
  try {
    if (req.method === "GET") {
      const employeeId = String(req.query.employeeId || "");
      const downloadId = String(req.query.download || "");
      if (downloadId) {
        const result = await db.query("SELECT file_name, mime_type, file_data FROM bella_staff_files WHERE id=$1", [downloadId]);
        if (!result.rowCount) return res.status(404).json({ error: "File not found" });
        const row = result.rows[0];
        res.setHeader("Content-Type", row.mime_type);
        res.setHeader("Content-Disposition", "inline; filename*=UTF-8''" + encodeURIComponent(row.file_name));
        res.setHeader("X-Content-Type-Options", "nosniff");
        return res.status(200).send(row.file_data);
      }
      if (!employeeId) return res.status(400).json({ error: "employeeId is required" });
      const result = await db.query("SELECT id, employee_id, file_name, mime_type, file_size, category, created_at FROM bella_staff_files WHERE employee_id=$1 ORDER BY created_at DESC", [employeeId]);
      return res.status(200).json({ files: result.rows });
    }
    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const employeeId = String(body?.employeeId || "").trim();
      const fileName = String(body?.fileName || "").trim().slice(0, 240);
      const mimeType = String(body?.mimeType || "").toLowerCase();
      const category = String(body?.category || "مستند آخر").slice(0, 80);
      const encoded = String(body?.data || "").replace(/^data:[^;]+;base64,/, "");
      if (!employeeId || !fileName || !encoded) return res.status(400).json({ error: "بيانات الملف غير مكتملة." });
      if (!(mimeType === "application/pdf" || ["image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"].includes(mimeType))) return res.status(415).json({ error: "يسمح بملفات PDF وصور JPG وPNG وWEBP وGIF وBMP فقط." });
      const buffer = Buffer.from(encoded, "base64");
      if (!buffer.length || buffer.length > 3 * 1024 * 1024) return res.status(413).json({ error: "الحد الأقصى لحجم الملف 3 ميجابايت." });
      const id = crypto.randomUUID();
      const result = await db.query("INSERT INTO bella_staff_files (id, employee_id, file_name, mime_type, file_size, category, file_data) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, employee_id, file_name, mime_type, file_size, category, created_at", [id, employeeId, fileName, mimeType, buffer.length, category, buffer]);
      return res.status(201).json({ file: result.rows[0] });
    }
    if (req.method === "DELETE") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      if (!body?.id) return res.status(400).json({ error: "File id is required" });
      await db.query("DELETE FROM bella_staff_files WHERE id=$1", [String(body.id)]);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch (error) {
    console.error("Bella staff files API error:", error);
    return res.status(500).json({ error: "تعذر التعامل مع مرفقات الموظف." });
  }
};

module.exports.config = { api: { bodyParser: { sizeLimit: "4.2mb" } } };
