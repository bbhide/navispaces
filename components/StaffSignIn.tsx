"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

interface Trouble { text: string; /** Too many tries: another one now is refused, right or wrong. */ locked?: boolean }

async function post(url: string, method: string, body?: object): Promise<Trouble | null> {
  try {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
    if (res.ok) return null;
    const said = (await res.json().catch(() => null))?.error as string | undefined;
    if (res.status === 429) return { text: said ?? "Too many tries. Wait a minute, then try again.", locked: true };
    return { text: said ?? `That did not work (error ${res.status}). Try again.` };
  } catch {
    return { text: "The site could not be reached. Check your connection and try again." };
  }
}

/** The one card on the screen, for everything that comes before the staff area itself. */
export function DoorCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="door" data-clarity-mask="true">
      <div className="door-card">
        <div className="door-head"><Image src="/brand/logo-light.svg" alt="NaviSpaces" width={180} height={40} unoptimized loading="eager" /></div>
        <div className="door-body">
          <h1>{title}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}

/** What someone who is not let in sees: the sign-in form when a password would do, else why not. */
export function StaffDoor({ title, form, error, signOut, other }: { title: string; form?: boolean; error: string; signOut: boolean; other?: { href: string; name: string } }) {
  return (
    <DoorCard title={title}>
      {form ? <StaffSignIn /> : <p className="door-alert" role="alert">{error}</p>}
      {(other || signOut) && (
        <div className="door-actions">
          {other && <a className="btn btn-small" href={other.href}>{other.name}</a>}
          {signOut && <StaffSignOut />}
        </div>
      )}
    </DoorCard>
  );
}

/** A password box with a button to see what was typed, and a word when Caps Lock is on. */
function PasswordField({ label, ...rest }: { label: string } & Omit<React.ComponentProps<"input">, "type" | "id">) {
  const id = useId();
  const [seen, setSeen] = useState(false);
  const [caps, setCaps] = useState(false);
  const look = (e: KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState("CapsLock"));
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="secret">
        <input {...rest} id={id} type={seen ? "text" : "password"} onKeyDown={look} onKeyUp={look} onBlur={() => setCaps(false)}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <button type="button" aria-controls={id} aria-pressed={seen} onClick={() => setSeen(!seen)}>{seen ? "Hide" : "Show"}</button>
      </div>
      <span className="caps" role="status">{caps && "Caps Lock is on."}</span>
    </div>
  );
}

const Alert = ({ trouble }: { trouble: Trouble | null }) => (
  <div role="alert">
    {trouble && (
      <p className={trouble.locked ? "door-alert is-locked" : "door-alert"}>
        {trouble.text}{trouble.locked && " An admin can also send you a new password link."}
      </p>
    )}
  </div>
);

/** method="post" so that, should the script not have loaded yet, a password can never end up in the address. */
export function StaffSignIn() {
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setTrouble(null);
    const problem = await post("/api/desk/session", "POST", { email: form.get("email"), password: form.get("password") });
    if (!problem) return window.location.reload();
    setTrouble(problem);
    setBusy(false);
  }
  return (
    <form className="staff-form" method="post" onSubmit={submit} data-staff-sign-in>
      <Alert trouble={trouble} />
      <label className="field">Work email<input type="email" name="email" autoComplete="username" required maxLength={200} /></label>
      <PasswordField label="Password" name="password" autoComplete="current-password" required />
      <button className="btn" disabled={busy}>{busy ? "Signing in…" : "Staff sign in"}</button>
      <p className="small muted">Forgotten your password? Ask an admin for a new password link.</p>
    </form>
  );
}

export function StaffSignOut() {
  const [error, setError] = useState("");
  return (
    <div className="staff-out">
      <button type="button" className="btn btn-small btn-quiet"
        onClick={async () => { const p = await post("/api/desk/session", "DELETE"); if (p) setError(p.text); else window.location.reload(); }}>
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
  const [trouble, setTrouble] = useState<Trouble | null>(null);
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
    if (form.get("password") !== form.get("again")) return setTrouble({ text: "The two passwords are not the same." });
    if (!token) return setTrouble({ text: "This link is not complete. Open it again from the message." });
    setBusy(true);
    setTrouble(null);
    const problem = await post("/api/desk/password", "POST", { token, password: form.get("password") });
    if (!problem) return router.replace("/admin");
    setTrouble(problem);
    setBusy(false);
  }
  return (
    <form className="staff-form" method="post" onSubmit={submit}>
      <Alert trouble={trouble} />
      <p className="small muted">At least {min} characters. Use one you use nowhere else.</p>
      <PasswordField label="New password" name="password" autoComplete="new-password" required minLength={min} maxLength={128} />
      <PasswordField label="The same again" name="again" autoComplete="new-password" required />
      <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save and sign in"}</button>
    </form>
  );
}
