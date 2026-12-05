import { useCallback, useEffect, useRef, useState } from "react";
import { Phone, Receipt, X } from "lucide-react";

import { digitalMenuApi } from "../api/digitalMenu";

const POLL_MS = 5000;

function labelFor(type) {
  return type === "request_bill" ? "Request Bill" : "Call Waiter";
}

/**
 * POS till toast for pending Digital Menu Call Waiter / Request Bill alerts.
 */
export default function PosServiceRequestNotice() {
  const [queue, setQueue] = useState([]);
  const [active, setActive] = useState(null);
  const [busy, setBusy] = useState(false);
  const knownRef = useRef(null);
  const bootedRef = useRef(false);

  const poll = useCallback(async () => {
    const token =
      typeof localStorage !== "undefined" ? localStorage.getItem("token") : "";
    if (!token) {
      setQueue([]);
      setActive(null);
      return;
    }
    try {
      const data = await digitalMenuApi.listServiceRequests({ status: "Pending" });
      const rows = (data?.requests || []).filter(
        (row) =>
          row?.status === "Pending" &&
          (row?.type === "call_waiter" || row?.type === "request_bill")
      );

      if (!knownRef.current) knownRef.current = new Set();

      if (!bootedRef.current) {
        bootedRef.current = true;
        rows.forEach((row) => knownRef.current.add(Number(row.id)));
        setQueue(rows);
        setActive(rows[0] || null);
        return;
      }

      rows.forEach((row) => knownRef.current.add(Number(row.id)));
      setQueue(rows);
      setActive((current) => {
        if (!rows.length) return null;
        if (!current) return rows[0];
        const still = rows.some((row) => Number(row.id) === Number(current.id));
        return still ? current : rows[0];
      });
    } catch {
      /* keep till responsive */
    }
  }, []);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);
    const onFocus = () => void poll();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [poll]);

  const dismiss = async (request) => {
    if (!request?.id || busy) return;
    setBusy(true);
    try {
      await digitalMenuApi.resolveServiceRequest(request.id);
      const rest = queue.filter((row) => Number(row.id) !== Number(request.id));
      setQueue(rest);
      setActive(rest[0] || null);
    } catch {
      /* keep showing until next poll */
    } finally {
      setBusy(false);
    }
  };

  if (!active) return null;

  const isBill = active.type === "request_bill";
  const waiting = Math.max(0, queue.length - 1);

  return (
    <div className="psr-toast" role="status" aria-live="polite">
      <div className="psr-icon" aria-hidden="true">
        {isBill ? <Receipt size={18} strokeWidth={1.75} /> : <Phone size={18} strokeWidth={1.75} />}
      </div>
      <div className="psr-copy">
        <strong>{labelFor(active.type)}</strong>
        <span>
          Table {active.tableNumber ?? "—"}
          {waiting > 0 ? ` · +${waiting} more` : ""}
        </span>
      </div>
      <button
        type="button"
        className="psr-dismiss"
        disabled={busy}
        onClick={() => dismiss(active)}
        aria-label="Dismiss service request"
      >
        <X size={16} strokeWidth={2} />
      </button>
      <style>{`
        .psr-toast {
          position: fixed;
          right: 16px;
          bottom: 16px;
          z-index: 1200;
          display: flex;
          align-items: center;
          gap: 12px;
          max-width: min(360px, calc(100vw - 24px));
          padding: 12px 14px;
          border-radius: 16px;
          background: #6b1226;
          color: #fff;
          box-shadow: 0 16px 36px rgba(74, 12, 26, 0.32);
          font-family: "Poppins", "Segoe UI", sans-serif;
          animation: psr-in 220ms ease;
        }
        @keyframes psr-in {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .psr-icon {
          width: 36px;
          height: 36px;
          border-radius: 999px;
          background: rgba(255,255,255,0.14);
          display: grid;
          place-items: center;
          flex-shrink: 0;
        }
        .psr-copy {
          display: grid;
          gap: 2px;
          min-width: 0;
          flex: 1;
        }
        .psr-copy strong {
          font-size: 0.92rem;
          font-weight: 650;
          line-height: 1.2;
        }
        .psr-copy span {
          font-size: 0.78rem;
          opacity: 0.88;
        }
        .psr-dismiss {
          width: 32px;
          height: 32px;
          border: 0;
          border-radius: 999px;
          background: rgba(255,255,255,0.14);
          color: #fff;
          display: grid;
          place-items: center;
          cursor: pointer;
          flex-shrink: 0;
        }
        .psr-dismiss:disabled {
          opacity: 0.55;
          cursor: wait;
        }
      `}</style>
    </div>
  );
}
