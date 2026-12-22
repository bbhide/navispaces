import { Client } from "pg";
import { connection, migrate } from "../lib/migrate";
import { address, newName, onServer } from "./helpers/postgres";

/** With TEST_DATABASE_URL set, makes the migrated database that every test database is copied from. */
export default async function setup() {
  if (!process.env.TEST_DATABASE_URL) return;
  const template = newName();
  await onServer(`create database ${template}`);
  const drop = () => onServer(`drop database if exists ${template} with (force)`);
  const client = new Client(connection(address(template)));
  try {
    await client.connect();
    await migrate({ exec: (sql) => client.query(sql), query: (sql, params) => client.query(sql, params) });
  } catch (e) {
    await client.end().catch(() => {});
    await drop();
    throw e;
  }
  await client.end();
  process.env.TEST_DB_TEMPLATE = template; // the test workers start after this and inherit it
  return drop;
}
