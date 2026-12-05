const db = require("../config/db");
const {
  resolveWebsiteLines,
  recordMovements,
} = require("../services/catalogueLines");
const { applyTax } = require("./businessController");
const { readSettings } = require("./settingsStore");
const { findRewardTier } = require("../services/rewardTiers");

const PICKUP_ADDRESS =
  "AMOONS · Shop 3, Building 54C, DHA Phase 8 Zone A, Karachi, Pakistan";

function badRequest(res, message) {
  return res.status(400).json({ message });
}

function serverError(res, error) {
  console.error(error);
  return res.status(500).json({ message: "Server error" });
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

function normalizePhone(value) {
  const raw = String(value ?? "").trim();
  return { raw, digits: raw.replace(/\D/g, "") };
}

function validateCustomerPhone(value) {
  const { digits } = normalizePhone(value);
  if (!digits || digits.length < 10 || digits.length > 15) {
    return "A valid phone number of 10–15 digits is required.";
  }
  return null;
}

function validateCustomerEmail(value) {
  const email = String(value ?? "").trim();
  if (!email) return "Email address is required.";
  if (email.length > 160) return "Email address is too long.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "Enter a valid email address.";
  }
  return null;
}

function websiteTaxRate(paymentMethod) {
  if (paymentMethod === "Bank Transfer") return 8;
  if (paymentMethod === "Cash") return 15;
  return 15;
}

async function taxOf(subtotal, paymentMethod = "Cash") {
  return applyTax(subtotal, {
    enabled: true,
    rate: websiteTaxRate(paymentMethod),
    inclusive: false,
    label: "Sales tax",
  });
}

async function upsertWebsiteCustomer(client, { name, phone, email }) {
  const { raw, digits } = normalizePhone(phone);
  if (!digits) return null;

  let member = await client.query(
    `SELECT id, points FROM loyalty_members
      WHERE regexp_replace(phone, '\\D', '', 'g') = $1
      ORDER BY id
      FOR UPDATE`,
    [digits]
  );

  if (member.rowCount === 0) {
    try {
      const created = await client.query(
        `INSERT INTO loyalty_members (name, phone, email, points)
         VALUES ($1, $2, $3, 0)
         RETURNING id, points`,
        [name || `Customer ${digits}`, raw || digits, email || null]
      );
      member = created;
    } catch (error) {
      if (error.code === "23505") {
        member = await client.query(
          `SELECT id, points FROM loyalty_members
            WHERE regexp_replace(phone, '\\D', '', 'g') = $1
            ORDER BY id
            FOR UPDATE`,
          [digits]
        );
      } else {
        throw error;
      }
    }
  } else {
    await client.query(
      `UPDATE loyalty_members
          SET name = COALESCE(NULLIF($1, ''), name),
              email = COALESCE(NULLIF($2, ''), email),
              updated_at = now()
        WHERE id = $3`,
      [name || null, email || null, member.rows[0].id]
    );
    member = await client.query(
      `SELECT id, points FROM loyalty_members WHERE id = $1 FOR UPDATE`,
      [member.rows[0].id]
    );
  }

  return member.rows[0];
}

async function redeemWebsitePoints(client, memberId, orderId, tier) {
  const member = await client.query(
    `SELECT id, points FROM loyalty_members WHERE id = $1 FOR UPDATE`,
    [memberId]
  );
  if (!member.rowCount) {
    return { error: "Rewards account not found." };
  }
  if (member.rows[0].points < tier.points) {
    return {
      error: `Only ${member.rows[0].points} points available. Need ${tier.points}.`,
    };
  }

  const balance = member.rows[0].points - tier.points;
  await client.query(
    `UPDATE loyalty_members SET points = $1, updated_at = now() WHERE id = $2`,
    [balance, memberId]
  );
  await client.query(
    `INSERT INTO loyalty_entries (member_id, points, reason, note, order_id, performed_by)
     VALUES ($1, $2, 'Redeem', $3, $4, NULL)`,
    [
      memberId,
      -tier.points,
      `Website checkout · ${tier.label} (${tier.points} pts)`,
      orderId,
    ]
  );

  return { balance, redeemedPoints: tier.points };
}

/**
 * Website / storefront status lookup for a Soft-POS order.
 * Accepts numeric id or WEB-/DM- order number so the storefront stays in sync
 * with cashier status changes in Order Management / POS.
 */
exports.getStatus = async (req, res) => {
  try {
    const ref = String(req.params.ref || "").trim();
    if (!ref) return badRequest(res, "Order reference is required.");

    const phoneDigits = normalizePhone(
      req.query.phone || req.headers["x-customer-phone"] || ""
    ).digits;
    if (!phoneDigits || phoneDigits.length < 10) {
      return badRequest(
        res,
        "Phone number is required to track this order."
      );
    }

    const byId = /^\d+$/.test(ref);
    const result = await db.query(
      byId
        ? `SELECT id, order_number, status, channel, payment_status, payment_method,
                  total, customer_name, customer_phone, created_at, updated_at, note
             FROM orders WHERE id = $1`
        : `SELECT id, order_number, status, channel, payment_status, payment_method,
                  total, customer_name, customer_phone, created_at, updated_at, note
             FROM orders
            WHERE order_number = $1
               OR order_number ILIKE $2`,
      byId ? [Number(ref)] : [ref, `%${ref}%`]
    );

    if (!result.rowCount) {
      return res.status(404).json({ message: "Order not found." });
    }

    const row = result.rows[0];
    const orderPhone = normalizePhone(row.customer_phone).digits;
    const phoneTail = phoneDigits.slice(-10);
    const orderTail = orderPhone.slice(-10);
    if (!orderPhone || (phoneTail !== orderTail && !orderPhone.endsWith(phoneDigits) && !phoneDigits.endsWith(orderPhone))) {
      return res.status(404).json({ message: "Order not found." });
    }

    const note = String(row.note || "");
    const isWebsite =
      row.channel === "Web" ||
      /^WEB-/i.test(String(row.order_number || "")) ||
      /^AMN-/i.test(String(row.order_number || "")) ||
      /Source:\s*Website/i.test(note);
    const isDigital =
      /^DM-/i.test(String(row.order_number || "")) ||
      /Source:\s*Digital Menu/i.test(note);

    if (!isWebsite && !isDigital) {
      return res.status(404).json({ message: "Order not found." });
    }

    return res.json({
      order: {
        id: row.id,
        orderNumber: row.order_number,
        status: row.status,
        channel: row.channel,
        paymentStatus: row.payment_status,
        paymentMethod: row.payment_method,
        total: Number(row.total) || 0,
        customerName: row.customer_name,
        customerPhone: orderPhone
          ? `${"*".repeat(Math.max(0, orderPhone.length - 4))}${orderPhone.slice(-4)}`
          : "",
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        source: isDigital ? "digital-menu" : "website",
      },
    });
  } catch (error) {
    serverError(res, error);
  }
};

/**
 * Public website checkout → Soft-POS Order Management.
 */
exports.create = async (req, res) => {
  try {
    const body = req.body ?? {};
    const customerName = String(body.customerName ?? "").trim().slice(0, 120);
    const phoneError = validateCustomerPhone(body.customerPhone);
    if (phoneError) return badRequest(res, phoneError);
    if (!customerName) return badRequest(res, "Customer name is required.");
    const emailError = validateCustomerEmail(body.email);
    if (emailError) return badRequest(res, emailError);

    const customerPhone = normalizePhone(body.customerPhone).raw;
    const fulfillment =
      String(body.fulfillment || body.orderType || "Delivery").trim() ===
      "Pick-Up"
        ? "Pick-Up"
        : "Delivery";
    // Website orders always show as Web in Order Management.
    const channel = "Web";

    let deliveryAddress = String(body.deliveryAddress ?? "").trim();
    const city = String(body.city ?? "").trim();
    const area = String(body.area ?? "").trim();

    // Always use Settings → Website Delivery Fee (ignore client-hardcoded values).
    const websiteSettings = await readSettings("website");
    const configuredFee = round2(
      Math.max(0, toNumber(websiteSettings.value?.deliveryFee, 200))
    );
    const deliveryFee = fulfillment === "Delivery" ? configuredFee : 0;

    if (fulfillment === "Pick-Up") {
      deliveryAddress = deliveryAddress || PICKUP_ADDRESS;
    } else {
      if (!deliveryAddress) {
        return badRequest(res, "A delivery address is required.");
      }
      if (!city || !area) {
        return badRequest(res, "Select a delivery city and area.");
      }
    }

    const paymentMethod = String(body.paymentMethod ?? "Cash");
    if (!["Cash", "Card", "Bank Transfer"].includes(paymentMethod)) {
      return badRequest(
        res,
        "Payment method must be Cash, Card, or Bank Transfer."
      );
    }

    const receiptRaw = String(body.paymentReceipt ?? "").trim();
    const paymentReceipt =
      receiptRaw && receiptRaw.length <= 2_500_000 ? receiptRaw : null;
    const bankTransfer = paymentMethod === "Bank Transfer";

    const redeemPoints = Math.trunc(toNumber(body.redeemPoints));
    const tier = redeemPoints > 0 ? findRewardTier(redeemPoints) : null;
    if (redeemPoints > 0 && !tier) {
      return badRequest(
        res,
        "Choose a valid reward tier (10, 20, or 50 points)."
      );
    }
    if (tier && !req.customer?.memberId) {
      return badRequest(
        res,
        "Verify your mobile number before redeeming rewards."
      );
    }

    const email = String(body.email ?? "").trim().slice(0, 160);
    const noteParts = [
      "Source: Website",
      `Fulfillment: ${fulfillment}`,
      city ? `City: ${city}` : null,
      area ? `Area: ${area}` : null,
      deliveryFee > 0 ? `Delivery fee: Rs ${deliveryFee}` : null,
      tier ? `Redeemed: ${tier.points} pts → ${tier.label}` : null,
      bankTransfer ? "Payment: Bank Transfer · Pending Verification" : null,
      paymentReceipt ? "Receipt uploaded for verification" : null,
      body.notes ? `Notes: ${String(body.notes).trim()}` : null,
      `Email: ${email}`,
      body.externalOrderId
        ? `WebRef: ${String(body.externalOrderId).trim()}`
        : null,
    ].filter(Boolean);
    const note = noteParts.join(" · ").slice(0, 500);

    const client = await db.connect();
    let totals = null;

    try {
      await client.query("BEGIN");

      const resolved = await resolveWebsiteLines(client, body.items);
      if (resolved.error) {
        await client.query("ROLLBACK");
        return badRequest(res, resolved.error);
      }

      const { items, subtotal, deductions } = resolved;

      let discountAmount = 0;
      let discountPercent = 0;
      let discountType = "none";
      if (tier) {
        discountPercent = tier.discountPercent;
        discountType = "percentage";
        discountAmount = round2((subtotal * discountPercent) / 100);
      }

      const afterDiscount = round2(Math.max(0, subtotal - discountAmount));
      const tax = await taxOf(afterDiscount, paymentMethod);
      const total = round2(tax.total + (fulfillment === "Delivery" ? deliveryFee : 0));

      const amountPaid = bankTransfer
        ? 0
        : paymentMethod === "Card"
          ? total
          : Math.min(
              Math.max(0, round2(toNumber(body.amountPaid) || total)),
              total
            );
      const paymentStatus = bankTransfer
        ? "Pending Verification"
        : amountPaid <= 0
          ? "Unpaid"
          : amountPaid >= total
            ? "Paid"
            : "Partial";

      const orderResult = await client.query(
        `INSERT INTO orders
           (order_number, customer_name, customer_phone, channel, status, payment_method,
            payment_status, amount_paid, subtotal, discount_amount, discount_type, discount_percent,
            discount_after_tax, tax_rate, tax_amount, total,
            note, delivery_address, payment_receipt, created_by)
         VALUES (
           'WEB-' || to_char(now(), 'YYMMDD') || '-' ||
             lpad(nextval('order_number_seq')::text, 5, '0'),
           $1, $2, $3, 'Pending', $4, $5, $6, $7, $8, $9, $10, false,
           $11, $12, $13, $14, $15, $16, NULL
         )
         RETURNING id, order_number AS "orderNumber"`,
        [
          customerName,
          customerPhone,
          channel,
          paymentMethod,
          paymentStatus,
          amountPaid,
          subtotal,
          discountAmount,
          discountType,
          discountPercent,
          tax.rate,
          tax.taxAmount,
          total,
          note || null,
          deliveryAddress,
          paymentReceipt,
        ]
      );

      const orderId = orderResult.rows[0].id;
      const orderNumber = orderResult.rows[0].orderNumber;

      for (const item of items) {
        await client.query(
          `INSERT INTO order_items
             (order_id, product_id, product_name, category, unit_price, quantity, line_total)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            orderId,
            item.productId,
            item.name,
            item.category,
            item.price,
            item.quantity,
            item.lineTotal,
          ]
        );
      }

      if (deductions.length) {
        await recordMovements(client, deductions, {
          userId: null,
          orderId,
          reason: "Sale",
        });
      }

      const member =
        req.customer?.memberId
          ? (
              await client.query(
                `SELECT id, points FROM loyalty_members WHERE id = $1 FOR UPDATE`,
                [req.customer.memberId]
              )
            ).rows[0]
          : await upsertWebsiteCustomer(client, {
              name: customerName,
              phone: customerPhone,
              email,
            });

      if (tier) {
        if (!member?.id) {
          await client.query("ROLLBACK");
          return badRequest(res, "Rewards account required to redeem points.");
        }
        const redeemed = await redeemWebsitePoints(
          client,
          member.id,
          orderId,
          tier
        );
        if (redeemed.error) {
          await client.query("ROLLBACK");
          return badRequest(res, redeemed.error);
        }
      }

      // Points are awarded only when the order is Completed + Paid in POS
      // (exactly 10 pts once). Do not earn on Pending website intake.
      const refreshed = member?.id
        ? await client.query(
            `SELECT id, points FROM loyalty_members WHERE id = $1`,
            [member.id]
          )
        : { rows: [] };

      await client.query("COMMIT");
      totals = {
        orderId,
        orderNumber,
        fulfillment,
        channel,
        subtotal,
        discountAmount,
        discountPercent,
        discountType,
        deliveryFee: fulfillment === "Delivery" ? deliveryFee : 0,
        taxRate: tax.rate,
        taxAmount: tax.taxAmount,
        total,
        paymentMethod,
        paymentStatus,
        redeemedPoints: tier?.points || 0,
        loyaltyPointsAwarded: 0,
        loyaltyPointsPending: 10,
        loyaltyPointsBalance: refreshed.rows[0]?.points ?? null,
        loyaltyMemberId: member?.id ?? null,
      };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* ignore */
      }
      throw error;
    } finally {
      client.release();
    }

    try {
      await require("../services/emailNotifications").awaitNewSale(orderId);
    } catch (emailError) {
      console.error("[email] Failed to send website sale notification:", emailError.message);
    }

    res.status(201).json({
      message: "Website order received",
      order: totals,
    });
  } catch (error) {
    serverError(res, error);
  }
};
