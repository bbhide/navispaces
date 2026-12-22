import { after } from "next/server";
import { z } from "zod";
import { adminRoute, readJson, Refusal } from "@/lib/admin/http";
import { audit } from "@/lib/audit";
import { finishRun, startRun } from "@/lib/import/run";

const body = z.object({
  dryRun: z.boolean({ error: "Say whether this is a dry run." }),
  /** Import although the registrations fell by more than 10%. Admin only: it switches off a safeguard. */
  acceptFall: z.boolean({ error: "Say whether to accept the fall." }).default(false),
  /** With acceptFall: the number of registrations on the screen when it was accepted. */
  registrations: z.number({ error: "Say how many registrations you were shown." }).int().positive().optional(),
});

/** Starts an import of the folder at RERA_EXTRACT_DIR and answers at once. The page watches the run's row. */
export const POST = adminRoute("data", async ({ req, staff }) => {
  const { dryRun, acceptFall, registrations } = await readJson(req, body);
  if (acceptFall && staff.role !== "admin") throw new Refusal("Only an admin can accept a fall in registrations.", 403);
  if (acceptFall && registrations === undefined) throw new Refusal("Reload the page and look at the number of registrations again before accepting a fall.");
  const dir = process.env.RERA_EXTRACT_DIR;
  if (!dir) throw new Refusal("RERA_EXTRACT_DIR is not set on the server, so there is no extract to import.", 503);
  const options = { dir, dryRun, acceptFall, fallSeen: acceptFall ? registrations : undefined, startedBy: staff.email };
  const id = await startRun(options);
  if (id === null) throw new Refusal("An import is already running.", 409);
  await audit(staff, dryRun ? "import_dry_run" : "import_run", `import:${id}`, acceptFall ? { acceptFall, registrations } : null);
  after(() => finishRun(id, options));
  return { id };
});
