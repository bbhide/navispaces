import { z } from "zod";

/** Shared checks for what staff type, on a form or in a spreadsheet. An empty box is null: not known, or not set. */

const blank = (v: unknown) => (typeof v === "string" ? v.trim() || null : v);

export function text(label: string, max: number) {
  return z.preprocess(blank, z.string({ error: `${label} must be text.` }).max(max, `${label} is too long. The limit is ${max} letters.`).nullable());
}

export function required(label: string, max: number) {
  return z.preprocess(blank, z.string({ error: `${label} is needed.` }).max(max, `${label} is too long. The limit is ${max} letters.`));
}

/** Accepts 12,34,567 as well as 1234567. */
export function number(label: string, min: number, max: number, whole = true) {
  const n = z.number({ error: `${label} must be a number.` })
    .min(min, `${label} cannot be below ${min.toLocaleString("en-IN")}.`)
    .max(max, `${label} cannot be above ${max.toLocaleString("en-IN")}.`);
  return z.preprocess((v) => {
    const t = blank(v);
    return typeof t === "string" && /^-?[\d,]*\.?\d+$/.test(t) ? Number(t.replaceAll(",", "")) : t;
  }, (whole ? n.int(`${label} must be a whole number.`) : n).nullable());
}

export function choice<const T extends readonly string[]>(label: string, options: T) {
  return z.preprocess(blank, z.enum(options, { error: `${label} must be one of: ${options.join(", ")}.` }).nullable());
}

const real = (ymd: string) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(ymd) && ymd > "1990" && ymd < "2100";
};

/** YYYY-MM-DD */
export function date(label: string) {
  return z.preprocess(blank, z.string({ error: `${label} must be a date.` })
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} must be a date written as YYYY-MM-DD.`)
    .refine(real, `${label} is not a real date.`).nullable());
}

/** YYYY-MM or a full date; kept as a date, the first of the month when no day is given. */
export function monthOrDate(label: string) {
  return z.preprocess((v) => {
    const t = blank(v);
    return typeof t === "string" && /^\d{4}-\d{2}$/.test(t) ? `${t}-01` : t;
  }, z.string({ error: `${label} must be a month.` })
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} must be a month written as YYYY-MM.`)
    .refine(real, `${label} is not a real month.`).nullable());
}

/** Today in India, YYYY-MM-DD. */
export function today(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function slugify(s: string): string {
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 100).replace(/^-+|-+$/g, "");
}

/** The number in an address such as /media/12. Anything else becomes 0, which no row has. */
export const idParam = (v: string) => (/^\d{1,9}$/.test(v) ? Number(v) : 0);
