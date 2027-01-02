import Link from "next/link";
import type { ReactNode } from "react";
import { hrefWith, type Params } from "@/lib/admin/table";
import { Icon } from "./Icon";

export interface TableColumn { key: string; label: string; /** Its name in the address, if the list can be put in its order. */ sort?: string; number?: boolean }
export interface TableRow { id: string; /** What the row is, for its tick box. */ name?: string; cells: ReactNode[]; bad?: boolean }

interface Props {
  /** Says what the table holds, to someone who cannot see it. */
  label: string;
  columns: TableColumn[];
  rows: TableRow[];
  /** Shown in place of rows. */
  empty: ReactNode;
  /** The list's address, for the links in the headings. `sort` in `params` is a name, with "-" before it for the other way round. */
  order?: { path: string; params: Params; usual: string };
  pick?: { picked: ReadonlySet<string>; toggle: (id: string) => void; toggleAll: (on: boolean) => void };
  /** On a phone each row becomes a block, rather than a table that scrolls sideways. */
  stack?: boolean;
  foot?: ReactNode;
}

/** Every table in the staff area. It has no state of its own, so a page on the server and a list with tick boxes can both use it. */
export function DataTable({ label, columns, rows, empty, order, pick, stack, foot }: Props) {
  if (!rows.length) return <div className="table-empty">{empty}</div>;
  const now = order ? order.params.sort || order.usual : "";
  const on = pick ? rows.filter((r) => pick.picked.has(r.id)).length : 0;
  return (
    <div className={stack ? "admin-scroll is-stack" : "admin-scroll"} tabIndex={0} role="region" aria-label={`${label}, scrolls sideways`}>
      {/* The roles are written out because showing rows as blocks would take them away. */}
      <table className="admin-table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            {pick && (
              <th scope="col" role="columnheader" className="cell-tick">
                <label><input type="checkbox" aria-label="Choose every row on this page" checked={on === rows.length}
                  ref={(el) => { if (el) el.indeterminate = on > 0 && on < rows.length; }} onChange={(e) => pick.toggleAll(e.target.checked)} /></label>
              </th>
            )}
            {columns.map((c) => {
              const up = now === c.sort, down = now === `-${c.sort}`;
              return (
                <th key={c.key} scope="col" role="columnheader" className={c.number ? "cell-number" : undefined} aria-sort={c.sort && (up || down) ? (up ? "ascending" : "descending") : undefined}>
                  {order && c.sort
                    ? <Link href={hrefWith(order.path, order.params, { sort: up ? `-${c.sort}` : c.sort })} prefetch={false} scroll={false}>{c.label}<Icon name={up ? "up" : down ? "down" : "sort"} size={14} /></Link>
                    : c.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((r) => (
            <tr key={r.id} role="row" className={r.bad ? "is-bad" : pick?.picked.has(r.id) ? "is-picked" : undefined}>
              {pick && <td role="cell" className="cell-tick"><label><input type="checkbox" aria-label={`Choose ${r.name ?? r.id}`} checked={pick.picked.has(r.id)} onChange={() => pick.toggle(r.id)} /></label></td>}
              {r.cells.map((cell, i) => <td key={columns[i].key} role="cell" data-label={columns[i].label} className={columns[i].number ? "cell-number" : undefined}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
        {foot}
      </table>
    </div>
  );
}
