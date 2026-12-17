import { configuredTestRepository } from "./configured-test-repository";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { SqliteGastronomyRepository } from "./sqlite-repository";

function fixture(
  run: (
    repo: SqliteGastronomyRepository,
    db: InstanceType<typeof Database>,
  ) => void,
) {
  const dir = mkdtempSync(join(tmpdir(), "gastronomy-cost-read-"));
  const path = join(dir, "test.sqlite");
  const repo = configuredTestRepository(path, {
    adminPin: "2468",
    seedStarterCatalog: true,
  });
  const db = new Database(path);
  try {
    run(repo, db);
  } finally {
    db.close();
    repo.close();
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()));
    assert.ok(basename(dir).startsWith("gastronomy-cost-read-"));
    rmSync(dir, { recursive: true, force: true });
  }
}

test("lectura de costos incluye inactivos, cero y compras sin materializar gastos", () =>
  fixture((repo, db) => {
    const products = repo.bootstrap().products;
    const manual = products[0]!;
    const purchase = products[1]!;
    repo.setFinanceProductCost({ productId: manual.id, unitCostMinor: 0 });
    repo.createPurchase({
      supplierName: "Prueba costos",
      authorizerPin: "2468",
      items: [
        { productId: purchase.id, quantityMinor: 1000, unitCostMinor: 45000 },
      ],
    });
    db.prepare("UPDATE products SET active = 0 WHERE id = ?").run(manual.id);
    repo.createFinanceRecurring({
      authorizerPin: "2468",
      title: "No materializar al filtrar",
      category: "Local",
      kind: "FIXED",
      amountMinor: 10000,
      dayOfMonth: 1,
      startMonth: "2026-01",
    });
    const before = db
      .prepare("SELECT COUNT(*) AS n FROM finance_expenses")
      .get();
    const costs = repo.getFinanceProductCosts();
    assert.equal(costs.length, products.length);
    assert.deepEqual(
      costs.find((item) => item.productId === manual.id),
      {
        productId: manual.id,
        productName: manual.name,
        unitCostMinor: 0,
        source: "MANUAL",
      },
    );
    assert.equal(
      costs.find((item) => item.productId === purchase.id)?.source,
      "PURCHASE",
    );
    assert.equal(
      costs.find((item) => item.productId === purchase.id)?.unitCostMinor,
      45000,
    );
    assert.ok(
      costs.some(
        (item) => item.unitCostMinor === null && item.source === "UNKNOWN",
      ),
    );
    assert.deepEqual(
      db.prepare("SELECT COUNT(*) AS n FROM finance_expenses").get(),
      before,
    );
    assert.deepEqual(repo.getFinanceProductCosts(), costs);
    assert.deepEqual(
      db.prepare("SELECT COUNT(*) AS n FROM finance_expenses").get(),
      before,
    );
  }));

test("costos de catálogo conservan finance.view y no amplían permisos", () =>
  fixture((repo, db) => {
    db.prepare(
      "DELETE FROM role_permissions WHERE role_id = (SELECT role_id FROM users WHERE id = ?) AND permission_code IN ('*', 'finance.view')",
    ).run(repo.bootstrap().currentUser.id);
    assert.throws(() => repo.getFinanceProductCosts(), /permiso/i);
    assert.ok(repo.bootstrap().products.length > 0);
  }));

const cheese = {
  name: "Mozzarella",
  presentation: "Bolsa de 1 kg",
  baseUnit: "KG",
  presentationQuantityMicros: 1_000_000,
  presentationCostMinor: 1000,
} as const;

test("el lote combina recetas, costos manuales, compras y productos sin costo", () =>
  fixture((repo, db) => {
    const first = "starter-muzza-grande";
    const second = "starter-napo-grande";
    const manual = "starter-especial-grande";
    const purchase = "starter-emp-carne";
    const unknown = "starter-gaseosa";
    const { id: ingredientId } = repo.saveIngredient(cheese);
    repo.createPurchase({
      supplierName: "Proveedor",
      authorizerPin: "2468",
      items: [first, manual, purchase].map((productId) => ({
        productId,
        quantityMinor: 1000,
        unitCostMinor: 45000,
      })),
    });
    for (const productId of [first, second]) {
      repo.setProductCostConfiguration({
        productId,
        recipeEnabled: true,
        recipeItems: [
          {
            ingredientId,
            quantityMicros: productId === first ? 500_000 : 250_000,
          },
        ],
        manualUnitCostMinor: 99_999,
      });
    }
    repo.setFinanceProductCost({ productId: manual, unitCostMinor: 0 });
    const read = () => {
      const costs = repo.getFinanceProductCosts();
      return [first, second, manual, purchase, unknown].map((id) => {
        const row = costs.find((cost) => cost.productId === id)!;
        return [row.source, row.unitCostMinor];
      });
    };
    assert.deepEqual(read(), [
      ["RECIPE", 500],
      ["RECIPE", 250],
      ["MANUAL", 0],
      ["PURCHASE", 45000],
      ["UNKNOWN", null],
    ]);
    repo.saveIngredient({
      ...cheese,
      ingredientId,
      presentationCostMinor: 2000,
    });
    assert.deepEqual(read().slice(0, 2), [
      ["RECIPE", 1000],
      ["RECIPE", 500],
    ]);

    db.prepare("UPDATE products SET active = 0 WHERE id = ?").run(second);
    const report = repo.getFinanceReport({
      from: "2026-12-01",
      to: "2026-12-01",
      readOnly: true,
    });
    assert.deepEqual(
      report.productCosts,
      repo.getFinanceProductCosts().filter((cost) => cost.productId !== second),
    );
  }));

test("editar cantidad conserva el costo al confirmar; una línea nueva toma el costo vigente", () =>
  fixture((repo, db) => {
    const productId = "starter-muzza-grande";
    const { id: ingredientId } = repo.saveIngredient(cheese);
    repo.setProductCostConfiguration({
      productId,
      recipeEnabled: true,
      manualUnitCostMinor: null,
      recipeItems: [{ ingredientId, quantityMicros: 500_000 }],
    });
    repo.openCashSession({ openingAmountMinor: 0 });
    const { id: orderId } = repo.createOrder({
      type: "DINE_IN",
      tableId: repo.ensureTable(12).id,
    });
    repo.addOrderItem({ orderId, productId });
    const itemId = repo.confirmOrder({ orderId }).items[0]!.id;
    const read = db.prepare(
      "SELECT unit_cost_minor, total_cost_minor, quantity, captured_at FROM finance_order_item_costs WHERE order_item_id=?",
    );
    const { captured_at, ...amounts } = read.get(itemId) as {
      captured_at: string;
      unit_cost_minor: number;
      total_cost_minor: number;
      quantity: number;
    };
    assert.ok(captured_at);
    assert.deepEqual(amounts, {
      unit_cost_minor: 500,
      total_cost_minor: 500,
      quantity: 1,
    });
    repo.saveIngredient({
      ...cheese,
      ingredientId,
      presentationCostMinor: 3000,
    });
    repo.updateOrderItemQuantity({ orderId, itemId, quantity: 2 });
    const order = repo.addOrderItem({
      orderId,
      productId,
      notes: "Otra tanda",
    });
    assert.deepEqual(read.get(itemId), {
      captured_at,
      unit_cost_minor: 500,
      quantity: 2,
      total_cost_minor: 1000,
    });
    const next = order.items.find((line) => line.id !== itemId)!;
    assert.equal(
      (read.get(next.id) as { unit_cost_minor: number }).unit_cost_minor,
      1500,
    );
  }));

test("una mitad conserva su costo y el combo agregado después toma el costo actualizado", () =>
  fixture((repo, db) => {
    const first = "starter-muzza-grande";
    const second = "starter-napo-grande";
    repo.setFinanceProductCost({ productId: first, unitCostMinor: 501 });
    repo.setFinanceProductCost({ productId: second, unitCostMinor: 0 });
    const combo = repo.createCombo({
      categoryId: "category-1",
      name: "Dos pizzas",
      prices: (["SALON", "TAKEAWAY", "DELIVERY"] as const).map(
        (priceListCode) => ({
          priceListCode,
          amountMinor: 12000,
        }),
      ),
      definition: {
        slots: [
          { id: "pizza", name: "Pizzas", quantity: 2, productIds: [first] },
        ],
      },
      reason: "Prueba costos",
      authorizerPin: "2468",
      idempotencyKey: "cost-combo",
    });
    repo.openCashSession({ openingAmountMinor: 0 });
    const { id: orderId } = repo.createOrder({
      type: "DINE_IN",
      tableId: repo.ensureTable(12).id,
    });
    repo.addHalfAndHalfItem({
      orderId,
      firstProductId: first,
      secondProductId: second,
      quantity: 1,
    });
    repo.confirmOrder({ orderId });
    repo.setFinanceProductCost({ productId: first, unitCostMinor: 700 });
    repo.addComboItem({
      orderId,
      comboProductId: combo.id,
      selections: [{ slotId: "pizza", productId: first }],
      idempotencyKey: "add-cost-combo",
    });
    const rows = db
      .prepare(
        "SELECT source, unit_cost_minor FROM finance_order_item_costs WHERE order_id = ? ORDER BY source",
      )
      .all(orderId);
    assert.deepEqual(rows, [
      { source: "HALVES", unit_cost_minor: 251 },
      { source: "MANUAL", unit_cost_minor: 1400 },
    ]);
  }));

test("editar un ingrediente compartido no consulta ingredientes por cada receta", () =>
  fixture((repo) => {
    const { id: ingredientId } = repo.saveIngredient(cheese);
    for (const { id: productId } of repo.bootstrap().products) {
      repo.setProductCostConfiguration({
        productId,
        recipeEnabled: true,
        manualUnitCostMinor: null,
        recipeItems: [{ ingredientId, quantityMicros: 500_000 }],
      });
    }
    const { db } = repo;
    const prepare = db.prepare;
    let reads = 0;
    db.prepare = ((sql: string) => {
      const stmt = prepare.call(db, sql);
      if (!/FROM ingredients\b/i.test(sql)) return stmt;
      const all = stmt.all;
      stmt.all = (...args: unknown[]) => {
        reads++;
        return Reflect.apply(all, stmt, args);
      };
      return stmt;
    }) as typeof prepare;
    try {
      repo.saveIngredient({
        ...cheese,
        ingredientId,
        presentationCostMinor: 2000,
      });
      assert.equal(reads, 1);
    } finally {
      db.prepare = prepare;
    }
  }));
