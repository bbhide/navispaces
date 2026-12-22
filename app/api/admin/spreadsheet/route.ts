import { adminRoute, readUpload } from "@/lib/admin/http";
import { MAX_SHEET_BYTES, previewSheet } from "@/lib/admin/spreadsheet";

/** Reads a spreadsheet and answers with what it would do. Nothing in the catalogue changes. */
export const POST = adminRoute("data", async ({ req, staff }) => {
  const { name, bytes } = await readUpload(req, MAX_SHEET_BYTES);
  return previewSheet(staff, name, bytes);
});
