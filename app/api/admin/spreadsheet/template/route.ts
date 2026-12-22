import { adminRoute } from "@/lib/admin/http";
import { templateCsv } from "@/lib/admin/spreadsheet";

export const GET = adminRoute("data", async () =>
  new Response(templateCsv(), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": "attachment; filename=\"navispaces-projects-template.csv\"",
      "cache-control": "no-store",
    },
  }));
