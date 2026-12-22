import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { connection } from "@/lib/migrate";

/*
 * Throwaway databases on the server at TEST_DATABASE_URL. tests/global-setup.ts makes one migrated template per
 * run (its name is in TEST_DB_TEMPLATE); each database a test uses is a copy of it, which takes milliseconds.
 */

const server = () => process.env.TEST_DATABASE_URL!;

export async function onServer(sql: string, database?: string): Promise<void> {
  const client = new Client(connection(database ? address(database) : server()));
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** The server's address with another database name. */
export function address(database: string): string {
  const url = new URL(server());
  url.pathname = `/${database}`;
  return url.href;
}

export const newName = () => `navispaces_test_${randomBytes(6).toString("hex")}`;

/** Drops this file's database, if it has one, and points TEST_DB at a new empty, migrated one. */
export async function newDatabase(): Promise<void> {
  if (process.env.TEST_DB) await dropDatabase();
  const name = newName();
  await onServer(`create database ${name} template ${process.env.TEST_DB_TEMPLATE}`);
  process.env.TEST_DB = address(name);
}

export async function dropDatabase(): Promise<void> {
  const name = new URL(process.env.TEST_DB!).pathname.slice(1);
  delete process.env.TEST_DB;
  await onServer(`drop database if exists ${name} with (force)`);
}
