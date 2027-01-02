import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Imports nothing from the app, so that scripts/staff.mjs can use it too.

/** scrypt at the strength OWASP asks for. About 32 MB and a tenth of a second or two for each try. */
const COST = { N: 2 ** 15, r: 8, p: 3 };
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;
export const LINK_HOURS = 24;

const derive = (password: string, salt: Buffer, { N, r, p }: typeof COST, length = 32) =>
  new Promise<Buffer>((done, fail) =>
    scrypt(password.normalize("NFKC"), salt, length, { N, r, p, maxmem: 256 * N * r }, (e, key) => (e ? fail(e) : done(key))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

/** Compared with when there is nobody by that email, so the answer takes as long and does not tell them apart. */
let nobody: Promise<string> | undefined;

export async function passwordMatches(password: string, stored: string | null): Promise<boolean> {
  const [kind, N, r, p, salt, hash] = (stored ?? (await (nobody ??= hashPassword(randomBytes(32).toString("hex"))))).split("$");
  if (kind !== "scrypt") return false;
  const want = Buffer.from(hash, "base64url");
  const got = await derive(password, Buffer.from(salt, "base64url"), { N: Number(N), r: Number(r), p: Number(p) }, want.length);
  return timingSafeEqual(got, want) && stored !== null;
}

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
