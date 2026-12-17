import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { SqliteGastronomyRepository } from "./sqlite-repository";

test("un turno usa WAL y sincroniza cada confirmación también después de reabrir", () => {
  const folder = mkdtempSync(join(tmpdir(), "gastronomy-durability-"));
  const file = join(folder, "pos.sqlite");
  try {
    for (let i = 0; i < 2; i++) {
      const repo = new SqliteGastronomyRepository(file);
      try {
        // synchronous belongs to this connection, not to the database file.
        const db = (repo as unknown as { db: Database.Database }).db;
        assert.equal(db.pragma("journal_mode", { simple: true }), "wal");
        assert.equal(db.pragma("synchronous", { simple: true }), 2);
      } finally {
        repo.close();
      }
    }
  } finally {
    if (dirname(resolve(folder)) !== resolve(tmpdir()) || !basename(folder).startsWith("gastronomy-durability-"))
      throw new Error("Unsafe disposable database folder");
    rmSync(folder, { recursive: true, force: true });
  }
});

test("lee el estado de caja del respaldo y rechaza versiones futuras o relaciones rotas", async () => {
  const folder = mkdtempSync(join(tmpdir(), "gastronomy-inspection-"));
  const file = join(folder, "respaldo.sqlite");
  try {
    const repo = new SqliteGastronomyRepository(join(folder, "source.sqlite"));
    try { await repo.backupTo(file); } finally { repo.close(); }
    const inspect = () => SqliteGastronomyRepository.readBackupContents(file);
    SqliteGastronomyRepository.validateDatabase(file);
    assert.deepEqual(inspect(), { cashOpen: false, lastPaymentAt: null, lastClosedAt: null });
    const db = new Database(file);
    try {
      db.exec("INSERT INTO schema_migrations VALUES (99999, 'future', '2026-12-16')");
      assert.throws(inspect, /versión más reciente/);
      db.exec("DELETE FROM schema_migrations WHERE version=99999");
      db.pragma("foreign_keys = OFF");
      db.exec("CREATE TABLE orphan(id TEXT REFERENCES users(id)); INSERT INTO orphan VALUES ('missing')");
      assert.throws(inspect, /datos relacionados/);
    } finally { db.close(); }
  } finally {
    if (dirname(resolve(folder)) !== resolve(tmpdir()) || !basename(folder).startsWith("gastronomy-inspection-"))
      throw new Error("Unsafe disposable database folder");
    rmSync(folder, { recursive: true, force: true });
  }
});

test("cierra la conexión SQLite si falla la inicialización para permitir recuperar la base", () => {
  const folder = mkdtempSync(join(tmpdir(), "gastronomy-us24-ctor-"));
  const file = join(folder, "malformed.sqlite");
  const fixture = new Database(file);
  fixture.exec(
    "CREATE TABLE schema_migrations(version TEXT); CREATE TABLE orders(id TEXT); CREATE TABLE users(id TEXT); CREATE TABLE audit_log(id TEXT);",
  );
  fixture.close();
  const original = Database.prototype.pragma;
  let opened: Database.Database | undefined;
  Database.prototype.pragma = function (source, options) {
    if (source === "journal_mode = WAL") opened = this;
    return original.call(this, source, options);
  };
  try {
    // A structurally incomplete file can pass the initial integrity/table check.
    SqliteGastronomyRepository.validateDatabase(file);
    assert.throws(() => SqliteGastronomyRepository.readBackupContents(file), /versión de datos válida/);
    assert.throws(
      () => new SqliteGastronomyRepository(file),
      /column|schema|table/i,
    );
    assert.ok(opened);
    assert.equal(
      opened.open,
      false,
      "failed construction must release its SQLite handle",
    );
    rmSync(`${file}-wal`, { force: true });
    rmSync(`${file}-shm`, { force: true });
  } finally {
    Database.prototype.pragma = original;
    if (opened?.open) opened.close();
    if (
      dirname(resolve(folder)) !== resolve(tmpdir()) ||
      !basename(folder).startsWith("gastronomy-us24-ctor-")
    )
      throw new Error("Unsafe disposable database folder");
    rmSync(folder, { recursive: true, force: true });
  }
});
