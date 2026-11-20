// TEST-ONLY helpers around Node's built-in SQLite, used as the oracle for the writer's tests.
// Never import this from app code: node:sqlite does not exist in the browser.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** The Carbide Create schema, as SQLite itself would create it. */
export const C2D_SCHEMA = [
  "CREATE TABLE metadata(key TEXT PRIMARY KEY, value TEXT)",
  "CREATE TABLE sqlar(name TEXT PRIMARY KEY, mode INT, mtime INT DEFAULT CURRENT_TIMESTAMP, sz INT, data BLOB)",
  "CREATE TABLE params(key TEXT PRIMARY KEY, value TEXT)",
  "CREATE TABLE items(id INTEGER PRIMARY KEY AUTOINCREMENT, uuid TEXT UNIQUE, name TEXT, type TEXT, version TEXT, sz INT, data BLOB)",
  "CREATE TABLE log(id INTEGER PRIMARY KEY AUTOINCREMENT, time INT DEFAULT CURRENT_TIMESTAMP, type TEXT, name TEXT, data TEXT)",
];

/** Runs `fn` on a database file holding `bytes` (or an empty one), in a temp dir that is removed after. */
export function withDb<T>(bytes: Uint8Array | null, fn: (db: DatabaseSync) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), "c2d-sqlite-"));
  const file = path.join(dir, "test.db");
  try {
    if (bytes) writeFileSync(file, bytes);
    const db = new DatabaseSync(file);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Builds a database with `build`, closes it (WAL checkpointed) and returns the file's bytes. */
export function makeFile(build: (db: DatabaseSync) => void): Uint8Array {
  const dir = mkdtempSync(path.join(tmpdir(), "c2d-sqlite-"));
  const file = path.join(dir, "made.db");
  try {
    const db = new DatabaseSync(file);
    build(db);
    db.close();
    return new Uint8Array(readFileSync(file));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What `PRAGMA integrity_check` says (the single string "ok" when all is well). */
export function integrity(db: DatabaseSync): string[] {
  return db.prepare("PRAGMA integrity_check").all().map((r) => String(r.integrity_check));
}

/** Every row of a table as SQLite reads it, rowid first, in rowid order. */
export function dump(db: DatabaseSync, table: string): Record<string, unknown>[] {
  const rows = db.prepare(`SELECT rowid AS rid, * FROM ${table} ORDER BY rowid`).all();
  return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, ArrayBuffer.isView(v) ? Uint8Array.from(v as Uint8Array) : v])));
}

/** The names of all tables, in sqlite_master order. */
export function tableNames(db: DatabaseSync): string[] {
  return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name));
}

/** The number of b-tree levels under a named table or index (1: the root is a leaf). */
export function depthOf(db: DatabaseSync, name: string, bytes: Uint8Array): number {
  let page = Number(db.prepare("SELECT rootpage FROM sqlite_master WHERE name = ?").get(name)!.rootpage);
  const pageSize = Number(db.prepare("PRAGMA page_size").get()!.page_size);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let depth = 1; ; depth++) {
    const base = (page - 1) * pageSize;
    if (bytes[base] === 0x0d || bytes[base] === 0x0a) return depth;
    page = dv.getUint32(base + dv.getUint16(base + 12)); // the first cell starts with its left child
  }
}
