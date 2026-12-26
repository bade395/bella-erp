const { getPool } = require("../lib/db");
const { verifySession } = require("../lib/auth");

const emptyState = () => ({ transactions: [], staff: [], staffAdjustments: [], suppliers: [], menuItems: [], attendance: {}, managerPlan: { completed: {}, notes: "" }, purchases: [], inventoryItems: [], inventoryMovements: [], wasteRecords: [], menuRecipes: {} });
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (!verifySession(req)) return res.status(401).json({ error: "Unauthorized" });
  if (req.method !== "GET" && req.method !== "PUT" && req.method !== "POST" && req.method !== "DELETE") return res.status(405).json({ error: "Method not allowed" });
  try {
    const db = getPool();
    if (req.method === "DELETE") {
      const invoiceId = String(req.query?.invoiceId || "").trim();
      if (invoiceId) {
        const client = await db.connect();
        try {
          await client.query("BEGIN");
          const current = await client.query("SELECT payload FROM bella_app_state WHERE id = $1 FOR UPDATE", ["main"]);
          if (!current.rowCount) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: "Invoice not found" });
          }
          const payload = current.rows[0].payload || {};
          const transactions = Array.isArray(payload.transactions) ? payload.transactions : [];
          const sale = transactions.find(item => String(item?.id || "") === invoiceId && item?.type === "income");
          if (!sale) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: "Invoice not found" });
          }
          const linkedExpenseIds = new Set([
            String(sale.readyExpenseSettlementId || ""),
            ...transactions.filter(item => item?.readySettlement === true && String(item?.sourceSaleId || "") === invoiceId).map(item => String(item.id || ""))
          ].filter(Boolean));
          payload.transactions = transactions.filter(item =>
            String(item?.id || "") !== invoiceId && !linkedExpenseIds.has(String(item?.id || ""))
          );
          const deletedSalesIds = new Set((Array.isArray(payload.deletedSalesIds) ? payload.deletedSalesIds : []).map(String));
          deletedSalesIds.add(invoiceId);
          payload.deletedSalesIds = [...deletedSalesIds];
          const updated = await client.query(
            "UPDATE bella_app_state SET payload = $1::jsonb, version = version + 1, updated_at = now() WHERE id = $2 RETURNING version",
            [JSON.stringify(payload), "main"]
          );
          await client.query("COMMIT");
          return res.status(200).json({ ok: true, deletedId: invoiceId, deletedExpenseIds: [...linkedExpenseIds], version: Number(updated.rows[0].version) });
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      }
      const depositId = String(req.query?.depositId || "").trim();
      if (!depositId) return res.status(400).json({ error: "Missing depositId" });
      // Lock the single application-state row, filter deposits in JavaScript, then commit atomically.
      // This avoids fragile JSONB array SQL and prevents concurrent writes from partially applying a deletion.
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        const current = await client.query("SELECT payload FROM bella_app_state WHERE id = $1 FOR UPDATE", ["main"]);
        if (!current.rowCount) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Deposit not found" });
        }
        const payload = current.rows[0].payload || {};
        const deposits = Array.isArray(payload.capitalDeposits) ? payload.capitalDeposits : [];
        const remaining = deposits.filter(entry => String(entry?.id ?? "") !== depositId);
        if (remaining.length === deposits.length) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Deposit not found" });
        }
        const nextPayload = { ...payload, capitalDeposits: remaining };
        const updated = await client.query(
          "UPDATE bella_app_state SET payload = $1::jsonb, version = version + 1, updated_at = now() WHERE id = $2 RETURNING version",
          [JSON.stringify(nextPayload), "main"]
        );
        await client.query("COMMIT");
        return res.status(200).json({ ok: true, deletedId: depositId, version: Number(updated.rows[0].version) });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const date = String(body?.date || "");
      const updates = Array.isArray(body?.updates) ? body.updates : [];
      const allowed = new Set(["حاضر", "متأخر", "غائب", "إجازة", "راحة", "—"]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !updates.length || updates.length > 200 ||
          updates.some(item => !item || !String(item.employeeId || "").trim() || !allowed.has(String(item.status)) ||
            ["checkIn", "checkOut"].some(key => item[key] != null && item[key] !== "" && !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/.test(String(item[key]).trim())) || (item.note != null && String(item.note).length > 1000))) {
        return res.status(400).json({ error: "Invalid attendance update" });
      }
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        const current = await client.query("SELECT payload FROM bella_app_state WHERE id = $1 FOR UPDATE", ["main"]);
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
          if (Object.prototype.hasOwnProperty.call(item, "note")) {
            if (item.note == null || item.note === "") delete record.note;
            else record.note = String(item.note);
          }
          payload.attendance[date][id] = record;
        }
        const updated = await client.query(
          "UPDATE bella_app_state SET payload = $1::jsonb, version = version + 1, updated_at = now() WHERE id = $2 RETURNING version, updated_at",
          [JSON.stringify(payload), "main"]
        );
        await client.query("COMMIT");
        return res.status(200).json({ ok: true, updatedCount: updates.length, version: Number(updated.rows[0].version), updatedAt: updated.rows[0].updated_at, attendance: payload.attendance[date] });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
    if (req.method === "GET") {
      const result = await db.query("SELECT payload, version, updated_at FROM bella_app_state WHERE id = $1", ["main"]);
      if (!result.rowCount) return res.status(200).json({ data: emptyState(), empty: true, version: 0 });
      return res.status(200).json({ data: result.rows[0].payload, empty: false, version: Number(result.rows[0].version), updatedAt: result.rows[0].updated_at });
    }
    const raw = req.body;
    const body = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!body || typeof body !== "object" || Array.isArray(body)) return res.status(400).json({ error: "Invalid data" });
    // Preserve the complete application state, including purchasing and inventory modules.
    const payload = body;
    if (Buffer.byteLength(JSON.stringify(payload), "utf8") > 2 * 1024 * 1024) return res.status(413).json({ error: "Data exceeds 2 MB" });
    // Merge verified portal attendance atomically so a stale browser snapshot cannot erase it.
    const client = await db.connect();
    let result;
    try {
      await client.query("BEGIN");
      const current = await client.query("SELECT payload, version FROM bella_app_state WHERE id = $1 FOR UPDATE", ["main"]);
      const existing = current.rows[0]?.payload || {};
      const clientVersion = Number(req.headers["x-bella-state-version"]);
      const currentVersion = Number(current.rows[0]?.version || 0);
      // Cashier sales are committed by api/cashier-sales.js and must survive every full-state
      // browser save, including snapshots with a missing, equal, or apparently current version.
      // The Sales UI has no direct-delete action for cashier invoices; the audit ledger remains
      // the source of truth if an invoice ever needs an explicit correction.
      const incomingTransactionsRaw = Array.isArray(payload.transactions) ? payload.transactions : [];
      const deletedSalesIds = new Set((Array.isArray(existing.deletedSalesIds) ? existing.deletedSalesIds : []).map(String));
      payload.deletedSalesIds = [...deletedSalesIds];
      const incomingTransactions = incomingTransactionsRaw.filter(item => !deletedSalesIds.has(String(item?.id || "")));
      const incomingIds = new Set(incomingTransactions.map(item => String(item?.id || "")).filter(Boolean));
      const incomingInvoiceNos = new Set(incomingTransactions.map(item => String(item?.invoiceNo || "").toUpperCase()).filter(Boolean));
      const existingTransactions = Array.isArray(existing.transactions) ? existing.transactions : [];
      const cashierSalesMissingFromSnapshot = existingTransactions.filter(item => {
        const fromCashier = item?.cashierOrder === true ||
          (String(item?.invoiceNo || "").startsWith("BR-") && String(item?.desc || "").startsWith("فاتورة بيع عبر رابط الكاشير"));
        const id = String(item?.id || "");
        const invoiceNo = String(item?.invoiceNo || "").toUpperCase();
        return fromCashier && ((id && !incomingIds.has(id)) || (invoiceNo && !incomingInvoiceNos.has(invoiceNo)));
      });
      if (cashierSalesMissingFromSnapshot.length) {
        const missingIds = new Set(cashierSalesMissingFromSnapshot.map(item => String(item?.id || "")).filter(Boolean));
        const missingInvoices = new Set(cashierSalesMissingFromSnapshot.map(item => String(item?.invoiceNo || "").toUpperCase()).filter(Boolean));
        payload.transactions = [
          ...incomingTransactions.filter(item =>
            !missingIds.has(String(item?.id || "")) &&
            !missingInvoices.has(String(item?.invoiceNo || "").toUpperCase())
          ),
          ...cashierSalesMissingFromSnapshot
        ];
      }
      // Older browser versions do not know about staffAdjustments; never let their full-state saves erase the new ledger.
      if (!Array.isArray(payload.staffAdjustments)) payload.staffAdjustments = Array.isArray(existing.staffAdjustments) ? existing.staffAdjustments : [];
      const mergedAttendance = JSON.parse(JSON.stringify(payload.attendance || {}));
      for (const [day, employees] of Object.entries(existing.attendance || {})) {
        mergedAttendance[day] = mergedAttendance[day] || {};
        for (const [employeeId, remoteValue] of Object.entries(employees || {})) {
          const remote = typeof remoteValue === "string" ? { status: remoteValue } : (remoteValue || {});
          if (remote.checkInSource !== "بوابة الموقع" && remote.checkOutSource !== "بوابة الموقع") continue;
          const incomingValue = mergedAttendance[day][employeeId];
          const incoming = typeof incomingValue === "string" ? { status: incomingValue } : (incomingValue || {});
          const combined = { ...remote, ...incoming };
          for (const prefix of ["checkIn", "checkOut"]) {
            if (remote[prefix + "Source"] === "بوابة الموقع") {
              combined[prefix] = remote[prefix];
              combined[prefix + "Source"] = remote[prefix + "Source"];
              combined[prefix + "Event"] = remote[prefix + "Event"];
            }
          }
          if (remote.checkInSource === "بوابة الموقع" && incoming.source !== "manual" && ["حاضر", "متأخر"].includes(remote.status)) combined.status = remote.status;
          mergedAttendance[day][employeeId] = combined;
        }
      }
      payload.attendance = mergedAttendance;
      result = await client.query(
        "INSERT INTO bella_app_state (id, payload) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, version = bella_app_state.version + 1, updated_at = now() RETURNING version, updated_at",
        ["main", JSON.stringify(payload)]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.status(200).json({ ok: true, version: Number(result.rows[0].version), updatedAt: result.rows[0].updated_at });
  } catch (error) {
    console.error("Bella data API error:", error);
    return res.status(500).json({ error: "تعذر حفظ البيانات على الخادم." });
  }
};

module.exports.config = { api: { bodyParser: { sizeLimit: '3mb' } } };
