/**
 * Ingredient stock helpers: unit conversion, availability checks,
 * and one-time order deduction / restore for completed sales.
 */

const MASS = new Set(["kg", "g"]);
const VOLUME = new Set(["liter", "l", "ml"]);

function normUnit(unit) {
  const value = String(unit || "pcs").trim().toLowerCase();
  if (value === "piece" || value === "pc" || value === "pcs") return "pcs";
  if (value === "l") return "liter";
  return value;
}

function family(unit) {
  const u = normUnit(unit);
  if (MASS.has(u)) return "mass";
  if (VOLUME.has(u)) return "volume";
  return "count";
}

/** Convert quantity into a comparable base unit (g / ml / pcs). */
function toBase(quantity, unit) {
  const qty = Number(quantity) || 0;
  const u = normUnit(unit);
  if (u === "kg") return qty * 1000;
  if (u === "g") return qty;
  if (u === "liter") return qty * 1000;
  if (u === "ml") return qty;
  return qty;
}

/** Convert from base units into the ingredient's storage unit. */
function fromBase(baseQty, unit) {
  const qty = Number(baseQty) || 0;
  const u = normUnit(unit);
  if (u === "kg") return Math.round((qty / 1000) * 1000) / 1000;
  if (u === "liter") return Math.round((qty / 1000) * 1000) / 1000;
  if (u === "g" || u === "ml") return Math.round(qty * 1000) / 1000;
  return Math.round(qty * 1000) / 1000;
}

function convertQuantity(quantity, fromUnit, toUnit) {
  const from = normUnit(fromUnit);
  const to = normUnit(toUnit);
  if (family(from) !== family(to)) {
    return {
      error: `Cannot convert ${from} to ${to}. Use matching measurement families.`,
    };
  }
  return { quantity: fromBase(toBase(quantity, from), to) };
}

async function loadRecipeNeeds(client, orderId) {
  const lines = await client.query(
    `SELECT oi.product_id AS "productId",
            sum(oi.quantity)::float AS quantity,
            max(oi.product_name) AS name
       FROM order_items oi
      WHERE oi.order_id = $1
      GROUP BY oi.product_id`,
    [orderId]
  );
  if (!lines.rowCount) return { needs: [], productQuantities: new Map() };

  const productQuantities = new Map(
    lines.rows.map((row) => [Number(row.productId), Number(row.quantity)])
  );

  const recipeRows = await client.query(
    `SELECT r.product_id AS "productId",
            ri.ingredient_id AS "ingredientId",
            ri.inventory_product_id AS "inventoryProductId",
            ri.quantity::float AS quantity,
            ri.unit AS unit,
            COALESCE(ing.name, p.name) AS name,
            COALESCE(ing.unit, ii.unit, p.unit, ri.unit) AS "stockUnit",
            COALESCE(ing.quantity, ii.quantity, 0)::float AS "stockOnHand"
       FROM recipes r
       JOIN recipe_ingredients ri ON ri.recipe_id = r.id
       LEFT JOIN ingredients ing ON ing.id = ri.ingredient_id AND ing.is_active = true
       LEFT JOIN products p ON p.id = ri.inventory_product_id
       LEFT JOIN inventory_items ii ON ii.product_id = ri.inventory_product_id
      WHERE r.product_id = ANY($1::int[])
        AND COALESCE(r.is_active, true) = true`,
    [[...productQuantities.keys()]]
  );

  const needsMap = new Map();
  for (const row of recipeRows.rows) {
    const portions = productQuantities.get(Number(row.productId)) || 0;
    if (portions <= 0) continue;

    const ingredientId = row.ingredientId != null ? Number(row.ingredientId) : null;
    const inventoryProductId =
      row.inventoryProductId != null ? Number(row.inventoryProductId) : null;
    if (!ingredientId && !inventoryProductId) continue;

    const converted = convertQuantity(
      Number(row.quantity) * portions,
      row.unit,
      row.stockUnit
    );
    if (converted.error) return { error: converted.error };

    const key = ingredientId
      ? `ing:${ingredientId}`
      : `prod:${inventoryProductId}`;
    const existing = needsMap.get(key);
    if (existing) {
      existing.quantity =
        Math.round((existing.quantity + converted.quantity) * 1000) / 1000;
    } else {
      needsMap.set(key, {
        key,
        ingredientId,
        inventoryProductId,
        name: row.name,
        unit: row.stockUnit,
        quantity: converted.quantity,
        stockOnHand: Number(row.stockOnHand) || 0,
      });
    }
  }

  return { needs: [...needsMap.values()], productQuantities };
}

/**
 * Deduct recipe ingredients once when an order is completed.
 * Idempotent via orders.inventory_deducted_at.
 */
async function deductForCompletedOrder(client, orderId, userId = null) {
  const order = await client.query(
    `SELECT id, status, inventory_deducted_at
       FROM orders
      WHERE id = $1
      FOR UPDATE`,
    [orderId]
  );
  if (!order.rowCount) return { error: "Order not found" };
  if (order.rows[0].inventory_deducted_at) {
    return { skipped: true, message: "Inventory already deducted for this order" };
  }
  if (order.rows[0].status === "Cancelled" || order.rows[0].status === "Reversed") {
    return { skipped: true, message: "Cancelled/reversed orders do not deduct stock" };
  }

  const loaded = await loadRecipeNeeds(client, orderId);
  if (loaded.error) return { error: loaded.error };
  const { needs } = loaded;

  for (const line of needs) {
    if (line.quantity > line.stockOnHand + 1e-9) {
      return {
        error: `Insufficient ${line.name}: need ${line.quantity} ${line.unit}, have ${line.stockOnHand} ${line.unit}`,
        insufficient: true,
      };
    }
  }

  for (const line of needs) {
    if (line.ingredientId) {
      await client.query(
        `UPDATE ingredients
            SET quantity = GREATEST(quantity - $1, 0), updated_at = now()
          WHERE id = $2`,
        [line.quantity, line.ingredientId]
      );
      await client.query(
        `INSERT INTO ingredient_movements
           (ingredient_id, quantity, reason, note, reference, order_id, performed_by)
         VALUES ($1, $2, 'Sale', $3, $4, $5, $6)`,
        [
          line.ingredientId,
          -line.quantity,
          line.name,
          String(orderId),
          orderId,
          userId,
        ]
      );
    } else if (line.inventoryProductId) {
      const item = await client.query(
        "SELECT id FROM inventory_items WHERE product_id = $1",
        [line.inventoryProductId]
      );
      if (!item.rowCount) continue;
      await client.query(
        `UPDATE inventory_items
            SET quantity = GREATEST(quantity - $1, 0), updated_at = now()
          WHERE id = $2`,
        [line.quantity, item.rows[0].id]
      );
      await client.query(
        `INSERT INTO stock_movements
           (item_id, quantity, reason, note, reference, performed_by)
         VALUES ($1, $2, 'Sale', $3, $4, $5)`,
        [
          item.rows[0].id,
          -line.quantity,
          line.name,
          String(orderId),
          userId,
        ]
      );
    }
  }

  // Also deduct track_stock finished goods that have no recipe.
  const tracked = await client.query(
    `SELECT oi.product_id AS "productId",
            sum(oi.quantity)::float AS quantity,
            max(oi.product_name) AS name
       FROM order_items oi
       JOIN products p ON p.id = oi.product_id
      WHERE oi.order_id = $1
        AND p.track_stock = true
        AND NOT EXISTS (
          SELECT 1 FROM recipes r
           WHERE r.product_id = oi.product_id AND COALESCE(r.is_active, true) = true
        )
      GROUP BY oi.product_id`,
    [orderId]
  );

  for (const row of tracked.rows) {
    const item = await client.query(
      `SELECT id, quantity::float AS quantity
         FROM inventory_items
        WHERE product_id = $1
        FOR UPDATE`,
      [row.productId]
    );
    if (!item.rowCount) continue;
    const have = Number(item.rows[0].quantity) || 0;
    const want = Number(row.quantity) || 0;
    if (want > have + 1e-9) {
      return {
        error: `Insufficient ${row.name}: need ${want}, have ${have}`,
        insufficient: true,
      };
    }
    await client.query(
      `UPDATE inventory_items
          SET quantity = GREATEST(quantity - $1, 0), updated_at = now()
        WHERE id = $2`,
      [want, item.rows[0].id]
    );
    await client.query(
      `INSERT INTO stock_movements
         (item_id, quantity, reason, note, reference, performed_by)
       VALUES ($1, $2, 'Sale', $3, $4, $5)`,
      [item.rows[0].id, -want, row.name, String(orderId), userId]
    );
  }

  await client.query(
    "UPDATE orders SET inventory_deducted_at = now(), updated_at = now() WHERE id = $1",
    [orderId]
  );

  return { ok: true, lines: needs.length + tracked.rowCount };
}

/**
 * Restore ingredient stock once when a completed order is cancelled/reversed.
 */
async function restoreForOrder(client, orderId, userId = null) {
  const order = await client.query(
    `SELECT id, inventory_deducted_at
       FROM orders
      WHERE id = $1
      FOR UPDATE`,
    [orderId]
  );
  if (!order.rowCount) return { error: "Order not found" };
  if (!order.rows[0].inventory_deducted_at) {
    return { skipped: true, message: "No inventory deduction to restore" };
  }

  const movements = await client.query(
    `SELECT ingredient_id AS "ingredientId",
            abs(quantity)::float AS quantity,
            note
       FROM ingredient_movements
      WHERE order_id = $1 AND reason = 'Sale' AND quantity < 0`,
    [orderId]
  );

  for (const row of movements.rows) {
    await client.query(
      `UPDATE ingredients
          SET quantity = quantity + $1, updated_at = now()
        WHERE id = $2`,
      [row.quantity, row.ingredientId]
    );
    await client.query(
      `INSERT INTO ingredient_movements
         (ingredient_id, quantity, reason, note, reference, order_id, performed_by)
       VALUES ($1, $2, 'Return', $3, $4, $5, $6)`,
      [
        row.ingredientId,
        row.quantity,
        row.note || "Order restored",
        String(orderId),
        orderId,
        userId,
      ]
    );
  }

  const productMoves = await client.query(
    `SELECT m.item_id AS "itemId",
            abs(m.quantity)::float AS quantity,
            m.note
       FROM stock_movements m
      WHERE m.reference = $1 AND m.reason = 'Sale' AND m.quantity < 0`,
    [String(orderId)]
  );

  for (const row of productMoves.rows) {
    await client.query(
      `UPDATE inventory_items
          SET quantity = quantity + $1, updated_at = now()
        WHERE id = $2`,
      [row.quantity, row.itemId]
    );
    await client.query(
      `INSERT INTO stock_movements
         (item_id, quantity, reason, note, reference, performed_by)
       VALUES ($1, $2, 'Return', $3, $4, $5)`,
      [row.itemId, row.quantity, row.note || "Order restored", String(orderId), userId]
    );
  }

  await client.query(
    "UPDATE orders SET inventory_deducted_at = NULL, updated_at = now() WHERE id = $1",
    [orderId]
  );

  return { ok: true };
}

async function moveIngredient(
  client,
  {
    ingredientId,
    quantity,
    reason,
    note = null,
    reference = null,
    orderId = null,
    purchaseId = null,
    userId = null,
    allowNegative = false,
  }
) {
  const change = Number(quantity);
  if (!Number.isFinite(change) || change === 0) {
    return { error: "Quantity must be a non-zero number." };
  }

  const item = await client.query(
    `SELECT id, name, quantity::float AS quantity, unit
       FROM ingredients
      WHERE id = $1
      FOR UPDATE`,
    [ingredientId]
  );
  if (!item.rowCount) return { error: "Ingredient not found." };

  const before = Number(item.rows[0].quantity) || 0;
  const after = before + change;
  if (!allowNegative && after < -1e-9) {
    return {
      error: `Only ${before} ${item.rows[0].unit} of ${item.rows[0].name} in stock.`,
    };
  }

  await client.query(
    `UPDATE ingredients
        SET quantity = GREATEST($1, 0), updated_at = now()
      WHERE id = $2`,
    [after, ingredientId]
  );
  await client.query(
    `INSERT INTO ingredient_movements
       (ingredient_id, quantity, reason, note, reference, order_id, purchase_id, performed_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      ingredientId,
      change,
      reason,
      note,
      reference,
      orderId,
      purchaseId,
      userId,
    ]
  );

  return {
    ok: true,
    before,
    after: Math.max(after, 0),
    name: item.rows[0].name,
    unit: item.rows[0].unit,
  };
}

module.exports = {
  normUnit,
  family,
  toBase,
  fromBase,
  convertQuantity,
  loadRecipeNeeds,
  deductForCompletedOrder,
  restoreForOrder,
  moveIngredient,
};
