import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { configuredTestRepository } from "./configured-test-repository";

const ingredientCount = 500;
const recipeCount = 1_500;
const warmup = 3;
const samples = 20;

function measure(operation: (index: number) => void) {
  const durations: number[] = [];
  for (let i = 0; i < warmup + samples; i++) {
    const start = performance.now();
    operation(i);
    if (i >= warmup) durations.push(performance.now() - start);
  }
  durations.sort((a, b) => a - b);
  const percentile = (p: number) => Number(durations[Math.ceil(samples * p) - 1]!.toFixed(2));
  return { p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

const repo = configuredTestRepository(":memory:", { seedStarterCatalog: true });
try {
  // Seed directly, but measure only the same calls as the POS.
  const { db } = repo;
  const product = db.prepare(`INSERT INTO products (id, category_id, name, created_at, updated_at)
    SELECT ?, category_id, ?, created_at, updated_at FROM products WHERE id = 'starter-muzza-grande'`);
  const ingredient = db.prepare(`INSERT INTO ingredients
    (id, name, presentation, base_unit, presentation_quantity_micros, presentation_cost_minor, created_at, updated_at)
    VALUES (?, ?, 'Bolsa', 'KG', 1000000, ?, '2026-12-01', '2026-12-01')`);
  const recipe =
    db.prepare(`INSERT INTO product_cost_recipes (product_id, enabled, items_json, updated_at)
    VALUES (?, 1, ?, '2026-12-01')`);
  let expected = 0;
  db.transaction(() => {
    for (let j = 0; j < ingredientCount; j++) {
      ingredient.run("i" + j, "Ingrediente " + j, 1000 + j * 10);
    }
    for (let i = 1; i <= recipeCount; i++) {
      product.run("r" + i, "Pizza " + i);
      const indices = [0, ...[0, 1, 2, 3].map((k) => 1 + ((i + k) % (ingredientCount - 1)))];
      const items = indices.map((j) => ({ ingredientId: "i" + j, quantityMicros: 100_000 }));
      recipe.run("r" + i, JSON.stringify(items));
      // 100 g of each ingredient, whose price is (1000 + j * 10) per kg.
      expected += indices.reduce((sum, j) => sum + 100 + j, 0);
    }
  })();
  const list = () => repo.getFinanceProductCosts().filter((row) => row.source === "RECIPE");
  const total = (rows: ReturnType<typeof list>) =>
    rows.reduce((sum, row) => sum + row.unitCostMinor!, 0);
  const edit = (cost: number) =>
    repo.saveIngredient({
      ingredientId: "i0",
      name: "Ingrediente 0",
      presentation: "Bolsa",
      baseUnit: "KG",
      presentationQuantityMicros: 1_000_000,
      presentationCostMinor: cost,
    });
  const before = list();
  assert.equal(before.length, recipeCount);
  assert.equal(total(before), expected);
  const listing = measure(list);
  const editing = measure((i) => edit((warmup + samples - i) % 2 ? 2000 : 1000));
  assert.equal(total(list()), expected + recipeCount * 100);
  edit(1000);
  assert.deepEqual(list(), before);
  console.log(JSON.stringify({ ingredientCount, recipeCount, samples, listing, editing }, null, 2));
} finally {
  repo.close();
}
