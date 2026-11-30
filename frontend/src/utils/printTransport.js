/**
 * Direct silent print transport.
 * Android APK: native USB → Bluetooth → Network (no dialogs, no extra apps).
 * Desktop: local Windows print agent (optional). Never opens a browser print dialog.
 */

import { installNativePrintBridge, isAndroidNativePrintReady } from "./nativePrintBridge";

const AGENT_BASE = "http://127.0.0.1:19100";
const AGENT_TOKEN = "amoons-pos-local";

function bytesToBase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode(...view.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function agentHeaders() {
  return {
    "Content-Type": "application/json",
    "X-Amoons-Print-Token": AGENT_TOKEN,
  };
}

function ensureNative() {
  installNativePrintBridge();
  return typeof window !== "undefined" ? window.AmoonsNativePrint : null;
}

export function isNativePrintAvailable() {
  if (typeof window === "undefined") return false;
  installNativePrintBridge();
  return Boolean(
    window.AmoonsNativePrint?.print ||
      window.AmoonsNativePrintRaw?.print ||
      window.Capacitor?.isNativePlatform?.()
  );
}

export async function discoverNativePrinters() {
  const native = ensureNative();
  if (!native?.discover) {
    return { ok: false, printers: [], message: "Native printing is only available in the Amoons Android APK." };
  }
  const result = await native.discover();
  return {
    ok: Boolean(result?.ok),
    printers: Array.isArray(result?.printers) ? result.printers : [],
    message: result?.message || "",
  };
}

export async function isLocalAgentAvailable(timeoutMs = 1200) {
  if (typeof window === "undefined") return false;
  if (isAndroidNativePrintReady() || window.Capacitor?.isNativePlatform?.()) {
    return false;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${AGENT_BASE}/health`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.ok);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function probeNetworkPrinter(host, port = 9100, transport = "auto") {
  const native = ensureNative();
  if (native?.probe) {
    const result = await native.probe({
      host: String(host || "").trim(),
      port: Number(port) || 9100,
    });
    if (result?.ok) {
      return {
        ok: true,
        target: result.target || result.transport || "native",
        via: "native",
        transport: result.transport || transport,
        printers: result.printers,
      };
    }
    // Fall through to clearer error when network host was requested.
    if (String(host || "").trim()) {
      throw new Error(result?.message || `Printer offline at ${host}:${port}`);
    }
    throw new Error(
      result?.message ||
        "No USB or Bluetooth printer detected. Connect USB, pair Bluetooth, or enter a printer IP."
    );
  }

  const ip = String(host || "").trim();
  if (!ip) throw new Error("Enter the printer IP address.");

  const agentUp = await isLocalAgentAvailable();
  if (!agentUp) {
    throw new Error(
      "On Android, install the Amoons Soft POS APK for one-click silent printing. On Windows PC, start the optional Local Print Agent only if you are not using the APK."
    );
  }

  const res = await fetch(
    `${AGENT_BASE}/probe?host=${encodeURIComponent(ip)}&port=${Number(port) || 9100}`,
    { headers: agentHeaders(), cache: "no-store" }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(
      data.message || `Printer offline or unreachable at ${ip}:${Number(port) || 9100}`
    );
  }
  return { ok: true, target: data.target, via: "agent" };
}

/**
 * Send ESC/POS bytes silently. Throws if offline — never fakes success, never opens a dialog.
 */
export async function printRawToNetwork({
  host,
  port = 9100,
  bytes,
  transport = "auto",
} = {}) {
  if (!bytes?.length) throw new Error("Empty print job.");
  const data = bytesToBase64(bytes);
  const ip = String(host || "").trim();
  const mode = String(transport || "auto").toLowerCase();

  const native = ensureNative();
  if (native?.print) {
    const result = await native.print({
      host: ip,
      port: Number(port) || 9100,
      data,
      transport: mode,
    });
    if (!result?.ok) {
      throw new Error(
        result?.message ||
          "Native print failed. Connect a USB/Bluetooth printer or set a network IP, then try again."
      );
    }
    return {
      ok: true,
      via: "native",
      transport: result.transport || mode,
      target: result.target || ip || "printer",
      bytes: result.bytes || bytes.length,
    };
  }

  if (!ip) {
    throw new Error(
      "Printer is not configured. Use the Amoons Android APK for USB/Bluetooth silent print, or set a network printer IP."
    );
  }

  const agentUp = await isLocalAgentAvailable();
  if (!agentUp) {
    throw new Error(
      "Silent printing needs the Amoons Android APK (USB/Bluetooth/Network) or a running Local Print Agent on this PC."
    );
  }

  const res = await fetch(`${AGENT_BASE}/print`, {
    method: "POST",
    headers: agentHeaders(),
    body: JSON.stringify({
      host: ip,
      port: Number(port) || 9100,
      data,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.ok) {
    throw new Error(
      body.message ||
        (body.offline
          ? `Printer offline at ${ip}:${Number(port) || 9100}`
          : "Print failed")
    );
  }
  return { ok: true, via: "agent", target: body.target, bytes: body.bytes };
}
