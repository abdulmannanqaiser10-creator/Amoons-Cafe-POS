import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { companyApi, errorMessage, ordersApi, settingsApi } from "../../api/client";
import { formatDateTime, formatMoney } from "../../utils/format";
import {
  notificationAudioUnlocked,
  playWebsiteOrderAlert,
  printSaleBundle,
  stopWebsiteOrderAlert,
  unlockNotificationAudio,
} from "../../utils/printer";
import { printReceipt } from "../../utils/receipt";

const POLL_MS = 4000;
const ALERT_LOOP_MS = 4500;
const SEEN_KEY = "softpos.website-order-seen";
const PENDING_STATUSES = new Set(["Pending", "pending"]);

function isWebsiteOrder(order) {
  const note = String(order?.note || "");
  if (
    /^DM-/i.test(String(order?.orderNumber || "")) ||
    /Source:\s*Digital Menu/i.test(note)
  ) {
    return false;
  }
  return (
    order?.channel === "Web" ||
    /^WEB-/i.test(String(order?.orderNumber || "")) ||
    /Source:\s*Website/i.test(note)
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
    const list = [...ids].slice(-200);
    sessionStorage.setItem(SEEN_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

function parseNoteLines(note = "") {
  return String(note)
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Admin-wide realtime website order watcher:
 * polls Web channel intake, loops a loud alert until Accept/Reject,
 * and shows an action popup.
 */
export default function WebsiteOrderAlert() {
  const navigate = useNavigate();
  const [queue, setQueue] = useState([]);
  const [active, setActive] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [audioReady, setAudioReady] = useState(() => notificationAudioUnlocked());
  const [alertingIds, setAlertingIds] = useState(() => new Set());
  const knownRef = useRef(null);
  const profilesRef = useRef({ business: null, receipt: null, printer: null });
  const loadingDetailRef = useRef(false);
  const alertingRef = useRef(new Set());

  useEffect(() => {
    alertingRef.current = alertingIds;
    if (!alertingIds.size) stopWebsiteOrderAlert();
  }, [alertingIds]);

  useEffect(() => {
    let activeLoad = true;
    Promise.all([companyApi.get().catch(() => null), settingsApi.getPrinter().catch(() => null)])
      .then(([company, printerResult]) => {
        if (!activeLoad) return;
        profilesRef.current = {
          business: company?.settings?.business || null,
          receipt: company?.settings?.receipt || null,
          printer: printerResult?.printer || null,
        };
      });
    return () => {
      activeLoad = false;
    };
  }, []);

  const stopAlertFor = useCallback((orderId) => {
    const id = Number(orderId);
    setAlertingIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }, []);

  const poll = useCallback(async () => {
    try {
      const result = await ordersApi.list({
        channel: "Web",
        limit: 40,
        offset: 0,
      });
      const rows = (result.orders || []).filter(isWebsiteOrder);
      const pendingRows = rows.filter(isUnaccepted);

      if (!knownRef.current) {
        knownRef.current = loadSeen();
        rows.forEach((order) => knownRef.current.add(Number(order.id)));
        saveSeen(knownRef.current);
        // Resume alerts for any still-pending website orders after refresh.
        if (pendingRows.length) {
          setAlertingIds(new Set(pendingRows.map((order) => Number(order.id))));
          setQueue((current) => {
            const existing = new Set(current.map((row) => Number(row.id)));
            const next = [...current];
            pendingRows.forEach((order) => {
              if (!existing.has(Number(order.id))) next.push(order);
            });
            return next;
          });
        }
        return;
      }

      const fresh = pendingRows
        .filter((order) => !knownRef.current.has(Number(order.id)))
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );

      // Keep alerting set in sync with live pending website orders.
      setAlertingIds((current) => {
        const live = new Set(pendingRows.map((order) => Number(order.id)));
        let changed = false;
        const next = new Set(current);
        for (const id of [...next]) {
          if (!live.has(id)) {
            next.delete(id);
            changed = true;
          }
        }
        for (const order of pendingRows) {
          const id = Number(order.id);
          if (!next.has(id)) {
            next.add(id);
            changed = true;
          }
        }
        return changed ? next : current;
      });

      if (!fresh.length) return;

      fresh.forEach((order) => knownRef.current.add(Number(order.id)));
      saveSeen(knownRef.current);
      setQueue((current) => {
        const existing = new Set(current.map((row) => Number(row.id)));
        const next = [...current];
        fresh.forEach((order) => {
          if (!existing.has(Number(order.id))) next.push(order);
        });
        return next;
      });
    } catch {
      /* keep polling quietly so the admin shell stays responsive */
    }
  }, []);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);
    const onOrderUpdated = (event) => {
      const detail = event?.detail || {};
      // Keep admin popup / queue aligned with Order Management status changes.
      if (detail.id != null) {
        setActive((current) => {
          if (!current || Number(current.id) !== Number(detail.id)) return current;
          if (detail.status && detail.status !== "Pending") return null;
          return { ...current, status: detail.status || current.status };
        });
        setAlertingIds((current) => {
          if (!current.has(Number(detail.id))) return current;
          if (detail.status && detail.status !== "Pending") {
            const next = new Set(current);
            next.delete(Number(detail.id));
            return next;
          }
          return current;
        });
      }
      void poll();
    };
    window.addEventListener("softpos:order-updated", onOrderUpdated);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("softpos:order-updated", onOrderUpdated);
    };
  }, [poll]);

  // Continuous alert while any unaccepted website order remains.
  useEffect(() => {
    if (!alertingIds.size || !audioReady) return undefined;
    playWebsiteOrderAlert();
    const timer = window.setInterval(() => {
      if (alertingRef.current.size) playWebsiteOrderAlert();
    }, ALERT_LOOP_MS);
    return () => window.clearInterval(timer);
  }, [alertingIds, audioReady]);

  useEffect(() => {
    if (active || !queue.length || loadingDetailRef.current) return;

    const next = queue[0];
    loadingDetailRef.current = true;
    setError("");
    setNotice("");

    ordersApi
      .get(next.id)
      .then((full) => {
        setActive(full);
        setQueue((current) => current.filter((row) => Number(row.id) !== Number(next.id)));
      })
      .catch((problem) => {
        setError(errorMessage(problem, "Could not load the website order."));
        setQueue((current) => current.filter((row) => Number(row.id) !== Number(next.id)));
      })
      .finally(() => {
        loadingDetailRef.current = false;
      });
  }, [active, queue]);

  const printOptions = () => ({
    paperWidth: Number(profilesRef.current.printer?.paperWidth) === 58 ? 58 : 80,
    copies: Number(profilesRef.current.printer?.copies) || 1,
    business: profilesRef.current.business,
    receipt: profilesRef.current.receipt,
  });

  const runPrint = async (mode) => {
    if (!active || busy) return;
    setBusy(true);
    setError("");
    try {
      const latest = await ordersApi.get(active.id);
      setActive(latest);
      if (mode === "kitchen") {
        await printSaleBundle(latest, { ...printOptions(), mode: "kitchen" });
        setNotice(`Kitchen ticket sent for ${latest.orderNumber}.`);
      } else {
        const sent = await printReceipt(latest, printOptions());
        if (!sent) throw new Error("Printing is not available in this browser.");
        setNotice(`Customer bill sent for ${latest.orderNumber}.`);
      }
    } catch (problem) {
      setError(errorMessage(problem, problem.message || "Print failed."));
    } finally {
      setBusy(false);
    }
  };

  const acceptOrder = async () => {
    if (!active || busy) return;
    unlockNotificationAudio();
    setAudioReady(true);
    setBusy(true);
    setError("");
    try {
      const updated = await ordersApi.updateStatus(active.id, "Preparing");
      stopAlertFor(updated.id);
      setNotice(`${updated.orderNumber} accepted.`);
      window.setTimeout(() => {
        setActive(null);
        setNotice("");
      }, 400);
    } catch (problem) {
      setError(errorMessage(problem, "Could not accept the order."));
    } finally {
      setBusy(false);
    }
  };

  const rejectOrder = async () => {
    if (!active || busy) return;
    unlockNotificationAudio();
    setAudioReady(true);
    setBusy(true);
    setError("");
    try {
      const updated = await ordersApi.updateStatus(active.id, "Cancelled");
      stopAlertFor(updated.id);
      setNotice(`${updated.orderNumber} rejected.`);
      window.setTimeout(() => {
        setActive(null);
        setNotice("");
      }, 400);
    } catch (problem) {
      setError(errorMessage(problem, "Could not reject the order."));
    } finally {
      setBusy(false);
    }
  };

  const completeOrder = async () => {
    if (!active || busy) return;
    setBusy(true);
    setError("");
    try {
      const updated = await ordersApi.updateStatus(active.id, "Completed");
      stopAlertFor(updated.id);
      setNotice(`${updated.orderNumber} marked completed.`);
      window.setTimeout(() => {
        setActive(null);
        setNotice("");
      }, 450);
    } catch (problem) {
      setError(errorMessage(problem, "Could not complete the order."));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    if (busy) return;
    // Dismiss hides the modal but keeps the alert looping for unaccepted orders.
    setActive(null);
    setError("");
    setNotice("");
  };

  const enableAudio = () => {
    unlockNotificationAudio();
    setAudioReady(true);
    if (alertingRef.current.size) playWebsiteOrderAlert();
  };

  if (!active && !alertingIds.size) return null;

  if (!active) {
    return (
      <button type="button" className="woa-audio-chip" onClick={enableAudio}>
        {audioReady
          ? `${alertingIds.size} website order${alertingIds.size === 1 ? "" : "s"} waiting`
          : "Enable order alert sound"}
      </button>
    );
  }

  const items = active.items || [];
  const notes = parseNoteLines(active.note);
  const waiting = queue.length + Math.max(0, alertingIds.size - 1);
  const canAccept = isUnaccepted(active);

  return (
    <div className="woa-overlay" role="presentation">
      <div
        className="woa-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`New website order ${active.orderNumber}`}
      >
        <header className="woa-head">
          <div className="woa-pulse" aria-hidden="true" />
          <div className="woa-head-copy">
            <p className="woa-kicker">New Website Order Received!</p>
            <h2>{active.orderNumber}</h2>
            <p className="woa-sub">
              {formatDateTime(active.createdAt)} · {active.channel} · {active.status}
              {waiting > 0 ? ` · ${waiting} more waiting` : ""}
            </p>
          </div>
          <button type="button" className="woa-close" onClick={dismiss} disabled={busy} aria-label="Dismiss">
            ×
          </button>
        </header>

        {!audioReady ? (
          <button type="button" className="woa-audio-banner" onClick={enableAudio}>
            Tap to enable continuous alert sound
          </button>
        ) : null}

        <div className="woa-body">
          <section className="woa-meta" aria-label="Customer details">
            <div>
              <span>Customer</span>
              <strong>{active.customerName || "Guest"}</strong>
            </div>
            <div>
              <span>Phone</span>
              <strong>{active.customerPhone || "—"}</strong>
            </div>
            <div>
              <span>Order Type</span>
              <strong>{active.channel || "Web"}</strong>
            </div>
            <div>
              <span>Payment</span>
              <strong>
                {active.paymentMethod} · {active.paymentStatus}
              </strong>
            </div>
            <div>
              <span>Total</span>
              <strong className="woa-total">{formatMoney(active.total)}</strong>
            </div>
            <div>
              <span>Order Time</span>
              <strong>{formatDateTime(active.createdAt)}</strong>
            </div>
          </section>

          {notes.length ? (
            <section className="woa-notes" aria-label="Order notes">
              {notes.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </section>
          ) : null}

          <section className="woa-items" aria-label="Order items">
            <div className="woa-items-head">
              <span>Item</span>
              <span>Qty</span>
              <span>Amount</span>
            </div>
            <ul>
              {items.length ? (
                items.map((item, index) => (
                  <li key={`${item.productId || item.name}-${index}`}>
                    <span className="woa-item-name">
                      {item.name}
                      {item.category ? <small>{item.category}</small> : null}
                    </span>
                    <span>×{item.quantity}</span>
                    <span>
                      {formatMoney(
                        item.lineTotal != null
                          ? item.lineTotal
                          : Number(item.price || 0) * Number(item.quantity || 0)
                      )}
                    </span>
                  </li>
                ))
              ) : (
                <li className="woa-empty">No line items on this order.</li>
              )}
            </ul>
            <div className="woa-totals">
              <p>
                <span>Subtotal</span>
                <strong>{formatMoney(active.subtotal)}</strong>
              </p>
              {Number(active.discountAmount) > 0 ? (
                <p>
                  <span>Discount</span>
                  <strong>-{formatMoney(active.discountAmount)}</strong>
                </p>
              ) : null}
              {Number(active.taxTotal ?? active.taxAmount) > 0 ? (
                <p>
                  <span>Tax</span>
                  <strong>{formatMoney(active.taxTotal ?? active.taxAmount)}</strong>
                </p>
              ) : null}
              <p className="woa-totals-grand">
                <span>Total</span>
                <strong>{formatMoney(active.total)}</strong>
              </p>
            </div>
          </section>

          {error ? (
            <p className="woa-banner woa-banner--error" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p className="woa-banner woa-banner--ok" role="status">
              {notice}
            </p>
          ) : null}
        </div>

        <footer className="woa-actions">
          <button
            type="button"
            className="woa-btn woa-btn--ghost"
            onClick={() => {
              const id = active.id;
              stopWebsiteOrderAlert();
              setActive(null);
              // Open POS Current Order form for this website order.
              navigate("/home", {
                state: {
                  editOrderId: id,
                  openSource: "admin-website-alert",
                  openNonce: Date.now(),
                },
              });
            }}
            disabled={busy}
          >
            View Order
          </button>
          <button
            type="button"
            className="woa-btn woa-btn--ghost"
            onClick={() => runPrint("kitchen")}
            disabled={busy}
          >
            Print KOT
          </button>
          {canAccept ? (
            <>
              <button
                type="button"
                className="woa-btn woa-btn--danger"
                onClick={rejectOrder}
                disabled={busy}
              >
                {busy ? "Working…" : "Reject Order"}
              </button>
              <button
                type="button"
                className="woa-btn woa-btn--primary"
                onClick={acceptOrder}
                disabled={busy}
              >
                {busy ? "Working…" : "Accept Order"}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="woa-btn woa-btn--primary"
              onClick={completeOrder}
              disabled={busy || active.status === "Completed"}
            >
              {busy ? "Working…" : active.status === "Completed" ? "Completed" : "Order Completed"}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
