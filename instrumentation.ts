import type { Instrumentation } from "next";

/** Once, before the server answers anything. A wrong database setting stops it here, not at the first enquiry.
 * Next only logs an error thrown from here: the server stays up and answers 500 to everything. So this leaves by
 * itself, and systemd and deploy/update.sh see that the app did not start.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { requireDatabaseSetting } = await import("./lib/embedded");
  try {
    requireDatabaseSetting();
  } catch (e) {
    console.error(`Stopped: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}

/** Every error the server catches while drawing a page or answering a request. Headers and bodies are not passed on. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  // There is an Edge build of this file too. The reporter is Node only, and Next drops the import from that build.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError } = await import("./lib/report");
  await reportError(error, { source: "server", method: request.method, route: context.routePath || request.path });
};
