const { safeEqual, createSession, verifySession, sessionCookie } = require("../lib/auth");
const employeePortal = require("../lib/employee-portal");
const { getPool } = require("../lib/db");

const attempts = new Map();
module.exports = async function handler(req, res) {
  if (req.query?.portal === "1") return employeePortal(req, res);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method === "GET") {
    const configured = Boolean(process.env.BELLA_ADMIN_PASSWORD && process.env.BELLA_SESSION_SECRET && process.env.DATABASE_URL);
    if (!configured) return res.status(200).json({ authenticated: false, configured: false, databaseConnected: false });
    try {
      await getPool().query("SELECT 1");
      return res.status(200).json({ authenticated: verifySession(req), configured: true, databaseConnected: true });
    } catch (error) {
      console.error("Bella Neon connection check failed:", error);
      return res.status(503).json({ authenticated: false, configured: true, databaseConnected: false, error: "تعذر الاتصال بقاعدة Neon. راجع اتصال قاعدة البيانات وإعداد DATABASE_URL." });
    }
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const body = typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })() : (req.body || {});
  if (body.action === "logout") {
    res.setHeader("Set-Cookie", sessionCookie("", 0));
    return res.status(200).json({ ok: true });
  }
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const now = Date.now();
  const record = attempts.get(ip) || { count: 0, until: now + 15 * 60 * 1000 };
  if (now > record.until) { record.count = 0; record.until = now + 15 * 60 * 1000; }
  if (record.count >= 8) return res.status(429).json({ error: "محاولات كثيرة. حاول بعد 15 دقيقة." });
  if (!process.env.BELLA_ADMIN_PASSWORD || !process.env.BELLA_SESSION_SECRET) {
    return res.status(503).json({ error: "إعدادات تسجيل الدخول غير مكتملة على الخادم." });
  }
  if (!safeEqual(body.password, process.env.BELLA_ADMIN_PASSWORD)) {
    record.count += 1; attempts.set(ip, record);
    return res.status(401).json({ error: "كلمة المرور غير صحيحة." });
  }
  attempts.delete(ip);
  res.setHeader("Set-Cookie", sessionCookie(createSession(), 12 * 60 * 60));
  return res.status(200).json({ ok: true });
};
