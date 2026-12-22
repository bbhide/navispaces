import { after } from "next/server";
import { z } from "zod";
import { adminRoute, readJson, Refusal } from "@/lib/admin/http";
import { audit } from "@/lib/audit";
import { finishRun, startRun } from "@/lib/import/run";

const body = z.object({ dryRun: z.boolean({ error: "Say whether this is a dry run." }) });

/** Starts an import of the folder at RERA_EXTRACT_DIR and answers at once. The page watches the run's row. */
export const POST = adminRoute("data", async ({ req, staff }) => {
  const { dryRun } = await readJson(req, body);
  const dir = process.env.RERA_EXTRACT_DIR;
  if (!dir) throw new Refusal("RERA_EXTRACT_DIR is not set on the server, so there is no extract to import.", 503);
  const options = { dir, dryRun, startedBy: staff.email };
  const id = await startRun(options);
  if (id === null) throw new Refusal("An import is already running.", 409);
  await audit(staff, dryRun ? "import_dry_run" : "import_run", `import:${id}`);
  after(() => finishRun(id, options));
  return { id };
});
