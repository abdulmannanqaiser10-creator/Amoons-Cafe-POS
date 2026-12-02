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
         COALESCE(i.selling_price, 0)::float AS "sellingPrice",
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
         round((i.quantity * i.purchase_price)::numeric, 2)::float AS value,
         (
           SELECT count(*)::int
             FROM recipe_ingredients ri
            WHERE ri.ingredient_id = i.id
         ) AS "recipeCount"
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
  const sellingPrice = toNumber(body.sellingPrice, 0);
  const supplierId =
    body.supplierId == null || body.supplierId === ""
      ? null
      : Math.trunc(Number(body.supplierId));
  const expiryDate = body.expiryDate ? String(body.expiryDate).slice(0, 10) : null;
  const notes = text(body.notes, 500);
  const isActive = body.isActive !== false;

  if (!name) return { error: "Ingredient name is required." };
  if (!UNITS.includes(unit)) return { error: "Choose a valid unit (kg, g, liter, ml, pcs)." };
  if (quantity < 0 || minStock < 0 || purchasePrice < 0 || sellingPrice < 0) {
    return { error: "Stock, minimum stock, and prices cannot be negative." };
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
    sellingPrice,
    supplierId,
    expiryDate,
    notes,
    isActive,
  };
}

exports.dashboard = async (req, res) => {
  try {
    const dateFrom = String(req.query.dateFrom || "").trim();
    const dateTo = String(req.query.dateTo || "").trim();
    const moveParams = [];
    const moveWhere = [];
    if (dateFrom) {
      moveParams.push(dateFrom);
      moveWhere.push(`m.created_at >= $${moveParams.length}::date`);
    }
    if (dateTo) {
      moveParams.push(dateTo);
      moveWhere.push(`m.created_at < ($${moveParams.length}::date + 1)`);
    }
    const moveFilter = moveWhere.length ? `WHERE ${moveWhere.join(" AND ")}` : "";

    const [summary, low, byCategory, movementTotals, monthly, topConsumption, recipes] =
      await Promise.all([
        db.query(
          `SELECT count(*)::int AS total,
                  count(*) FILTER (WHERE quantity > 0)::int AS available,
                  count(*) FILTER (WHERE quantity > 0 AND quantity <= min_stock)::int AS low,
                  count(*) FILTER (WHERE quantity <= 0)::int AS out,
                  count(DISTINCT nullif(trim(category), ''))::int AS categories,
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
        db.query(
          `SELECT category AS name,
                  count(*)::int AS count,
                  COALESCE(sum(quantity * purchase_price), 0)::float AS value
             FROM ingredients
            WHERE is_active = true
            GROUP BY category
            ORDER BY value DESC, name
            LIMIT 8`
        ),
        db.query(
          `SELECT
              COALESCE(sum(quantity) FILTER (WHERE quantity > 0), 0)::float AS "stockIn",
              COALESCE(sum(abs(quantity)) FILTER (WHERE quantity < 0), 0)::float AS "stockOut",
              COALESCE(sum(abs(quantity)) FILTER (WHERE reason = 'Sale' AND quantity < 0), 0)::float AS consumption,
              COALESCE(sum(abs(quantity)) FILTER (WHERE reason = 'Waste' AND quantity < 0), 0)::float AS wastage,
              count(*) FILTER (WHERE quantity > 0)::int AS "stockInEvents",
              count(*) FILTER (WHERE quantity < 0)::int AS "stockOutEvents"
             FROM ingredient_movements m
            ${moveFilter}`,
          moveParams
        ),
        db.query(
          `SELECT to_char(date_trunc('month', m.created_at), 'YYYY-MM') AS month,
                  COALESCE(sum(quantity) FILTER (WHERE quantity > 0), 0)::float AS "stockIn",
                  COALESCE(sum(abs(quantity)) FILTER (WHERE quantity < 0), 0)::float AS "stockOut",
                  COALESCE(sum(abs(quantity)) FILTER (WHERE reason = 'Sale' AND quantity < 0), 0)::float AS consumption
             FROM ingredient_movements m
            WHERE m.created_at >= (date_trunc('month', now()) - interval '5 months')
            GROUP BY 1
            ORDER BY 1`
        ),
        db.query(
          `SELECT i.name,
                  i.unit,
                  COALESCE(sum(abs(m.quantity)), 0)::float AS quantity,
                  COALESCE(sum(abs(m.quantity) * i.purchase_price), 0)::float AS cost
             FROM ingredient_movements m
             JOIN ingredients i ON i.id = m.ingredient_id
            WHERE m.reason = 'Sale' AND m.quantity < 0
              ${moveWhere.length ? `AND ${moveWhere.join(" AND ")}` : ""}
            GROUP BY i.id, i.name, i.unit
            ORDER BY quantity DESC
            LIMIT 8`,
          moveParams
        ),
        db.query(
          `SELECT count(*)::int AS total,
                  count(*) FILTER (WHERE COALESCE(is_active, true))::int AS active
             FROM recipes`
        ),
      ]);

    const recipeCosts = await db.query(
      `SELECT r.id,
              r.name,
              p.price::float AS "productPrice",
              COALESCE((
                SELECT sum(
                  (ri.quantity * CASE
                    WHEN lower(ri.unit) = 'kg' AND lower(ing.unit) = 'g' THEN 1000
                    WHEN lower(ri.unit) = 'g' AND lower(ing.unit) = 'kg' THEN 0.001
                    WHEN lower(ri.unit) IN ('liter','l') AND lower(ing.unit) = 'ml' THEN 1000
                    WHEN lower(ri.unit) = 'ml' AND lower(ing.unit) IN ('liter','l') THEN 0.001
                    ELSE 1
                  END) * COALESCE(ing.purchase_price, 0)
                )
                FROM recipe_ingredients ri
                JOIN ingredients ing ON ing.id = ri.ingredient_id
               WHERE ri.recipe_id = r.id
              ), 0)::float AS "estimatedCost"
         FROM recipes r
         JOIN products p ON p.id = r.product_id
        WHERE COALESCE(r.is_active, true) = true
        ORDER BY r.updated_at DESC
        LIMIT 8`
    );

    const costing = recipeCosts.rows.map((row) => {
      const cost = round2(row.estimatedCost);
      const sell = round2(row.productPrice);
      const profit = round2(sell - cost);
      return {
        id: row.id,
        name: row.name,
        estimatedCost: cost,
        productPrice: sell,
        estimatedMargin: profit,
        marginPercent: sell > 0 ? round2((profit / sell) * 100) : 0,
      };
    });

    res.json({
      summary: {
        totalIngredients: summary.rows[0].total,
        availableStock: summary.rows[0].available,
        lowStockItems: summary.rows[0].low,
        outOfStockItems: summary.rows[0].out,
        totalCategories: summary.rows[0].categories,
        totalInventoryValue: round2(summary.rows[0].value),
        totalRecipes: recipes.rows[0].total,
        activeRecipes: recipes.rows[0].active,
        stockIn: round2(movementTotals.rows[0].stockIn),
        stockOut: round2(movementTotals.rows[0].stockOut),
        consumption: round2(movementTotals.rows[0].consumption),
        wastage: round2(movementTotals.rows[0].wastage),
        stockInEvents: movementTotals.rows[0].stockInEvents,
        stockOutEvents: movementTotals.rows[0].stockOutEvents,
      },
      alerts: low.rows,
      byCategory: byCategory.rows,
      monthly: monthly.rows,
      topConsumption: topConsumption.rows,
      recipeCosting: costing,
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
         (name, category, sku, unit, quantity, min_stock, purchase_price, selling_price, supplier_id, expiry_date, notes, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING id`,
      [
        body.name,
        body.category,
        body.sku,
        body.unit,
        body.quantity,
        body.minStock,
        body.purchasePrice,
        body.sellingPrice,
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
              selling_price = $7,
              supplier_id = $8,
              expiry_date = $9,
              notes = $10,
              is_active = $11,
              updated_at = now()
        WHERE id = $12
        RETURNING id`,
      [
        body.name,
        body.category,
        body.sku,
        body.unit,
        body.minStock,
        body.purchasePrice,
        body.sellingPrice,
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
    const reference = text(req.body?.reference ?? req.body?.invoiceNumber, 80);
    const expiryDate = req.body?.expiryDate
      ? String(req.body.expiryDate).slice(0, 10)
      : null;

    if (!MOVE_REASONS.includes(reason)) {
      return badRequest(res, "Unknown stock movement reason.");
    }
    if (!Number.isFinite(quantity) || quantity === 0) {
      return badRequest(res, "Enter a non-zero quantity (negative to reduce stock).");
    }
    if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      return badRequest(res, "Expiry date must be YYYY-MM-DD.");
    }

    await client.query("BEGIN");
    const result = await moveIngredient(client, {
      ingredientId: id,
      quantity,
      reason,
      note,
      reference: reference || null,
      userId: req.user?.id ?? null,
    });
    if (result.error) {
      await client.query("ROLLBACK");
      return badRequest(res, result.error);
    }
    if (expiryDate) {
      await client.query(
        `UPDATE ingredients
            SET expiry_date = $1::date, updated_at = now()
          WHERE id = $2`,
        [expiryDate, id]
      );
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
              m.quantity_before::float AS "quantityBefore",
              m.quantity_after::float AS "quantityAfter",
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

/** Global stock ledger across all ingredients. */
exports.ledger = async (req, res) => {
  try {
    const params = [];
    const where = [];
    if (req.query.q) {
      params.push(`%${String(req.query.q).trim().toLowerCase()}%`);
      where.push(`lower(i.name) LIKE $${params.length}`);
    }
    if (req.query.reason) {
      params.push(String(req.query.reason));
      where.push(`m.reason = $${params.length}`);
    }
    if (req.query.dateFrom) {
      params.push(String(req.query.dateFrom));
      where.push(`m.created_at >= $${params.length}::date`);
    }
    if (req.query.dateTo) {
      params.push(String(req.query.dateTo));
      where.push(`m.created_at < ($${params.length}::date + 1)`);
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    params.push(limit, offset);

    const result = await db.query(
      `SELECT m.id,
              m.ingredient_id AS "ingredientId",
              i.name AS "ingredientName",
              i.unit,
              m.quantity::float AS quantity,
              m.quantity_before::float AS "quantityBefore",
              m.quantity_after::float AS "quantityAfter",
              m.reason,
              m.note,
              m.reference,
              m.order_id AS "orderId",
              m.purchase_id AS "purchaseId",
              m.created_at AS "createdAt",
              u.display_name AS "performedByName"
         FROM ingredient_movements m
         JOIN ingredients i ON i.id = m.ingredient_id
         LEFT JOIN users u ON u.id = m.performed_by
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY m.created_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    res.json({ movements: result.rows, limit, offset });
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

    if (type === "purchases" || type === "supplier") {
      const params = [];
      const where = [];
      if (dateFrom) {
        params.push(dateFrom);
        where.push(`p.purchase_date >= $${params.length}::date`);
      }
      if (dateTo) {
        params.push(dateTo);
        where.push(`p.purchase_date <= $${params.length}::date`);
      }
      if (type === "supplier" && req.query.supplierId) {
        params.push(Number(req.query.supplierId));
        where.push(`p.supplier_id = $${params.length}`);
      }
      const rows = await db.query(
        `SELECT p.id,
                p.po_number AS "poNumber",
                p.invoice_number AS "invoiceNumber",
                p.purchase_date AS "purchaseDate",
                p.status,
                p.total_amount::float AS "totalAmount",
                s.name AS "supplierName",
                s.id AS "supplierId"
           FROM purchases p
           LEFT JOIN suppliers s ON s.id = p.supplier_id
          ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
          ORDER BY p.purchase_date DESC, p.id DESC
          LIMIT 500`,
        params
      );
      return res.json({ type, rows: rows.rows });
    }

    const rows = await db.query(
      `${ITEM_SQL} WHERE i.is_active = true ORDER BY i.name`
    );
    res.json({ type: "current", rows: rows.rows });
  } catch (error) {
    serverError(res, error);
  }
};
