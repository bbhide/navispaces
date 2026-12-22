import type { FieldChange } from "@/lib/admin/save";

const show = (v: unknown) => {
  if (v === null || v === undefined || v === "") return "empty";
  const s = typeof v === "boolean" ? (v ? "yes" : "no") : typeof v === "number" ? v.toLocaleString("en-IN", { maximumFractionDigits: 6 }) : String(v);
  return s.length > 160 ? `${s.slice(0, 160)}…` : s;
};

export function Changes({ list, labels }: { list: FieldChange[]; labels: Record<string, string> }) {
  return <ul>{list.map((c) => <li key={c.field}>{labels[c.field] ?? c.field}: {show(c.from)} → <b>{show(c.to)}</b></li>)}</ul>;
}
