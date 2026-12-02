const db = require("../config/db");
const {
  badRequest,
  notFound,
  serverError,
  databaseProblem,
  round2,
  text,
} = require("../helpers/http");
const { convertQuantity, normUnit } = require("../services/ingredientStock");

const RECIPE_SQL = `
  SELECT r.id,
         r.product_id AS "productId",
         r.name,
         r.notes,
         r.instructions,
         COALESCE(r.is_active, true) AS "isActive",
         r.selling_price::float AS "sellingPriceOverride",
         r.prep_time_minutes AS "prepTimeMinutes",
         COALESCE(r.servings, 1)::int AS servings,
         r.image_url AS "imageUrl",
         r.created_at AS "createdAt",
         r.updated_at AS "updatedAt",
         p.name AS "productName",
         p.price::float AS "menuPrice",
         COALESCE(r.selling_price, p.price)::float AS "productPrice",
         COALESCE(NULLIF(r.category, ''), c.name) AS category
    FROM recipes r
    JOIN products p ON p.id = r.product_id
    JOIN categories c ON c.id = p.category_id
`;

const INGREDIENT_SQL = `
  SELECT ri.id,
         ri.recipe_id AS "recipeId",
         ri.ingredient_id AS "ingredientId",
         ri.inventory_product_id AS "inventoryProductId",
         ri.quantity::float AS quantity,
         ri.unit,
         COALESCE(ing.name, p.name) AS "ingredientName",
         COALESCE(ing.purchase_price, i.cost_price, 0)::float AS "costPrice",
         COALESCE(ing.quantity, i.quantity, 0)::float AS "stockOnHand",
         COALESCE(ing.unit, i.unit, p.unit, ri.unit) AS "stockUnit"
    FROM recipe_ingredients ri
    LEFT JOIN ingredients ing ON ing.id = ri.ingredient_id
    LEFT JOIN products p ON p.id = ri.inventory_product_id
    LEFT JOIN inventory_items i ON i.product_id = ri.inventory_product_id
`;

function mapRecipe(row, ingredients = []) {
  const lines = ingredients.map((ing) => {
    const qty = Number(ing.quantity) || 0;
    const costPrice = Number(ing.costPrice) || 0;
    const stockUnit = ing.stockUnit || ing.unit;
    const toStock = convertQuantity(qty, ing.unit, stockUnit);
    const stockQty = toStock.error ? qty : toStock.quantity;
    const lineCost = round2(stockQty * costPrice);
    const unitCost =
      qty > 0 ? round2(lineCost / qty) : round2(costPrice);
    return {
      ...ing,
      unitCost,
      lineCost,
    };
  });
  const estimatedCost = round2(
    lines.reduce((sum, line) => sum + (Number(line.lineCost) || 0), 0)
  );
  const productPrice = Number(row.productPrice) || 0;
  const estimatedMargin = round2(productPrice - estimatedCost);
  const marginPercent =
    productPrice > 0 ? round2((estimatedMargin / productPrice) * 100) : 0;

  return {
    id: row.id,
    productId: row.productId,
    productName: row.productName,
    productPrice,
    menuPrice: Number(row.menuPrice) || productPrice,
    sellingPriceOverride:
      row.sellingPriceOverride == null ? null : Number(row.sellingPriceOverride),
    category: row.category,
    name: row.name,
    notes: row.notes || "",
    instructions: row.instructions || "",
    isActive: row.isActive !== false,
    prepTimeMinutes: row.prepTimeMinutes == null ? null : Number(row.prepTimeMinutes),
    servings: Number(row.servings) || 1,
    imageUrl: row.imageUrl || "",
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ingredients: lines,
    estimatedCost,
    estimatedMargin,
    marginPercent,
    costPerServing:
      (Number(row.servings) || 1) > 0
        ? round2(estimatedCost / (Number(row.servings) || 1))
        : estimatedCost,
  };
}

function readRecipeMeta(body = {}) {
  const category = text(body.category, 80);
  const prepRaw = body.prepTimeMinutes ?? body.prepTime;
  const prepTimeMinutes =
    prepRaw === "" || prepRaw == null ? null : Math.trunc(Number(prepRaw));
  const servingsRaw = body.servings;
  const servings =
    servingsRaw === "" || servingsRaw == null
      ? 1
      : Math.trunc(Number(servingsRaw));
  let imageUrl = String(body.imageUrl ?? "").trim();
  if (imageUrl.startsWith("data:")) {
    const match = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(
      imageUrl
    );
    if (!match) return { error: "Image upload must be a PNG, JPEG, WebP, or GIF." };
    if (imageUrl.length > 2_500_000) {
      return { error: "Image is too large. Use a smaller file." };
    }
  } else if (imageUrl && !/^https?:\/\//i.test(imageUrl) && !imageUrl.startsWith("/")) {
    return { error: "Image must be a URL or uploaded file." };
  } else if (imageUrl.length > 2048) {
    imageUrl = imageUrl.slice(0, 2048);
  }

  if (prepTimeMinutes != null && (!Number.isFinite(prepTimeMinutes) || prepTimeMinutes < 0)) {
    return { error: "Prep time must be zero or greater." };
  }
  if (!Number.isFinite(servings) || servings < 1) {
    return { error: "Servings must be at least 1." };
  }

  return { category, prepTimeMinutes, servings, imageUrl };
}

async function loadIngredients(recipeIds) {
  if (!recipeIds.length) return new Map();
  const result = await db.query(
    `${INGREDIENT_SQL}
      WHERE ri.recipe_id = ANY($1::int[])
      ORDER BY COALESCE(ing.name, p.name)`,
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
    return { error: "Add at least one ingredient." };
  }

  const seen = new Set();
  const ingredients = [];

  for (const entry of raw) {
    const ingredientId = Math.trunc(Number(entry?.ingredientId));
    const legacyProductId = Math.trunc(Number(entry?.inventoryProductId));
    const quantity = Number(entry?.quantity);
    const unit = normUnit(entry?.unit || "g");

    if (Number.isInteger(ingredientId) && ingredientId > 0) {
      if (!Number.isFinite(quantity) || quantity <= 0) {
        return { error: "Ingredient quantities must be greater than zero." };
      }
      if (seen.has(`i:${ingredientId}`)) {
        return { error: "Each ingredient can only appear once in a recipe." };
      }
      seen.add(`i:${ingredientId}`);
      ingredients.push({ ingredientId, inventoryProductId: null, quantity, unit });
      continue;
    }

    if (Number.isInteger(legacyProductId) && legacyProductId > 0) {
      if (!Number.isFinite(quantity) || quantity <= 0) {
        return { error: "Ingredient quantities must be greater than zero." };
      }
      if (seen.has(`p:${legacyProductId}`)) {
        return { error: "Each inventory item can only appear once in a recipe." };
      }
      seen.add(`p:${legacyProductId}`);
      ingredients.push({
        ingredientId: null,
        inventoryProductId: legacyProductId,
        quantity,
        unit,
      });
      continue;
    }

    return { error: "Every line must reference an ingredient." };
  }

  return { ingredients };
}

exports.dashboard = async (_req, res) => {
  try {
    const [summary, recent] = await Promise.all([
      db.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE COALESCE(is_active, true))::int AS active,
                (
                  SELECT count(DISTINCT COALESCE(ingredient_id, inventory_product_id))::int
                    FROM recipe_ingredients
                ) AS ingredients_used
           FROM recipes`
      ),
      db.query(
        `${RECIPE_SQL}
         ORDER BY r.updated_at DESC
         LIMIT 8`
      ),
    ]);

    const recentIds = recent.rows.map((row) => row.id);
    const ingredients = await loadIngredients(recentIds);

    res.json({
      summary: {
        totalRecipes: summary.rows[0].total,
        activeRecipes: summary.rows[0].active,
        ingredientsUsed: summary.rows[0].ingredients_used,
      },
      recent: recent.rows.map((row) => mapRecipe(row, ingredients.get(row.id) || [])),
    });
  } catch (error) {
    serverError(res, error);
  }
};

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
    if (req.query.active === "1") where.push("COALESCE(r.is_active, true) = true");
    if (req.query.active === "0") where.push("COALESCE(r.is_active, true) = false");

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
    const instructions = text(req.body?.instructions, 4000);
    const isActive = req.body?.isActive !== false;
    const sellingPriceRaw = req.body?.sellingPrice;
    const sellingPrice =
      sellingPriceRaw === "" || sellingPriceRaw == null
        ? null
        : round2(Number(sellingPriceRaw));
    const meta = readRecipeMeta(req.body);
    const normalized = normalizeIngredients(req.body?.ingredients);

    if (!Number.isInteger(productId) || productId < 1) {
      return badRequest(res, "Select a menu product for this recipe.");
    }
    if (!name) return badRequest(res, "Recipe name is required.");
    if (meta.error) return badRequest(res, meta.error);
    if (normalized.error) return badRequest(res, normalized.error);
    if (sellingPrice != null && (!Number.isFinite(sellingPrice) || sellingPrice < 0)) {
      return badRequest(res, "Selling price must be zero or greater.");
    }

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
      if (line.ingredientId) {
        const ingredient = await client.query(
          "SELECT id, unit FROM ingredients WHERE id = $1 AND is_active = true",
          [line.ingredientId]
        );
        if (!ingredient.rowCount) {
          await client.query("ROLLBACK");
          return badRequest(res, "One of the ingredients is missing or inactive.");
        }
        const converted = convertQuantity(
          line.quantity,
          line.unit,
          ingredient.rows[0].unit
        );
        if (converted.error) {
          await client.query("ROLLBACK");
          return badRequest(res, converted.error);
        }
      } else if (line.inventoryProductId) {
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
      `INSERT INTO recipes
         (product_id, name, notes, instructions, is_active, selling_price,
          category, prep_time_minutes, servings, image_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [
        productId,
        name,
        notes,
        instructions,
        isActive,
        sellingPrice,
        meta.category || null,
        meta.prepTimeMinutes,
        meta.servings,
        meta.imageUrl || null,
      ]
    );
    const recipeId = created.rows[0].id;

    for (const line of normalized.ingredients) {
      await client.query(
        `INSERT INTO recipe_ingredients
           (recipe_id, ingredient_id, inventory_product_id, quantity, unit)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          recipeId,
          line.ingredientId,
          line.inventoryProductId,
          line.quantity,
          line.unit,
        ]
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
    const instructions = text(req.body?.instructions, 4000);
    const isActive = req.body?.isActive !== false;
    const sellingPriceRaw = req.body?.sellingPrice;
    const sellingPrice =
      sellingPriceRaw === "" || sellingPriceRaw == null
        ? null
        : round2(Number(sellingPriceRaw));
    const productIdRaw = req.body?.productId;
    const productId =
      productIdRaw == null || productIdRaw === ""
        ? null
        : Math.trunc(Number(productIdRaw));
    const meta = readRecipeMeta(req.body);
    const normalized = normalizeIngredients(req.body?.ingredients);

    if (!name) return badRequest(res, "Recipe name is required.");
    if (meta.error) return badRequest(res, meta.error);
    if (normalized.error) return badRequest(res, normalized.error);
    if (sellingPrice != null && (!Number.isFinite(sellingPrice) || sellingPrice < 0)) {
      return badRequest(res, "Selling price must be zero or greater.");
    }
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
      if (line.ingredientId) {
        const ingredient = await client.query(
          "SELECT id, unit FROM ingredients WHERE id = $1 AND is_active = true",
          [line.ingredientId]
        );
        if (!ingredient.rowCount) {
          await client.query("ROLLBACK");
          return badRequest(res, "One of the ingredients is missing or inactive.");
        }
        const converted = convertQuantity(
          line.quantity,
          line.unit,
          ingredient.rows[0].unit
        );
        if (converted.error) {
          await client.query("ROLLBACK");
          return badRequest(res, converted.error);
        }
      } else if (line.inventoryProductId === nextProductId) {
        await client.query("ROLLBACK");
        return badRequest(res, "A recipe cannot use its own menu product as an ingredient.");
      }
    }

    await client.query(
      `UPDATE recipes
          SET product_id = $1,
              name = $2,
              notes = $3,
              instructions = $4,
              is_active = $5,
              selling_price = $6,
              category = $7,
              prep_time_minutes = $8,
              servings = $9,
              image_url = $10,
              updated_at = now()
        WHERE id = $11`,
      [
        nextProductId,
        name,
        notes,
        instructions,
        isActive,
        sellingPrice,
        meta.category || null,
        meta.prepTimeMinutes,
        meta.servings,
        meta.imageUrl || null,
        id,
      ]
    );
    await client.query("DELETE FROM recipe_ingredients WHERE recipe_id = $1", [id]);
    for (const line of normalized.ingredients) {
      await client.query(
        `INSERT INTO recipe_ingredients
           (recipe_id, ingredient_id, inventory_product_id, quantity, unit)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          id,
          line.ingredientId,
          line.inventoryProductId,
          line.quantity,
          line.unit,
        ]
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

/** Shared helper for legacy catalogue soft-check paths. */
exports.loadRecipeDeductions = async (client, productQuantities) => {
  const productIds = [...productQuantities.keys()];
  if (!productIds.length) return { recipeProductIds: new Set(), deductions: [] };

  const recipes = await client.query(
    `SELECT r.product_id AS "productId",
            ri.inventory_product_id AS "inventoryProductId",
            ri.ingredient_id AS "ingredientId",
            ri.quantity::float AS quantity,
            ri.unit,
            COALESCE(ing.name, p.name) AS name
       FROM recipes r
       JOIN recipe_ingredients ri ON ri.recipe_id = r.id
       LEFT JOIN ingredients ing ON ing.id = ri.ingredient_id
       LEFT JOIN products p ON p.id = ri.inventory_product_id
      WHERE r.product_id = ANY($1::int[])
        AND COALESCE(r.is_active, true) = true`,
    [productIds]
  );

  const recipeProductIds = new Set(
    recipes.rows.map((row) => Number(row.productId))
  );
  const deductionsMap = new Map();

  for (const row of recipes.rows) {
    const portions = Number(productQuantities.get(Number(row.productId))) || 0;
    if (portions <= 0) continue;
    if (row.ingredientId) continue; // handled by ingredientStock path
    if (!row.inventoryProductId) continue;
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
