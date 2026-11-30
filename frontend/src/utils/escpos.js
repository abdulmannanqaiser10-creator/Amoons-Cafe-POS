/**
 * ESC/POS encoder for 58/80mm thermal printers.
 * Bill layout matches the Amoons PRE RECEIPT reference (portrait, 80mm).
 */

import { LEXCORE } from "./branding";

const encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

function textBytes(value) {
  const raw = String(value ?? "");
  if (encoder) return encoder.encode(raw);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i) & 0xff;
  return out;
}

function concat(chunks) {
  const total = chunks.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of chunks) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function cmd(...bytes) {
  return new Uint8Array(bytes);
}

function line(text = "") {
  return textBytes(`${text}\n`);
}

function money(value) {
  return (Number(value) || 0).toLocaleString("en-PK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function wrap(text, width) {
  const words = String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ");
  const lines = [];
  let current = "";
  for (const word of words) {
    if (!word) continue;
    const next = current ? `${current} ${word}` : word;
    if (next.length <= width) current = next;
    else {
      if (current) lines.push(current);
      if (word.length <= width) current = word;
      else {
        for (let i = 0; i < word.length; i += width) {
          const slice = word.slice(i, i + width);
          if (i + width < word.length) lines.push(slice);
          else current = slice;
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

function center(text, width) {
  const value = String(text || "");
  if (value.length >= width) return value.slice(0, width);
  const pad = Math.floor((width - value.length) / 2);
  return `${" ".repeat(pad)}${value}`;
}

function leftRight(left, right, width) {
  const L = String(left ?? "");
  const R = String(right ?? "");
  if (L.length + R.length + 1 > width) {
    const maxRight = Math.min(R.length, Math.max(8, Math.floor(width * 0.45)));
    const trimmedRight = R.slice(0, maxRight);
    const maxLeft = Math.max(1, width - trimmedRight.length - 1);
    return `${L.slice(0, maxLeft)}${" ".repeat(
      Math.max(1, width - Math.min(L.length, maxLeft) - trimmedRight.length)
    )}${trimmedRight}`;
  }
  return `${L}${" ".repeat(width - L.length - R.length)}${R}`;
}

function dashed(width) {
  return "-".repeat(Math.max(16, Math.min(width, width <= 32 ? width : 42)));
}

function charsForWidth(paperWidthMm) {
  const mm = Number(paperWidthMm) || 80;
  if (mm <= 58) return 32;
  // 80mm ESC/POS Font A ≈ 42–48 cols; 42 keeps portrait alignment stable.
  return 42;
}

function densityCmd(density) {
  const value = String(density || "normal").toLowerCase();
  if (value === "dark") return cmd(0x1b, 0x37, 7, 80, 6);
  if (value === "light") return cmd(0x1b, 0x37, 7, 40, 2);
  return cmd(0x1b, 0x37, 7, 60, 4);
}

function resolveStyle(options = {}) {
  const paperWidth =
    Number(options.paperWidth) > 0 ? Number(options.paperWidth) : 80;
  return {
    paperWidth,
    width: charsForWidth(paperWidth),
    fontSize: options.fontSize || "large",
    boldText: options.boldText !== false,
    alignment: options.alignment || "center",
    marginMm: Math.max(0, Math.min(10, Number(options.marginMm) || 2)),
    lineSpacing: Number(options.lineSpacing) || 1.35,
    printDensity: options.printDensity || "normal",
    cutPaper: options.cutPaper !== false,
    businessName: options.businessName || "AMOONS",
    businessAddress: options.businessAddress || options.address || "",
    businessTaxNumber: options.businessTaxNumber || options.taxNumber || "",
    branchName: options.branchName || options.businessName || "AMOONS",
  };
}

function feedLines(mm) {
  const lines = Math.max(1, Math.round((Number(mm) || 2) / 2));
  return Array.from({ length: lines }, () => cmd(0x0a));
}

function formatOrderTime(value) {
  try {
    const date = value ? new Date(value) : new Date();
    if (Number.isNaN(date.getTime())) return String(value || "");
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const day = String(date.getDate()).padStart(2, "0");
    const month = months[date.getMonth()];
    const year = String(date.getFullYear()).slice(-2);
    let hours = date.getHours();
    const minutes = String(date.getMinutes()).padStart(2, "0");
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    return `${day}/${month}/${year}, ${String(hours).padStart(2, "0")}:${minutes} ${ampm}`;
  } catch {
    return String(value || "");
  }
}

function shortOrderId(order) {
  const id = String(order?.id || "").replace(/-/g, "");
  if (id.length >= 8) {
    return `${id.slice(0, 6).toUpperCase()}-${id.slice(-2).toUpperCase()}`;
  }
  return String(order?.orderNumber || "—");
}

function orderTypeLabel(channel) {
  const value = String(channel || "").trim();
  if (!value) return "Takeaway";
  if (/dine/i.test(value)) return "Dine-In";
  if (/deliver/i.test(value)) return "Delivery";
  if (/web/i.test(value)) return "Web";
  return value;
}

function tokenLabel(order) {
  return String(order?.tokenNumber || order?.orderNumber || "—");
}

function itemDetailLines(item) {
  const details = [];
  if (item?.variation) details.push(`- Variation: ${item.variation}`);
  if (item?.size) details.push(`- Size: ${item.size}`);
  if (item?.note) details.push(`- ${item.note}`);
  if (Array.isArray(item?.modifiers)) {
    item.modifiers.forEach((mod) => {
      if (mod) details.push(`- ${mod}`);
    });
  }
  if (item?.category && !details.length) {
    // Keep category as subtle detail only when no richer modifiers exist.
  }
  return details;
}

function pushItemTable(chunks, order, width) {
  const qtyW = 3;
  const amtW = 9;
  const nameW = Math.max(12, width - qtyW - amtW - 2);
  chunks.push(
    line(
      `${"Item / Details".padEnd(nameW).slice(0, nameW)} ${"Qty".padStart(qtyW)} ${"Amount".padStart(amtW)}`
    )
  );

  const items = Array.isArray(order?.items) ? order.items : [];
  let totalQty = 0;
  for (const item of items) {
    const qty = Number(item.quantity) || 0;
    totalQty += qty;
    const name = String(item.name || "Item");
    const amount = money(
      item.lineTotal != null
        ? item.lineTotal
        : (Number(item.price) || 0) * qty
    );
    const nameLines = wrap(name, nameW);
    nameLines.forEach((row, index) => {
      if (index === 0) {
        chunks.push(
          line(
            `${row.padEnd(nameW).slice(0, nameW)} ${String(qty).padStart(qtyW)} ${amount.padStart(amtW)}`
          )
        );
      } else {
        chunks.push(line(row.padEnd(nameW).slice(0, nameW)));
      }
    });
    itemDetailLines(item).forEach((detail) => {
      wrap(detail, width).forEach((row) => chunks.push(line(row)));
    });
  }

  chunks.push(line(dashed(width)));
  chunks.push(
    line(
      leftRight(
        `Total Items: ${items.length}`,
        `Total Qty: ${totalQty}`,
        width
      )
    )
  );
}

function buildBill(order, style) {
  const { width } = style;
  const chunks = [];
  const brand = String(style.businessName || "AMOONS").toUpperCase();

  chunks.push(cmd(0x1b, 0x40)); // init
  chunks.push(cmd(0x1b, 0x74, 0x00)); // code page PC437
  chunks.push(densityCmd(style.printDensity));
  chunks.push(...feedLines(style.marginMm));

  // Portrait header — always center
  chunks.push(cmd(0x1b, 0x61, 0x01));
  chunks.push(cmd(0x1b, 0x45, 0x01));
  chunks.push(cmd(0x1d, 0x21, 0x11)); // double width+height
  chunks.push(line(brand.slice(0, Math.floor(width / 2) || 16)));
  chunks.push(cmd(0x1d, 0x21, 0x00));
  chunks.push(cmd(0x1b, 0x45, 0x01));
  chunks.push(line("PRE RECEIPT"));
  chunks.push(cmd(0x1b, 0x45, 0x01));
  chunks.push(line(`Token #: ${tokenLabel(order)}`));
  chunks.push(cmd(0x1b, 0x45, 0x00));
  chunks.push(line(dashed(width)));

  // Meta — left aligned label / right value
  chunks.push(cmd(0x1b, 0x61, 0x00));
  const metaRows = [
    ["Branch Name", style.branchName || brand],
    ["Order ID", shortOrderId(order)],
    ["Order Time", formatOrderTime(order?.createdAt)],
    ["Order Type", orderTypeLabel(order?.channel)],
    ["Payment Type", order?.paymentMethod || "—"],
  ];
  if (order?.paymentGateway) {
    metaRows.push(["Payment Gateway", order.paymentGateway]);
  }
  metaRows.push(["Channel", order?.printChannel || order?.channelSource || "POS APP"]);
  metaRows.push([
    "Customer Name",
    order?.customerName || order?.customerPhone || "Guest",
  ]);
  metaRows.push([
    "Customer Address",
    order?.deliveryAddress || order?.customerAddress || "Guest",
  ]);

  metaRows.forEach(([label, value]) => {
    const rows = wrap(String(value ?? ""), Math.max(10, width - label.length - 1));
    rows.forEach((row, index) => {
      if (index === 0) chunks.push(line(leftRight(label, row, width)));
      else chunks.push(line(leftRight("", row, width)));
    });
  });

  chunks.push(line(dashed(width)));
  pushItemTable(chunks, order, width);

  // Totals — right-leaning professional block
  chunks.push(cmd(0x1b, 0x61, 0x00));
  chunks.push(line(leftRight("Sub Total", money(order?.subtotal), width)));
  if (Number(order?.discountAmount) > 0) {
    chunks.push(
      line(leftRight("Discount", `-${money(order.discountAmount)}`, width))
    );
  }
  const taxAmount = Number(order?.taxTotal ?? order?.taxAmount) || 0;
  const taxRate = Number(order?.taxRate) || 0;
  if (taxAmount > 0) {
    const taxLabel = taxRate > 0 ? `Excl. Tax (${taxRate.toFixed(1)}%)` : "Excl. Tax";
    chunks.push(line(leftRight(taxLabel, money(taxAmount), width)));
  }
  chunks.push(cmd(0x1b, 0x45, 0x01));
  chunks.push(cmd(0x1d, 0x21, 0x01)); // double height for grand total
  chunks.push(
    line(leftRight("Grand Total", `Rs ${money(order?.total)}`, width))
  );
  chunks.push(cmd(0x1d, 0x21, 0x00));
  chunks.push(cmd(0x1b, 0x45, 0x00));

  chunks.push(line(dashed(width)));
  chunks.push(cmd(0x1b, 0x61, 0x00));
  if (style.businessAddress) {
    wrap(`Address: ${style.businessAddress}`, width).forEach((row) =>
      chunks.push(line(row))
    );
  }
  if (style.businessTaxNumber) {
    wrap(`SNTN ${style.businessTaxNumber}`, width).forEach((row) =>
      chunks.push(line(row))
    );
  }

  // Vendor footer (Lexcore)
  chunks.push(cmd(0x1b, 0x61, 0x01));
  chunks.push(cmd(0x1b, 0x45, 0x01));
  chunks.push(line(LEXCORE.poweredBy));
  chunks.push(cmd(0x1b, 0x45, 0x00));
  chunks.push(line(`Email: ${LEXCORE.email}`));
  chunks.push(line(`Phone: ${LEXCORE.phone}`));
  chunks.push(line(LEXCORE.url.replace(/^https?:\/\//, "")));

  if (order?.srbInvoiceId) {
    chunks.push(line(dashed(width)));
    chunks.push(line(`SRB ${order.srbInvoiceId}`));
  }

  // Skip TEST-PRINT style notes on real receipts; only print cashier notes.
  const note = String(order?.note || "").trim();
  if (note && !/printer settings test/i.test(note) && !/^direct print/i.test(note)) {
    chunks.push(cmd(0x1b, 0x61, 0x00));
    chunks.push(line(dashed(width)));
    wrap(`Note: ${note}`, width).forEach((row) => chunks.push(line(row)));
  }

  chunks.push(...feedLines(Math.max(style.marginMm, 4)));
  chunks.push(cmd(0x0a), cmd(0x0a));
  if (style.cutPaper) chunks.push(cmd(0x1d, 0x56, 0x00));
  return concat(chunks);
}

function buildKot(order, style) {
  const { width } = style;
  const chunks = [];
  chunks.push(cmd(0x1b, 0x40));
  chunks.push(densityCmd(style.printDensity));
  chunks.push(...feedLines(style.marginMm));
  chunks.push(cmd(0x1b, 0x61, 0x01));
  chunks.push(cmd(0x1b, 0x45, 0x01));
  chunks.push(cmd(0x1d, 0x21, 0x11));
  chunks.push(line("KITCHEN TICKET"));
  chunks.push(cmd(0x1d, 0x21, 0x00));
  chunks.push(line(`Token #: ${tokenLabel(order)}`));
  chunks.push(line(orderTypeLabel(order?.channel)));
  chunks.push(line(dashed(width)));
  chunks.push(cmd(0x1b, 0x61, 0x00));

  for (const item of order?.items || []) {
    const qty = Number(item.quantity) || 0;
    const name = String(item.name || "Item");
    chunks.push(cmd(0x1b, 0x45, 0x01));
    chunks.push(cmd(0x1d, 0x21, 0x11));
    wrap(`${qty} x ${name}`, width).forEach((row) => chunks.push(line(row)));
    chunks.push(cmd(0x1d, 0x21, 0x00));
    chunks.push(cmd(0x1b, 0x45, 0x00));
    itemDetailLines(item).forEach((detail) => {
      wrap(detail, width).forEach((row) => chunks.push(line(row)));
    });
    chunks.push(cmd(0x0a));
  }

  if (order?.customerName || order?.customerPhone) {
    chunks.push(line(dashed(width)));
    wrap(
      `Customer: ${order.customerName || order.customerPhone}`,
      width
    ).forEach((row) => chunks.push(line(row)));
  }
  if (order?.cashierLabel) {
    wrap(String(order.cashierLabel), width).forEach((row) => chunks.push(line(row)));
  }

  chunks.push(cmd(0x1b, 0x61, 0x01));
  chunks.push(line(formatOrderTime(order?.createdAt)));
  chunks.push(...feedLines(Math.max(style.marginMm, 4)));
  chunks.push(cmd(0x0a), cmd(0x0a));
  if (style.cutPaper) chunks.push(cmd(0x1d, 0x56, 0x00));
  return concat(chunks);
}

/**
 * @param {"bill"|"kot"} kind
 * @param {object} order
 * @param {object} options
 */
export function buildEscPos(kind, order, options = {}) {
  const style = resolveStyle(options);
  if (kind === "kot") return buildKot(order, style);
  return buildBill(order, style);
}

export function buildEscPosTest(paperWidth = 80, style = {}) {
  return buildEscPos(
    "bill",
    {
      id: "6e837f60-aaaa-bbbb-cccc-ddddeeeeffff",
      orderNumber: "A-3300-1",
      tokenNumber: "A-3300-1",
      channel: "Takeaway",
      paymentMethod: "Card",
      paymentGateway: "Meezan Bank",
      status: "Completed",
      customerName: "Guest",
      deliveryAddress: "Guest",
      createdAt: new Date().toISOString(),
      items: [
        {
          name: "Cappuccino",
          quantity: 3,
          price: 550,
          lineTotal: 1650,
          variation: "Normal milk",
        },
      ],
      subtotal: 1650,
      taxAmount: 132,
      taxTotal: 132,
      taxRate: 8,
      total: 1782,
    },
    {
      paperWidth,
      businessName: "AMOONS",
      branchName: "Amoons-Branch",
      businessAddress:
        "Shop 2 building 54C Zulfiqar & Al Murtaza Commercial Area Phase 8",
      businessTaxNumber: "S7927836-6",
      ...style,
    }
  );
}
