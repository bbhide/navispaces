"use client";

import { useState } from "react";
import { useSave } from "./SaveForm";

/** Makes a one-time link and shows it, once, to be sent by hand. */
export function PasswordLink({ id, name }: { id: number; name: string }) {
  const { save, busy, said } = useSave();
  const [link, setLink] = useState("");
  return (
    <div className="admin-actions">
      <button type="button" className="btn btn-small btn-quiet" disabled={busy}
        onClick={async () => setLink((await save<{ link: string }>(`/api/admin/staff/${id}/link`, "POST", {}, "Send this to them only. It works once, for 24 hours."))?.link ?? "")}>
        Make a password link
      </button>
      {link && <input type="text" readOnly value={link} aria-label={`Password link for ${name}`} onFocus={(e) => e.currentTarget.select()} />}
      {said}
    </div>
  );
}
