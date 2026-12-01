import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, errorMessage } from "../api/client";
import { useMenu } from "../components/MenuProvider";

const PIN_LENGTH = 5;
const REMEMBER_KEY = "softpos.login.remember";

function EyeIcon({ off }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3.1" />
      {off ? <path d="M4 4l16 16" /> : null}
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="currentColor" opacity="0.14" />
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 7.4v5.2" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="12" cy="16.3" r="1.1" fill="currentColor" />
    </svg>
  );
}

function BrandPanel() {
  return (
    <aside className="auth-brand" aria-label="Amoons brand">
      <div className="auth-brand-pattern" aria-hidden="true" />
      <div className="auth-brand-glow" aria-hidden="true" />
      <div className="auth-brand-content">
        <p className="auth-brand-kicker">Amoons Soft-POS</p>
        <h1 className="auth-brand-title">Crafted for modern hospitality.</h1>
        <p className="auth-brand-copy">
          Secure till access, live inventory, and elegant cafe operations — all in one premium workspace.
        </p>
        <ul className="auth-brand-points">
          <li>Burgundy-grade security with staff PIN access</li>
          <li>Realtime website orders into the till</li>
          <li>Recipe-aware stock and manager insights</li>
        </ul>
      </div>
      <p className="auth-brand-foot">EST. 2024 · Lexcore Solutions</p>
    </aside>
  );
}

function Login() {
  const navigate = useNavigate();
  const { reload } = useMenu();
  const [identity, setIdentity] = useState(() => {
    try {
      return localStorage.getItem(REMEMBER_KEY) || "";
    } catch {
      return "";
    }
  });
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [remember, setRemember] = useState(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBER_KEY));
    } catch {
      return false;
    }
  });
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [verifying, setVerifying] = useState(false);
  const submitting = useRef(false);
  const pinRef = useRef(null);

  const verify = useCallback(
    async (value) => {
      if (submitting.current) return;
      const cleaned = String(value || "").replace(/\D/g, "").slice(0, PIN_LENGTH);
      const nextErrors = {};
      if (!cleaned || cleaned.length !== PIN_LENGTH) {
        nextErrors.pin = "Enter your 5-digit staff PIN.";
      }
      if (Object.keys(nextErrors).length) {
        setFieldErrors(nextErrors);
        setError("");
        return;
      }

      submitting.current = true;
      setVerifying(true);
      setError("");
      setFieldErrors({});

      try {
        const { data } = await api.post("/auth/login", {
          pin: cleaned,
          identity: identity.trim() || undefined,
        });
        try {
          if (remember && identity.trim()) {
            localStorage.setItem(REMEMBER_KEY, identity.trim());
          } else {
            localStorage.removeItem(REMEMBER_KEY);
          }
        } catch {
          /* ignore storage failures */
        }
        localStorage.setItem("token", data.token);
        await reload();
        navigate(data.role === "admin" ? "/admin" : "/home", { replace: true });
      } catch (problem) {
        setError(errorMessage(problem, "Incorrect credentials. Try again."));
        setPin("");
        pinRef.current?.focus();
      } finally {
        submitting.current = false;
        setVerifying(false);
      }
    },
    [identity, navigate, reload, remember]
  );

  useEffect(() => {
    pinRef.current?.focus();
  }, []);

  const onSubmit = (event) => {
    event.preventDefault();
    void verify(pin);
  };

  return (
    <main className="auth-page">
      <div className="auth-shell">
        <BrandPanel />

        <section className="auth-panel" aria-label="Sign in" aria-busy={verifying}>
          <div className="auth-card">
            <header className="auth-card-head">
              <p className="auth-card-kicker">Welcome back</p>
              <h2 className="auth-card-title">Sign in</h2>
              <p className="auth-card-sub">
                Use your staff email or username and your secure 5-digit PIN.
              </p>
            </header>

            <form className="auth-form" onSubmit={onSubmit} noValidate>
              <label className="auth-field">
                <span>Email or username</span>
                <input
                  type="text"
                  name="identity"
                  autoComplete="username"
                  placeholder="e.g. manager@amoons.com"
                  value={identity}
                  onChange={(event) => setIdentity(event.target.value)}
                  disabled={verifying}
                />
              </label>

              <label className="auth-field">
                <span>PIN / password</span>
                <div className="auth-input-wrap">
                  <input
                    ref={pinRef}
                    type={showPin ? "text" : "password"}
                    name="pin"
                    inputMode="numeric"
                    autoComplete="current-password"
                    placeholder="•••••"
                    maxLength={PIN_LENGTH}
                    value={pin}
                    onChange={(event) =>
                      setPin(event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))
                    }
                    disabled={verifying}
                    aria-invalid={Boolean(fieldErrors.pin)}
                  />
                  <button
                    type="button"
                    className="auth-reveal"
                    aria-pressed={showPin}
                    onClick={() => setShowPin((current) => !current)}
                    disabled={verifying}
                  >
                    <EyeIcon off={showPin} />
                    <span className="sr-only">{showPin ? "Hide PIN" : "Show PIN"}</span>
                  </button>
                </div>
                {fieldErrors.pin ? <em className="auth-field-error">{fieldErrors.pin}</em> : null}
              </label>

              <div className="auth-row">
                <label className="auth-check">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(event) => setRemember(event.target.checked)}
                    disabled={verifying}
                  />
                  <span>Remember me</span>
                </label>
                <button
                  type="button"
                  className="auth-link"
                  onClick={() =>
                    setError("Ask your manager to reset your staff PIN from Admin → Staff.")
                  }
                >
                  Forgot PIN?
                </button>
              </div>

              {error ? (
                <p className="auth-error" role="alert">
                  <AlertIcon />
                  <span>{error}</span>
                </p>
              ) : null}

              <button type="submit" className="auth-submit" disabled={verifying}>
                {verifying ? <span className="auth-spinner" aria-hidden="true" /> : null}
                {verifying ? "Signing in…" : "Sign in"}
              </button>
            </form>

            <p className="auth-footnote">
              Existing PIN authentication is unchanged. Staff still sign in with their assigned 5-digit PIN.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}

export default Login;
