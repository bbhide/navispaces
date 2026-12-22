import { readSheet } from "read-excel-file/node";
import { Refusal } from "./http";

/** Turns an uploaded CSV or .xlsx file into rows of plain text. Nothing here touches the database. */

export interface SheetRow { line: number; cells: Record<string, string>; errors: string[] }

const MAX_CELL = 5000;
const MAX_UNPACKED = 20 * 1024 * 1024;
const FORMULA = "holds a formula. Paste its value instead.";

type Cell = { text: string; formula?: boolean };

export async function readSheetFile(name: string, bytes: Buffer, columns: string[], maxRows: number): Promise<SheetRow[]> {
  // An .xlsx file is a zip and starts with PK. Go by that, not by the name.
  const zip = bytes.length > 4 && bytes.readUInt32LE(0) === 0x04034b50;
  if (!zip && !/\.(csv|txt)$/i.test(name)) throw new Refusal("Upload a CSV file or an Excel file ending in .xlsx.", 415);
  const table = zip ? await xlsx(bytes) : csv(bytes);
  const at = table.findIndex((r) => r.some((c) => c.text));
  if (at < 0) throw new Refusal("The spreadsheet is empty.");

  const head = table[at].map((c) => c.text.toLowerCase().replace(/\s+/g, "_"));
  const unknown = head.filter((h) => h && !columns.includes(h));
  if (unknown.length) throw new Refusal(`Unknown ${unknown.length === 1 ? "column" : "columns"}: ${unknown.slice(0, 5).join(", ").slice(0, 200)}. Use the column names from the template.`);
  const twice = head.find((h, i) => h && head.indexOf(h) !== i);
  if (twice) throw new Refusal(`The column ${twice} is there twice.`);
  if (!head.includes("slug") && !head.includes("maharera_no")) throw new Refusal("The first row must hold the column names, with slug or maharera_no among them.");

  const rows: SheetRow[] = [];
  for (const [i, cells] of table.entries()) {
    if (i <= at || !cells.some((c) => c.text || c.formula)) continue;
    if (rows.length === maxRows) throw new Refusal(`The spreadsheet has more than ${maxRows} rows. Split it into smaller ones.`);
    const row: SheetRow = { line: i + 1, cells: {}, errors: [] };
    cells.forEach(({ text, formula }, c) => {
      const key = head[c];
      if (!key) {
        if (text) row.errors.push(`"${text.slice(0, 30)}" is in a column with no name.`);
        return;
      }
      // A cell opening with one of these runs as a formula when someone opens the file. A plain negative number or a lone hyphen is fine.
      if (formula || (/^[=+\-@\t\r]/.test(text) && text !== "-" && !/^-[\d,.]+$/.test(text))) row.errors.push(`${key} ${FORMULA}`);
      else if (/<[a-z!/?]/i.test(text)) row.errors.push(`${key} holds HTML. Use plain text.`);
      else if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) row.errors.push(`${key} holds characters that cannot be read.`);
      else if (text.length > MAX_CELL) row.errors.push(`${key} is too long.`);
      else row.cells[key] = text;
    });
    rows.push(row);
  }
  if (!rows.length) throw new Refusal("The spreadsheet has column names but no rows under them.");
  return rows;
}

function csv(bytes: Buffer): Cell[][] {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Refusal('That CSV is not in UTF-8. In Excel, save it as "CSV UTF-8", or upload the .xlsx file.');
  }
  const rows: Cell[][] = [];
  let row: Cell[] = [], cell = "", quoted = false;
  const endCell = () => { row.push({ text: cell.trim() }); cell = ""; };
  const endRow = () => { endCell(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && !cell.trim()) { cell = ""; quoted = true; }
    else if (ch === ",") endCell();
    else if (ch === "\n") endRow();
    else if (ch !== "\r" || text[i + 1] !== "\n") cell += ch;
  }
  if (quoted) throw new Refusal("That CSV has an opening quote mark with no closing one.");
  if (cell || row.length) endRow();
  return rows;
}

async function xlsx(bytes: Buffer): Promise<Cell[][]> {
  if (unpackedSize(bytes) > MAX_UNPACKED) throw new Refusal("That spreadsheet is too large when opened.", 413);
  let rows;
  try {
    rows = await readSheet(bytes, 1, { detailed: true });
  } catch {
    throw new Refusal("That Excel file could not be read. Save it again as .xlsx, or as CSV.");
  }
  return rows.map((r) => r.map((c) => {
    const v = c?.value ?? "";
    const text = v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "boolean" ? (v ? "yes" : "no") : String(v);
    return { text: text.trim(), formula: Boolean(c?.formula) };
  }));
}

/** What the zip says its files come to, so a small file that unpacks to gigabytes is refused before it is opened. */
function unpackedSize(b: Buffer): number {
  const refuse = () => new Refusal("That Excel file could not be read. Save it again as .xlsx, or as CSV.");
  const end = b.lastIndexOf(Buffer.from("504b0506", "hex"));
  if (end < 0 || end + 22 > b.length) throw refuse();
  let at = b.readUInt32LE(end + 16), total = 0;
  for (let n = b.readUInt16LE(end + 10); n > 0; n--) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) throw refuse();
    total += b.readUInt32LE(at + 24);
    at += 46 + b.readUInt16LE(at + 28) + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return total;
}
