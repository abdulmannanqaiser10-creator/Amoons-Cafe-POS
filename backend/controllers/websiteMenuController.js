const db = require("../config/db");
const { serverError } = require("../helpers/http");

const MENU_SQL = `
  SELECT p.id,
         p.name,
         p.description,
         p.price,
         p.image_url           AS "imageUrl",
         p.is_available        AS "isAvailable",
         p.category_id         AS "categoryId",
         c.name                AS category,
         c.sort_order          AS "categorySort",
         (p.is_available
            AND (p.track_stock = false OR COALESCE(i.quantity, 0) > 0)
         )                     AS "canSell"
    FROM products p
    JOIN categories c ON c.id = p.category_id
    LEFT JOIN inventory_items i ON i.product_id = p.id
   WHERE c.is_active = true
     AND p.is_available = true
   ORDER BY c.sort_order, c.name, p.name
`;

function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Public website menu — mirrors Admin Panel catalogue categories/products.
 */
exports.menu = async (req, res) => {
  try {
    const [products, categories] = await Promise.all([
      db.query(MENU_SQL),
      db.query(
        `SELECT id, name, sort_order AS "sortOrder", is_active AS "isActive"
           FROM categories
          WHERE is_active = true
          ORDER BY sort_order, name`
      ),
    ]);

    res.json({
      categories: categories.rows.map((row) => ({
        id: slugify(row.name) || `category-${row.id}`,
        label: row.name,
        sortOrder: row.sortOrder,
        sourceId: row.id,
      })),
      products: products.rows
        .filter((row) => row.canSell)
        .map((row) => ({
          id: `pos-${row.id}`,
          productId: row.id,
          name: row.name,
          description: row.description || "",
          price: Number(row.price),
          image: row.imageUrl || "/images/tiramisu.png",
          category: slugify(row.category) || `category-${row.categoryId}`,
          categoryLabel: row.category,
          featured: /flat\s*white|smashed\s*beef\s*croissant|^tiramisu$/i.test(
            String(row.name || "").trim()
          ),
        })),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    serverError(res, error);
  }
};
