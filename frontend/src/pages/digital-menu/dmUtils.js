export const TAX_RATE = 0.1;
export const SERVICE_COOLDOWN_MS = 60_000;
export const LAST_ORDER_KEY = "amoons.dm.lastOrder.v1";

export const SIZE_OPTIONS = [
  { id: "Regular", label: "Regular", extra: 0 },
  { id: "Large", label: "Large", extra: 100 },
  { id: "XL", label: "XL", extra: 180 },
];

export const ADDON_OPTIONS = [
  { id: "extra_shot", label: "Extra Shot", price: 100 },
  { id: "caramel", label: "Caramel Syrup", price: 80 },
];

export const PAYMENT_OPTIONS = [
  { id: "Pay at Counter", label: "Pay at Counter", api: "Cash" },
  { id: "Cash", label: "Cash", api: "Cash" },
  { id: "Card", label: "Card", api: "Card" },
  { id: "Digital Payment", label: "Digital Payment", api: "Card" },
];

const LOCAL_FOOD_IMAGES = [
  "/products/hot-cappuccino.png",
  "/products/hot-coffee.png",
  "/products/cold-coffee.png",
  "/products/chocolate-frappe.png",
  "/products/hot-tea.png",
  "/products/mint-mojito.png",
  "/products/blue-mojito.png",
  "/products/passion-ice-tea.png",
  "/products/peach-ice-tea.png",
];

export function errorText(error, fallback) {
  return (
    error?.response?.data?.message ||
    error?.message ||
    fallback ||
    "Something went wrong."
  );
}

export function cartStorageKey(tableNumber) {
  const t = tableNumber && tableNumber >= 1 ? tableNumber : "guest";
  return `amoons.dm.cart.v4.t${t}`;
}

export function loadCart(tableNumber) {
  try {
    const raw = JSON.parse(localStorage.getItem(cartStorageKey(tableNumber)) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveCart(tableNumber, cart) {
  try {
    localStorage.setItem(cartStorageKey(tableNumber), JSON.stringify(cart));
  } catch {
    /* ignore */
  }
}

export function loadLastOrder() {
  try {
    const raw = JSON.parse(localStorage.getItem(LAST_ORDER_KEY) || "null");
    if (!raw?.orderId || !raw?.savedAt) return null;
    if (Date.now() - Number(raw.savedAt) > 15 * 60_000) return null;
    return raw;
  } catch {
    return null;
  }
}

export function saveLastOrder(order) {
  try {
    localStorage.setItem(
      LAST_ORDER_KEY,
      JSON.stringify({
        orderId: order.orderId,
        orderNumber: order.orderNumber,
        tableNumber: order.tableNumber,
        savedAt: Date.now(),
      })
    );
  } catch {
    /* ignore */
  }
}

export function resolveFoodImage(name = "", category = "", imageUrl = "") {
  const direct = String(imageUrl || "").trim();
  if (direct) return direct;
  const key = `${name} ${category}`.toLowerCase();
  if (/cappuccino/.test(key)) return "/products/hot-cappuccino.png";
  if (/frappe|chocolate/.test(key)) return "/products/chocolate-frappe.png";
  if (/cold|iced|affogato|ice tea|ice-tea/.test(key)) {
    return "/products/cold-coffee.png";
  }
  if (/mint|mojito/.test(key)) return "/products/mint-mojito.png";
  if (/blue/.test(key)) return "/products/blue-mojito.png";
  if (/passion/.test(key)) return "/products/passion-ice-tea.png";
  if (/peach/.test(key)) return "/products/peach-ice-tea.png";
  if (/matcha|latte|americano|espresso|mocha|coffee/.test(key)) {
    return "/products/hot-coffee.png";
  }
  if (/tea/.test(key)) return "/products/hot-tea.png";
  const hash = Array.from(String(name || category || "a")).reduce(
    (sum, char) => sum + char.charCodeAt(0),
    0
  );
  return LOCAL_FOOD_IMAGES[hash % LOCAL_FOOD_IMAGES.length];
}

export function buildDisplayName(name, size, addons) {
  const parts = [String(name || "").trim()];
  if (size) parts[0] = `${parts[0]} (${size})`;
  const addonNames = (addons || []).map((a) => a.label).filter(Boolean);
  if (addonNames.length) parts.push(`+ ${addonNames.join(", ")}`);
  return parts.join(" ").trim();
}

export function lineKey(productId, size, addons, note) {
  const addonKey = (addons || [])
    .map((a) => a.id)
    .sort()
    .join(",");
  return `${productId}|${size}|${addonKey}|${String(note || "").trim()}`;
}

export function formatTableLabel(tableNumber) {
  if (!tableNumber || tableNumber < 1) return null;
  return `TABLE ${String(tableNumber).padStart(2, "0")}`;
}

export function phoneLocalDigits(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.startsWith("92") && digits.length >= 12) return digits.slice(-10);
  if (digits.startsWith("0") && digits.length === 11) return digits.slice(1);
  return digits.slice(-10);
}

export function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}
