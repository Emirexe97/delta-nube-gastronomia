import assert from "node:assert/strict";
import test from "node:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { SqliteGastronomyRepository } from "./sqlite-repository";

function fixture(run: (repo: SqliteGastronomyRepository, path: string) => void) {
  const path = join(tmpdir(), `web-commerce-policy-${randomUUID()}.sqlite`);
  const repo = new SqliteGastronomyRepository(path, { seedStarterCatalog: true });
  try { run(repo, path); } finally {
    if (repo.db.open) repo.close();
    for (const suffix of ["", "-wal", "-shm"]) rmSync(`${path}${suffix}`, { force: true });
  }
}

test("snapshot publishes counted quantities only with both stock controls and revisions track whole units", () => fixture(repo => {
  const id = "starter-gaseosa";
  repo.setWebPublication({ productId: id, enabled: true });
  repo.db.prepare("UPDATE products SET stock_minor=2500 WHERE id=?").run(id);
  let product = repo.getWebCommerceCatalogSnapshot().products.find(row => row.productRef === id)!;
  assert.equal(product.availableQuantity, undefined);
  const app = repo.getSettings();
  repo.db.prepare("UPDATE settings SET value_json=? WHERE key='app'").run(JSON.stringify({ ...app, stockEnabled: true }));
  const categoryId = (repo.db.prepare("SELECT category_id FROM products WHERE id=?").get(id) as { category_id: string }).category_id;
  repo.db.prepare("UPDATE categories SET stock_control_enabled=1 WHERE id=?").run(categoryId);
  product = repo.getWebCommerceCatalogSnapshot().products.find(row => row.productRef === id)!;
  assert.equal(product.availableQuantity, 2);
  const revision = repo.getWebCommerceCatalogRevision();
  repo.db.prepare("UPDATE products SET stock_minor=2999 WHERE id=?").run(id);
  assert.equal(repo.getWebCommerceCatalogRevision(), revision);
  repo.db.prepare("UPDATE products SET stock_minor=1999 WHERE id=?").run(id);
  assert.equal(repo.getWebCommerceCatalogRevision(), revision + 1);
  assert.equal(repo.getWebCommerceCatalogSnapshot().products.find(row => row.productRef === id)?.availableQuantity, 1);
  repo.db.prepare("UPDATE products SET stock_minor=150000 WHERE id=?").run(id);
  assert.equal(repo.getWebCommerceCatalogSnapshot().products.find(row => row.productRef === id)?.availableQuantity, 100);
  repo.db.prepare("UPDATE products SET stock_minor=0 WHERE id=?").run(id);
  assert.ok(!repo.getWebCommerceCatalogSnapshot().products.some(row => row.productRef === id));
}));

test("multiple intervals and exceptions survive reopening, publish and advance one catalog revision", () => fixture((repo, path) => {
  const policy = {
    paused: false, pauseOffline: true, delivery: null, upsells: [],
    weeklyHours: [
      {day: 5, open: "12:00", close: "15:00"},
      {day: 5, open: "19:00", close: "02:00"},
    ],
    dateExceptions: [
      {date: "2026-12-25", hours: []},
      {date: "2026-12-31", hours: [{open: "12:00", close: "16:00"}]},
    ],
  };
  const before = repo.getWebCommerceCatalogRevision();
  repo.saveWebStorePolicy(policy);
  const saved = repo.getWebCommerceCatalogRevision();
  assert.equal(saved, before + 1);
  assert.deepEqual(repo.getWebCommerceCatalogSnapshot().policy, policy);
  assert.throws(() => repo.saveWebStorePolicy({
    ...policy, dateExceptions: [{date: "2026-02-30", hours: []}],
  }), /fecha/);
  assert.equal(repo.getWebCommerceCatalogRevision(), saved);
  repo.close();
  const reopened = new SqliteGastronomyRepository(path);
  try {
    assert.deepEqual(reopened.getWebStorePolicy(), policy);
    reopened.saveWebStorePolicy({...policy, dateExceptions: [policy.dateExceptions[0]!]});
    assert.equal(reopened.getWebCommerceCatalogRevision(), saved + 1);
  } finally { reopened.close(); }
}));

test("store policy persists and appears only after configuration; snoozes exclude without changing stock", () => fixture((repo, path) => {
  const id = "starter-gaseosa";
  repo.setWebPublication({ productId: id, enabled: true });
  assert.equal(repo.getWebCommerceCatalogSnapshot().policy, undefined);
  const policy = { paused: false, weeklyHours: [{ day: 1, open: "09:00", close: "18:00" }], pauseOffline: false, upsells: [{ category: "Bebidas", productRefs: [id, "starter-hidden-product"] }], delivery: null };
  repo.saveWebStorePolicy(policy);
  const afterPolicy = repo.getWebCommerceCatalogRevision();
  assert.deepEqual(repo.getWebStorePolicy(), policy);
  assert.deepEqual(repo.getWebCommerceCatalogSnapshot().policy, { ...policy, upsells: [{ category: "Bebidas", productRefs: [id] }] });
  const stock = (repo.db.prepare("SELECT stock_minor FROM products WHERE id=?").get(id) as { stock_minor: number | null }).stock_minor;
  repo.setWebSnooze({ productId: id, paused: true });
  assert.deepEqual(repo.getWebSnoozes(), [id]);
  assert.ok(repo.getWebCommerceCatalogRevision() > afterPolicy);
  assert.ok(!repo.getWebCommerceCatalogSnapshot().products.some(row => row.productRef === id));
  assert.equal((repo.db.prepare("SELECT stock_minor FROM products WHERE id=?").get(id) as { stock_minor: number | null }).stock_minor, stock);
  repo.close();
  const reopened = new SqliteGastronomyRepository(path);
  try {
    assert.deepEqual(reopened.getWebStorePolicy(), policy);
    assert.deepEqual(reopened.getWebSnoozes(), [id]);
  } finally { reopened.close(); }
}));
