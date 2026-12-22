"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { gaEvent } from "@/lib/track";

export interface Me {
  phone: string; // masked
  consentContact: boolean;
  consentAlerts: boolean;
}

interface AuthValue {
  me: Me | null;
  ready: boolean;
  /** Runs `then` straight away when signed in; otherwise opens the sign-in sheet first. */
  requireLogin: (reason: string, then: () => void) => void;
  openLogin: () => void;
  refresh: () => Promise<void>;
  setMe: (me: Me | null) => void;
}

const Ctx = createContext<AuthValue | null>(null);

async function fetchMe(): Promise<Me | null> {
  try {
    const res = await fetch("/api/me", { cache: "no-store" });
    return (await res.json()).lead ?? null;
  } catch {
    return null;
  }
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [sheet, setSheet] = useState<{ reason: string } | null>(null);
  const pending = useRef<(() => void) | null>(null);

  const refresh = useCallback(async () => {
    const lead = await fetchMe();
    setMe(lead);
    setReady(true);
  }, []);

  useEffect(() => {
    let live = true;
    fetchMe().then((lead) => {
      if (!live) return;
      setMe(lead);
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const requireLogin = useCallback(
    (reason: string, then: () => void) => {
      if (me) return then();
      pending.current = then;
      setSheet({ reason });
    },
    [me],
  );
  const openLogin = useCallback(() => {
    pending.current = null;
    setSheet({ reason: "Sign in" });
  }, []);

  return (
    <Ctx value={{ me, ready, requireLogin, openLogin, refresh, setMe }}>
      {children}
      {sheet && (
        <LoginSheet
          reason={sheet.reason}
          onClose={() => setSheet(null)}
          onDone={(lead) => {
            setMe(lead);
            setSheet(null);
            const run = pending.current;
            pending.current = null;
            run?.();
          }}
        />
      )}
    </Ctx>
  );
}

function LoginSheet({ reason, onClose, onDone }: { reason: string; onClose: () => void; onDone: (me: Me) => void }) {
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState("");
  const [contact, setContact] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, step]);

  async function post(url: string, body: unknown) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) setError(data.error ?? "That did not work. Try again.");
      return res.ok ? data : null;
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    const data = await post("/api/otp/request", { phone });
    if (data) {
      setDemoCode(data.demoCode ?? "");
      setCode("");
      setStep("code");
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const data = await post("/api/otp/verify", { phone, code, consentContact: contact, consentAlerts: alerts, reason });
    if (data) {
      gaEvent("login", { method: "phone" });
      onDone(data.lead);
    }
  }

  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="login" role="dialog" aria-modal="true" aria-labelledby="login-title" data-clarity-mask="true">
        <h2 id="login-title">{step === "phone" ? "Sign in with your mobile number" : "Enter the 6-digit code"}</h2>
        <p className="muted small">
          {reason === "Sign in" ? "Sign in to get cost sheets and ask for a call back." : `${reason} needs a verified number.`} Prices,
          maps and comparisons stay open without one.
        </p>
        {step === "phone" ? (
          <form onSubmit={sendCode}>
            <label className="field">
              Mobile number
              <input ref={first} type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} required />
            </label>
            <div>
              <label className="check">
                <input type="checkbox" checked={contact} onChange={(e) => setContact(e.target.checked)} />
                <span>Call or WhatsApp me about projects I view.</span>
              </label>
              <label className="check">
                <input type="checkbox" checked={alerts} onChange={(e) => setAlerts(e.target.checked)} />
                <span>Send me price and possession alerts.</span>
              </label>
              <p className="muted small" style={{ margin: "0.4rem 0 0" }}>
                Both are optional. Leave them empty and nobody will contact you. You can change this or delete your data from the
                account menu.
              </p>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="login-row">
              <button type="button" className="linkbtn" onClick={onClose}>Not now</button>
              <button className="btn" disabled={busy}>{busy ? "Sending" : "Send code"}</button>
            </div>
          </form>
        ) : (
          <form onSubmit={verify}>
            {demoCode && (
              <p className="demo-code">
                Demo mode: no SMS is sent yet. Your code is <b>{demoCode}</b>
              </p>
            )}
            <label className="field">
              Code
              <input ref={first} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="login-row">
              <button type="button" className="linkbtn" onClick={() => { setStep("phone"); setError(""); }}>Change number</button>
              <button className="btn" disabled={busy || code.length !== 6}>{busy ? "Checking" : "Verify and continue"}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
