import QRCode from "qrcode";

import { BRAND, DELIVERY_CHANNELS } from "../data/orderConstants";
import { LEXCORE, PRINT_VENDOR_LINE, srbVerificationUrl } from "./branding";
import { formatDateTime, formatMoney } from "./format";
import { getDisplayPreferences } from "./preferences";
import {
  printSaleBundle,
  printReceipt as printReceiptJob,
  printKitchenTicket as printKitchenTicketJob,
  printKitchenAndBill as printKitchenAndBillJob,
  printerSettings,
  loadPrinterSettings,
} from "./printer";
import { buildEscPos } from "./escpos";
import { isNativePrintAvailable, printRawToNetwork } from "./printTransport";

let businessProfile = null;
let receiptProfile = null;

export function applyReceiptProfile({ business, receipt } = {}) {
  businessProfile = business ?? null;
  receiptProfile = receipt ?? null;
}

const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function row(label, value) {
  if (value === "" || value == null) return "";
  return `<div class="r"><span>${esc(label)}</span><span>${esc(value)}</span></div>`;
}

/** HTML preview CSS (PRE RECEIPT reference layout). */
export const baseCss = (width) => {
  const narrow = width < 70;
  return `
  *{margin:0;padding:0;box-sizing:border-box}
  body{width:${width}mm;margin:0 auto;padding:3mm 2.5mm;font-family:"Courier New",Courier,monospace;font-size:${narrow ? 11 : 12}px;font-weight:600;color:#000;line-height:1.35}
  header{text-align:center;margin-bottom:4px}
  h1{font-size:${narrow ? 18 : 22}px;font-weight:900;letter-spacing:0.04em;text-transform:uppercase}
  .title{font-size:${narrow ? 13 : 14}px;font-weight:900;margin-top:2px}
  .token{font-size:${narrow ? 12 : 13}px;font-weight:900;margin:4px 0 6px}
  .rule{border:0;border-top:1px dashed #000;margin:6px 0}
  .r{display:flex;justify-content:space-between;gap:8px;text-align:left}
  .r span:last-child{text-align:right;font-weight:700}
  table{width:100%;border-collapse:collapse;margin:4px 0}
  th,td{padding:3px 0;vertical-align:top;font-weight:700}
  th{border-bottom:1px dashed #000;text-align:left}
  th.n,td.n{text-align:right}
  th.q,td.q{text-align:center;width:12%}
  td em{display:block;font-style:normal;font-weight:600;font-size:0.92em}
  .tot{font-size:${narrow ? 13 : 14}px;font-weight:900}
  footer{text-align:left;margin-top:6px}
  footer .center{text-align:center}
  .tiny{font-size:0.9em;font-weight:700}
`;
};

async function srbQrBlock(order) {
  const url = srbVerificationUrl(order);
  if (!url) return "";
  try {
    const dataUrl = await QRCode.toDataURL(url, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: 220,
      color: { dark: "#000000", light: "#ffffff" },
    });
    return `<div class="srb-qr center"><img src="${dataUrl}" alt="SRB QR" width="220" height="220" /></div>`;
  } catch {
    return "";
  }
}

export async function receiptMarkup(order) {
  applyReceiptProfile({
    business: businessProfile,
    receipt: receiptProfile,
  });
  const displayPreferences = getDisplayPreferences();
  const business = businessProfile || {};
  const receipt = receiptProfile || {};
  const showBusinessName = receipt.showBusinessName !== false;
  const businessName = showBusinessName
    ? (business.name || BRAND.name || "AMOONS").toUpperCase()
    : "";
  const srbQr = await srbQrBlock(order);
  const token = order.tokenNumber || order.orderNumber || "—";
  const taxAmount = Number(order.taxTotal ?? order.taxAmount) || 0;
  const taxRate = Number(order.taxRate) || 0;
  const items = order.items || [];
  const totalQty = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

  const lines = items
    .map((item) => {
      const qty = Number(item.quantity) || 0;
      const price = Number(item.price) || 0;
      const lineTotal =
        item.lineTotal != null ? Number(item.lineTotal) : price * qty;
      const details = [];
      if (item.variation) details.push(`- Variation: ${item.variation}`);
      if (item.size) details.push(`- Size: ${item.size}`);
      if (item.note) details.push(`- ${item.note}`);
      return `<tr>
        <td>${esc(item.name)}${details.map((d) => `<em>${esc(d)}</em>`).join("")}</td>
        <td class="q">${esc(qty)}</td>
        <td class="n">${esc(formatMoney(lineTotal))}</td>
      </tr>`;
    })
    .join("");

  return `
    <header>
      ${businessName ? `<h1>${esc(businessName)}</h1>` : ""}
      <p class="title">PRE RECEIPT</p>
      <p class="token">Token #: ${esc(token)}</p>
    </header>
    <hr class="rule" />
    <div class="meta">
      ${row("Branch Name", business.branchName || business.name || "AMOONS")}
      ${row("Order ID", order.orderNumber)}
      ${row("Order Time", formatDateTime(order.createdAt))}
      ${row("Order Type", order.channel)}
      ${row("Payment Type", order.paymentMethod)}
      ${order.paymentGateway ? row("Payment Gateway", order.paymentGateway) : ""}
      ${row("Channel", order.printChannel || "POS APP")}
      ${row("Customer Name", order.customerName || order.customerPhone || "Guest")}
      ${row("Customer Address", order.deliveryAddress || order.customerAddress || "Guest")}
    </div>
    <hr class="rule" />
    <table>
      <thead><tr><th>Item / Details</th><th class="q">Qty</th><th class="n">Amount</th></tr></thead>
      <tbody>${lines || `<tr><td colspan="3">No items</td></tr>`}</tbody>
    </table>
    <hr class="rule" />
    <div class="r"><span>Total Items: ${items.length}</span><span>Total Qty: ${totalQty}</span></div>
    <div class="meta" style="margin-top:6px">
      ${row("Sub Total", formatMoney(order.subtotal))}
      ${Number(order.discountAmount) > 0 ? row("Discount", `-${formatMoney(order.discountAmount)}`) : ""}
      ${taxAmount > 0 ? row(taxRate > 0 ? `Excl. Tax (${taxRate.toFixed(1)}%)` : "Excl. Tax", formatMoney(taxAmount)) : ""}
      <div class="r tot"><span>Grand Total</span><span>Rs ${esc(formatMoney(order.total))}</span></div>
    </div>
    <hr class="rule" />
    <footer>
      ${business.address ? `<p>Address: ${esc(business.address)}</p>` : ""}
      ${business.taxNumber ? `<p>SNTN ${esc(business.taxNumber)}</p>` : ""}
      ${displayPreferences.showOrderDetails && order.note && !/printer settings test/i.test(String(order.note)) ? `<p>Note: ${esc(order.note)}</p>` : ""}
      ${srbQr}
      <p class="center tiny"><strong>${esc(LEXCORE.poweredBy)}</strong></p>
      <p class="center tiny">Email: ${esc(LEXCORE.email)}</p>
      <p class="center tiny">Phone: ${esc(LEXCORE.phone)}</p>
      <p class="center tiny">${esc(LEXCORE.url.replace(/^https?:\/\//, ""))}</p>
      ${receipt.footerMessage ? `<p class="center tiny">${esc(receipt.footerMessage)}</p>` : ""}
    </footer>
  `;
}

export function kitchenMarkup(order) {
  const lines = (order.items || [])
    .map(
      (item) =>
        `<tr><td class="kot-qty">${esc(item.quantity)} ×</td><td class="kot-name">${esc(item.name)}${item.category ? `<em>${esc(item.category)}</em>` : ""}</td></tr>`
    )
    .join("");
  return `
    <header>
      <h1>Kitchen ticket</h1>
      <p class="token">Token #: ${esc(order.tokenNumber || order.orderNumber)}</p>
      <p>${esc(order.channel)}</p>
    </header>
    <table><tbody>${lines || '<tr><td colspan="2">No items</td></tr>'}</tbody></table>
    <footer><p class="tiny">${esc(new Date().toLocaleString("en-GB"))}</p></footer>
  `;
}

/**
 * Silent direct print. HTML args kept for shift-report compatibility;
 * jobs are sent as ESC/POS via Local Print Agent / Android native bridge.
 */
export async function printHtml({
  title,
  bodyHtml,
  order = null,
  kind = "bill",
  paperWidth,
  businessName = "",
}) {
  await loadPrinterSettings();
  const cfg = printerSettings();
  const host =
    cfg.frontCashier?.networkHost ||
    cfg.networkHost ||
    "";
  const native = isNativePrintAvailable();
  if (!host && !native) {
    throw new Error(
      "Connect a USB/Bluetooth printer in the Android APK, or set a printer IP in Printer Settings."
    );
  }

  if (order) {
    const business = {
      ...(businessProfile || {}),
      name: businessName || businessProfile?.name || "AMOONS",
    };
    await printSaleBundle(order, {
      mode: kind === "kot" || kind === "kitchen" ? "kitchen" : "bill",
      business,
    });
    return true;
  }

  // Text-only jobs (e.g. shift report): encode plain body as centered ESC/POS lines.
  const width = Number(paperWidth) === 58 ? 58 : Number(paperWidth) || 80;
  const plain = String(bodyHtml || "")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const fakeOrder = {
    orderNumber: title || "REPORT",
    channel: "",
    items: [{ name: plain.slice(0, 400) || "Report", quantity: 1, price: 0, lineTotal: 0 }],
    subtotal: 0,
    total: 0,
    note: plain.slice(0, 800),
  };
  const bytes = buildEscPos("bill", fakeOrder, {
    paperWidth: width,
    businessName: businessName || title || "AMOONS",
    businessAddress: businessProfile?.address || "",
    businessTaxNumber: businessProfile?.taxNumber || "",
    branchName: businessProfile?.name || businessName || "AMOONS",
    boldText: cfg.boldText !== false,
    alignment: cfg.alignment || "center",
    fontSize: cfg.fontSize || "large",
    marginMm: cfg.marginMm,
    printDensity: cfg.printDensity,
    cutPaper: cfg.cutPaper !== false,
  });
  await printRawToNetwork({
    host,
    port: cfg.frontCashier?.networkPort || cfg.networkPort || 9100,
    bytes,
    transport: String(cfg.connection || "Auto").toLowerCase() === "network" ? "network" : "auto",
  });
  return true;
}

export async function printReceipt(order, options = {}) {
  if (!order) return false;
  applyReceiptProfile({ business: options.business, receipt: options.receipt });
  await printReceiptJob(order, options);
  return true;
}

export async function printKitchenTicket(order, options = {}) {
  if (!order) return false;
  await printKitchenTicketJob(order, options);
  return true;
}

export async function printKitchenAndBill(order, options = {}) {
  if (!order) return false;
  applyReceiptProfile({ business: options.business, receipt: options.receipt });
  await printKitchenAndBillJob(order, options);
  return true;
}

// silence unused import warning paths for delivery channels in markup helpers
void DELIVERY_CHANNELS;
void PRINT_VENDOR_LINE;
