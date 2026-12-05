import { settingsApi } from "../api/client";
import { buildEscPos } from "./escpos";
import { getEscPosLogoBytes } from "./printLogo";
import {
  printRawToNetwork,
  probeNetworkPrinter,
  isNativePrintAvailable,
  discoverNativePrinters,
} from "./printTransport";

export const CASHIER_DEFAULT = {
  enabled: true,
  connection: "Auto",
  networkHost: "",
  networkPort: 9100,
  printerName: "",
  categories: [],
};

export const PRINTER_DEFAULTS = {
  printerName: "Thermal Printer",
  printerType: "Both",
  connection: "Auto",
  paperWidth: 80,
  customPaperWidthMm: 80,
  autoDetectPaperWidth: false,
  copies: 1,
  autoPrintReceipt: true,
  autoPrintKitchen: true,
  voiceAlert: false,
  networkHost: "",
  networkPort: 9100,
  connectionStatus: "unknown",
  lastError: "",
  fontSize: "large",
  fontFamily: "monospace",
  boldText: true,
  alignment: "center",
  marginMm: 2,
  lineSpacing: 1.35,
  printDensity: "normal",
  printSpeed: "normal",
  cutPaper: true,
  frontCashier: {
    ...CASHIER_DEFAULT,
    label: "Front Cashier",
    enabled: true,
    categories: [],
  },
  backCashier: {
    ...CASHIER_DEFAULT,
    label: "Back Cashier",
    enabled: false,
    categories: [],
  },
};

let settings = structuredClone
  ? structuredClone(PRINTER_DEFAULTS)
  : JSON.parse(JSON.stringify(PRINTER_DEFAULTS));
let loaded = false;
let request = null;
const listeners = new Set();
const recentJobKeys = new Map();

const emit = () => listeners.forEach((fn) => fn(settings));

function normalizeConnection(value) {
  const raw = String(value || "Auto");
  if (raw === "QZ Tray" || raw === "RawBT") return "Auto";
  if (["Auto", "USB", "Bluetooth", "Network", "Browser"].includes(raw)) return raw;
  return "Auto";
}

function connectionToTransport(connection) {
  const mode = normalizeConnection(connection);
  if (mode === "USB") return "usb";
  if (mode === "Bluetooth") return "bluetooth";
  if (mode === "Network") return "network";
  return "auto";
}

function normalizeCashier(raw, fallback) {
  const base = { ...fallback, ...(raw || {}) };
  return {
    ...base,
    enabled: base.enabled !== false,
    connection: normalizeConnection(base.connection || fallback.connection || "Auto"),
    networkHost: String(base.networkHost || "").trim(),
    networkPort: Number(base.networkPort) > 0 ? Number(base.networkPort) : 9100,
    printerName: String(base.printerName || "").trim(),
    categories: Array.isArray(base.categories)
      ? base.categories.map((c) => String(c).trim()).filter(Boolean)
      : [],
    label: String(base.label || fallback.label || "Cashier"),
  };
}

function effectivePaperWidth(cfg = settings) {
  if (cfg.autoDetectPaperWidth) {
    // Soft detection: prefer configured width; 80mm default when unknown.
    return Number(cfg.paperWidth) === 58 ? 58 : Number(cfg.customPaperWidthMm) || 80;
  }
  if (String(cfg.paperWidth) === "custom") {
    return Math.max(40, Math.min(120, Number(cfg.customPaperWidthMm) || 80));
  }
  return Number(cfg.paperWidth) === 58 ? 58 : 80;
}

function styleFromSettings(cfg = settings) {
  return {
    paperWidth: effectivePaperWidth(cfg),
    fontSize: cfg.fontSize || "large",
    fontFamily: cfg.fontFamily || "monospace",
    boldText: cfg.boldText !== false,
    alignment: cfg.alignment || "center",
    marginMm: Number(cfg.marginMm) >= 0 ? Number(cfg.marginMm) : 2,
    lineSpacing: Number(cfg.lineSpacing) || 1.35,
    printDensity: cfg.printDensity || "normal",
    printSpeed: cfg.printSpeed || "normal",
    cutPaper: cfg.cutPaper !== false,
  };
}

export function printerSettings() {
  return settings;
}

export function subscribeToPrinter(listener) {
  listeners.add(listener);
  listener(settings);
  return () => listeners.delete(listener);
}

export function applyPrinterSettings(next) {
  const merged = {
    ...PRINTER_DEFAULTS,
    ...next,
    connection: normalizeConnection(next?.connection ?? PRINTER_DEFAULTS.connection),
    frontCashier: normalizeCashier(
      next?.frontCashier,
      PRINTER_DEFAULTS.frontCashier
    ),
    backCashier: normalizeCashier(
      next?.backCashier,
      PRINTER_DEFAULTS.backCashier
    ),
  };

  // Migrate legacy single-host into front cashier when needed.
  if (!merged.frontCashier.networkHost && merged.networkHost) {
    merged.frontCashier.networkHost = merged.networkHost;
    merged.frontCashier.networkPort = merged.networkPort || 9100;
  }

  settings = merged;
  loaded = true;
  emit();
  return settings;
}

export function loadPrinterSettings(force = false) {
  if (loaded && !force) return Promise.resolve(settings);
  if (!request) {
    request = settingsApi
      .getPrinter()
      .then((data) => {
        request = null;
        return applyPrinterSettings(data.printer);
      })
      .catch(() => {
        request = null;
        return settings;
      });
  }
  return request;
}

function guardDuplicate(key, windowMs = 2500) {
  const now = Date.now();
  const prev = recentJobKeys.get(key) || 0;
  if (now - prev < windowMs) {
    throw new Error("Duplicate print prevented — please wait a moment.");
  }
  recentJobKeys.set(key, now);
  for (const [k, t] of recentJobKeys) {
    if (now - t > 15_000) recentJobKeys.delete(k);
  }
}

async function sendToCashier(cashier, kind, order, businessName) {
  if (!cashier?.enabled) return null;
  const host = String(cashier.networkHost || settings.networkHost || "").trim();
  const transport = connectionToTransport(
    cashier.connection || settings.connection || "Auto"
  );
  const native = isNativePrintAvailable();

  // Network-only without IP still needs a host; Auto/USB/BT on Android can auto-detect.
  if (!host && transport === "network" && !native) {
    throw new Error(
      `${cashier.label || "Cashier"} printer IP is not configured in Printer Settings.`
    );
  }
  if (!host && !native && transport === "auto") {
    throw new Error(
      "No printer configured. Install the Amoons Android APK for USB/Bluetooth silent print, or enter a network printer IP."
    );
  }

  const business = sendToCashier._business || {};
  const styleBase = styleFromSettings();
  const logoBytes = await getEscPosLogoBytes(styleBase.paperWidth);
  const style = {
    ...styleBase,
    businessName: businessName || business.name || "AMOONS",
    branchName: business.branchName || business.name || "AMOONS",
    businessAddress: business.address || "",
    businessTaxNumber: business.taxNumber || "",
    logoBytes,
  };
  const bytes = buildEscPos(
    kind,
    { ...order, cashierLabel: cashier.label, printChannel: "POS APP" },
    style
  );
  const copies = Math.min(Math.max(Number(settings.copies) || 1, 1), 5);
  let last = null;
  for (let i = 0; i < copies; i += 1) {
    last = await printRawToNetwork({
      host,
      port: cashier.networkPort || settings.networkPort || 9100,
      bytes,
      transport,
    });
  }
  return last;
}

function splitKotByCashier(order) {
  const front = settings.frontCashier;
  const back = settings.backCashier;
  const items = Array.isArray(order?.items) ? order.items : [];

  if (!back?.enabled || !back.categories?.length) {
    return {
      frontItems: items,
      backItems: [],
    };
  }

  const backSet = new Set(back.categories.map((c) => c.toLowerCase()));
  const frontItems = [];
  const backItems = [];
  for (const item of items) {
    const cat = String(item.category || "").toLowerCase();
    if (cat && backSet.has(cat)) backItems.push(item);
    else frontItems.push(item);
  }
  return { frontItems, backItems };
}

async function printKotRouted(order, businessName) {
  const { frontItems, backItems } = splitKotByCashier(order);
  const results = [];

  if (backItems.length && settings.backCashier?.enabled) {
    results.push(
      await sendToCashier(
        settings.backCashier,
        "kot",
        { ...order, items: backItems },
        businessName
      )
    );
  }

  if (frontItems.length && settings.frontCashier?.enabled !== false) {
    results.push(
      await sendToCashier(
        settings.frontCashier,
        "kot",
        { ...order, items: frontItems },
        businessName
      )
    );
  } else if (!backItems.length) {
    // Fallback: nothing assigned — print full KOT to front
    results.push(
      await sendToCashier(
        settings.frontCashier,
        "kot",
        order,
        businessName
      )
    );
  }

  return results.some(Boolean);
}

async function printBillRouted(order, businessName) {
  const target =
    settings.frontCashier?.enabled !== false
      ? settings.frontCashier
      : settings.backCashier;
  const result = await sendToCashier(target, "bill", order, businessName);
  return Boolean(result);
}

/**
 * Checkout / Order Management print entry-point.
 * mode: "bill" | "kitchen"|"kot" | "both"
 */
export async function printSaleBundle(order, receiptProfiles = {}) {
  if (!order) return null;
  if (!loaded) await loadPrinterSettings();
  if (typeof window === "undefined") {
    throw new Error("Printing is not supported in this environment.");
  }

  if (normalizeConnection(settings.connection) === "Browser") {
    throw new Error(
      "Browser print dialog is disabled for POS. Use the Amoons Android APK for one-click silent printing (USB / Bluetooth / Network)."
    );
  }

  const mode = String(receiptProfiles.mode || "both").toLowerCase();
  const business = receiptProfiles.business || {};
  const businessName =
    business.name ||
    order.businessName ||
    "AMOONS";
  sendToCashier._business = business;

  const dedupeKey = `${mode}:${order.id || order.orderNumber}:${(order.items || [])
    .map((i) => `${i.name}:${i.quantity}`)
    .join("|")}`;
  guardDuplicate(dedupeKey);

  let sent = false;
  try {
    if (mode === "kitchen" || mode === "kot") {
      sent = await printKotRouted(order, businessName);
    } else if (mode === "both") {
      sent = await printKotRouted(order, businessName);
      sent = (await printBillRouted(order, businessName)) || sent;
    } else {
      sent = await printBillRouted(order, businessName);
    }
  } finally {
    sendToCashier._business = null;
  }

  if (!sent) {
    throw new Error(
      "Print failed. On Android: connect USB or pair Bluetooth (or set printer IP). Then try Test print again."
    );
  }

  const label =
    mode === "kitchen" || mode === "kot"
      ? "KOT"
      : mode === "both"
        ? "KOT + bill"
        : "Bill";

  return `${label} sent silently (${effectivePaperWidth()}mm)`;
}

export async function testPrinterConnection() {
  if (!loaded) await loadPrinterSettings();
  const host =
    settings.frontCashier?.networkHost ||
    settings.networkHost ||
    "";
  const port =
    settings.frontCashier?.networkPort ||
    settings.networkPort ||
    9100;
  const transport = connectionToTransport(settings.connection);
  if (isNativePrintAvailable() && !host) {
    const discovered = await discoverNativePrinters();
    if (discovered.ok && discovered.printers.length) {
      return {
        ok: true,
        via: "native",
        target: discovered.printers
          .map((p) => `${p.transport}:${p.name || p.id}`)
          .join(", "),
        printers: discovered.printers,
      };
    }
  }
  return probeNetworkPrinter(host, port, transport);
}

export { isNativePrintAvailable, discoverNativePrinters };

export async function testPrintReceipt(sampleOrder, businessName = "AMOONS") {
  if (!loaded) await loadPrinterSettings();
  return printSaleBundle(sampleOrder, {
    mode: "bill",
    business: {
      name: businessName,
      branchName: businessName,
    },
  });
}

function beep() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return false;
  try {
    const context = new Ctx();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 880;
    gain.gain.value = 0.14;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.45);
    oscillator.stop(context.currentTime + 0.5);
    oscillator.onended = () => context.close();
    return true;
  } catch {
    return false;
  }
}

export function playOrderAlertTone() {
  if (typeof window === "undefined") return false;
  return beep();
}

const AUDIO_UNLOCK_KEY = "softpos.audio-unlocked";

/** Call from a user gesture so browsers allow subsequent alert audio. */
export function unlockNotificationAudio() {
  if (typeof window === "undefined") return false;
  try {
    sessionStorage.setItem(AUDIO_UNLOCK_KEY, "1");
  } catch {
    /* ignore */
  }

  // Unlock speech synthesis under the same user gesture.
  try {
    if (window.speechSynthesis) {
      window.speechSynthesis.getVoices?.();
      const unlockUtterance = new window.SpeechSynthesisUtterance(" ");
      unlockUtterance.volume = 0;
      window.speechSynthesis.speak(unlockUtterance);
      window.speechSynthesis.cancel();
    }
  } catch {
    /* ignore */
  }

  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return Boolean(window.speechSynthesis);
  try {
    const context = new Ctx();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    gain.gain.value = 0.0001;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.05);
    void context.resume?.();
    window.setTimeout(() => {
      try {
        context.close();
      } catch {
        /* ignore */
      }
    }, 120);
    return true;
  } catch {
    return Boolean(window.speechSynthesis);
  }
}

export function notificationAudioUnlocked() {
  try {
    return sessionStorage.getItem(AUDIO_UNLOCK_KEY) === "1";
  } catch {
    return false;
  }
}

const WEBSITE_ORDER_PHRASE = "New Order on Website";

function phraseForIncomingAlert(options = {}) {
  const kind = String(options.kind || "website").toLowerCase();
  if (kind === "digital" || kind === "digital-menu" || kind === "dine-in") {
    const table = Number(options.tableNumber);
    if (Number.isFinite(table) && table > 0) {
      return `New order, table number ${table}`;
    }
    return "New Digital Menu order";
  }
  return WEBSITE_ORDER_PHRASE;
}

let alertGeneration = 0;
let activeChimeContext = null;

function playIncomingChime(generation) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return playOrderAlertTone();
  try {
    if (activeChimeContext) {
      try {
        activeChimeContext.close();
      } catch {
        /* ignore */
      }
      activeChimeContext = null;
    }
    const context = new Ctx();
    activeChimeContext = context;
    void context.resume?.();
    [880, 1174, 1396, 1174].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime + index * 0.16;
      oscillator.type = index % 2 === 0 ? "square" : "sawtooth";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.32, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.22);
    });
    window.setTimeout(() => {
      if (generation !== alertGeneration) return;
      try {
        if (activeChimeContext === context) {
          context.close();
          activeChimeContext = null;
        }
      } catch {
        /* ignore */
      }
    }, 1100);
    return true;
  } catch {
    return playOrderAlertTone();
  }
}

/**
 * Spoken / chime alert for Digital Menu or Website intake.
 * Prefer speech; fall back to a loud chime. Safe if audio is locked.
 */
export function playIncomingOrderAlert(options = {}) {
  if (typeof window === "undefined") return false;
  const generation = alertGeneration;
  const phrase = phraseForIncomingAlert(options);

  if (window.speechSynthesis) {
    try {
      // Avoid stacking identical utterances when the loop fires while still speaking.
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        return true;
      }
      const utterance = new window.SpeechSynthesisUtterance(phrase);
      utterance.rate = 0.95;
      utterance.pitch = 1;
      utterance.volume = 1;
      const voices = window.speechSynthesis.getVoices?.() || [];
      const preferred =
        voices.find(
          (voice) =>
            /en[-_]?(US|GB|AU)/i.test(voice.lang) &&
            /female|zira|samantha|google/i.test(voice.name)
        ) ||
        voices.find((voice) => /^en/i.test(voice.lang)) ||
        null;
      if (preferred) utterance.voice = preferred;
      utterance.onend = () => {
        /* noop — generation guard handled in stop */
      };
      if (generation !== alertGeneration) return false;
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      /* fall through to tone */
    }
  }

  if (generation !== alertGeneration) return false;
  return playIncomingChime(generation);
}

/** Spoken website-order alert. Prefer speech; fall back to a loud chime. */
export function playWebsiteOrderAlert() {
  return playIncomingOrderAlert({ kind: "website" });
}

export function stopWebsiteOrderAlert() {
  if (typeof window === "undefined") return;
  alertGeneration += 1;
  try {
    window.speechSynthesis?.cancel?.();
  } catch {
    /* ignore */
  }
  if (activeChimeContext) {
    try {
      activeChimeContext.close();
    } catch {
      /* ignore */
    }
    activeChimeContext = null;
  }
}

export function announceNewOrder(order) {
  if (!settings.voiceAlert) return null;
  const spoken = `${order?.orderNumber ?? "New"} order received`;
  if (typeof window === "undefined") return null;
  if (window.speechSynthesis) {
    try {
      const utterance = new window.SpeechSynthesisUtterance(spoken);
      utterance.rate = 1.05;
      window.speechSynthesis.speak(utterance);
      return "speech";
    } catch {
      /* tone */
    }
  }
  return beep() ? "tone" : null;
}

export const voiceAlertSupported = () =>
  typeof window !== "undefined" &&
  Boolean(window.speechSynthesis || window.AudioContext || window.webkitAudioContext);

export function printAvailable() {
  return typeof window !== "undefined";
}

export function testSample(items = [], orderNumber = "A-TEST-1") {
  const now = new Date().toISOString();
  const lines = items.slice(0, 3).map((item) => {
    const price = Number(item.price) || 0;
    return {
      name: item.name,
      quantity: 1,
      price,
      lineTotal: price,
      category: item.category,
      variation: item.variation || "",
    };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0) || 550;
  const taxRate = 8;
  const taxTotal = Math.round(subtotal * (taxRate / 100) * 100) / 100;
  const total = Math.round((subtotal + taxTotal) * 100) / 100;
  return {
    orderNumber,
    tokenNumber: orderNumber,
    createdAt: now,
    channel: "Takeaway",
    status: "Completed",
    items: lines.length
      ? lines
      : [
          {
            name: "Cappuccino",
            quantity: 1,
            price: 550,
            lineTotal: 550,
            variation: "Normal milk",
          },
        ],
    subtotal,
    discountAmount: 0,
    discountType: "none",
    taxTotal,
    taxAmount: taxTotal,
    taxRate,
    total,
    paymentMethod: "Card",
    amountPaid: total,
    paymentStatus: "Paid",
    balanceDue: 0,
    customerName: "Guest",
    customerPhone: "",
    deliveryAddress: "Guest",
    note: "",
  };
}

// Compatibility exports used by receipt.js callers
export async function printReceipt(order, options = {}) {
  return printSaleBundle(order, { ...options, mode: "bill" });
}

export async function printKitchenTicket(order, options = {}) {
  return printSaleBundle(order, { ...options, mode: "kitchen" });
}

export async function printKitchenAndBill(order, options = {}) {
  return printSaleBundle(order, { ...options, mode: "both" });
}
