const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");

const allowed = new Set(["حاضر", "متأخر", "غائب", "راحة", "—"]);
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  const date = String(body?.date || "");
  const updates = Array.isArray(body?.updates) ? body.updates : [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !updates.length || updates.length > 200) {
    return res.status(400).json({ error: "Invalid attendance update" });
  }
  for (const item of updates) {
    if (!item || !String(item.employeeId || "").trim() || !allowed.has(String(item.status))) {
      return res.status(400).json({ error: "Invalid employee or attendance status" });
    }
    for (const key of ["checkIn", "checkOut"]) {
      if (item[key] != null && item[key] !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(item[key]))) {
        return res.status(400).json({ error: "Invalid attendance time" });
      }
    }
  }
  try {
    const db = getPool();
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query("SELECT payload, version FROM bella_app_state WHERE id = $1 FOR UPDATE", ["main"]);
      if (!current.rowCount) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Application data not found" });
      }
      const payload = current.rows[0].payload || {};
      const staff = Array.isArray(payload.staff) ? payload.staff : [];
      const leaves = Array.isArray(payload.staffLeaves) ? payload.staffLeaves : [];
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      if (date > today) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Cannot edit a future date" });
      }
      payload.attendance = payload.attendance || {};
      payload.attendance[date] = payload.attendance[date] || {};
      for (const item of updates) {
        const id = String(item.employeeId);
        const employee = staff.find(person => String(person.id) === id);
        if (!employee) throw new Error("Employee not found: " + id);
        const start = employee.startDate || employee.hireDate || "0000-00-00";
        if (date < start) throw new Error("Attendance date is before employee start date");
        const leave = leaves.find(v => String(v.employeeId) === id && v.status === "approved" && String(v.start || "") <= date && String(v.end || "") >= date);
        if (leave) throw new Error("Approved leave exists for employee: " + id);
        if (item.status === "—") {
          delete payload.attendance[date][id];
          continue;
        }
        const prior = payload.attendance[date][id];
        const record = typeof prior === "string" ? { status: prior } : { ...(prior || {}) };
        record.status = item.status;
        record.source = "manual";
        record.updatedAt = new Date().toISOString();
        for (const key of ["checkIn", "checkOut"]) {
          if (Object.prototype.hasOwnProperty.call(item, key)) {
            if (item[key] == null || item[key] === "") delete record[key];
            else record[key] = String(item[key]);
          }
        }
        payload.attendance[date][id] = record;
      }
      const result = await client.query(
        "UPDATE bella_app_state SET payload = $1::jsonb, version = version + 1, updated_at = now() WHERE id = $2 RETURNING version, updated_at",
        [JSON.stringify(payload), "main"]
      );
      await client.query("COMMIT");
      return res.status(200).json({ ok: true, updatedCount: updates.length, version: Number(result.rows[0].version), updatedAt: result.rows[0].updated_at, attendance: payload.attendance[date] });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Bella attendance update error:", error);
    return res.status(500).json({ error: error.message || "Unable to save attendance" });
  }
};
