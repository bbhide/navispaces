import { afterAll, vi } from "vitest";
import { closeDb } from "@/lib/db";
import { dropDatabase, newDatabase } from "./helpers/postgres";

// Runs before every test file. Tests never touch a real server or the .data folder, whatever the shell has set.
delete process.env.DATABASE_URL;
process.env.DATA_DIR = "memory://";
// Unless TEST_DATABASE_URL names a Postgres server: then each file gets its own database there (`npm run test:pg`).
delete process.env.TEST_DB;
if (process.env.TEST_DATABASE_URL) await newDatabase();

// The parts of Next that only work inside a running Next server. They are replaced here rather than in the
// helper so that the order of imports in a test file does not matter.
vi.mock("next/headers", async () => (await import("./helpers/next")).headersModule);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  ...(await import("./helpers/next")).serverModule,
}));
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));

afterAll(async () => {
  await closeDb();
  if (process.env.TEST_DB) await dropDatabase();
});
