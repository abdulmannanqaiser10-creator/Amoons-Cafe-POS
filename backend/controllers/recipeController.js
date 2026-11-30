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

const RECIPE_SQL = `
  SELECT r.id,
         r.product_id AS "productId",
         r.name,
         r.notes,
         r.created_at AS "createdAt",
         r.updated_at AS "updatedAt",
         p.name AS "productName",
         p.price::float AS "productPrice",
         c.name AS category
    FROM recipes r
    JOIN products p ON p.id = r.product_id
    JOIN categories c ON c.id = p.category_id
`;

const INGREDIENT_SQL = `
  SELECT ri.id,
         ri.recipe_id AS "recipeId",
         ri.inventory_product_id AS "inventoryProductId",
         ri.quantity::float AS quantity,
         ri.unit,
         p.name AS "ingredientName",
         COALESCE(i.cost_price, 0)::float AS "costPrice",
         COALESCE(i.quantity, 0)::float AS "stockOnHand",
         COALESCE(i.unit, p.unit, ri.unit) AS "stockUnit"
    FROM recipe_ingredients ri
    JOIN products p ON p.id = ri.inventory_product_id
    LEFT JOIN inventory_items i ON i.product_id = ri.inventory_product_id
`;

function mapRecipe(row, ingredients = []) {
  const lines = ingredients.map((ing) => {
    const lineCost = round2((Number(ing.quantity) || 0) * (Number(ing.costPrice) || 0));
    return { ...ing, lineCost };
  });
  const estimatedCost = round2(
    lines.reduce((sum, line) => sum + (Number(line.lineCost) || 0), 0)
  );
  return {
    id: row.id,
    productId: row.productId,
    productName: row.productName,
    productPrice: Number(row.productPrice) || 0,
    category: row.category,
    name: row.name,
    notes: row.notes || "",
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ingredients: lines,
    estimatedCost,
    estimatedMargin: round2((Number(row.productPrice) || 0) - estimatedCost),
  };
}

async function loadIngredients(recipeIds) {
  if (!recipeIds.length) return new Map();
  const result = await db.query(
    `${INGREDIENT_SQL}
      WHERE ri.recipe_id = ANY($1::int[])
      ORDER BY p.name`,
    [recipeIds]
  );
  const map = new Map();
  for (const row of result.rows) {
    const list = map.get(row.recipeId) || [];
    list.push(row);
    map.set(row.recipeId, list);
  }
  return map;
}

function normalizeIngredients(raw) {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { error: "Add at least one ingredient from inventory." };
  }

  const seen = new Set();
  const ingredients = [];

  for (const entry of raw) {
    const inventoryProductId = Math.trunc(Number(entry?.inventoryProductId));
    const quantity = Number(entry?.quantity);
    const unit = text(entry?.unit, 40) || "pcs";

    if (!Number.isInteger(inventoryProductId) || inventoryProductId < 1) {
      return { error: "Every ingredient must reference an inventory product." };
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { error: "Ingredient quantities must be greater than zero." };
    }
    if (seen.has(inventoryProductId)) {
      return { error: "Each inventory item can only appear once in a recipe." };
    }
    seen.add(inventoryProductId);
    ingredients.push({ inventoryProductId, quantity, unit });
  }

  return { ingredients };
}

exports.list = async (req, res) => {
  try {
    const params = [];
    const where = [];
    if (req.query.q) {
      params.push(`%${String(req.query.q).trim().toLowerCase()}%`);
      where.push(
        `(lower(r.name) LIKE $${params.length} OR lower(p.name) LIKE $${params.length})`
      );
    }

    const result = await db.query(
      `${RECIPE_SQL}
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY p.name`,
      params
    );
    const ingredients = await loadIngredients(result.rows.map((row) => row.id));
    res.json({
      recipes: result.rows.map((row) => mapRecipe(row, ingredients.get(row.id) || [])),
    });
  } catch (error) {
    serverError(res, error);
  }
};

exports.get = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown recipe.");

    const result = await db.query(`${RECIPE_SQL} WHERE r.id = $1`, [id]);
    if (!result.rowCount) return notFound(res, "That recipe was not found.");

    const ingredients = await loadIngredients([id]);
    res.json({ recipe: mapRecipe(result.rows[0], ingredients.get(id) || []) });
  } catch (error) {
    serverError(res, error);
  }
};

exports.create = async (req, res) => {
  const client = await db.connect();
  try {
    const productId = Math.trunc(Number(req.body?.productId));
    const name = text(req.body?.name, 160);
    const notes = text(req.body?.notes, 500);
    const normalized = normalizeIngredients(req.body?.ingredients);

    if (!Number.isInteger(productId) || productId < 1) {
      return badRequest(res, "Select a menu product for this recipe.");
    }
    if (!name) return badRequest(res, "Recipe name is required.");
    if (normalized.error) return badRequest(res, normalized.error);

    await client.query("BEGIN");

    const product = await client.query(
      "SELECT id, name FROM products WHERE id = $1 FOR UPDATE",
      [productId]
    );
    if (!product.rowCount) {
      await client.query("ROLLBACK");
      return notFound(res, "That menu product no longer exists.");
    }

    for (const line of normalized.ingredients) {
      if (line.inventoryProductId === productId) {
        await client.query("ROLLBACK");
        return badRequest(res, "A recipe cannot use its own menu product as an ingredient.");
      }
      const ingredient = await client.query(
        `SELECT p.id, i.id AS item_id
           FROM products p
           LEFT JOIN inventory_items i ON i.product_id = p.id
          WHERE p.id = $1`,
        [line.inventoryProductId]
      );
      if (!ingredient.rowCount) {
        await client.query("ROLLBACK");
        return badRequest(res, "One of the ingredients is not a valid product.");
      }
      if (!ingredient.rows[0].item_id) {
        await client.query(
          `INSERT INTO inventory_items (product_id, quantity, unit)
           VALUES ($1, 0, $2)
           ON CONFLICT (product_id) DO NOTHING`,
          [line.inventoryProductId, line.unit]
        );
        await client.query(
          "UPDATE products SET track_stock = true, updated_at = now() WHERE id = $1",
          [line.inventoryProductId]
        );
      }
    }

    const existing = await client.query(
      "SELECT id FROM recipes WHERE product_id = $1",
      [productId]
    );
    if (existing.rowCount) {
      await client.query("ROLLBACK");
      return badRequest(res, "That menu item already has a recipe. Edit it instead.");
    }

    const created = await client.query(
      `INSERT INTO recipes (product_id, name, notes)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [productId, name, notes]
    );
    const recipeId = created.rows[0].id;

    for (const line of normalized.ingredients) {
      await client.query(
        `INSERT INTO recipe_ingredients (recipe_id, inventory_product_id, quantity, unit)
         VALUES ($1, $2, $3, $4)`,
        [recipeId, line.inventoryProductId, line.quantity, line.unit]
      );
    }

    await client.query("COMMIT");

    const row = await db.query(`${RECIPE_SQL} WHERE r.id = $1`, [recipeId]);
    const ingredients = await loadIngredients([recipeId]);
    res.status(201).json({
      message: "Recipe created",
      recipe: mapRecipe(row.rows[0], ingredients.get(recipeId) || []),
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
    if (!Number.isInteger(id)) return badRequest(res, "Unknown recipe.");

    const name = text(req.body?.name, 160);
    const notes = text(req.body?.notes, 500);
    const productIdRaw = req.body?.productId;
    const productId =
      productIdRaw == null || productIdRaw === ""
        ? null
        : Math.trunc(Number(productIdRaw));
    const normalized = normalizeIngredients(req.body?.ingredients);

    if (!name) return badRequest(res, "Recipe name is required.");
    if (normalized.error) return badRequest(res, normalized.error);
    if (productId != null && (!Number.isInteger(productId) || productId < 1)) {
      return badRequest(res, "Select a valid menu product.");
    }

    await client.query("BEGIN");

    const current = await client.query(
      "SELECT id, product_id FROM recipes WHERE id = $1 FOR UPDATE",
      [id]
    );
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return notFound(res, "That recipe was not found.");
    }

    const nextProductId = productId || current.rows[0].product_id;

    if (nextProductId !== current.rows[0].product_id) {
      const clash = await client.query(
        "SELECT id FROM recipes WHERE product_id = $1 AND id <> $2",
        [nextProductId, id]
      );
      if (clash.rowCount) {
        await client.query("ROLLBACK");
        return badRequest(res, "That menu item already has a recipe.");
      }
      const product = await client.query(
        "SELECT id FROM products WHERE id = $1",
        [nextProductId]
      );
      if (!product.rowCount) {
        await client.query("ROLLBACK");
        return notFound(res, "That menu product no longer exists.");
      }
    }

    for (const line of normalized.ingredients) {
      if (line.inventoryProductId === nextProductId) {
        await client.query("ROLLBACK");
        return badRequest(res, "A recipe cannot use its own menu product as an ingredient.");
      }
      const ingredient = await client.query(
        `SELECT p.id, i.id AS item_id
           FROM products p
           LEFT JOIN inventory_items i ON i.product_id = p.id
          WHERE p.id = $1`,
        [line.inventoryProductId]
      );
      if (!ingredient.rowCount) {
        await client.query("ROLLBACK");
        return badRequest(res, "One of the ingredients is not a valid product.");
      }
      if (!ingredient.rows[0].item_id) {
        await client.query(
          `INSERT INTO inventory_items (product_id, quantity, unit)
           VALUES ($1, 0, $2)
           ON CONFLICT (product_id) DO NOTHING`,
          [line.inventoryProductId, line.unit]
        );
        await client.query(
          "UPDATE products SET track_stock = true, updated_at = now() WHERE id = $1",
          [line.inventoryProductId]
        );
      }
    }

    await client.query(
      `UPDATE recipes
          SET product_id = $1, name = $2, notes = $3, updated_at = now()
        WHERE id = $4`,
      [nextProductId, name, notes, id]
    );
    await client.query("DELETE FROM recipe_ingredients WHERE recipe_id = $1", [id]);
    for (const line of normalized.ingredients) {
      await client.query(
        `INSERT INTO recipe_ingredients (recipe_id, inventory_product_id, quantity, unit)
         VALUES ($1, $2, $3, $4)`,
        [id, line.inventoryProductId, line.quantity, line.unit]
      );
    }

    await client.query("COMMIT");

    const row = await db.query(`${RECIPE_SQL} WHERE r.id = $1`, [id]);
    const ingredients = await loadIngredients([id]);
    res.json({
      message: "Recipe updated",
      recipe: mapRecipe(row.rows[0], ingredients.get(id) || []),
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

exports.remove = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown recipe.");

    const result = await db.query(
      "DELETE FROM recipes WHERE id = $1 RETURNING id, name",
      [id]
    );
    if (!result.rowCount) return notFound(res, "That recipe was not found.");

    res.json({ message: `Recipe “${result.rows[0].name}” deleted.` });
  } catch (error) {
    serverError(res, error);
  }
};

/** Shared helper for order stock resolution. */
exports.loadRecipeDeductions = async (client, productQuantities) => {
  const productIds = [...productQuantities.keys()];
  if (!productIds.length) return { recipeProductIds: new Set(), deductions: [] };

  const recipes = await client.query(
    `SELECT r.product_id AS "productId",
            ri.inventory_product_id AS "inventoryProductId",
            ri.quantity::float AS quantity,
            p.name AS name
       FROM recipes r
       JOIN recipe_ingredients ri ON ri.recipe_id = r.id
       JOIN products p ON p.id = ri.inventory_product_id
      WHERE r.product_id = ANY($1::int[])`,
    [productIds]
  );

  const recipeProductIds = new Set(
    recipes.rows.map((row) => Number(row.productId))
  );
  const deductionsMap = new Map();

  for (const row of recipes.rows) {
    const portions = Number(productQuantities.get(Number(row.productId))) || 0;
    if (portions <= 0) continue;
    const needed = round2(portions * Number(row.quantity));
    const key = Number(row.inventoryProductId);
    const existing = deductionsMap.get(key);
    if (existing) {
      existing.quantity = round2(existing.quantity + needed);
    } else {
      deductionsMap.set(key, {
        productId: key,
        quantity: needed,
        name: row.name,
      });
    }
  }

  return {
    recipeProductIds,
    deductions: [...deductionsMap.values()],
  };
};
