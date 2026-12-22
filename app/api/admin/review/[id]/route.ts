import { adminRoute, readJson, Refusal } from "@/lib/admin/http";
import { decide, decisionBody } from "@/lib/import/review";

/** Accepts a position, with the pin where staff left it, or rejects it. */
export const POST = adminRoute("data", async ({ req, staff, params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id < 1 || id >= 2 ** 31) throw new Refusal("That project is not in the queue.", 404);
  await decide(staff, id, await readJson(req, decisionBody));
});
