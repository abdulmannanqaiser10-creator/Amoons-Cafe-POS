import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  timeout: 30000,
});

const TOKEN_KEY = "amoons.digital-menu.customer";

export function getCustomerToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setCustomerToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

/** Parse table from /Digitalmenu-tN or /s/:slug/t/:n — null if takeaway/guest. */
export function parseTableFromPath(pathname = "") {
  const digital = String(pathname).match(/Digitalmenu-t(\d+)/i);
  if (digital) {
    const n = Number(digital[1]);
    return n >= 1 && n <= 99 ? n : null;
  }
  const slug = String(pathname).match(/\/s\/[^/]+\/t\/(\d+)/i);
  if (slug) {
    const n = Number(slug[1]);
    return n >= 1 && n <= 99 ? n : null;
  }
  return null;
}

/** Base path for nested DM routes (no trailing slash). */
export function digitalMenuBasePath(pathname = "") {
  const digital = String(pathname).match(/^(.*?\/Digitalmenu-t\d+)/i);
  if (digital) return digital[1];
  const slug = String(pathname).match(/^(\/s\/[^/]+\/t\/\d+)/i);
  if (slug) return slug[1];
  return "/Digitalmenu-t1";
}

export const digitalMenuApi = {
  async catalogue(tableNumber) {
    const { data } = await api.get("/digital-menu/catalogue", {
      params: tableNumber ? { table: tableNumber } : {},
    });
    return data;
  },

  async register({ name, phone }) {
    const { data } = await api.post("/digital-menu/customer/register", {
      name,
      phone,
    });
    if (data?.token) setCustomerToken(data.token);
    return data;
  },

  async me() {
    const token = getCustomerToken();
    if (!token) return null;
    const { data } = await api.get("/digital-menu/customer/me", {
      headers: { "x-customer-token": token },
    });
    return data;
  },

  async pointsHistory() {
    const token = getCustomerToken();
    if (!token) return { entries: [] };
    const { data } = await api.get("/digital-menu/customer/points-history", {
      headers: { "x-customer-token": token },
    });
    return data;
  },

  async placeOrder(payload) {
    const token = getCustomerToken();
    const headers = token ? { "x-customer-token": token } : {};
    const { data } = await api.post("/digital-menu/orders", payload, { headers });
    return data;
  },

  async serviceRequest({ tableNumber, type, note }) {
    const { data } = await api.post("/digital-menu/service-requests", {
      tableNumber,
      type,
      note,
    });
    return data;
  },

  async listServiceRequests(params = {}) {
    const token =
      typeof localStorage !== "undefined" ? localStorage.getItem("token") : "";
    const { data } = await api.get("/digital-menu/service-requests", {
      params,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    return data;
  },

  async resolveServiceRequest(id) {
    const token =
      typeof localStorage !== "undefined" ? localStorage.getItem("token") : "";
    const { data } = await api.patch(
      `/digital-menu/service-requests/${id}/resolve`,
      {},
      { headers: token ? { Authorization: `Bearer ${token}` } : {} }
    );
    return data;
  },
};

export function money(value) {
  const amount = Number(value) || 0;
  return `Rs. ${amount.toLocaleString("en-PK", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}
