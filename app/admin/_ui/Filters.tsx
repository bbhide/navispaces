"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { hrefWith, type Params } from "@/lib/admin/table";
import { Icon } from "./Icon";

export interface FilterField {
  name: string;
  label: string;
  /** For a list to choose from: the value and its name. */
  options?: (readonly [value: string, name: string])[];
  /** What an empty choice is called. */
  any?: string;
  type?: "search" | "text" | "date";
  placeholder?: string;
  /** Names to suggest while typing. */
  suggest?: string[];
  /** Only for a phone, where the column headings that do the same are not shown. Not counted as a filter. */
  phone?: boolean;
}

/**
 * The filters above a list. They live in the address: choosing one goes to a new address, and the page reads it. It is
 * an ordinary form underneath, so it still works before the script has loaded.
 */
export function Filters({ path, fields, values, keep = {} }: { path: string; fields: FilterField[]; values: Params; /** Kept as they are: order and page length. */ keep?: Params }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [waiting, start] = useTransition();
  const all = { ...keep, ...values };
  const go = (change: Params) => start(() => router.push(hrefWith(path, all, change)));
  const typed = (form: HTMLFormElement) => {
    const data = new FormData(form);
    return Object.fromEntries(fields.map((f) => [f.name, String(data.get(f.name) ?? "").trim()]));
  };
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    go(typed(e.currentTarget));
  }
  const [search, rest] = [fields.filter((f) => f.type === "search"), fields.filter((f) => f.type !== "search")];
  const chosen = fields.filter((f) => !f.phone && values[f.name]);
  const words = (f: FilterField) => f.options?.find(([v]) => v === values[f.name])?.[1] ?? values[f.name];
  const inRest = chosen.filter((f) => f.type !== "search").length;

  const box = (f: FilterField) => (
    <label key={f.name} className={`field${f.type === "search" ? " filter-search" : ""}${f.phone ? " filter-phone" : ""}`}>{f.label}
      {f.options ? (
        <select name={f.name} defaultValue={values[f.name] ?? ""} onChange={(e) => go({ ...typed(e.currentTarget.form!), [f.name]: e.target.value })}>
          {f.any !== undefined && <option value="">{f.any}</option>}
          {f.options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select>
      ) : (
        <input type={f.type ?? "text"} name={f.name} defaultValue={values[f.name] ?? ""} placeholder={f.placeholder} maxLength={120} list={f.suggest && `${id}-${f.name}`} />
      )}
      {f.suggest && <datalist id={`${id}-${f.name}`}>{f.suggest.map((s) => <option key={s} value={s} />)}</datalist>}
    </label>
  );

  return (
    <div className={waiting ? "filters-box is-waiting" : "filters-box"}>
      {/* A new address starts the boxes again from it, so Back and the chips below put them right too. */}
      <form key={JSON.stringify(all)} action={path} onSubmit={submit}>
        {Object.entries(keep).map(([k, v]) => v && !fields.some((f) => f.name === k) && <input key={k} type="hidden" name={k} value={v} />)}
        {search.length > 0 && <div className="filter-row">
          {search.map(box)}
          {rest.length > 0 && (
            <button type="button" className="btn btn-quiet btn-small filter-toggle" aria-expanded={open} aria-controls={`${id}-more`} onClick={() => setOpen(!open)}>
              <Icon name="filter" size={18} />Filters{inRest > 0 && ` (${inRest})`}
            </button>
          )}
          <button className="btn btn-small">Search</button>
        </div>}
        {rest.length > 0 && (
          <div id={`${id}-more`} className={`filter-grid${open ? " is-open" : ""}${search.length ? "" : " is-only"}`}>
            {rest.map(box)}
            {rest.some((f) => !f.options) && <button className="btn btn-quiet btn-small">Apply</button>}
          </div>
        )}
      </form>
      {chosen.length > 0 && (
        <ul className="chips" aria-label="Filters in use">
          {chosen.map((f) => (
            <li key={f.name}><Link href={hrefWith(path, all, { [f.name]: "" })} prefetch={false} scroll={false}><span className="sr">Remove </span>{f.label}: {words(f)}<Icon name="close" size={14} /></Link></li>
          ))}
          <li><Link className="chips-clear" href={hrefWith(path, keep)} prefetch={false} scroll={false}>Clear all</Link></li>
        </ul>
      )}
    </div>
  );
}
