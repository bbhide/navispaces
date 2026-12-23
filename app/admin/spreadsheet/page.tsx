import type { Metadata } from "next";
import { COLUMNS, MAX_ROWS } from "@/lib/admin/spreadsheet";
import { gate } from "../_ui/gate";
import { SheetForm } from "../_ui/SheetForm";

export const metadata: Metadata = { title: "Spreadsheet" };

export default async function SpreadsheetPage() {
  const { refused } = await gate("data");
  if (refused) return refused;
  return (
    <>
      <h1>Spreadsheet</h1>
      <p className="desk-foot">Add or change many projects at once. You see what would change before anything is saved.</p>
      <SheetForm />
      <section>
        <h2>How to fill it in</h2>
        <ul>
          <li><a href="/api/admin/spreadsheet/template" download>Download the template</a>. Keep the column names. Columns you do not need can be left out.</li>
          <li>One row for each project, {MAX_ROWS} rows and 1 MB at most. In an Excel file, only the first sheet is read.</li>
          <li>An empty cell leaves the value as it is. A single hyphen clears it.</li>
          <li>Values only: a cell with a formula or HTML is refused.</li>
          <li>A new project is added as Held. A spreadsheet cannot publish a project or mark its position as checked.</li>
        </ul>
        <div className="admin-scroll" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
          <table className="admin-table">
            <thead><tr><th scope="col">Column</th><th scope="col">What goes in it</th></tr></thead>
            <tbody>{COLUMNS.map((c) => <tr key={c.key}><td>{c.key}</td><td>{c.help}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </>
  );
}
