"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { gaEvent } from "@/lib/track";
import { useAuth } from "./Auth";

/* One copy of the saved list for every button on the page and the count in the header. */
const NONE: string[] = [];
let slugs: string[] | null = null; // null until the server has answered
let owner: string | null = null;
let writing = 0;
let writes = 0;
const listeners = new Set<() => void>();

function publish(next: string[] | null) {
  slugs = next;
  listeners.forEach((f) => f());
}
function subscribe(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

async function load(who: string) {
  if (owner === who) return;
  owner = who;
  const before = writes;
  try {
    const res = await fetch("/api/saved", { cache: "no-store" });
    const data = await res.json();
    // A save made meanwhile brings a newer list of its own.
    if (res.ok && owner === who && !writing && writes === before) publish(data.slugs);
  } catch {
    owner = null; // the next page tries again
  }
}

async function write(method: "POST" | "DELETE", slug: string): Promise<string> {
  writing++;
  writes++;
  try {
    const res = await fetch("/api/saved", { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ slug }) });
    const data = await res.json();
    if (!res.ok) return data.error ?? "That did not work. Try again.";
    publish(data.slugs);
    return "";
  } catch {
    return "Could not reach the server. Check your connection and try again.";
  } finally {
    writing--;
    if (slugs === null) owner = null; // nothing loaded yet: the next page tries again
  }
}

/** The signed-in buyer's saved projects, or null when signed out or not yet loaded. */
export function useSavedSlugs(): string[] | null {
  const { me, ready } = useAuth();
  const list = useSyncExternalStore(subscribe, () => slugs, () => null);
  const who = me?.phone ?? null;
  useEffect(() => {
    if (!ready) return;
    if (who) load(who);
    else {
      owner = null;
      publish(null);
    }
  }, [who, ready]);
  return who ? list : null;
}

/** "link" sits on a card, "button" beside the other actions on a project page, "remove" on the saved list. */
export function SaveButton({ slug, name, as = "link" }: { slug: string; name: string; as?: "link" | "button" | "remove" }) {
  const { ready, requireLogin } = useAuth();
  const list = useSavedSlugs() ?? NONE;
  const on = list.includes(slug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(method: "POST" | "DELETE") {
    setBusy(true);
    const problem = await write(method, slug);
    setError(problem);
    setBusy(false);
    if (!problem && method === "POST") gaEvent("add_to_wishlist", { items: [{ item_id: slug }] });
  }

  const remove = as === "remove";
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={as === "link" ? "linkbtn" : as === "button" ? "btn btn-quiet" : "btn btn-quiet btn-small"}
        aria-pressed={remove ? undefined : on}
        aria-label={remove ? `Remove ${name} from saved` : on ? `${name} is saved. Remove it` : `Save ${name}`}
        disabled={!ready}
        // Not `disabled` while saving: that would drop a keyboard user's focus back to the top of the page.
        aria-disabled={busy || undefined}
        onClick={() => { if (!busy) void (remove || on ? run("DELETE") : requireLogin("Saving a project", () => run("POST"))); }}
      >
        {remove ? "Remove" : on ? "Saved" : "Save"}
      </button>
      {error && <span className="error" role="alert"> {error}</span>}
    </span>
  );
}
