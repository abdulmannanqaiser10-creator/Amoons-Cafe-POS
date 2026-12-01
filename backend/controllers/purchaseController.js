const db = require("../config/db");
const {
  badRequest,
  notFound,
  serverError,
  databaseProblem,
  round2,
  toNumber,
  text,
} = require("../helpers/http");
const {
  moveIngredient,
  normUnit,
  convertQuantity,
} = require("../services/ingredientStock");

function normalizeItems(raw) {
  if (!Array.isArray(raw) || !raw.length) {
    return { error: "Add at least one purchase line." };
  }
  const items = [];
  for (const row of raw) {
    const ingredientId = Math.trunc(Number(row?.ingredientId));
    const quantity = Number(row?.quantity);
    const unitPrice = toNumber(row?.unitPrice, 0);
    const unit = normUnit(row?.unit || "g");
    if (!Number.isInteger(ingredientId) || ingredientId < 1) {
      return { error: "Every line needs a valid ingredient." };
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { error: "Purchase quantities must be greater than zero." };
    }
    if (unitPrice < 0) return { error: "Unit price cannot be negative." };
    items.push({
      ingredientId,
      quantity,
      unit,
      unitPrice,
      lineTotal: round2(quantity * unitPrice),
    });
  }
  return { items };
}

function displayStatus(status) {
  return status === "Confirmed" ? "Received" : status;
}

function isStockedStatus(status) {
  return status === "Received" || status === "Confirmed";
}

async function generatePoNumber(client) {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const prefix = `PO-${day}-`;
  const result = await client.query(
    `SELECT po_number
       FROM purchases
      WHERE po_number LIKE $1
      ORDER BY po_number DESC
      LIMIT 1`,
    [`${prefix}%`]
  );
  let seq = 1;
  if (result.rowCount) {
    const last = String(result.rows[0].po_number || "");
    const n = Number.parseInt(last.split("-").pop() || "", 10);
    if (Number.isFinite(n) && n > 0) seq = n + 1;
  }
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

async function applyPurchaseStock(client, { purchaseId, invoiceNumber, poNumber, userId }) {
  const items = await client.query(
    `SELECT ingredient_id AS "ingredientId",
            quantity::float AS quantity,
            unit,
            unit_price::float AS "unitPrice",
            line_total::float AS "lineTotal"
       FROM purchase_items
      WHERE purchase_id = $1`,
    [purchaseId]
  );

  for (const line of items.rows) {
    const stock = await client.query(
      "SELECT unit FROM ingredients WHERE id = $1 FOR UPDATE",
      [line.ingredientId]
    );
    if (!stock.rowCount) {
      return { error: "One of the purchase ingredients was not found." };
    }
    const converted = convertQuantity(
      line.quantity,
      line.unit,
      stock.rows[0].unit
    );
    if (converted.error) return { error: converted.error };

    const moved = await moveIngredient(client, {
      ingredientId: line.ingredientId,
      quantity: converted.quantity,
      reason: "Purchase",
      note: invoiceNumber || poNumber || `Purchase #${purchaseId}`,
      reference: poNumber || invoiceNumber || String(purchaseId),
      purchaseId,
      userId: userId ?? null,
    });
    if (moved.error) return { error: moved.error };

    const pricePerStorage =
      converted.quantity > 0
        ? round2(line.lineTotal / converted.quantity)
        : line.unitPrice;
    await client.query(
      `UPDATE ingredients
          SET purchase_price = $1, updated_at = now()
        WHERE id = $2`,
      [pricePerStorage, line.ingredientId]
    );
  }
  return { ok: true };
}

async function replacePurchaseItems(client, purchaseId, items) {
  await client.query("DELETE FROM purchase_items WHERE purchase_id = $1", [purchaseId]);
  for (const line of items) {
    await client.query(
      `INSERT INTO purchase_items
         (purchase_id, ingredient_id, quantity, unit, unit_price, line_total)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        purchaseId,
        line.ingredientId,
        line.quantity,
        line.unit,
        line.unitPrice,
        line.lineTotal,
      ]
    );
  }
}

async function loadPurchase(id) {
  const purchase = await db.query(
    `SELECT p.id,
            p.supplier_id AS "supplierId",
            s.name AS "supplierName",
            p.po_number AS "poNumber",
            p.invoice_number AS "invoiceNumber",
            p.purchase_date AS "purchaseDate",
            CASE WHEN p.status = 'Confirmed' THEN 'Received' ELSE p.status END AS status,
            p.notes,
            p.total_amount::float AS "totalAmount",
            p.confirmed_at AS "confirmedAt",
            p.created_at AS "createdAt",
            u.display_name AS "createdByName"
       FROM purchases p
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN users u ON u.id = p.created_by
      WHERE p.id = $1`,
    [id]
  );
  if (!purchase.rowCount) return null;

  const items = await db.query(
    `SELECT pi.id,
            pi.ingredient_id AS "ingredientId",
            i.name AS "ingredientName",
            pi.quantity::float AS quantity,
            pi.unit,
            pi.unit_price::float AS "unitPrice",
            pi.line_total::float AS "lineTotal"
       FROM purchase_items pi
       JOIN ingredients i ON i.id = pi.ingredient_id
      WHERE pi.purchase_id = $1
      ORDER BY i.name`,
    [id]
  );

  return { ...purchase.rows[0], items: items.rows };
}

exports.list = async (req, res) => {
  try {
    const params = [];
    const where = [];
    if (req.query.status) {
      const wanted = String(req.query.status);
      if (wanted === "Received") {
        where.push(`p.status IN ('Received','Confirmed')`);
      } else {
        params.push(wanted);
        where.push(`p.status = $${params.length}`);
      }
    }
    if (req.query.dateFrom) {
      params.push(String(req.query.dateFrom));
      where.push(`p.purchase_date >= $${params.length}::date`);
    }
    if (req.query.dateTo) {
      params.push(String(req.query.dateTo));
      where.push(`p.purchase_date <= $${params.length}::date`);
    }

    const result = await db.query(
      `SELECT p.id,
              p.supplier_id AS "supplierId",
              s.name AS "supplierName",
              p.po_number AS "poNumber",
              p.invoice_number AS "invoiceNumber",
              p.purchase_date AS "purchaseDate",
              CASE WHEN p.status = 'Confirmed' THEN 'Received' ELSE p.status END AS status,
              p.total_amount::float AS "totalAmount",
              p.confirmed_at AS "confirmedAt",
              p.created_at AS "createdAt"
         FROM purchases p
         LEFT JOIN suppliers s ON s.id = p.supplier_id
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY p.purchase_date DESC, p.id DESC
        LIMIT 200`,
      params
    );
    res.json({ purchases: result.rows });
  } catch (error) {
    serverError(res, error);
  }
};

exports.get = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown purchase.");
    const purchase = await loadPurchase(id);
    if (!purchase) return notFound(res, "Purchase not found.");
    res.json({ purchase });
  } catch (error) {
    serverError(res, error);
  }
};

exports.create = async (req, res) => {
  const client = await db.connect();
  try {
    const normalized = normalizeItems(req.body?.items);
    if (normalized.error) return badRequest(res, normalized.error);

    const supplierId =
      req.body?.supplierId == null || req.body?.supplierId === ""
        ? null
        : Math.trunc(Number(req.body.supplierId));
    const invoiceNumber = text(req.body?.invoiceNumber, 80);
    const purchaseDate = String(
      req.body?.purchaseDate || new Date().toISOString().slice(0, 10)
    );
    const notes = text(req.body?.notes, 500);
    const receiveNow =
      req.body?.confirm === true ||
      req.body?.receive === true ||
      String(req.body?.status || "").toLowerCase() === "received";
    const sendNow =
      !receiveNow &&
      (req.body?.send === true ||
        String(req.body?.status || "").toLowerCase() === "sent");
    const status = receiveNow ? "Received" : sendNow ? "Sent" : "Draft";
    const totalAmount = round2(
      normalized.items.reduce((sum, row) => sum + row.lineTotal, 0)
    );

    await client.query("BEGIN");
    const poNumber = await generatePoNumber(client);
    const created = await client.query(
      `INSERT INTO purchases
         (supplier_id, po_number, invoice_number, purchase_date, status, notes, total_amount, created_by, confirmed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [
        supplierId,
        poNumber,
        invoiceNumber,
        purchaseDate,
        status,
        notes,
        totalAmount,
        req.user?.id ?? null,
        receiveNow ? new Date() : null,
      ]
    );
    const purchaseId = created.rows[0].id;
    await replacePurchaseItems(client, purchaseId, normalized.items);

    if (receiveNow) {
      const stocked = await applyPurchaseStock(client, {
        purchaseId,
        invoiceNumber,
        poNumber,
        userId: req.user?.id ?? null,
      });
      if (stocked.error) {
        await client.query("ROLLBACK");
        return badRequest(res, stocked.error);
      }
    }

    await client.query("COMMIT");
    const purchase = await loadPurchase(purchaseId);
    res.status(201).json({
      message: receiveNow
        ? "Purchase received and stock updated"
        : sendNow
          ? "Purchase order sent"
          : "Purchase draft saved",
      purchase,
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    const problem = databaseProblem(error);
    if (problem) return res.status(problem.status).json({ message: problem.message });
    serverError(res, error);
  } finally {
    client.release();
  }
};

exports.update = async (req, res) => {
  const client = await db.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown purchase.");

    await client.query("BEGIN");
    const existing = await client.query(
      `SELECT id, status, po_number
         FROM purchases
        WHERE id = $1
        FOR UPDATE`,
      [id]
    );
    if (!existing.rowCount) {
      await client.query("ROLLBACK");
      return notFound(res, "Purchase not found.");
    }
    if (existing.rows[0].status !== "Draft") {
      await client.query("ROLLBACK");
      return badRequest(res, "Only draft purchase orders can be edited.");
    }

    const normalized = normalizeItems(req.body?.items);
    if (normalized.error) {
      await client.query("ROLLBACK");
      return badRequest(res, normalized.error);
    }

    const supplierId =
      req.body?.supplierId == null || req.body?.supplierId === ""
        ? null
        : Math.trunc(Number(req.body.supplierId));
    const invoiceNumber = text(req.body?.invoiceNumber, 80);
    const purchaseDate = String(
      req.body?.purchaseDate || new Date().toISOString().slice(0, 10)
    );
    const notes = text(req.body?.notes, 500);
    const totalAmount = round2(
      normalized.items.reduce((sum, row) => sum + row.lineTotal, 0)
    );

    await client.query(
      `UPDATE purchases
          SET supplier_id = $1,
              invoice_number = $2,
              purchase_date = $3,
              notes = $4,
              total_amount = $5,
              updated_at = now()
        WHERE id = $6`,
      [supplierId, invoiceNumber, purchaseDate, notes, totalAmount, id]
    );
    await replacePurchaseItems(client, id, normalized.items);
    await client.query("COMMIT");

    res.json({
      message: "Purchase draft updated",
      purchase: await loadPurchase(id),
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    const problem = databaseProblem(error);
    if (problem) return res.status(problem.status).json({ message: problem.message });
    serverError(res, error);
  } finally {
    client.release();
  }
};

exports.send = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown purchase.");

    const result = await db.query(
      `UPDATE purchases
          SET status = 'Sent', updated_at = now()
        WHERE id = $1 AND status = 'Draft'
        RETURNING id`,
      [id]
    );
    if (!result.rowCount) {
      const current = await db.query("SELECT status FROM purchases WHERE id = $1", [id]);
      if (!current.rowCount) return notFound(res, "Purchase not found.");
      return badRequest(
        res,
        `Cannot send a ${displayStatus(current.rows[0].status)} purchase order.`
      );
    }

    res.json({
      message: "Purchase order marked as sent",
      purchase: await loadPurchase(id),
    });
  } catch (error) {
    serverError(res, error);
  }
};

async function receivePurchase(req, res) {
  const client = await db.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown purchase.");

    await client.query("BEGIN");
    const purchase = await client.query(
      `SELECT id, status, invoice_number, po_number
         FROM purchases
        WHERE id = $1
        FOR UPDATE`,
      [id]
    );
    if (!purchase.rowCount) {
      await client.query("ROLLBACK");
      return notFound(res, "Purchase not found.");
    }

    const status = purchase.rows[0].status;
    if (isStockedStatus(status)) {
      await client.query("ROLLBACK");
      return badRequest(res, "This purchase is already received.");
    }
    if (status === "Cancelled") {
      await client.query("ROLLBACK");
      return badRequest(res, "Cancelled purchases cannot be received.");
    }
    if (status !== "Draft" && status !== "Sent") {
      await client.query("ROLLBACK");
      return badRequest(res, `Cannot receive a ${displayStatus(status)} purchase.`);
    }

    const stocked = await applyPurchaseStock(client, {
      purchaseId: id,
      invoiceNumber: purchase.rows[0].invoice_number,
      poNumber: purchase.rows[0].po_number,
      userId: req.user?.id ?? null,
    });
    if (stocked.error) {
      await client.query("ROLLBACK");
      return badRequest(res, stocked.error);
    }

    await client.query(
      `UPDATE purchases
          SET status = 'Received', confirmed_at = now(), updated_at = now()
        WHERE id = $1`,
      [id]
    );
    await client.query("COMMIT");

    res.json({
      message: "Purchase received and stock increased",
      purchase: await loadPurchase(id),
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    serverError(res, error);
  } finally {
    client.release();
  }
}

exports.receive = receivePurchase;
/** @deprecated Alias — maps to Received + stock in for older clients. */
exports.confirm = receivePurchase;

exports.cancel = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown purchase.");

    const current = await db.query(
      "SELECT status FROM purchases WHERE id = $1",
      [id]
    );
    if (!current.rowCount) return notFound(res, "Purchase not found.");
    if (isStockedStatus(current.rows[0].status)) {
      return badRequest(res, "Received purchases cannot be cancelled.");
    }
    if (current.rows[0].status === "Cancelled") {
      return badRequest(res, "This purchase is already cancelled.");
    }

    await db.query(
      `UPDATE purchases
          SET status = 'Cancelled', updated_at = now()
        WHERE id = $1`,
      [id]
    );

    res.json({
      message: "Purchase order cancelled",
      purchase: await loadPurchase(id),
    });
  } catch (error) {
    serverError(res, error);
  }
};
