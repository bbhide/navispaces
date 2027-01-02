"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

async function post(url: string, method: string, body?: object): Promise<string | null> {
  try {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
    if (res.ok) return null;
    return (await res.json().catch(() => null))?.error ?? (res.status === 429 ? "Too many tries. Wait a minute, then try again." : `That did not work (error ${res.status}). Try again.`);
  } catch {
    return "The site could not be reached. Check your connection and try again.";
  }
}

/** method="post" so that, should the script not have loaded yet, a password can never end up in the address. */
export function StaffSignIn() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const problem = await post("/api/desk/session", "POST", { email: form.get("email"), password: form.get("password") });
    if (!problem) return window.location.reload();
    setError(problem);
    setBusy(false);
  }
  return (
    <form className="staff-form" method="post" onSubmit={submit} data-staff-sign-in>
      <label className="field">Work email<input type="email" name="email" autoComplete="username" required maxLength={200} /></label>
      <label className="field">Password<input type="password" name="password" autoComplete="current-password" required /></label>
      <button className="btn" disabled={busy}>{busy ? "Signing in…" : "Staff sign in"}</button>
      <p className="error" role="alert">{error}</p>
      <p className="small muted">Forgotten your password? Ask an admin for a new password link.</p>
    </form>
  );
}

export function StaffSignOut() {
  const [error, setError] = useState("");
  return (
    <div className="staff-out">
      <button type="button" className="btn btn-small btn-quiet"
        onClick={async () => { const p = await post("/api/desk/session", "DELETE"); if (p) setError(p); else window.location.reload(); }}>
        Sign out
      </button>
      {error && <span className="error" role="alert">{error}</span>}
    </div>
  );
}

export function ChoosePassword({ min }: { min: number }) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const read = () => {
      const t = window.location.hash.slice(1);
      if (!t) return;
      setToken(t);
      // Out of the address bar and the history, where someone could read it later.
      window.history.replaceState(null, "", window.location.pathname);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (form.get("password") !== form.get("again")) return setError("The two passwords are not the same.");
    if (!token) return setError("This link is not complete. Open it again from the message.");
    setBusy(true);
    setError("");
    const problem = await post("/api/desk/password", "POST", { token, password: form.get("password") });
    if (!problem) return router.replace("/admin");
    setError(problem);
    setBusy(false);
  }
  return (
    <form className="staff-form" method="post" onSubmit={submit}>
      <label className="field">New password<input type="password" name="password" autoComplete="new-password" required minLength={min} maxLength={128} /></label>
      <label className="field">The same again<input type="password" name="again" autoComplete="new-password" required /></label>
      <p className="small muted">At least {min} characters. Use one you use nowhere else.</p>
      <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save and sign in"}</button>
      <p className="error" role="alert">{error}</p>
    </form>
  );
}
