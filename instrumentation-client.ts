import { sendError } from "./lib/report-client";

window.addEventListener("error", (event) => sendError(event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => sendError(event.reason));
