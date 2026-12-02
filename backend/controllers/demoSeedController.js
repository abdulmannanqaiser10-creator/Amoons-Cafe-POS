const db = require("../config/db");
const { serverError, databaseProblem } = require("../helpers/http");
const { moveIngredient } = require("../services/ingredientStock");

const DEMO_SUPPLIERS = [
  {
    name: "Fresh Dairy Co",
    contactName: "Sara Ahmed",
    phone: "+92-300-1112233",
    itemsSupplied: "Milk, cheese, cream",
  },
  {
    name: "Bean Supply Co",
    contactName: "Omar Khan",
    phone: "+92-321-4455667",
    itemsSupplied: "Coffee beans, tea leaves",
  },
  {
    name: "Kitchen Staples",
    contactName: "Aisha Malik",
    phone: "+92-333-7788990",
    itemsSupplied: "Sugar, flour, oil, packaging",
  },
];

const DEMO_INGREDIENTS = [
  {
    name: "Coffee Beans",
    category: "Beverages",
    sku: "DEMO-COFFEE",
    unit: "g",
    quantity: 5000,
    minStock: 500,
    purchasePrice: 0.8,
    supplier: "Bean Supply Co",
    movements: [
      { reason: "Opening", quantity: 3000, note: "Demo opening balance" },
      { reason: "Purchase", quantity: 2000, note: "Demo bean purchase" },
    ],
  },
  {
    name: "Milk",
    category: "Dairy",
    sku: "DEMO-MILK",
    unit: "ml",
    quantity: 3500,
    minStock: 1000,
    purchasePrice: 0.12,
    supplier: "Fresh Dairy Co",
    expiryDays: 6,
    movements: [
      { reason: "Opening", quantity: 3000, note: "Demo opening balance" },
      { reason: "StockIn", quantity: 500, note: "Demo chilled delivery" },
    ],
  },
  {
    name: "Sugar",
    category: "Dry Goods",
    sku: "DEMO-SUGAR",
    unit: "g",
    quantity: 2000,
    minStock: 300,
    purchasePrice: 0.05,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 2000, note: "Demo opening balance" }],
  },
  {
    name: "Chocolate Syrup",
    category: "Beverages",
    sku: "DEMO-CHOC-SYR",
    unit: "ml",
    quantity: 1200,
    minStock: 200,
    purchasePrice: 0.25,
    supplier: "Kitchen Staples",
    movements: [
      { reason: "Opening", quantity: 1000, note: "Demo opening balance" },
      { reason: "Purchase", quantity: 200, note: "Demo syrup restock" },
    ],
  },
  {
    name: "Tea Leaves",
    category: "Beverages",
    sku: "DEMO-TEA",
    unit: "g",
    quantity: 80,
    minStock: 150,
    purchasePrice: 1.2,
    supplier: "Bean Supply Co",
    movements: [{ reason: "Opening", quantity: 80, note: "Demo low-stock sample" }],
  },
  {
    name: "Cooking Oil",
    category: "Dry Goods",
    sku: "DEMO-OIL",
    unit: "ml",
    quantity: 3000,
    minStock: 400,
    purchasePrice: 0.08,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 3000, note: "Demo opening balance" }],
  },
  {
    name: "Flour",
    category: "Dry Goods",
    sku: "DEMO-FLOUR",
    unit: "g",
    quantity: 4000,
    minStock: 500,
    purchasePrice: 0.04,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 4000, note: "Demo opening balance" }],
  },
  {
    name: "Chicken",
    category: "Protein",
    sku: "DEMO-CHICKEN",
    unit: "kg",
    quantity: 8,
    minStock: 2,
    purchasePrice: 950,
    supplier: "Fresh Dairy Co",
    movements: [
      { reason: "Opening", quantity: 6, note: "Demo opening balance" },
      { reason: "Purchase", quantity: 2, note: "Demo poultry delivery" },
    ],
  },
  {
    name: "Cheese",
    category: "Dairy",
    sku: "DEMO-CHEESE",
    unit: "g",
    quantity: 1500,
    minStock: 200,
    purchasePrice: 0.35,
    supplier: "Fresh Dairy Co",
    movements: [{ reason: "Opening", quantity: 1500, note: "Demo opening balance" }],
  },
  {
    name: "Burger Bun",
    category: "Bakery",
    sku: "DEMO-BUN",
    unit: "pcs",
    quantity: 60,
    minStock: 15,
    purchasePrice: 45,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 60, note: "Demo opening balance" }],
  },
  {
    name: "Cups",
    category: "Supplies",
    sku: "DEMO-CUPS",
    unit: "pcs",
    quantity: 18,
    minStock: 50,
    purchasePrice: 12,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 18, note: "Demo low-stock sample" }],
  },
  {
    name: "Rice",
    category: "Dry Goods",
    sku: "DEMO-RICE",
    unit: "kg",
    quantity: 12,
    minStock: 5,
    purchasePrice: 180,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 12, note: "Demo opening balance" }],
  },
  {
    name: "Potatoes",
    category: "Produce",
    sku: "DEMO-POTATO",
    unit: "kg",
    quantity: 3,
    minStock: 8,
    purchasePrice: 120,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 3, note: "Demo low-stock sample" }],
  },
  {
    name: "Beef",
    category: "Protein",
    sku: "DEMO-BEEF",
    unit: "kg",
    quantity: 2.5,
    minStock: 4,
    purchasePrice: 1400,
    supplier: "Fresh Dairy Co",
    movements: [{ reason: "Opening", quantity: 2.5, note: "Demo low-stock sample" }],
  },
  {
    name: "Tomatoes",
    category: "Produce",
    sku: "DEMO-TOMATO",
    unit: "kg",
    quantity: 4,
    minStock: 2,
    purchasePrice: 90,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 4, note: "Demo opening balance" }],
  },
  {
    name: "Onions",
    category: "Produce",
    sku: "DEMO-ONION",
    unit: "kg",
    quantity: 1.2,
    minStock: 3,
    purchasePrice: 80,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 1.2, note: "Demo low-stock sample" }],
  },
  {
    name: "Salt",
    category: "Dry Goods",
    sku: "DEMO-SALT",
    unit: "g",
    quantity: 800,
    minStock: 200,
    purchasePrice: 0.02,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 800, note: "Demo opening balance" }],
  },
  {
    name: "Spices",
    category: "Dry Goods",
    sku: "DEMO-SPICES",
    unit: "g",
    quantity: 45,
    minStock: 100,
    purchasePrice: 0.6,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 45, note: "Demo low-stock sample" }],
  },
  {
    name: "Bread Buns",
    category: "Bakery",
    sku: "DEMO-BREAD-BUN",
    unit: "pcs",
    quantity: 40,
    minStock: 12,
    purchasePrice: 40,
    supplier: "Kitchen Staples",
    movements: [{ reason: "Opening", quantity: 40, note: "Demo opening balance" }],
    skipIfIngredientExists: "Burger Bun",
  },
];

const DEMO_RECIPES = [
  {
    label: "Cappuccino",
    productPatterns: ["%cappuccino%"],
    avoidNameParts: [],
    lines: [
      { ingredient: "Coffee Beans", quantity: 18, unit: "g" },
      { ingredient: "Milk", quantity: 150, unit: "ml" },
      { ingredient: "Sugar", quantity: 10, unit: "g" },
    ],
  },
  {
    label: "Latte",
    productPatterns: ["%latte%"],
    avoidNameParts: ["mojito"],
    lines: [
      { ingredient: "Coffee Beans", quantity: 18, unit: "g" },
      { ingredient: "Milk", quantity: 200, unit: "ml" },
      { ingredient: "Sugar", quantity: 8, unit: "g" },
    ],
  },
  {
    label: "Hot Chocolate",
    productPatterns: ["%hot chocolate%", "%chocolate frappe%", "%chocolate%"],
    avoidNameParts: ["mojito", "syrup"],
    lines: [
      { ingredient: "Chocolate Syrup", quantity: 30, unit: "ml" },
      { ingredient: "Milk", quantity: 200, unit: "ml" },
    ],
  },
  {
    label: "Chicken Burger",
    productPatterns: ["%chicken%burger%", "%chicken burger%", "%burger%chicken%"],
    avoidNameParts: ["zinger", "demo"],
    demoProduct: { name: "Demo Chicken Burger", price: 550, categoryName: "Demo Menu" },
    lines: [
      { ingredient: "Chicken", quantity: 0.15, unit: "kg" },
      { ingredient: "Burger Bun", quantity: 1, unit: "pcs" },
      { ingredient: "Cheese", quantity: 20, unit: "g" },
    ],
  },
  {
    label: "Chicken Biryani",
    productPatterns: ["%biryani%", "%chicken biryani%"],
    avoidNameParts: [],
    demoProduct: { name: "Demo Chicken Biryani", price: 650, categoryName: "Demo Menu" },
    lines: [
      { ingredient: "Chicken", quantity: 0.25, unit: "kg" },
      { ingredient: "Rice", quantity: 0.15, unit: "kg" },
      { ingredient: "Cooking Oil", quantity: 20, unit: "ml" },
      { ingredient: "Spices", quantity: 5, unit: "g" },
      { ingredient: "Onions", quantity: 0.05, unit: "kg" },
    ],
  },
  {
    label: "Chicken Karahi",
    productPatterns: ["%karahi%", "%chicken karahi%"],
    avoidNameParts: [],
    demoProduct: { name: "Demo Chicken Karahi", price: 720, categoryName: "Demo Menu" },
    lines: [
      { ingredient: "Chicken", quantity: 0.3, unit: "kg" },
      { ingredient: "Tomatoes", quantity: 0.1, unit: "kg" },
      { ingredient: "Onions", quantity: 0.08, unit: "kg" },
      { ingredient: "Cooking Oil", quantity: 30, unit: "ml" },
      { ingredient: "Spices", quantity: 8, unit: "g" },
    ],
  },
  {
    label: "French Fries",
    productPatterns: ["%french fries%", "%fries%"],
    avoidNameParts: ["mojito"],
    demoProduct: { name: "Demo French Fries", price: 320, categoryName: "Demo Menu" },
    lines: [
      { ingredient: "Potatoes", quantity: 0.2, unit: "kg" },
      { ingredient: "Cooking Oil", quantity: 40, unit: "ml" },
      { ingredient: "Salt", quantity: 2, unit: "g" },
    ],
  },
  {
    label: "Chicken Sandwich",
    productPatterns: ["%chicken sandwich%", "%sandwich%chicken%"],
    avoidNameParts: [],
    demoProduct: { name: "Demo Chicken Sandwich", price: 480, categoryName: "Demo Menu" },
    lines: [
      { ingredient: "Chicken", quantity: 0.12, unit: "kg" },
      { ingredient: "Bread Buns", quantity: 1, unit: "pcs", altIngredient: "Burger Bun" },
      { ingredient: "Cheese", quantity: 15, unit: "g" },
      { ingredient: "Tomatoes", quantity: 0.03, unit: "kg" },
    ],
  },
  {
    label: "Beef Burger",
    productPatterns: ["%beef%burger%", "%beef burger%"],
    avoidNameParts: [],
    demoProduct: { name: "Demo Beef Burger", price: 620, categoryName: "Demo Menu" },
    lines: [
      { ingredient: "Beef", quantity: 0.15, unit: "kg" },
      { ingredient: "Burger Bun", quantity: 1, unit: "pcs" },
      { ingredient: "Cheese", quantity: 20, unit: "g" },
      { ingredient: "Onions", quantity: 0.02, unit: "kg" },
    ],
  },
  {
    label: "Daal Chawal",
    productPatterns: ["%daal%", "%chawal%", "%dal%"],
    avoidNameParts: [],
    demoProduct: { name: "Demo Daal Chawal", price: 380, categoryName: "Demo Menu" },
    lines: [
      { ingredient: "Rice", quantity: 0.15, unit: "kg" },
      { ingredient: "Spices", quantity: 4, unit: "g" },
      { ingredient: "Cooking Oil", quantity: 15, unit: "ml" },
      { ingredient: "Onions", quantity: 0.04, unit: "kg" },
    ],
  },
  {
    label: "Zinger Burger",
    productPatterns: ["%zinger%"],
    avoidNameParts: [],
    demoProduct: { name: "Demo Zinger Burger", price: 590, categoryName: "Demo Menu" },
    lines: [
      { ingredient: "Chicken", quantity: 0.18, unit: "kg" },
      { ingredient: "Burger Bun", quantity: 1, unit: "pcs" },
      { ingredient: "Cheese", quantity: 15, unit: "g" },
      { ingredient: "Flour", quantity: 20, unit: "g" },
    ],
  },
];

function formatExpiry(daysFromNow) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysFromNow);
  return date.toISOString().slice(0, 10);
}

async function ensureSupplier(client, row) {
  const existing = await client.query(
    `SELECT id FROM suppliers WHERE lower(name) = lower($1)`,
    [row.name]
  );
  if (existing.rowCount) return { id: existing.rows[0].id, created: false };

  const inserted = await client.query(
    `INSERT INTO suppliers (name, contact_name, phone, items_supplied, is_active)
     VALUES ($1, $2, $3, $4, true)
     RETURNING id`,
    [row.name, row.contactName || null, row.phone || null, row.itemsSupplied || null]
  );
  return { id: inserted.rows[0].id, created: true };
}

async function ingredientIdByName(client, name) {
  const row = await client.query(
    `SELECT id FROM ingredients WHERE lower(name) = lower($1)`,
    [name]
  );
  return row.rowCount ? row.rows[0].id : null;
}

async function ensureIngredient(client, def, supplierIds, userId) {
  const existing = await client.query(
    `SELECT id, quantity::float AS quantity FROM ingredients WHERE lower(name) = lower($1)`,
    [def.name]
  );
  if (existing.rowCount) {
    return { id: existing.rows[0].id, created: false };
  }

  const supplierId = supplierIds.get(def.supplier) || null;
  const expiryDate = def.expiryDays != null ? formatExpiry(def.expiryDays) : null;

  const inserted = await client.query(
    `INSERT INTO ingredients
       (name, category, sku, unit, quantity, min_stock, purchase_price, supplier_id, expiry_date, notes, is_active)
     VALUES ($1, $2, $3, $4, 0, $5, $6, $7, $8, $9, true)
     RETURNING id`,
    [
      def.name,
      def.category,
      def.sku,
      def.unit,
      def.minStock,
      def.purchasePrice,
      supplierId,
      expiryDate,
      "Demo seed item",
    ]
  );
  const ingredientId = inserted.rows[0].id;

  for (const move of def.movements || []) {
    const moved = await moveIngredient(client, {
      ingredientId,
      quantity: move.quantity,
      reason: move.reason,
      note: move.note,
      reference: "demo-seed",
      userId,
    });
    if (moved.error) throw new Error(moved.error);
  }

  const finalQty = await client.query(
    `SELECT quantity::float AS quantity FROM ingredients WHERE id = $1`,
    [ingredientId]
  );
  const have = Number(finalQty.rows[0]?.quantity) || 0;
  if (Math.abs(have - def.quantity) > 0.05) {
    const delta = def.quantity - have;
    if (Math.abs(delta) > 0.001) {
      const moved = await moveIngredient(client, {
        ingredientId,
        quantity: delta,
        reason: "Adjustment",
        note: "Demo seed quantity tune",
        reference: "demo-seed",
        userId,
      });
      if (moved.error) throw new Error(moved.error);
    }
  }

  return { id: ingredientId, created: true };
}

async function ensureDemoCategoryId(client, preferredName = "Demo Menu") {
  const names = [preferredName, "Demo Menu", "Sample Demo"].filter(
    (n, i, arr) => arr.indexOf(n) === i
  );
  for (const name of names) {
    const row = await client.query(
      `SELECT id FROM categories WHERE lower(name) = lower($1)`,
      [name]
    );
    if (row.rowCount) return row.rows[0].id;
  }
  const inserted = await client.query(
    `INSERT INTO categories (name, sort_order) VALUES ($1, $2) RETURNING id`,
    ["Demo Menu", 999]
  );
  return inserted.rows[0].id;
}

/**
 * Finds or creates a demo menu product for recipe linking (track_stock off).
 */
async function ensureDemoProduct(client, { name, price, categoryName = "Demo Menu" }) {
  const categoryId = await ensureDemoCategoryId(client, categoryName);
  const existing = await client.query(
    `SELECT id FROM products WHERE lower(name) = lower($1)`,
    [name]
  );
  if (existing.rowCount) return existing.rows[0].id;

  const inserted = await client.query(
    `INSERT INTO products (category_id, name, price, is_available, track_stock)
     VALUES ($1, $2, $3, true, false)
     RETURNING id`,
    [categoryId, name, price ?? 0]
  );
  return inserted.rows[0].id;
}

async function findMenuProduct(client, patterns, avoidNameParts = []) {
  for (const pattern of patterns) {
    const rows = await client.query(
      `SELECT id, name
         FROM products
        WHERE COALESCE(is_available, true) = true
          AND lower(name) LIKE lower($1)
        ORDER BY id`,
      [pattern]
    );
    for (const row of rows.rows) {
      const lower = String(row.name).toLowerCase();
      if (avoidNameParts.some((part) => lower.includes(part))) continue;
      return row;
    }
  }
  return null;
}

async function ensureRecipe(client, def, ingredientIds, userId) {
  let product = await findMenuProduct(client, def.productPatterns || [], def.avoidNameParts);
  if (!product && def.demoProduct) {
    const dp =
      typeof def.demoProduct === "string"
        ? { name: def.demoProduct, price: 500, categoryName: "Demo Menu" }
        : def.demoProduct;
    const productId = await ensureDemoProduct(client, {
      name: dp.name,
      price: dp.price,
      categoryName: dp.categoryName || "Demo Menu",
    });
    product = { id: productId, name: dp.name };
  }
  if (!product) {
    return { skipped: true, label: def.label, reason: "No matching menu product" };
  }

  const existingRecipe = await client.query(
    `SELECT id FROM recipes WHERE product_id = $1`,
    [product.id]
  );
  if (existingRecipe.rowCount) {
    return { skipped: true, label: def.label, productName: product.name, reason: "Recipe exists" };
  }

  const recipeName = def.label;
  const created = await client.query(
    `INSERT INTO recipes (product_id, name, notes, is_active)
     VALUES ($1, $2, $3, true)
     RETURNING id`,
    [product.id, recipeName, `Demo recipe linked to ${product.name}`]
  );
  const recipeId = created.rows[0].id;

  for (const line of def.lines) {
    let ingredientId = ingredientIds.get(line.ingredient);
    if (!ingredientId && line.altIngredient) {
      ingredientId = ingredientIds.get(line.altIngredient);
    }
    if (!ingredientId) continue;

    const dup = await client.query(
      `SELECT id FROM recipe_ingredients
        WHERE recipe_id = $1 AND ingredient_id = $2`,
      [recipeId, ingredientId]
    );
    if (dup.rowCount) continue;

    await client.query(
      `INSERT INTO recipe_ingredients (recipe_id, ingredient_id, quantity, unit)
       VALUES ($1, $2, $3, $4)`,
      [recipeId, ingredientId, line.quantity, line.unit]
    );
  }

  return { created: true, label: def.label, productName: product.name, recipeId };
}

/**
 * POST /api/admin/ingredients/seed-demo
 * Idempotent demo suppliers, ingredients, movements, and recipes.
 */
exports.seedInventoryDemo = async (req, res) => {
  const client = await db.connect();
  const userId = req.user?.id ?? null;
  const stats = {
    suppliersCreated: 0,
    ingredientsCreated: 0,
    ingredientsSkipped: 0,
    recipesCreated: 0,
    recipesSkipped: [],
    recipeDetails: [],
  };

  try {
    await client.query("BEGIN");

    const supplierIds = new Map();
    for (const supplier of DEMO_SUPPLIERS) {
      const result = await ensureSupplier(client, supplier);
      supplierIds.set(supplier.name, result.id);
      if (result.created) stats.suppliersCreated += 1;
    }

    const ingredientIds = new Map();
    for (const def of DEMO_INGREDIENTS) {
      if (def.skipIfIngredientExists) {
        const coverId = await ingredientIdByName(client, def.skipIfIngredientExists);
        if (coverId) {
          ingredientIds.set(def.name, coverId);
          ingredientIds.set(def.skipIfIngredientExists, coverId);
          stats.ingredientsSkipped += 1;
          continue;
        }
      }
      const result = await ensureIngredient(client, def, supplierIds, userId);
      ingredientIds.set(def.name, result.id);
      if (result.created) stats.ingredientsCreated += 1;
      else stats.ingredientsSkipped += 1;
    }

    for (const def of DEMO_RECIPES) {
      const allIds = new Map(ingredientIds);
      for (const line of def.lines) {
        if (!allIds.has(line.ingredient)) {
          const id = await ingredientIdByName(client, line.ingredient);
          if (id) allIds.set(line.ingredient, id);
        }
        if (line.altIngredient && !allIds.has(line.altIngredient)) {
          const altId = await ingredientIdByName(client, line.altIngredient);
          if (altId) allIds.set(line.altIngredient, altId);
        }
      }
      const recipeResult = await ensureRecipe(client, def, allIds, userId);
      if (recipeResult.created) {
        stats.recipesCreated += 1;
        stats.recipeDetails.push({
          label: recipeResult.label,
          product: recipeResult.productName,
        });
      } else {
        stats.recipesSkipped.push({
          label: recipeResult.label,
          product: recipeResult.productName,
          reason: recipeResult.reason,
        });
      }
    }

    await client.query("COMMIT");

    res.json({
      message: "Demo inventory data loaded (existing records were left unchanged).",
      stats,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    const problem = databaseProblem(error);
    if (problem) return res.status(problem.status).json({ message: problem.message });
    serverError(res, error);
  } finally {
    client.release();
  }
};