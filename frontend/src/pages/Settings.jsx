import { useCallback, useEffect, useState } from "react";

import {
  authApi,
  errorMessage,
  menuApi,
  settingsApi,
  staffApi,
} from "../api/client";
import PosBackBar from "../components/PosBackBar";
import ConfirmDialog from "../components/orders/ConfirmDialog";
import {
  AlertIcon,
  BellIcon,
  CheckCircleIcon,
  GearIcon,
  PrinterIcon,
  RefreshIcon,
  ReceiptIcon,
  ShieldIcon,
  UserIcon,
} from "../components/Icons";
import { PageNotice } from "../components/PosPageUi";
import {
  applyPrinterSettings,
  discoverNativePrinters,
  isNativePrintAvailable,
  PRINTER_DEFAULTS,
  printSaleBundle,
  testSample,
} from "../utils/printer";
import {
  DISPLAY_DEFAULTS,
  FONT_SIZE_OPTIONS,
  FONT_STYLE_OPTIONS,
  getDisplayPreferences,
  saveDisplayPreferences,
} from "../utils/preferences";
import "./ModulePages.css";

const PROFILE_PHOTO_KEY = "softpos.profile-photo";
const LEGACY_PROFILE_PHOTO_KEY = "lexos.profile-photo";

const TABS = [
  { id: "profile", label: "Profile Settings", Icon: UserIcon },
  { id: "system", label: "System Settings", Icon: GearIcon },
  { id: "notifications", label: "Notification Settings", Icon: BellIcon },
  { id: "printer", label: "Printer Settings", Icon: PrinterIcon },
  { id: "security", label: "Security", Icon: ShieldIcon },
];

function Switch({ label, help, checked, onChange, disabled = false }) {
  return (
    <div className="mp-settings-switch">
      <span className="mp-settings-switch-copy">
        <strong>{label}</strong>
        {help ? <small>{help}</small> : null}
      </span>
      <label className="mp-switch">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          disabled={disabled}
          aria-label={label}
        />
        <span />
      </label>
    </div>
  );
}

function Field({ label, children, wide = false }) {
  return <label className={`mp-settings-field${wide ? " mp-settings-field--wide" : ""}`}>{label}{children}</label>;
}

function Settings() {
  const [tab, setTab] = useState("profile");
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState({ name: "", email: "" });
  const [photo, setPhoto] = useState("");
  const [prefs, setPrefs] = useState(getDisplayPreferences);
  const [printer, setPrinter] = useState({ ...PRINTER_DEFAULTS });
  const [printerCapabilities, setPrinterCapabilities] = useState(null);
  const [menuCategories, setMenuCategories] = useState([]);
  const [printerBusy, setPrinterBusy] = useState(false);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      const [identity, printerResult, menu] = await Promise.all([
        authApi.me(),
        settingsApi.getPrinter(),
        menuApi.get().catch(() => ({ categories: [] })),
      ]);
      const saved = getDisplayPreferences();
      setUser(identity);
      setProfile({ name: identity.name || "", email: identity.email || "" });
      setPrefs({
        ...saved,
        autoPrintReceipt: printerResult.printer.autoPrintReceipt,
        playNotificationSound: printerResult.printer.voiceAlert,
      });
      setPrinter(printerResult.printer);
      setPrinterCapabilities(printerResult.capabilities);
      setMenuCategories((menu.categories || []).map((c) => c.name).filter(Boolean));
      setPhoto(
        localStorage.getItem(PROFILE_PHOTO_KEY) ||
          localStorage.getItem(LEGACY_PROFILE_PHOTO_KEY) ||
          ""
      );
      applyPrinterSettings(printerResult.printer);
      setStatus("ready");
    } catch (problem) {
      setError(errorMessage(problem, "Could not load settings."));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const showNotice = (type, text) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice(null), type === "error" ? 6000 : 3500);
  };

  const updatePreference = (key, value) =>
    setPrefs((current) => ({ ...current, [key]: value }));

  const choosePhoto = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      showNotice("error", "Choose a JPG, PNG, or WebP profile image.");
      return;
    }
    if (file.size > 1024 * 1024) {
      showNotice("error", "Profile images must be 1 MB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const image = String(reader.result || "");
      try {
        localStorage.setItem(PROFILE_PHOTO_KEY, image);
        setPhoto(image);
        showNotice("success", "Profile photo saved on this terminal.");
      } catch {
        showNotice("error", "The photo could not be saved in browser storage.");
      }
    };
    reader.onerror = () => showNotice("error", "Could not read that image file.");
    reader.readAsDataURL(file);
    event.target.value = "";
  };

  const saveChanges = async () => {
    setBusy(true);
    try {
      if (tab === "profile") {
        const result = await staffApi.updateProfile(profile);
        setUser((current) => ({ ...current, ...result.user }));
        window.dispatchEvent(
          new CustomEvent("softpos:profile-changed", { detail: result.user })
        );
        window.dispatchEvent(
          new CustomEvent("lexos:profile-changed", { detail: result.user })
        );
        showNotice("success", "Profile details saved.");
      } else if (tab === "printer") {
        const result = await settingsApi.savePrinter(printer);
        setPrinter(result.printer);
        applyPrinterSettings(result.printer);
        showNotice("success", result.message || "Printer settings saved.");
      } else if (["system", "notifications"].includes(tab)) {
        const result = await settingsApi.savePrinter({
          ...printer,
          autoPrintReceipt: prefs.autoPrintReceipt !== false,
          voiceAlert: Boolean(prefs.playNotificationSound),
        });
        setPrinter(result.printer);
        applyPrinterSettings(result.printer);
        const saved = saveDisplayPreferences(prefs);
        setPrefs(saved);
        showNotice("success", "Preferences saved on this terminal and printer settings saved.");
      } else {
        showNotice("error", "Use the security form to update your PIN.");
      }
    } catch (problem) {
      showNotice("error", errorMessage(problem, "Could not save these changes."));
    } finally {
      setBusy(false);
    }
  };

  const patchPrinter = (patch) => setPrinter((current) => ({ ...current, ...patch }));

  const patchCashier = (key, patch) =>
    setPrinter((current) => ({
      ...current,
      [key]: { ...(current[key] || {}), ...patch },
    }));

  const connectNetworkPrinter = async (cashierKey = "frontCashier") => {
    setPrinterBusy(true);
    try {
      const cashier = printer[cashierKey] || {};
      const host = String(cashier.networkHost || printer.networkHost || "").trim();
      const port = Number(cashier.networkPort || printer.networkPort) || 9100;
      const native = isNativePrintAvailable();

      if (!host && native) {
        const discovered = await discoverNativePrinters();
        if (!discovered.ok || !discovered.printers?.length) {
          throw new Error(
            discovered.message ||
              "No USB or Bluetooth printer found. Plug in USB, pair Bluetooth, or enter a printer IP."
          );
        }
        const summary = discovered.printers
          .map((item) => `${item.name || item.id} (${item.transport})`)
          .join(", ");
        patchCashier(cashierKey, { enabled: true, connection: printer.connection || "Auto" });
        patchPrinter({
          connection: printer.connection || "Auto",
          connectionStatus: "connected",
          lastError: "",
        });
        showNotice(
          "success",
          `Detected: ${summary}. Save Changes, then tap Test print.`
        );
        return;
      }

      if (!host) {
        throw new Error(
          native
            ? "No printer detected yet. Connect USB/Bluetooth or enter a printer IP."
            : "Enter the printer IP address, or install the Amoons Android APK for USB/Bluetooth silent print."
        );
      }

      const { probeNetworkPrinter } = await import("../utils/printTransport");
      const result = await probeNetworkPrinter(host, port, "network");
      patchCashier(cashierKey, {
        networkHost: host,
        networkPort: port,
        enabled: true,
        connection: printer.connection === "Auto" ? "Auto" : "Network",
      });
      patchPrinter({
        connection: printer.connection === "Auto" ? "Auto" : "Network",
        connectionStatus: "connected",
        lastError: "",
        networkHost: cashierKey === "frontCashier" ? host : printer.networkHost,
        networkPort: cashierKey === "frontCashier" ? port : printer.networkPort,
      });
      showNotice(
        "success",
        `${cashier.label || "Printer"} connected (${result.target}). Save Changes, then Test print.`
      );
    } catch (problem) {
      patchPrinter({
        connectionStatus: "error",
        lastError: errorMessage(problem, problem.message || "Printer detect failed."),
      });
      showNotice(
        "error",
        errorMessage(
          problem,
          problem.message ||
            "Could not reach the printer. On Android, connect USB or pair Bluetooth; or enter a network IP."
        )
      );
    } finally {
      setPrinterBusy(false);
    }
  };

  const testPrinter = async () => {
    setBusy(true);
    setPrinterBusy(true);
    try {
      applyPrinterSettings(printer);
      const menu = await menuApi.get();
      setMenuCategories((menu.categories || []).map((c) => c.name).filter(Boolean));
      const sample = testSample(menu.products || []);
      const message = await printSaleBundle(sample, {
        mode: "bill",
        business: menu.business,
        receipt: menu.receipt,
      });
      patchPrinter({ connectionStatus: "connected", lastError: "" });
      const saved = await settingsApi.savePrinter({
        ...printer,
        connectionStatus: "connected",
        lastError: "",
      });
      setPrinter(saved.printer);
      applyPrinterSettings(saved.printer);
      showNotice("success", message || "Test receipt sent to the printer.");
    } catch (problem) {
      const text = errorMessage(problem, problem.message || "Could not print the test receipt.");
      patchPrinter({ connectionStatus: "error", lastError: text });
      showNotice("error", text);
    } finally {
      setBusy(false);
      setPrinterBusy(false);
    }
  };

  const savePin = async (event) => {
    event.preventDefault();
    if (newPin !== confirmPin) {
      showNotice("error", "The new PIN and confirmation do not match.");
      return;
    }
    setBusy(true);
    try {
      const result = await staffApi.changePin({ currentPin, newPin });
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      showNotice("success", result.message || "PIN changed.");
    } catch (problem) {
      showNotice("error", errorMessage(problem, "Could not change your PIN."));
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = async () => {
    setBusy(true);
    try {
      const result = await settingsApi.resetPrinter();
      setPrinter(result.printer);
      applyPrinterSettings(result.printer);
      const saved = saveDisplayPreferences({ ...DISPLAY_DEFAULTS });
      setPrefs({
        ...saved,
        autoPrintReceipt: result.printer.autoPrintReceipt,
        playNotificationSound: result.printer.voiceAlert,
      });
      setResetting(false);
      showNotice("success", "Terminal preferences and printer configuration reset.");
    } catch (problem) {
      showNotice("error", errorMessage(problem, "Could not reset settings."));
    } finally {
      setBusy(false);
    }
  };

  const requestOrderNotification = async (checked) => {
    if (checked) {
      if (!("Notification" in window)) {
        showNotice("error", "This browser does not support desktop notifications.");
        return;
      }
      let permission = Notification.permission;
      try {
        if (permission === "default") permission = await Notification.requestPermission();
      } catch {
        showNotice("error", "The browser could not request notification permission.");
        return;
      }
      if (permission !== "granted") {
        showNotice("error", "Browser notifications were not enabled.");
        return;
      }
    }
    updatePreference("orderAlerts", checked);
  };

  const saveButtonVisible = ["profile", "system", "notifications", "printer"].includes(tab);

  if (status === "loading") {
    return <><PosBackBar title="Settings" subtitle="Fonts, printer, and account" /><main className="mp-settings"><div className="mp-state">Loading your saved settings…</div></main></>;
  }

  if (status === "error") {
    return <><PosBackBar title="Settings" subtitle="Fonts, printer, and account" /><main className="mp-settings"><div className="mp-state mp-state--error" role="alert">{error}<button type="button" className="om-btn om-btn--ghost" onClick={load}>Try again</button></div></main></>;
  }

  return (
    <>
      <PosBackBar title="Settings" subtitle="Fonts, printer, and account" />
      <main className="mp-settings">
        <header className="mp-settings-head">
          <div className="module-title-icon"><GearIcon /></div>
          <div>
            <h1>Settings</h1>
            <p>Manage your account, system preferences and more.</p>
          </div>
          <button type="button" className="om-btn om-btn--ghost" onClick={() => setResetting(true)}>
            <RefreshIcon className="om-btn-icon" /> Reset to Default
          </button>
        </header>

        <div className="mp-settings-layout">
          <nav className="mp-settings-tabs" aria-label="Settings sections">
            {TABS.map(({ id, label, Icon }) => (
              <button type="button" key={id} className={`mp-settings-tab${tab === id ? " mp-settings-tab--active" : ""}`} onClick={() => setTab(id)}>
                <Icon /> {label}
              </button>
            ))}
          </nav>

          <section className="mp-settings-panel">
            {tab === "profile" ? (
              <>
                <h2>Profile Settings</h2>
                <div className="mp-profile-photo">{photo ? <img src={photo} alt="Profile" /> : (profile.name || "U").slice(0, 1).toUpperCase()}</div>
                <div className="mp-profile-photo-action">
                  <label className="om-btn om-btn--ghost om-btn--sm">
                    <UserIcon className="om-btn-icon" /> Change Photo
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} hidden />
                  </label>
                  {photo ? <button type="button" className="om-btn om-btn--ghost om-btn--sm" onClick={() => { localStorage.removeItem(PROFILE_PHOTO_KEY); localStorage.removeItem(LEGACY_PROFILE_PHOTO_KEY); setPhoto(""); }}>Remove photo</button> : null}
                </div>
                <div className="mp-settings-form">
                  <Field label="Cashier Name"><input autoComplete="name" maxLength="120" value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} /></Field>
                  <Field label="Email Address"><input type="email" autoComplete="email" maxLength="160" value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })} /></Field>
                  <Field label="Role"><input value={user?.role === "admin" ? "Manager" : "Staff"} readOnly aria-readonly="true" /><small>Roles are assigned by a manager and cannot be changed from your own profile.</small></Field>
                </div>
              </>
            ) : null}

            {tab === "system" ? (
              <>
                <h2>System Settings</h2>
                <div className="mp-settings-form">
                  <Field label="Language"><select value={prefs.language} onChange={(event) => updatePreference("language", event.target.value)}><option>English</option></select></Field>
                  <Field label="Date Format"><select value={prefs.dateFormat} onChange={(event) => updatePreference("dateFormat", event.target.value)}><option value="MMM d, yyyy">Nov 3, 2025 (MMM d, yyyy)</option><option value="dd/MM/yyyy">03/11/2025 (dd/mm/yyyy)</option><option value="yyyy-MM-dd">2025-11-03 (yyyy-mm-dd)</option></select></Field>
                  <Field label="Time Format"><select value={prefs.timeFormat} onChange={(event) => updatePreference("timeFormat", event.target.value)}><option>12 Hours (AM/PM)</option><option>24 Hours</option></select></Field>
                  <Field label="Currency"><select value={prefs.currency} onChange={(event) => updatePreference("currency", event.target.value)}><option value="Rs">Rs (PKR)</option><option value="$">$ (USD)</option><option value="€">€ (EUR)</option><option value="£">£ (GBP)</option></select></Field>
                  <Field label="Font Size">
                    <select
                      value={prefs.fontSize || DISPLAY_DEFAULTS.fontSize}
                      onChange={(event) => {
                        const next = saveDisplayPreferences({
                          ...prefs,
                          fontSize: event.target.value,
                        });
                        setPrefs(next);
                      }}
                    >
                      {FONT_SIZE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.value}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Font Style">
                    <select
                      value={prefs.fontStyle || DISPLAY_DEFAULTS.fontStyle}
                      onChange={(event) => {
                        const next = saveDisplayPreferences({
                          ...prefs,
                          fontStyle: event.target.value,
                        });
                        setPrefs(next);
                      }}
                    >
                      {FONT_STYLE_OPTIONS.map((option) => (
                        <option
                          key={option.value}
                          value={option.value}
                          style={{ fontFamily: option.family }}
                        >
                          {option.value}
                        </option>
                      ))}
                    </select>
                    <small>Applies instantly across the entire POS on this terminal.</small>
                  </Field>
                </div>
                <div className="mp-settings-switches">
                  <Switch
                    label="Show Navigation Bar"
                    help="Show or hide the POS top navigation (New Order, Orders, Order Reversal, Shift, Settings, Help, Logout)."
                    checked={prefs.showNavigationBar !== false}
                    onChange={(value) => {
                      const next = saveDisplayPreferences({
                        ...prefs,
                        showNavigationBar: value,
                      });
                      setPrefs(next);
                    }}
                  />
                  <Switch label="Auto Print Receipt" help="Open the browser print dialog after a receipt is requested." checked={prefs.autoPrintReceipt !== false} onChange={(value) => updatePreference("autoPrintReceipt", value)} />
                  <Switch label="Show Order Details" help="Include customer and delivery details on printed receipts." checked={prefs.showOrderDetails} onChange={(value) => updatePreference("showOrderDetails", value)} />
                  <Switch label="Play Notification Sound" help="Use the configured till alert when a new order is created." checked={prefs.playNotificationSound} onChange={(value) => updatePreference("playNotificationSound", value)} />
                </div>
              </>
            ) : null}

            {tab === "notifications" ? (
              <>
                <h2>Notification Settings</h2>
                <div className="mp-settings-switches">
                  <Switch label="Email Notifications" help="Email delivery is unavailable because no mail service is configured." checked={false} onChange={() => {}} disabled />
                  <Switch label="Order Alerts" help={`Browser notifications${"Notification" in window ? ` (${Notification.permission} permission)` : " are not supported"} for newly received orders.`} checked={prefs.orderAlerts} onChange={requestOrderNotification} />
                  <Switch label="Shift Reminders" help="No shift duration or reminder schedule is configured for this business." checked={false} onChange={() => {}} disabled />
                </div>
                <div className="mp-settings-form">
                  <Field label="Notification Sound"><select value={prefs.playNotificationSound ? "Till alert" : "Off"} onChange={(event) => updatePreference("playNotificationSound", event.target.value === "Till alert")}><option>Default</option><option>Till alert</option><option>Off</option></select></Field>
                </div>
                <p className="mp-settings-note"><AlertIcon /> Browser alerts require permission from this browser. Email and scheduled shift notifications need integrations that are not configured in this deployment.</p>
              </>
            ) : null}

            {tab === "printer" ? (
              <>
                <h2>Printer Settings</h2>
                <p className="mp-settings-description">
                  One-click silent printing — no print dialog. On the Android APK, Auto mode uses USB,
                  then Bluetooth, then network IP. Status:{" "}
                  <strong>
                    {printer.connectionStatus === "connected"
                      ? "Connected"
                      : printer.connectionStatus === "error"
                        ? "Error"
                        : "Not checked"}
                  </strong>
                  {printer.lastError ? ` — ${printer.lastError}` : ""}
                </p>

                <div className="mp-settings-card">
                  <h3>1. Connect printer</h3>
                  <p className="mp-settings-description">
                    {isNativePrintAvailable()
                      ? "APK detected: plug in a USB printer or pair a Bluetooth printer, then Detect. Network IP is optional."
                      : "Enter the printer IP (port 9100), or use the Amoons Android APK for USB/Bluetooth silent print."}
                  </p>
                  <div className="mp-settings-form">
                    <Field label="Connection">
                      <select
                        value={printer.connection || "Auto"}
                        onChange={(event) => {
                          const connection = event.target.value;
                          patchPrinter({ connection });
                          patchCashier("frontCashier", { connection, enabled: true });
                        }}
                      >
                        <option value="Auto">Auto (USB → Bluetooth → Network)</option>
                        <option value="USB">USB</option>
                        <option value="Bluetooth">Bluetooth</option>
                        <option value="Network">Network (IP)</option>
                      </select>
                    </Field>
                    <Field label="Printer IP (optional on Android)">
                      <input
                        maxLength="120"
                        placeholder="192.168.1.50"
                        value={printer.frontCashier?.networkHost || printer.networkHost || ""}
                        onChange={(event) => {
                          patchCashier("frontCashier", { networkHost: event.target.value, enabled: true });
                          patchPrinter({
                            networkHost: event.target.value,
                            connection:
                              event.target.value.trim() && printer.connection === "Auto"
                                ? "Auto"
                                : printer.connection || "Auto",
                          });
                        }}
                      />
                    </Field>
                    <Field label="Port">
                      <input
                        type="number"
                        min="1"
                        max="65535"
                        value={printer.frontCashier?.networkPort || printer.networkPort || 9100}
                        onChange={(event) => {
                          const port = Number(event.target.value) || 9100;
                          patchCashier("frontCashier", { networkPort: port });
                          patchPrinter({ networkPort: port });
                        }}
                      />
                    </Field>
                    <Field label="Label (optional)" wide>
                      <input
                        maxLength="60"
                        value={printer.frontCashier?.printerName || printer.printerName || ""}
                        onChange={(event) => {
                          patchCashier("frontCashier", { printerName: event.target.value });
                          patchPrinter({ printerName: event.target.value });
                        }}
                        placeholder="Front counter printer"
                      />
                    </Field>
                  </div>
                  <div className="mp-settings-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <button type="button" className="om-btn om-btn--ghost" onClick={() => connectNetworkPrinter("frontCashier")} disabled={busy || printerBusy}>
                      {printerBusy ? "Checking…" : "Detect printer"}
                    </button>
                    <button type="button" className="om-btn om-btn--ghost" onClick={testPrinter} disabled={busy || printerBusy}>
                      <ReceiptIcon className="om-btn-icon" /> Test print
                    </button>
                  </div>
                </div>

                <div className="mp-settings-card">
                  <h3>2. Paper & print style</h3>
                  <div className="mp-settings-form">
                    <Field label="Paper size">
                      <select
                        value={printer.paperWidth}
                        onChange={(event) =>
                          patchPrinter({
                            paperWidth:
                              event.target.value === "custom"
                                ? "custom"
                                : Number(event.target.value),
                          })
                        }
                      >
                        <option value="58">58 mm</option>
                        <option value="80">80 mm</option>
                        <option value="custom">Custom width</option>
                      </select>
                    </Field>
                    {printer.paperWidth === "custom" ? (
                      <Field label="Custom width (mm)">
                        <input
                          type="number"
                          min="40"
                          max="120"
                          value={printer.customPaperWidthMm || 80}
                          onChange={(event) =>
                            patchPrinter({ customPaperWidthMm: Number(event.target.value) || 80 })
                          }
                        />
                      </Field>
                    ) : null}
                    <Field label="Font size">
                      <select value={printer.fontSize || "large"} onChange={(event) => patchPrinter({ fontSize: event.target.value })}>
                        <option value="small">Small</option>
                        <option value="normal">Normal</option>
                        <option value="large">Large</option>
                        <option value="xlarge">Extra large</option>
                      </select>
                    </Field>
                    <Field label="Alignment">
                      <select value={printer.alignment || "center"} onChange={(event) => patchPrinter({ alignment: event.target.value })}>
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </Field>
                    <Field label="Print speed">
                      <select value={printer.printSpeed || "normal"} onChange={(event) => patchPrinter({ printSpeed: event.target.value })}>
                        <option value="slow">Slow</option>
                        <option value="normal">Normal</option>
                        <option value="fast">Fast</option>
                      </select>
                    </Field>
                    <Field label="Print density">
                      <select value={printer.printDensity || "normal"} onChange={(event) => patchPrinter({ printDensity: event.target.value })}>
                        <option value="light">Light</option>
                        <option value="normal">Normal</option>
                        <option value="dark">Dark</option>
                      </select>
                    </Field>
                    <Field label="Copies">
                      <select value={printer.copies} onChange={(event) => patchPrinter({ copies: Number(event.target.value) })}>
                        {[1, 2, 3, 4, 5].map((number) => <option key={number} value={number}>{number}</option>)}
                      </select>
                    </Field>
                  </div>
                  <div className="mp-settings-switches">
                    <Switch label="Bold text" checked={printer.boldText !== false} onChange={(value) => patchPrinter({ boldText: value })} />
                    <Switch label="Cut paper after print" checked={printer.cutPaper !== false} onChange={(value) => patchPrinter({ cutPaper: value })} />
                    <Switch label="Auto print bill" checked={printer.autoPrintReceipt} onChange={(value) => patchPrinter({ autoPrintReceipt: value })} />
                    <Switch label="Auto print KOT" checked={printer.autoPrintKitchen} onChange={(value) => patchPrinter({ autoPrintKitchen: value })} />
                  </div>
                </div>

                <div className="mp-settings-card">
                  <h3>3. Back cashier (optional)</h3>
                  <p className="mp-settings-description">Send selected category KOTs to a second kitchen printer.</p>
                  <div className="mp-settings-switches">
                    <Switch
                      label="Enable back cashier printer"
                      checked={Boolean(printer.backCashier?.enabled)}
                      onChange={(value) => patchCashier("backCashier", { enabled: value })}
                    />
                  </div>
                  {printer.backCashier?.enabled ? (
                    <>
                      <div className="mp-settings-form">
                        <Field label="Back printer IP">
                          <input
                            maxLength="120"
                            placeholder="192.168.1.51"
                            value={printer.backCashier?.networkHost || ""}
                            onChange={(event) => patchCashier("backCashier", { networkHost: event.target.value })}
                          />
                        </Field>
                        <Field label="Port">
                          <input
                            type="number"
                            min="1"
                            max="65535"
                            value={printer.backCashier?.networkPort || 9100}
                            onChange={(event) => patchCashier("backCashier", { networkPort: Number(event.target.value) || 9100 })}
                          />
                        </Field>
                      </div>
                      <fieldset className="mp-settings-categories">
                        <legend>Categories printed on back cashier</legend>
                        <div className="mp-settings-category-grid">
                          {menuCategories.length === 0 ? (
                            <p className="mp-settings-description">No categories loaded yet.</p>
                          ) : (
                            menuCategories.map((name) => {
                              const checked = (printer.backCashier?.categories || []).includes(name);
                              return (
                                <label key={name} className="mp-settings-category">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(event) => {
                                      const current = printer.backCashier?.categories || [];
                                      const next = event.target.checked
                                        ? [...current, name]
                                        : current.filter((item) => item !== name);
                                      patchCashier("backCashier", { categories: next });
                                    }}
                                  />
                                  <span>{name}</span>
                                </label>
                              );
                            })
                          )}
                        </div>
                      </fieldset>
                      <div className="mp-settings-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        <button type="button" className="om-btn om-btn--ghost" onClick={() => connectNetworkPrinter("backCashier")} disabled={busy || printerBusy}>
                          {printerBusy ? "Checking…" : "Detect back printer"}
                        </button>
                      </div>
                    </>
                  ) : null}
                </div>

                <p className="mp-settings-note">
                  <PrinterIcon /> Printing is direct to the printer IP (no browser dialog). On Windows, keep the Local Print Agent running; on Android use the Amoons APK.
                </p>
              </>
            ) : null}

            {tab === "security" ? (
              <>
                <h2>Security</h2>
                <p className="mp-settings-description">Change your sign-in PIN. The server verifies your current PIN and stores only a protected hash.</p>
                <form className="mp-settings-form" onSubmit={savePin}>
                  <Field label="Current PIN"><input type="password" autoComplete="current-password" inputMode="numeric" pattern="[0-9]{5}" maxLength="5" required value={currentPin} onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, 5))} /></Field>
                  <Field label="New PIN"><input type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{5}" maxLength="5" required value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 5))} /></Field>
                  <Field label="Confirm New PIN"><input type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{5}" maxLength="5" required value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 5))} /></Field>
                  <div className="mp-settings-actions"><button type="submit" className="om-btn om-btn--primary" disabled={busy}>{busy ? "Updating…" : "Change PIN"}</button></div>
                </form>
              </>
            ) : null}

            {saveButtonVisible ? (
              <div className="mp-settings-actions">
                <button type="button" className="om-btn om-btn--primary" onClick={saveChanges} disabled={busy}>
                  <CheckCircleIcon className="om-btn-icon" /> {busy ? "Saving…" : "Save Changes"}
                </button>
              </div>
            ) : null}
          </section>
        </div>
        <PageNotice notice={notice} onDismiss={() => setNotice(null)} />
        {resetting ? (
          <ConfirmDialog
            title="Reset terminal settings?"
            message="Display preferences and printer settings will be restored to their defaults. Your profile and PIN will not be changed."
            confirmLabel={busy ? "Resetting…" : "Reset to Default"}
            busy={busy}
            onConfirm={confirmReset}
            onCancel={() => setResetting(false)}
          />
        ) : null}
      </main>
    </>
  );
}

export default Settings;
