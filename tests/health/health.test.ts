import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const q = vi.fn();
vi.mock("@/lib/db", () => ({ q: (...args: unknown[]) => q(...args) }));

const projects = vi.fn(async (): Promise<unknown[]> => [{}, {}]);
vi.mock("@/lib/catalog", () => ({ allProjects: () => projects() }));

const { GET } = await import("@/app/api/health/route");

afterEach(() => {
  vi.unstubAllEnvs();
  q.mockReset();
});

const ask = (from: string, key?: string) =>
  GET(new Request("http://x/api/health", { headers: { "x-forwarded-for": from, ...(key && { "x-job-key": key }) } }));
const LOCAL = "127.0.0.1";

async function stampFile(ageHours: number) {
  const file = path.join(await mkdtemp(path.join(tmpdir(), "health-")), "last-backup");
  await writeFile(file, `${new Date(Date.now() - ageHours * 3_600_000).toISOString()}\n`);
  return file;
}

describe("GET /api/health", () => {
  it("reports the release, the database and the backup age", async () => {
    q.mockResolvedValue([{ sample: true }]);
    vi.stubEnv("RELEASE_COMMIT", "abc123");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("BACKUP_STATUS_FILE", await stampFile(2));
    const res = await ask(LOCAL);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true, commit: "abc123", database: "pglite", sampleData: true, publicProjects: 2, backup: { ageHours: 2, stale: false } });
    expect(q).toHaveBeenCalledWith("select 1");
  });

  it("tells the public only whether it works", async () => {
    q.mockResolvedValue([{}]);
    vi.stubEnv("JOB_KEY", "");
    expect(await (await ask("203.0.113.7", "")).json()).toEqual({ ok: true });
    vi.stubEnv("JOB_KEY", "test-key");
    for (const key of [undefined, "", "wrong"]) expect(await (await ask("203.0.113.7", key)).json()).toEqual({ ok: true });
    expect(await (await ask("127.0.0.1, 203.0.113.7")).json()).toEqual({ ok: true });
    expect(await (await ask("203.0.113.7", "test-key")).json()).toHaveProperty("commit");
  });

  it("counts no projects as none, and a catalogue it cannot read as unknown", async () => {
    q.mockResolvedValue([{}]);
    projects.mockResolvedValueOnce([]);
    expect((await (await ask(LOCAL)).json()).publicProjects).toBe(0);
    vi.spyOn(console, "error").mockImplementation(() => {});
    projects.mockRejectedValueOnce(new Error("no table"));
    const res = await ask(LOCAL);
    expect([res.status, (await res.json()).publicProjects]).toEqual([200, null]);
  });

  it("marks an old or missing backup stale without failing", async () => {
    q.mockResolvedValue([{}]);
    vi.stubEnv("BACKUP_STATUS_FILE", await stampFile(30));
    expect((await (await ask(LOCAL)).json()).backup.stale).toBe(true);
    vi.stubEnv("BACKUP_STATUS_FILE", "/nonexistent/last-backup");
    const res = await ask(LOCAL);
    expect(res.status).toBe(200);
    expect((await res.json()).backup).toEqual({ ageHours: null, stale: true });
  });

  it("answers 503 when the query fails, without leaking the reason", async () => {
    q.mockRejectedValue(new Error("connect ECONNREFUSED db.internal"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await ask(LOCAL);
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("db.internal");
  });
});
