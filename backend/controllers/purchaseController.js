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

async function loadPurchase(id) {
  const purchase = await db.query(
    `SELECT p.id,
            p.supplier_id AS "supplierId",
            s.name AS "supplierName",
            p.invoice_number AS "invoiceNumber",
            p.purchase_date AS "purchaseDate",
            p.status,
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
      params.push(String(req.query.status));
      where.push(`p.status = $${params.length}`);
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
              p.invoice_number AS "invoiceNumber",
              p.purchase_date AS "purchaseDate",
              p.status,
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
    const purchaseDate = String(req.body?.purchaseDate || new Date().toISOString().slice(0, 10));
    const notes = text(req.body?.notes, 500);
    const confirmNow = req.body?.confirm === true;
    const totalAmount = round2(
      normalized.items.reduce((sum, row) => sum + row.lineTotal, 0)
    );

    await client.query("BEGIN");
    const created = await client.query(
      `INSERT INTO purchases
         (supplier_id, invoice_number, purchase_date, status, notes, total_amount, created_by, confirmed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id`,
      [
        supplierId,
        invoiceNumber,
        purchaseDate,
        confirmNow ? "Confirmed" : "Draft",
        notes,
        totalAmount,
        req.user?.id ?? null,
        confirmNow ? new Date() : null,
      ]
    );
    const purchaseId = created.rows[0].id;

    for (const line of normalized.items) {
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

      if (confirmNow) {
        const stock = await client.query(
          "SELECT unit FROM ingredients WHERE id = $1 FOR UPDATE",
          [line.ingredientId]
        );
        if (!stock.rowCount) {
          await client.query("ROLLBACK");
          return badRequest(res, "One of the purchase ingredients was not found.");
        }
        const converted = convertQuantity(
          line.quantity,
          line.unit,
          stock.rows[0].unit
        );
        if (converted.error) {
          await client.query("ROLLBACK");
          return badRequest(res, converted.error);
        }
        const moved = await moveIngredient(client, {
          ingredientId: line.ingredientId,
          quantity: converted.quantity,
          reason: "Purchase",
          note: invoiceNumber || `Purchase #${purchaseId}`,
          purchaseId,
          userId: req.user?.id ?? null,
        });
        if (moved.error) {
          await client.query("ROLLBACK");
          return badRequest(res, moved.error);
        }
        // Store purchase price per ingredient storage unit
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
    }

    await client.query("COMMIT");
    const purchase = await loadPurchase(purchaseId);
    res.status(201).json({
      message: confirmNow ? "Purchase confirmed and stock updated" : "Purchase draft saved",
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

exports.confirm = async (req, res) => {
  const client = await db.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown purchase.");

    await client.query("BEGIN");
    const purchase = await client.query(
      `SELECT id, status, invoice_number
         FROM purchases
        WHERE id = $1
        FOR UPDATE`,
      [id]
    );
    if (!purchase.rowCount) {
      await client.query("ROLLBACK");
      return notFound(res, "Purchase not found.");
    }
    if (purchase.rows[0].status === "Confirmed") {
      await client.query("ROLLBACK");
      return badRequest(res, "This purchase is already confirmed.");
    }
    if (purchase.rows[0].status === "Cancelled") {
      await client.query("ROLLBACK");
      return badRequest(res, "Cancelled purchases cannot be confirmed.");
    }

    const items = await client.query(
      `SELECT ingredient_id AS "ingredientId",
              quantity::float AS quantity,
              unit,
              unit_price::float AS "unitPrice",
              line_total::float AS "lineTotal"
         FROM purchase_items
        WHERE purchase_id = $1`,
      [id]
    );

    for (const line of items.rows) {
      const stock = await client.query(
        "SELECT unit FROM ingredients WHERE id = $1 FOR UPDATE",
        [line.ingredientId]
      );
      if (!stock.rowCount) {
        await client.query("ROLLBACK");
        return badRequest(res, "One of the purchase ingredients was not found.");
      }
      const converted = convertQuantity(
        line.quantity,
        line.unit,
        stock.rows[0].unit
      );
      if (converted.error) {
        await client.query("ROLLBACK");
        return badRequest(res, converted.error);
      }
      const moved = await moveIngredient(client, {
        ingredientId: line.ingredientId,
        quantity: converted.quantity,
        reason: "Purchase",
        note: purchase.rows[0].invoice_number || `Purchase #${id}`,
        purchaseId: id,
        userId: req.user?.id ?? null,
      });
      if (moved.error) {
        await client.query("ROLLBACK");
        return badRequest(res, moved.error);
      }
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

    await client.query(
      `UPDATE purchases
          SET status = 'Confirmed', confirmed_at = now(), updated_at = now()
        WHERE id = $1`,
      [id]
    );
    await client.query("COMMIT");

    res.json({
      message: "Purchase confirmed and stock increased",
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
};
