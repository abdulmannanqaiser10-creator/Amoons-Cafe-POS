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
const { normUnit, moveIngredient } = require("../services/ingredientStock");

const UNITS = ["kg", "g", "liter", "ml", "pcs"];
const MOVE_REASONS = [
  "Opening",
  "Purchase",
  "StockIn",
  "StockOut",
  "Waste",
  "Adjustment",
  "Return",
];

const ITEM_SQL = `
  SELECT i.id,
         i.name,
         i.category,
         i.sku,
         i.unit,
         i.quantity::float AS quantity,
         i.min_stock::float AS "minStock",
         i.purchase_price::float AS "purchasePrice",
         i.supplier_id AS "supplierId",
         s.name AS "supplierName",
         i.expiry_date AS "expiryDate",
         i.notes,
         i.is_active AS "isActive",
         i.created_at AS "createdAt",
         i.updated_at AS "updatedAt",
         CASE
           WHEN i.quantity <= 0 THEN 'Out'
           WHEN i.quantity <= i.min_stock THEN 'Low'
           ELSE 'OK'
         END AS level,
         round((i.quantity * i.purchase_price)::numeric, 2)::float AS value
    FROM ingredients i
    LEFT JOIN suppliers s ON s.id = i.supplier_id
`;

function readBody(body = {}) {
  const name = text(body.name, 160);
  const category = text(body.category, 80) || "General";
  const sku = text(body.sku, 60);
  const unit = normUnit(body.unit || "g");
  const quantity = toNumber(body.quantity, 0);
  const minStock = toNumber(body.minStock ?? body.minimumStock, 0);
  const purchasePrice = toNumber(body.purchasePrice, 0);
  const supplierId =
    body.supplierId == null || body.supplierId === ""
      ? null
      : Math.trunc(Number(body.supplierId));
  const expiryDate = body.expiryDate ? String(body.expiryDate).slice(0, 10) : null;
  const notes = text(body.notes, 500);
  const isActive = body.isActive !== false;

  if (!name) return { error: "Ingredient name is required." };
  if (!UNITS.includes(unit)) return { error: "Choose a valid unit (kg, g, liter, ml, pcs)." };
  if (quantity < 0 || minStock < 0 || purchasePrice < 0) {
    return { error: "Stock, minimum stock, and purchase price cannot be negative." };
  }
  if (supplierId != null && (!Number.isInteger(supplierId) || supplierId < 1)) {
    return { error: "Invalid supplier." };
  }
  if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
    return { error: "Expiry date must be YYYY-MM-DD." };
  }

  return {
    name,
    category,
    sku,
    unit,
    quantity,
    minStock,
    purchasePrice,
    supplierId,
    expiryDate,
    notes,
    isActive,
  };
}

exports.dashboard = async (_req, res) => {
  try {
    const [summary, low] = await Promise.all([
      db.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE quantity > 0)::int AS available,
                count(*) FILTER (WHERE quantity > 0 AND quantity <= min_stock)::int AS low,
                count(*) FILTER (WHERE quantity <= 0)::int AS out,
                COALESCE(sum(quantity * purchase_price), 0)::float AS value
           FROM ingredients
          WHERE is_active = true`
      ),
      db.query(
        `${ITEM_SQL}
          WHERE i.is_active = true AND i.quantity <= i.min_stock
          ORDER BY i.quantity ASC, i.name
          LIMIT 20`
      ),
    ]);

    res.json({
      summary: {
        totalIngredients: summary.rows[0].total,
        availableStock: summary.rows[0].available,
        lowStockItems: summary.rows[0].low,
        outOfStockItems: summary.rows[0].out,
        totalInventoryValue: round2(summary.rows[0].value),
      },
      alerts: low.rows,
      units: UNITS,
      reasons: MOVE_REASONS,
    });
  } catch (error) {
    serverError(res, error);
  }
};

exports.list = async (req, res) => {
  try {
    const params = [];
    const where = ["i.is_active = true"];

    if (req.query.includeInactive === "1") where.length = 0;
    if (req.query.level === "low") {
      where.push("i.quantity > 0 AND i.quantity <= i.min_stock");
    }
    if (req.query.level === "out") where.push("i.quantity <= 0");
    if (req.query.category) {
      params.push(String(req.query.category).trim());
      where.push(`i.category = $${params.length}`);
    }
    if (req.query.q) {
      params.push(`%${String(req.query.q).trim().toLowerCase()}%`);
      where.push(
        `(lower(i.name) LIKE $${params.length} OR lower(COALESCE(i.sku,'')) LIKE $${params.length})`
      );
    }

    const result = await db.query(
      `${ITEM_SQL}
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY i.name`,
      params
    );

    const categories = await db.query(
      `SELECT DISTINCT category FROM ingredients WHERE is_active = true ORDER BY category`
    );

    res.json({
      items: result.rows,
      categories: categories.rows.map((row) => row.category),
      units: UNITS,
      reasons: MOVE_REASONS,
    });
  } catch (error) {
    serverError(res, error);
  }
};

exports.create = async (req, res) => {
  try {
    const body = readBody(req.body);
    if (body.error) return badRequest(res, body.error);

    const result = await db.query(
      `INSERT INTO ingredients
         (name, category, sku, unit, quantity, min_stock, purchase_price, supplier_id, expiry_date, notes, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING id`,
      [
        body.name,
        body.category,
        body.sku,
        body.unit,
        body.quantity,
        body.minStock,
        body.purchasePrice,
        body.supplierId,
        body.expiryDate,
        body.notes,
        body.isActive,
      ]
    );

    if (body.quantity > 0) {
      await db.query(
        `INSERT INTO ingredient_movements
           (ingredient_id, quantity, reason, note, performed_by)
         VALUES ($1, $2, 'Opening', 'Initial stock', $3)`,
        [result.rows[0].id, body.quantity, req.user?.id ?? null]
      );
    }

    const item = await db.query(`${ITEM_SQL} WHERE i.id = $1`, [result.rows[0].id]);
    res.status(201).json({ message: "Ingredient created", item: item.rows[0] });
  } catch (error) {
    const problem = databaseProblem(error, {
      unique: { name: "An ingredient with that name already exists.", sku: "That SKU is already in use." },
    });
    if (problem) return res.status(problem.status).json({ message: problem.message });
    serverError(res, error);
  }
};

exports.update = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown ingredient.");

    const body = readBody({ ...req.body, quantity: req.body?.quantity ?? 0 });
    if (body.error) return badRequest(res, body.error);

    // Quantity is managed via stock movements — update metadata only here.
    const result = await db.query(
      `UPDATE ingredients
          SET name = $1,
              category = $2,
              sku = $3,
              unit = $4,
              min_stock = $5,
              purchase_price = $6,
              supplier_id = $7,
              expiry_date = $8,
              notes = $9,
              is_active = $10,
              updated_at = now()
        WHERE id = $11
        RETURNING id`,
      [
        body.name,
        body.category,
        body.sku,
        body.unit,
        body.minStock,
        body.purchasePrice,
        body.supplierId,
        body.expiryDate,
        body.notes,
        body.isActive,
        id,
      ]
    );
    if (!result.rowCount) return notFound(res, "Ingredient not found.");

    const item = await db.query(`${ITEM_SQL} WHERE i.id = $1`, [id]);
    res.json({ message: "Ingredient updated", item: item.rows[0] });
  } catch (error) {
    const problem = databaseProblem(error, {
      unique: { name: "An ingredient with that name already exists.", sku: "That SKU is already in use." },
    });
    if (problem) return res.status(problem.status).json({ message: problem.message });
    serverError(res, error);
  }
};

exports.remove = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown ingredient.");

    const used = await db.query(
      "SELECT count(*)::int AS n FROM recipe_ingredients WHERE ingredient_id = $1",
      [id]
    );
    if (used.rows[0].n > 0) {
      return badRequest(
        res,
        "This ingredient is used in recipes. Remove it from recipes first, or mark it inactive."
      );
    }

    const result = await db.query(
      "DELETE FROM ingredients WHERE id = $1 RETURNING name",
      [id]
    );
    if (!result.rowCount) return notFound(res, "Ingredient not found.");
    res.json({ message: `Ingredient “${result.rows[0].name}” deleted.` });
  } catch (error) {
    const problem = databaseProblem(error);
    if (problem) return res.status(problem.status).json({ message: problem.message });
    serverError(res, error);
  }
};

exports.adjust = async (req, res) => {
  const client = await db.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown ingredient.");

    const quantity = Number(req.body?.quantity);
    const reason = String(req.body?.reason || "Adjustment");
    const note = text(req.body?.note, 300);

    if (!MOVE_REASONS.includes(reason)) {
      return badRequest(res, "Unknown stock movement reason.");
    }
    if (!Number.isFinite(quantity) || quantity === 0) {
      return badRequest(res, "Enter a non-zero quantity (negative to reduce stock).");
    }

    await client.query("BEGIN");
    const result = await moveIngredient(client, {
      ingredientId: id,
      quantity,
      reason,
      note,
      userId: req.user?.id ?? null,
    });
    if (result.error) {
      await client.query("ROLLBACK");
      return badRequest(res, result.error);
    }
    await client.query("COMMIT");

    const item = await db.query(`${ITEM_SQL} WHERE i.id = $1`, [id]);
    res.json({
      message: `${result.name} stock updated (${quantity > 0 ? "+" : ""}${quantity} ${result.unit})`,
      item: item.rows[0],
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

exports.movements = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown ingredient.");

    const result = await db.query(
      `SELECT m.id,
              m.quantity::float AS quantity,
              m.reason,
              m.note,
              m.reference,
              m.order_id AS "orderId",
              m.purchase_id AS "purchaseId",
              m.created_at AS "createdAt",
              u.display_name AS "performedByName"
         FROM ingredient_movements m
         LEFT JOIN users u ON u.id = m.performed_by
        WHERE m.ingredient_id = $1
        ORDER BY m.created_at DESC
        LIMIT 300`,
      [id]
    );
    res.json({ movements: result.rows });
  } catch (error) {
    serverError(res, error);
  }
};

exports.report = async (req, res) => {
  try {
    const type = String(req.query.type || "current");
    const dateFrom = String(req.query.dateFrom || "").trim();
    const dateTo = String(req.query.dateTo || "").trim();

    if (type === "low") {
      const rows = await db.query(
        `${ITEM_SQL} WHERE i.is_active = true AND i.quantity <= i.min_stock ORDER BY i.quantity, i.name`
      );
      return res.json({ type, rows: rows.rows });
    }

    if (type === "movements" || type === "wastage" || type === "consumption") {
      const params = [];
      const where = [];
      if (type === "wastage") where.push("m.reason = 'Waste'");
      if (type === "consumption") where.push("m.reason = 'Sale'");
      if (dateFrom) {
        params.push(dateFrom);
        where.push(`m.created_at >= $${params.length}::date`);
      }
      if (dateTo) {
        params.push(dateTo);
        where.push(`m.created_at < ($${params.length}::date + 1)`);
      }
      const rows = await db.query(
        `SELECT m.id,
                i.name AS "ingredientName",
                i.unit,
                m.quantity::float AS quantity,
                m.reason,
                m.note,
                m.reference,
                m.created_at AS "createdAt",
                u.display_name AS "performedByName"
           FROM ingredient_movements m
           JOIN ingredients i ON i.id = m.ingredient_id
           LEFT JOIN users u ON u.id = m.performed_by
          ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
          ORDER BY m.created_at DESC
          LIMIT 1000`,
        params
      );
      return res.json({ type, rows: rows.rows });
    }

    if (type === "valuation") {
      const rows = await db.query(
        `${ITEM_SQL} WHERE i.is_active = true ORDER BY (i.quantity * i.purchase_price) DESC, i.name`
      );
      const total = rows.rows.reduce((sum, row) => sum + Number(row.value || 0), 0);
      return res.json({ type, rows: rows.rows, total: round2(total) });
    }

    const rows = await db.query(
      `${ITEM_SQL} WHERE i.is_active = true ORDER BY i.name`
    );
    res.json({ type: "current", rows: rows.rows });
  } catch (error) {
    serverError(res, error);
  }
};
