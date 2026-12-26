import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configuredTestRepository } from "./configured-test-repository";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";

const prices = [{ priceListCode: "SALON" as const, amountMinor: 10000 }];
const auth = { reason: "Prueba de cocina", authorizerPin: "2468" };

test("persistencia de opciones de cocina: alta, edición parcial, lote y combo", () => {
  const dir = mkdtempSync(join(tmpdir(), "gastronomy-kitchen-options-"));
  const path = join(dir, "test.sqlite");
  let repo = configuredTestRepository(path, { seedStarterCatalog: true });
  try {
    const base = { categoryId: "category-1", name: "Producto cocina", prices };
    const defaultProduct = repo.createProduct(base);
    assert.equal(defaultProduct.printInKitchen, true);
    assert.equal(defaultProduct.kitchenName, null);
    const product = repo.createProduct({ ...base, printInKitchen: false, kitchenName: "  Milanesa  " });
    assert.equal(product.printInKitchen, false);
    assert.equal(product.kitchenName, "Milanesa");
    const update = { ...base, ...auth, productId: product.id, active: true };
    const preserved = repo.updateProduct(update);
    assert.equal(preserved.printInKitchen, false);
    assert.equal(preserved.kitchenName, "Milanesa");
    const cleared = repo.updateProduct({ ...update, printInKitchen: true, kitchenName: "  " });
    assert.equal(cleared.printInKitchen, true);
    assert.equal(cleared.kitchenName, null);
    assert.throws(() => repo.updateProduct({ ...update, kitchenName: "x".repeat(121) }));
    repo.updateProduct({ ...update, printInKitchen: false, kitchenName: "Plancha" });
    const batch = repo.bulkUpdateProducts({ ...auth, productIds: [product.id], active: false });
    assert.equal(batch[0]!.printInKitchen, false);
    assert.equal(batch[0]!.kitchenName, "Plancha");
    const comboInput = {
      ...base, ...auth, name: "Combo cocina", printInKitchen: false, kitchenName: "  Combo  ",
      idempotencyKey: "kitchen-combo-test",
      definition: { slots: [{ id: "main", name: "Principal", quantity: 1, productIds: ["starter-muzza-grande"] }] },
    };
    const combo = repo.createCombo(comboInput);
    assert.equal(combo.printInKitchen, false);
    assert.equal(combo.kitchenName, "Combo");
    assert.deepEqual(repo.createCombo(comboInput), combo);
    const imported = repo.importProducts({ idempotencyKey: "0f5e8d3e-7b26-4c7c-8adb-c215fb5cc7f2",
      rows: [{ code: "KITCHEN-IMPORT", name: "Importado", categoryId: "category-1", basePriceMinor: 1200 }] });
    assert.equal(imported[0]!.printInKitchen, true);
    assert.equal(imported[0]!.kitchenName, null);
    repo.close();
    repo = configuredTestRepository(path, { seedStarterCatalog: true });
    const reloaded = repo.bootstrap().products.find(p => p.id === product.id)!;
    assert.equal(reloaded.printInKitchen, false);
    assert.equal(reloaded.kitchenName, "Plancha");
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("migración v73 aplica valores compatibles a productos existentes", () => {
  const dir = mkdtempSync(join(tmpdir(), "gastronomy-kitchen-migration-"));
  const path = join(dir, "test.sqlite");
  let repo = configuredTestRepository(path, { seedStarterCatalog: true });
  try {
    const before = repo.bootstrap().products.map(p => p.id);
    rewindPurchaseTestSchema(repo.db, 72);
    repo.close();
    repo = configuredTestRepository(path, { seedStarterCatalog: true });
    const after = repo.bootstrap().products;
    assert.deepEqual(after.map(p => p.id), before);
    assert.ok(after.every(p => p.printInKitchen === true && p.kitchenName === null));
    assert.ok(repo.db.prepare("SELECT kitchen_options_json FROM order_items LIMIT 1"));
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
