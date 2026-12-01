const db = require("../config/db");
const {
  badRequest,
  notFound,
  serverError,
  databaseProblem,
  text,
} = require("../helpers/http");

const SUPPLIER_SELECT = `
  id, name, contact_name AS "contactName", phone, email, address, notes,
  payment_terms AS "paymentTerms",
  items_supplied AS "itemsSupplied",
  is_active AS "isActive",
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

exports.list = async (req, res) => {
  try {
    const params = [];
    const where = ["is_active = true"];
    if (req.query.includeInactive === "1") where.length = 0;
    if (req.query.q) {
      params.push(`%${String(req.query.q).trim().toLowerCase()}%`);
      where.push(
        `(lower(name) LIKE $${params.length} OR lower(COALESCE(contact_name,'')) LIKE $${params.length})`
      );
    }

    const result = await db.query(
      `SELECT ${SUPPLIER_SELECT}
         FROM suppliers
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY name`,
      params
    );
    res.json({ suppliers: result.rows });
  } catch (error) {
    serverError(res, error);
  }
};

exports.create = async (req, res) => {
  try {
    const name = text(req.body?.name, 160);
    if (!name) return badRequest(res, "Supplier name is required.");

    const result = await db.query(
      `INSERT INTO suppliers
         (name, contact_name, phone, email, address, notes, payment_terms, items_supplied)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING ${SUPPLIER_SELECT}`,
      [
        name,
        text(req.body?.contactName, 120),
        text(req.body?.phone, 40),
        text(req.body?.email, 160),
        text(req.body?.address, 400),
        text(req.body?.notes, 500),
        text(req.body?.paymentTerms, 120),
        text(req.body?.itemsSupplied, 800),
      ]
    );
    res.status(201).json({ message: "Supplier created", supplier: result.rows[0] });
  } catch (error) {
    const problem = databaseProblem(error, {
      unique: { name: "A supplier with that name already exists." },
    });
    if (problem) return res.status(problem.status).json({ message: problem.message });
    serverError(res, error);
  }
};

exports.update = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown supplier.");
    const name = text(req.body?.name, 160);
    if (!name) return badRequest(res, "Supplier name is required.");

    const result = await db.query(
      `UPDATE suppliers
          SET name = $1,
              contact_name = $2,
              phone = $3,
              email = $4,
              address = $5,
              notes = $6,
              payment_terms = $7,
              items_supplied = $8,
              is_active = $9,
              updated_at = now()
        WHERE id = $10
        RETURNING ${SUPPLIER_SELECT}`,
      [
        name,
        text(req.body?.contactName, 120),
        text(req.body?.phone, 40),
        text(req.body?.email, 160),
        text(req.body?.address, 400),
        text(req.body?.notes, 500),
        text(req.body?.paymentTerms, 120),
        text(req.body?.itemsSupplied, 800),
        req.body?.isActive !== false,
        id,
      ]
    );
    if (!result.rowCount) return notFound(res, "Supplier not found.");
    res.json({ message: "Supplier updated", supplier: result.rows[0] });
  } catch (error) {
    const problem = databaseProblem(error, {
      unique: { name: "A supplier with that name already exists." },
    });
    if (problem) return res.status(problem.status).json({ message: problem.message });
    serverError(res, error);
  }
};

exports.remove = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return badRequest(res, "Unknown supplier.");

    const linked = await db.query(
      "SELECT count(*)::int AS n FROM ingredients WHERE supplier_id = $1",
      [id]
    );
    if (linked.rows[0].n > 0) {
      await db.query(
        "UPDATE suppliers SET is_active = false, updated_at = now() WHERE id = $1",
        [id]
      );
      return res.json({
        message: "Supplier deactivated because ingredients still reference it.",
      });
    }

    const result = await db.query(
      "DELETE FROM suppliers WHERE id = $1 RETURNING name",
      [id]
    );
    if (!result.rowCount) return notFound(res, "Supplier not found.");
    res.json({ message: `Supplier “${result.rows[0].name}” deleted.` });
  } catch (error) {
    serverError(res, error);
  }
};
