import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { ordersApi } from "../api/client";
import { formatDateTime, formatMoney } from "../utils/format";
import {
  notificationAudioUnlocked,
  playIncomingOrderAlert,
  stopWebsiteOrderAlert,
  unlockNotificationAudio,
} from "../utils/printer";

const POLL_MS = 4000;
const ALERT_LOOP_MS = 4500;
const SEEN_KEY = "softpos.pos-incoming-order-seen";
const HANDLED_KEY = "softpos.pos-incoming-order-handled";
const PENDING_STATUSES = new Set(["Pending", "pending"]);

function isDigitalMenuOrder(order) {
  const note = String(order?.note || "");
  return (
    /^DM-/i.test(String(order?.orderNumber || "")) ||
    /Source:\s*Digital Menu/i.test(note)
  );
}

function isWebsiteOrder(order) {
  if (isDigitalMenuOrder(order)) return false;
  const note = String(order?.note || "");
  return (
    order?.channel === "Web" ||
    /^WEB-/i.test(String(order?.orderNumber || "")) ||
    /Source:\s*Website/i.test(note)
  );
}

function isIncomingExternalOrder(order) {
  return isDigitalMenuOrder(order) || isWebsiteOrder(order);
}

function isUnaccepted(order) {
  return PENDING_STATUSES.has(String(order?.status || ""));
}

function tableOf(order) {
  if (order?.tableNumber != null && order.tableNumber !== "") {
    return Number(order.tableNumber);
  }
  const noteMatch = String(order?.note || "").match(/Table:\s*(\d{1,2})/i);
  if (noteMatch) return Number(noteMatch[1]);
  const addrMatch = String(order?.deliveryAddress || "").match(
    /Table\s*(\d{1,2})/i
  );
  if (addrMatch) return Number(addrMatch[1]);
  return null;
}

function loadIdSet(key) {
  try {
    const raw = JSON.parse(sessionStorage.getItem(key) || "[]");
    return new Set(Array.isArray(raw) ? raw.map(Number) : []);
  } catch {
    return new Set();
  }
}

function saveIdSet(key, ids) {
  try {
    sessionStorage.setItem(key, JSON.stringify([...ids].slice(-200)));
  } catch {
    /* ignore */
  }
}

function alertPayloadFor(order) {
  if (isDigitalMenuOrder(order)) {
    return { kind: "digital", tableNumber: tableOf(order) };
  }
  return { kind: "website" };
}

/**
 * POS till notice for Digital Menu + Website orders.
 * Loops alert sound while Pending external orders remain unhandled.
 */
export default function PosWebsiteOrderNotice() {
  const navigate = useNavigate();
  const [active, setActive] = useState(null);
  const [queue, setQueue] = useState([]);
  const [pendingIds, setPendingIds] = useState(() => new Set());
  const [audioReady, setAudioReady] = useState(() => notificationAudioUnlocked());
  const knownRef = useRef(null);
  const handledRef = useRef(null);
  const bootedRef = useRef(false);
  const holdOverlayRef = useRef(false);
  const pendingRef = useRef(new Set());
  const activeRef = useRef(null);

  useEffect(() => {
    pendingRef.current = pendingIds;
    if (!pendingIds.size) stopWebsiteOrderAlert();
  }, [pendingIds]);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const markHandled = useCallback((orderId) => {
    const id = Number(orderId);
    if (!Number.isFinite(id)) return;
    if (!handledRef.current) handledRef.current = loadIdSet(HANDLED_KEY);
    handledRef.current.add(id);
    saveIdSet(HANDLED_KEY, handledRef.current);
  }, []);

  const poll = useCallback(async () => {
    try {
      const result = await ordersApi.list({ limit: 50, offset: 0 });
      const rows = (result.orders || []).filter(isIncomingExternalOrder);
      const pendingRows = rows
        .filter(isUnaccepted)
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

      if (!knownRef.current) knownRef.current = loadIdSet(SEEN_KEY);
      if (!handledRef.current) handledRef.current = loadIdSet(HANDLED_KEY);

      // Drop handled ids that are no longer pending so future same-id reuse is fine.
      const pendingIdSet = new Set(pendingRows.map((order) => Number(order.id)));
      let handledChanged = false;
      [...handledRef.current].forEach((id) => {
        if (!pendingIdSet.has(id)) {
          handledRef.current.delete(id);
          handledChanged = true;
        }
      });
      if (handledChanged) saveIdSet(HANDLED_KEY, handledRef.current);

      const alertable = pendingRows.filter(
        (order) => !handledRef.current.has(Number(order.id))
      );

      if (!bootedRef.current) {
        bootedRef.current = true;
        rows.forEach((order) => knownRef.current.add(Number(order.id)));
        saveIdSet(SEEN_KEY, knownRef.current);
        setPendingIds(new Set(alertable.map((order) => Number(order.id))));
        setQueue(alertable);
        setActive((current) => current || alertable[0] || null);
        return;
      }

      const fresh = alertable
        .filter((order) => !knownRef.current.has(Number(order.id)))
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

      fresh.forEach((order) => knownRef.current.add(Number(order.id)));
      if (fresh.length) saveIdSet(SEEN_KEY, knownRef.current);

      setPendingIds(new Set(alertable.map((order) => Number(order.id))));
      setQueue(alertable);

      if (fresh.length) {
        // Brand-new intake always breaks through the hold so cashiers never miss it.
        holdOverlayRef.current = false;
        setActive((current) => {
          if (!current) return fresh[0];
          const currentStill = alertable.some(
            (order) => Number(order.id) === Number(current.id)
          );
          return currentStill ? current : fresh[0];
        });
        return;
      }

      setActive((current) => {
        if (holdOverlayRef.current) {
          if (!current) return null;
          const stillAlertable = alertable.some(
            (order) => Number(order.id) === Number(current.id)
          );
          return stillAlertable ? current : null;
        }
        if (!current) return alertable[0] || null;
        const stillAlertable = alertable.some(
          (order) => Number(order.id) === Number(current.id)
        );
        return stillAlertable ? current : alertable[0] || null;
      });
    } catch {
      /* keep till responsive */
    }
  }, []);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);
    const onFocus = () => void poll();
    const onOrderUpdated = () => void poll();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("softpos:order-updated", onOrderUpdated);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("softpos:order-updated", onOrderUpdated);
    };
  }, [poll]);

  useEffect(() => {
    // Loop only while the modal is visible so Current Order stays usable.
    if (!active || !pendingIds.size || !audioReady) {
      if (!active) stopWebsiteOrderAlert();
      return undefined;
    }
    playIncomingOrderAlert(alertPayloadFor(active));
    const timer = window.setInterval(() => {
      if (!pendingRef.current.size || !activeRef.current) return;
      playIncomingOrderAlert(alertPayloadFor(activeRef.current));
    }, ALERT_LOOP_MS);
    return () => window.clearInterval(timer);
  }, [active, pendingIds, audioReady]);

  const enableAudio = () => {
    unlockNotificationAudio();
    setAudioReady(true);
    if (pendingRef.current.size) {
      playIncomingOrderAlert(alertPayloadFor(activeRef.current || queue[0]));
    }
  };

  const dismissOrder = (order) => {
    if (!order?.id) return;
    markHandled(order.id);
    const rest = queue.filter((row) => Number(row.id) !== Number(order.id));
    setQueue(rest);
    setPendingIds(new Set(rest.map((row) => Number(row.id))));
    holdOverlayRef.current = false;
    setActive(rest[0] || null);
  };

  const openOrder = (order) => {
    if (!order?.id) return;
    // Stop looping speech/chime immediately before any navigation.
    stopWebsiteOrderAlert();
    holdOverlayRef.current = true;
    setActive(null);
    markHandled(order.id);
    const id = Number(order.id);
    const rest = queue.filter((row) => Number(row.id) !== id);
    setQueue(rest);
    setPendingIds(new Set(rest.map((row) => Number(row.id))));
    unlockNotificationAudio();
    setAudioReady(true);
    // Open that exact order in Current Order on Cashier POS Home.
    navigate("/home", {
      state: {
        editOrderId: id,
        openSource: "incoming-notice",
        openNonce: Date.now(),
      },
    });
  };

  if (!active && !pendingIds.size) return null;

  if (!active) {
    return (
      <button
        type="button"
        className="pwo-audio-chip"
        onClick={() => {
          enableAudio();
          holdOverlayRef.current = false;
          if (queue[0]) setActive(queue[0]);
        }}
      >
        {!audioReady
          ? "Enable order alert sound"
          : `${pendingIds.size} incoming order${pendingIds.size === 1 ? "" : "s"} waiting`}
      </button>
    );
  }

  const digital = isDigitalMenuOrder(active);
  const table = tableOf(active);
  const title = digital
    ? `New Order – Table No. ${table || "—"}`
    : "New Order on Website";
  const kicker = digital ? "Digital Menu" : "Website";
  const waiting = Math.max(0, queue.length - 1);

  return (
    <div className="pwo-overlay" role="presentation">
      <div
        className="pwo-card"
        role="dialog"
        aria-modal="true"
        aria-label={`${title} – View Order`}
      >
        <div className="pwo-pulse" aria-hidden="true" />
        <p className="pwo-kicker">{kicker}</p>
        <h2>{title}</h2>
        <p className="pwo-order">{active.orderNumber}</p>
        <div className="pwo-meta">
          <span>{formatDateTime(active.createdAt)}</span>
          <span>{formatMoney(active.total)}</span>
          <span>{active.customerName || active.customerPhone || "Guest"}</span>
          <span>
            {active.paymentMethod} · {active.status}
          </span>
        </div>
        {waiting > 0 ? (
          <p className="pwo-queue">
            +{waiting} more pending order{waiting === 1 ? "" : "s"}
          </p>
        ) : null}
        {!audioReady ? (
          <button type="button" className="pwo-btn pwo-btn--ghost" onClick={enableAudio}>
            Enable alert sound
          </button>
        ) : null}
        <div className="pwo-actions">
          <button
            type="button"
            className="pwo-btn pwo-btn--ghost"
            onClick={() => dismissOrder(active)}
          >
            Dismiss
          </button>
          <button
            type="button"
            className="pwo-btn pwo-btn--primary"
            onClick={() => openOrder(active)}
          >
            View Order
          </button>
        </div>
      </div>
    </div>
  );
}
