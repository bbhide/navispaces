"use client";

import Link from "next/link";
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

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

/** An open sheet, and what to do once its owner has signed in. */
interface Ask { reason: string; then?: () => void }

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
  const [sheet, setSheet] = useState<Ask | null>(null);
  /** The sheet that is still wanted. A reply that arrives after its sheet was closed finds something else here. */
  const wanted = useRef<Ask | null>(null);
  /** What had the keyboard when the sheet was asked for, to give it back to. */
  const opener = useRef<HTMLElement | null>(null);
  const open = useCallback((ask: Ask) => {
    const el = document.activeElement as HTMLElement | null;
    // Safari does not focus a button that is clicked: the page itself, or #main around the button, has the focus then.
    opener.current = el === document.body || el?.id === "main" ? null : el;
    wanted.current = ask;
    setSheet(ask);
  }, []);
  const close = useCallback(() => {
    wanted.current = null;
    setSheet(null);
    // Without an opener the header's button will do: "Sign in", or the account button it has become.
    requestAnimationFrame(() => {
      const el = opener.current;
      (el?.isConnected ? el : document.querySelector<HTMLElement>("[data-account-button]"))?.focus({ preventScroll: true });
    });
  }, []);
  /** The first answer to "who is this?", which a button can be pressed ahead of. */
  const asked = useRef<Promise<Me | null> | null>(null);

  const refresh = useCallback(async () => {
    const lead = await fetchMe();
    setMe(lead);
    setReady(true);
  }, []);

  useEffect(() => {
    let live = true;
    asked.current = fetchMe();
    asked.current.then((lead) => {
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
      const ask = () => open({ reason, then });
      // Asking someone already signed in for their number would be wrong, so an early press waits for the answer.
      if (ready || !asked.current) return ask();
      void asked.current.then((lead) => (lead ? then() : ask()));
    },
    [me, ready, open],
  );
  const openLogin = useCallback(() => open({ reason: "Sign in" }), [open]);

  return (
    <Ctx value={{ me, ready, requireLogin, openLogin, refresh, setMe }}>
      {children}
      {sheet && (
        <LoginSheet
          reason={sheet.reason}
          onClose={close}
          onDone={(lead) => {
            // The server has signed them in either way, so the header says so. But closing the sheet was a "no" to the rest.
            setMe(lead);
            if (wanted.current !== sheet) return;
            sheet.then?.();
            close();
          }}
        />
      )}
    </Ctx>
  );
}

/** Whether Tab can stop here: in use, and on the screen. */
function takesTab(el: HTMLElement): boolean {
  const { width, height } = el.getBoundingClientRect();
  return el.tabIndex >= 0 && !el.matches(":disabled, [type=hidden], [data-turnstile] *") && width > 0 && height > 0 && getComputedStyle(el).visibility === "visible";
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
  const [human, setHuman] = useState(""); // the Turnstile token; each one works once
  const [round, setRound] = useState(0);
  const first = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  // Opened as a modal, so the browser itself keeps the page behind out of reach and closes on Escape.
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  useEffect(() => { first.current?.focus(); }, [step]);

  // The browser moves Tab from one control to the next. Only the ends are joined here, so that it goes round inside
  // the sheet and not out to the address bar. Turnstile's box is left alone: its controls are in a frame inside a
  // closed shadow root, which only the browser can step into, and it adds a hidden input that cannot take focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = document.activeElement;
      if (e.key !== "Tab" || !sheet.current || at?.closest("[data-turnstile]")) return;
      const all = [...sheet.current.querySelectorAll<HTMLElement>("a[href], button, input")].filter(takesTab);
      const from = e.shiftKey ? all[0] : all.at(-1);
      if (at !== from && sheet.current.contains(at)) return;
      e.preventDefault();
      (e.shiftKey ? all.at(-1) : all[0])?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
    const data = await post("/api/otp/request", { phone, turnstile: human || undefined });
    setHuman("");
    setRound((n) => n + 1);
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
    <dialog
      ref={dialog} className="veil" aria-labelledby="login-title" aria-describedby="login-why"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClose={onClose} // the browser may close it without asking first
    >
      <div ref={sheet} className="login" data-clarity-mask="true">
        <h2 id="login-title">{step === "phone" ? "Sign in with your mobile number" : "Enter the 6-digit code"}</h2>
        <p className="muted small" id="login-why">
          {reason === "Sign in" ? "Sign in to get cost sheets and ask for a call back." : `${reason} needs a verified number.`} Prices,
          maps and comparisons stay open without one.
        </p>
        {step === "phone" ? (
          <form onSubmit={sendCode}>
            <label className="field">
              Mobile number
              <input ref={first} type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} required aria-invalid={!!error} aria-describedby={error ? "login-error" : undefined} />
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
                Both are optional. Nobody will contact you unless you agree, here or when you signed in before. You can change this or delete your data from the
                account menu.{" "}
                {/* A new tab, so the sheet and what was typed in it stay. */}
                <Link href="/privacy" target="_blank">Privacy notice</Link>
              </p>
            </div>
            {SITE_KEY && <Turnstile key={round} siteKey={SITE_KEY} onToken={setHuman} />}
            {error && <p className="error" role="alert" id="login-error">{error}</p>}
            <div className="login-row">
              <button type="button" className="linkbtn" onClick={onClose}>Not now</button>
              <button className="btn" disabled={busy || (!!SITE_KEY && !human)}>{busy ? "Sending" : "Send code"}</button>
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
              <input ref={first} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required aria-invalid={!!error} aria-describedby={error ? "login-error" : undefined} />
            </label>
            {error && <p className="error" role="alert" id="login-error">{error}</p>}
            <div className="login-row">
              <button type="button" className="linkbtn" onClick={() => { setStep("phone"); setError(""); }}>Change number or send again</button>
              <button className="btn" disabled={busy || code.length !== 6}>{busy ? "Checking" : "Verify and continue"}</button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}

interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string | undefined;
  remove: (id: string) => void;
}
const turnstileApi = () => (window as unknown as { turnstile?: TurnstileApi }).turnstile;

let turnstileScript: Promise<void> | undefined;
/** Loaded only when someone opens the sign-in sheet. */
function loadTurnstile(): Promise<void> {
  turnstileScript ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      turnstileScript = undefined; // a later try may load it
      s.remove();
      reject(new Error("Turnstile did not load"));
    };
    document.head.append(s);
  });
  return turnstileScript;
}

/** Cloudflare's check that a person is asking. Give it a new `key` to get a new token. */
function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    let id: string | undefined;
    loadTurnstile().then(
      () => {
        if (!live || !box.current) return;
        id = turnstileApi()?.render(box.current, {
          sitekey: siteKey,
          callback: (token: string) => { setFailed(false); onToken(token); },
          "expired-callback": () => onToken(""),
          "error-callback": () => { setFailed(true); onToken(""); },
        });
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      if (id) turnstileApi()?.remove(id);
    };
  }, [siteKey, onToken]);
  return (
    <div>
      <div ref={box} data-turnstile="" />
      {failed && <p className="error" role="alert">The check that you are a person did not load. Reload the page and try again.</p>}
    </div>
  );
}
