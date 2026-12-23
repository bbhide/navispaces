"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { send, type Problem } from "./send";

export function Said({ problem, done }: { problem: Problem | null; done: string }) {
  if (problem)
    return (
      <div className="error admin-problem" role="alert">
        {problem.error}
        {problem.reasons.length > 1 || (problem.reasons.length === 1 && problem.reasons[0] !== problem.error)
          ? <ul>{problem.reasons.map((r) => <li key={r}>{r}</li>)}</ul> : null}
      </div>
    );
  return <p className="admin-said" role="status">{done}</p>;
}

/** Sends to a route, shows what came back, and has the page read its data again. */
export function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useState("");
  async function save<T>(url: string, method: string, body: unknown, message = "Saved."): Promise<T | null> {
    setBusy(true);
    setProblem(null);
    setDone("");
    const r = await send<T>(url, method, body);
    setBusy(false);
    if (!r.ok) {
      setProblem(r);
      return null;
    }
    setDone(message);
    router.refresh();
    return r.data;
  }
  return { save, busy, said: <Said problem={problem} done={done} />, router, problem, setProblem };
}

/** The fields of a form as an object. A tick box is true or false, and a name such as "prices.12" goes inside `prices`. */
function values(form: HTMLFormElement): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) || !el.name) continue;
    const v = el instanceof HTMLInputElement && el.type === "checkbox" ? el.checked : el.value;
    const [name, key] = el.name.split(".");
    if (key === undefined) out[name] = v;
    else out[name] = { ...(out[name] as object | undefined), [key]: v };
  }
  return out;
}

interface Props {
  url: string;
  method?: "POST" | "PUT" | "PATCH";
  label: string;
  done?: string;
  /** Changes when the stored values do. The fields then start again from them. */
  version?: string;
  /** Sends the file and fields as a form, not as JSON. */
  upload?: boolean;
  /** Empty the form after a save, for forms that add something. */
  clear?: boolean;
  /** Go to this page plus the `slug` in the answer. */
  go?: string;
  children: ReactNode;
}

export function SaveForm({ url, method = "POST", label, done, version = "", upload, clear, go, children }: Props) {
  const { save, busy, said, router } = useSave();
  const [round, setRound] = useState(0);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = await save<{ slug?: string }>(url, method, upload ? new FormData(form) : values(form), done);
    if (!data) return;
    if (clear) setRound((n) => n + 1);
    if (go && data.slug) router.push(`${go}${data.slug}`);
  }
  return (
    <form onSubmit={submit}>
      <div key={`${round} ${version}`}>{children}</div>
      <div className="admin-actions">
        <button className="btn btn-small" disabled={busy}>{busy ? "Saving…" : label}</button>
        {said}
      </div>
    </form>
  );
}

interface ButtonProps { url: string; method?: "POST" | "PATCH" | "DELETE"; body?: unknown; label: string; done?: string; ask?: string; quiet?: boolean; disabled?: boolean }

/** One button, one change. `ask` puts a question first. */
export function SaveButton({ url, method = "POST", body, label, done, ask, quiet, disabled }: ButtonProps) {
  const { save, busy, said } = useSave();
  return (
    <div className="admin-actions">
      <button type="button" className={`btn btn-small${quiet ? " btn-quiet" : ""}`} disabled={busy || disabled}
        onClick={() => { if (!ask || window.confirm(ask)) void save(url, method, body, done); }}>
        {label}
      </button>
      {said}
    </div>
  );
}
