/**
 * End-to-end inventory + recipe deduction smoke test against the configured DB.
 * Run: node scripts/test-inventory-flow.js
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const db = require("../config/db");
const { ensureSchema } = require("../config/schema");
const {
  deductForCompletedOrder,
  restoreForOrder,
} = require("../services/ingredientStock");

async function main() {
  await ensureSchema();
  const client = await db.connect();
  const stamp = Date.now();

  try {
    await client.query("BEGIN");

    const beans = await client.query(
      `INSERT INTO ingredients (name, category, sku, unit, quantity, min_stock, purchase_price)
       VALUES ($1,'Coffee',$2,'g',1000,100,0.5)
       RETURNING id`,
      [`Test Beans ${stamp}`, `TB-${stamp}`]
    );
    const milk = await client.query(
      `INSERT INTO ingredients (name, category, sku, unit, quantity, min_stock, purchase_price)
       VALUES ($1,'Dairy',$2,'ml',2000,200,0.1)
       RETURNING id`,
      [`Test Milk ${stamp}`, `TM-${stamp}`]
    );
    const sugar = await client.query(
      `INSERT INTO ingredients (name, category, sku, unit, quantity, min_stock, purchase_price)
       VALUES ($1,'Dry',$2,'g',500,50,0.05)
       RETURNING id`,
      [`Test Sugar ${stamp}`, `TS-${stamp}`]
    );

    const category = await client.query(
      "SELECT id FROM categories ORDER BY id LIMIT 1"
    );
    if (!category.rowCount) throw new Error("No categories available for test product");

    const product = await client.query(
      `INSERT INTO products (category_id, name, price, is_available, track_stock)
       VALUES ($1, $2, 450, true, false)
       RETURNING id`,
      [category.rows[0].id, `Test Cappuccino ${stamp}`]
    );

    const recipe = await client.query(
      `INSERT INTO recipes (product_id, name, notes, is_active)
       VALUES ($1, $2, 'test', true)
       RETURNING id`,
      [product.rows[0].id, `Cappuccino Recipe ${stamp}`]
    );

    await client.query(
      `INSERT INTO recipe_ingredients (recipe_id, ingredient_id, quantity, unit)
       VALUES ($1,$2,18,'g'), ($1,$3,150,'ml'), ($1,$4,10,'g')`,
      [recipe.rows[0].id, beans.rows[0].id, milk.rows[0].id, sugar.rows[0].id]
    );

    const user = await client.query(
      "SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1"
    );

    const order = await client.query(
      `INSERT INTO orders
         (order_number, status, payment_status, payment_method, subtotal, total, created_by)
       VALUES ($1,'Pending','Unpaid','Cash',900,900,$2)
       RETURNING id`,
      [`INV-TEST-${stamp}`, user.rows[0]?.id ?? null]
    );

    await client.query(
      `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, line_total)
       VALUES ($1,$2,$3,450,2,900)`,
      [order.rows[0].id, product.rows[0].id, `Test Cappuccino ${stamp}`]
    );

    await client.query(
      "UPDATE orders SET status = 'Completed' WHERE id = $1",
      [order.rows[0].id]
    );

    const first = await deductForCompletedOrder(
      client,
      order.rows[0].id,
      user.rows[0]?.id ?? null
    );
    if (first.error) throw new Error(`First deduct failed: ${first.error}`);

    const after = await client.query(
      `SELECT id, name, quantity::float AS quantity
         FROM ingredients
        WHERE id = ANY($1::int[])
        ORDER BY name`,
      [[beans.rows[0].id, milk.rows[0].id, sugar.rows[0].id]]
    );

    const byId = Object.fromEntries(after.rows.map((row) => [row.id, row.quantity]));
    const expect = {
      [beans.rows[0].id]: 1000 - 36,
      [milk.rows[0].id]: 2000 - 300,
      [sugar.rows[0].id]: 500 - 20,
    };

    for (const [id, qty] of Object.entries(expect)) {
      if (Math.abs(byId[Number(id)] - qty) > 0.001) {
        throw new Error(`Stock mismatch for ${id}: got ${byId[Number(id)]}, want ${qty}`);
      }
    }

    const second = await deductForCompletedOrder(
      client,
      order.rows[0].id,
      user.rows[0]?.id ?? null
    );
    if (!second.skipped) {
      throw new Error("Second deduct should be skipped (idempotent)");
    }

    const restored = await restoreForOrder(
      client,
      order.rows[0].id,
      user.rows[0]?.id ?? null
    );
    if (restored.error) throw new Error(`Restore failed: ${restored.error}`);

    const final = await client.query(
      `SELECT quantity::float AS quantity FROM ingredients WHERE id = $1`,
      [beans.rows[0].id]
    );
    if (Math.abs(final.rows[0].quantity - 1000) > 0.001) {
      throw new Error("Beans not fully restored after reverse");
    }

    // Clean up test rows
    await client.query("DELETE FROM orders WHERE id = $1", [order.rows[0].id]);
    await client.query("DELETE FROM recipes WHERE id = $1", [recipe.rows[0].id]);
    await client.query("DELETE FROM products WHERE id = $1", [product.rows[0].id]);
    await client.query("DELETE FROM ingredients WHERE id = ANY($1::int[])", [
      [beans.rows[0].id, milk.rows[0].id, sugar.rows[0].id],
    ]);

    await client.query("COMMIT");
    console.log("PASS: schema ready, deduct once, restore works, no double deduct");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    console.error("FAIL:", error.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await db.end();
  }
}

main();
