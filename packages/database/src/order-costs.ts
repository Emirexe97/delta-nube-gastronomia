import type Database from "better-sqlite3-multiple-ciphers";
import type { OrderComboComponentDto } from "@gastronomy/contracts";
import { calculateOrderItemCost } from "@gastronomy/domain";
import { currentProductCost } from "./product-costs";

type Db = InstanceType<typeof Database>;
type Cost = ReturnType<typeof currentProductCost>;
type PendingLine = {
  id: string;
  product_id: string | null;
  quantity: number;
  combo_components_json: string | null;
  captured_quantity: number | null;
};

/** Called in the order transaction. Never reprice a previously captured line. */
export function snapshotOrderCosts(db: Db, orderId: string, capturedAt: string): void {
  const lines = db
    .prepare(
      `
    SELECT i.id, i.product_id, i.quantity, i.combo_components_json, c.quantity AS captured_quantity
    FROM order_items i
    LEFT JOIN finance_order_item_costs c ON c.order_item_id = i.id
    WHERE i.order_id = ? AND (c.order_item_id IS NULL OR c.quantity <> i.quantity)
  `,
    )
    .all(orderId) as PendingLine[];
  if (!lines.length) return;

  const costs = new Map<string, Cost>();
  function costOf(productId: string): Cost {
    const previous = costs.get(productId);
    if (previous) return previous;
    const cost = currentProductCost(db, productId);
    costs.set(productId, cost);
    return cost;
  }

  function newLineCost(line: PendingLine) {
    const comboComponents =
      line.combo_components_json === null
        ? undefined
        : (JSON.parse(line.combo_components_json) as OrderComboComponentDto[]);
    const halves = line.product_id
      ? []
      : (db
          .prepare("SELECT product_id AS productId FROM order_item_halves WHERE order_item_id = ?")
          .all(line.id) as { productId: string }[]);
    return calculateOrderItemCost({ productId: line.product_id, halves, comboComponents }, costOf);
  }

  const insert = db.prepare(`INSERT INTO finance_order_item_costs
    (order_item_id, order_id, unit_cost_minor, quantity, total_cost_minor, source, captured_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const changeQuantity = db.prepare(`UPDATE finance_order_item_costs
    SET quantity = ?, total_cost_minor = unit_cost_minor * ?
    WHERE order_item_id = ?`);
  for (const line of lines) {
    if (line.captured_quantity !== null) {
      changeQuantity.run(line.quantity, line.quantity, line.id);
      continue;
    }
    const { unitCostMinor, source } = newLineCost(line);
    insert.run(
      line.id,
      orderId,
      unitCostMinor,
      line.quantity,
      unitCostMinor === null ? null : unitCostMinor * line.quantity,
      source,
      capturedAt,
    );
  }
}
