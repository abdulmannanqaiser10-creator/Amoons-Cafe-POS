const STORAGE_KEY = "amoons.heldOrders";

function readAll() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 30)));
}

export function listHeldOrders() {
  return readAll().sort((a, b) => String(b.heldAt).localeCompare(String(a.heldAt)));
}

export function holdOrderSnapshot(snapshot) {
  const id = `hold-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const entry = {
    id,
    heldAt: new Date().toISOString(),
    label:
      snapshot?.editingOrderNumber ||
      snapshot?.form?.channel ||
      "Held order",
    cart: Array.isArray(snapshot?.cart) ? snapshot.cart : [],
    form: { ...(snapshot?.form || {}) },
    editingOrderId: snapshot?.editingOrderId || null,
    editingOrderNumber: snapshot?.editingOrderNumber || "",
  };
  const next = [entry, ...readAll().filter((row) => row.id !== id)];
  writeAll(next);
  return entry;
}

export function getHeldOrder(id) {
  return readAll().find((row) => row.id === id) || null;
}

export function removeHeldOrder(id) {
  writeAll(readAll().filter((row) => row.id !== id));
}

export function clearHeldOrders() {
  writeAll([]);
}
