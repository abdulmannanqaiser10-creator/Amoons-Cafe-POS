/** Vendor / platform branding (Lexcore Solutions). */

export const LEXCORE = {
  name: "Lexcore Solutions",
  displayName: "Lexcore Solutions",
  phone: "+923202100438",
  email: "lexcoresolutions@gmail.com",
  url: "https://lexcoresolutions.com",
  tagline: "Intelligent Digital Solutions",
  logoSrc: "/lexcorelogo.png",
  poweredBy: "Powered By Lexcore Solution",
};

/** On-screen clickable credit label. */
export const BRAND_LABEL = LEXCORE.poweredBy;

/** Receipt / print footer line. */
export const PRINT_VENDOR_LINE = `${LEXCORE.poweredBy} | ${LEXCORE.email} | ${LEXCORE.phone}`;

/** @deprecated Use BRAND_LABEL — kept for older imports. */
export const POWERED_BY_LABEL = LEXCORE.poweredBy;

/** @deprecated Use PRINT_VENDOR_LINE. */
export const POWERED_BY_PRINT = PRINT_VENDOR_LINE;

export const APP_BRAND = {
  name: LEXCORE.name,
  tagline: LEXCORE.tagline,
};

/** Full SRB invoice verification URL used for QR encoding. */
export function srbVerificationUrl(order) {
  if (!order) return "";
  const link = String(order.srbQrLink || "").trim();
  if (link) return link;
  const invoiceId = String(order.srbInvoiceId || "").trim();
  if (!invoiceId) return "";
  return `https://apps.srb.gos.pk/InvoiceVerification/MobileInvoiceStatus.jsp?invoiceVerification=${encodeURIComponent(invoiceId)}`;
}
