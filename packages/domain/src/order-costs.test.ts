import assert from "node:assert/strict";
import test from "node:test";
import { calculateOrderItemCost } from "./order-costs";

function costOf(productId: string) {
  if (productId === "free") return { unitCostMinor: 0, source: "MANUAL" as const };
  if (productId === "recipe") return { unitCostMinor: 501, source: "RECIPE" as const };
  return { unitCostMinor: null, source: "UNKNOWN" as const };
}

test("un producto simple conserva su fuente y un combo suma cantidades sin duplicar consultas", () => {
  assert.deepEqual(
    calculateOrderItemCost({ productId: "recipe", halves: [] }, costOf),
    costOf("recipe"),
  );
  const combo = {
    productId: "combo",
    halves: [],
    comboComponents: [
      { productId: "recipe", quantity: 2 },
      { productId: "free", quantity: 1 },
    ],
  };
  const seen: string[] = [];
  const result = calculateOrderItemCost(combo, (id) => {
    seen.push(id);
    return costOf(id);
  });
  assert.deepEqual(result, { unitCostMinor: 1002, source: "MANUAL" });
  assert.deepEqual(seen, ["recipe", "free"]);
  combo.comboComponents.push({ productId: "missing", quantity: 1 });
  assert.equal(calculateOrderItemCost(combo, costOf).unitCostMinor, null);
});

test("las mitades se promedian al centavo y requieren dos costos conocidos", () => {
  const halves = (...ids: string[]) =>
    calculateOrderItemCost(
      {
        productId: null,
        halves: ids.map((productId) => ({ productId })),
      },
      costOf,
    );
  assert.deepEqual(halves("recipe", "free"), { unitCostMinor: 251, source: "HALVES" });
  assert.equal(halves("recipe", "missing").unitCostMinor, null);
  assert.equal(halves("recipe").unitCostMinor, null);
});
