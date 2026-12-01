import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { ordersApi } from "../api/client";
import { formatDateTime, formatMoney } from "../utils/format";
import {
  notificationAudioUnlocked,
  playWebsiteOrderAlert,
  stopWebsiteOrderAlert,
  unlockNotificationAudio,
} from "../utils/printer";

const POLL_MS = 4000;
const ALERT_LOOP_MS = 4500;
const SEEN_KEY = "softpos.pos-website-order-seen";
const PENDING_STATUSES = new Set(["Pending", "pending"]);

function isWebsiteOrder(order) {
  return (
    order?.channel === "Web" ||
    !order?.createdBy ||
    /website/i.test(order?.note || "")
  );
}

function isUnaccepted(order) {
  return PENDING_STATUSES.has(String(order?.status || ""));
}

function loadSeen() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(SEEN_KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw.map(Number) : []);
  } catch {
    return new Set();
  }
}

function saveSeen(ids) {
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...ids].slice(-200)));
  } catch {
    /* ignore */
  }
}

/**
 * POS till notice for new website / platform orders.
 * Loops alert sound until the order is accepted (status leaves Pending).
 */
export default function PosWebsiteOrderNotice() {
  const navigate = useNavigate();
  const [active, setActive] = useState(null);
  const [pendingIds, setPendingIds] = useState(() => new Set());
  const [audioReady, setAudioReady] = useState(() => notificationAudioUnlocked());
  const knownRef = useRef(null);
  const pendingRef = useRef(new Set());

  useEffect(() => {
    pendingRef.current = pendingIds;
    if (!pendingIds.size) stopWebsiteOrderAlert();
  }, [pendingIds]);

  const poll = useCallback(async () => {
    try {
      const result = await ordersApi.list({ channel: "Web", limit: 30, offset: 0 });
      const rows = (result.orders || []).filter(isWebsiteOrder);
      const pendingRows = rows.filter(isUnaccepted);

      if (!knownRef.current) {
        knownRef.current = loadSeen();
        rows.forEach((order) => knownRef.current.add(Number(order.id)));
        saveSeen(knownRef.current);
        if (pendingRows.length) {
          setPendingIds(new Set(pendingRows.map((order) => Number(order.id))));
          setActive((current) => current || pendingRows[0]);
        }
        return;
      }

      const fresh = pendingRows
        .filter((order) => !knownRef.current.has(Number(order.id)))
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

      setPendingIds(new Set(pendingRows.map((order) => Number(order.id))));

      if (!fresh.length) {
        setActive((current) => {
          if (!current) return current;
          const stillPending = pendingRows.some(
            (order) => Number(order.id) === Number(current.id)
          );
          return stillPending ? current : pendingRows[0] || null;
        });
        return;
      }

      fresh.forEach((order) => knownRef.current.add(Number(order.id)));
      saveSeen(knownRef.current);
      setActive((current) => current || fresh[0]);
    } catch {
      /* keep till responsive */
    }
  }, []);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [poll]);

  useEffect(() => {
    if (!pendingIds.size || !audioReady) return undefined;
    playWebsiteOrderAlert();
    const timer = window.setInterval(() => {
      if (pendingRef.current.size) playWebsiteOrderAlert();
    }, ALERT_LOOP_MS);
    return () => window.clearInterval(timer);
  }, [pendingIds, audioReady]);

  const enableAudio = () => {
    unlockNotificationAudio();
    setAudioReady(true);
    if (pendingRef.current.size) playWebsiteOrderAlert();
  };

  if (!active && !pendingIds.size) return null;

  if (!active) {
    return (
      <button type="button" className="pwo-audio-chip" onClick={enableAudio}>
        {audioReady
          ? `${pendingIds.size} website order${pendingIds.size === 1 ? "" : "s"} waiting`
          : "Enable order alert sound"}
      </button>
    );
  }

  return (
    <div className="pwo-overlay" role="presentation">
      <div
        className="pwo-card"
        role="dialog"
        aria-modal="true"
        aria-label="New website order received"
      >
        <div className="pwo-pulse" aria-hidden="true" />
        <p className="pwo-kicker">Online intake</p>
        <h2>New Website Order Received!</h2>
        <p className="pwo-order">{active.orderNumber}</p>
        <div className="pwo-meta">
          <span>{formatDateTime(active.createdAt)}</span>
          <span>{formatMoney(active.total)}</span>
          <span>{active.customerName || active.customerPhone || "Guest"}</span>
          <span>
            {active.paymentMethod} · {active.status}
          </span>
        </div>
        {!audioReady ? (
          <button type="button" className="pwo-btn pwo-btn--ghost" onClick={enableAudio}>
            Enable alert sound
          </button>
        ) : null}
        <div className="pwo-actions">
          <button
            type="button"
            className="pwo-btn pwo-btn--ghost"
            onClick={() => setActive(null)}
          >
            Dismiss
          </button>
          <button
            type="button"
            className="pwo-btn pwo-btn--primary"
            onClick={() => {
              unlockNotificationAudio();
              setAudioReady(true);
              const id = active.id;
              setActive(null);
              // Open the till Current Order form pre-filled for this website order.
              navigate("/home", { state: { editOrderId: id } });
            }}
          >
            View Order
          </button>
        </div>
      </div>
    </div>
  );
}
