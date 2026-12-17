import type Database from "better-sqlite3-multiple-ciphers";
import type { FinanceReportDto, IngredientDto, RecipeIngredientDto } from "@gastronomy/contracts";
import { calculateIngredientRecipeCost, createRecipeCostCalculator } from "@gastronomy/domain";

type Db = InstanceType<typeof Database>;
type ProductCost = FinanceReportDto["productCosts"][number];
type Cost = Pick<ProductCost, "unitCostMinor" | "source">;
type ProductRow = {
  productId: string;
  productName: string;
  recipe: string | null;
  manualCost: number | null;
};

const productCostSql = `SELECT p.id AS productId, p.name AS productName,
    r.items_json AS recipe, m.unit_cost_minor AS manualCost
  FROM products p
  LEFT JOIN product_cost_recipes r ON r.product_id = p.id AND r.enabled = 1
  LEFT JOIN finance_product_costs m ON m.product_id = p.id`;

export function readIngredients(db: Db, ids?: readonly string[]): IngredientDto[] {
  const sql = `SELECT id, name, presentation, base_unit AS baseUnit,
      presentation_quantity_micros AS presentationQuantityMicros,
      presentation_cost_minor AS presentationCostMinor
    FROM ingredients`;
  // A single bound list also handles a large union of ingredients across recipes.
  if (ids) {
    return db
      .prepare(sql + " WHERE id IN (SELECT value FROM json_each(?))")
      .all(JSON.stringify(ids)) as IngredientDto[];
  }
  return db.prepare(sql + " ORDER BY name COLLATE NOCASE, id").all() as IngredientDto[];
}

function recipeItems(json: string): RecipeIngredientDto[] {
  return JSON.parse(json) as RecipeIngredientDto[];
}

/** Runs inside the ingredient edit transaction: any invalid total rolls back the edit. */
export function validateAffectedRecipes(db: Db, ingredientId: string): void {
  const rows = db
    .prepare(
      `
    SELECT items_json FROM product_cost_recipes
    WHERE enabled = 1 AND EXISTS (
      SELECT 1 FROM json_each(items_json) WHERE json_extract(value, '$.ingredientId') = ?
    )`,
    )
    .all(ingredientId) as { items_json: string }[];
  if (!rows.length) return;

  const recipes = rows.map((row) => recipeItems(row.items_json));
  const ids = new Set<string>();
  for (const items of recipes) {
    for (const item of items) ids.add(item.ingredientId);
  }
  const calculate = createRecipeCostCalculator(readIngredients(db, [...ids]));
  for (const items of recipes) calculate(items);
}

function resolveCost(
  row: ProductRow,
  recipeCost: (items: RecipeIngredientDto[]) => number,
  purchaseCost: (id: string) => number | undefined,
): Cost {
  if (row.recipe !== null)
    return { unitCostMinor: recipeCost(recipeItems(row.recipe)), source: "RECIPE" };
  if (row.manualCost !== null) return { unitCostMinor: row.manualCost, source: "MANUAL" };
  const cost = purchaseCost(row.productId);
  return cost === undefined
    ? { unitCostMinor: null, source: "UNKNOWN" }
    : { unitCostMinor: cost, source: "PURCHASE" };
}

/** For order lines, avoid reading the whole catalog or ranking every purchase. */
export function currentProductCost(db: Db, productId: string): Cost {
  const product = db.prepare(productCostSql + " WHERE p.id = ?").get(productId) as
    ProductRow | undefined;
  if (!product) return { unitCostMinor: null, source: "UNKNOWN" };
  return resolveCost(
    product,
    (items) =>
      calculateIngredientRecipeCost(
        items,
        readIngredients(
          db,
          items.map((i) => i.ingredientId),
        ),
      ),
    (id) => {
      const purchase = db
        .prepare(
          `SELECT COALESCE((SELECT c.corrected_unit_cost_minor FROM purchase_item_cost_corrections c
          WHERE c.purchase_item_id = pi.id ORDER BY c.purchase_revision DESC LIMIT 1), pi.unit_cost_minor) AS unit_cost_minor
         FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id
         LEFT JOIN (SELECT purchase_item_id,corrected_product_id FROM purchase_item_product_corrections c
           WHERE purchase_revision=(SELECT MAX(c2.purchase_revision) FROM purchase_item_product_corrections c2 WHERE c2.purchase_item_id=c.purchase_item_id)) pc ON pc.purchase_item_id=pi.id
      WHERE COALESCE(pc.corrected_product_id,pi.product_id) = ? AND p.cancelled_at IS NULL
      ORDER BY p.created_at DESC, pi.rowid DESC LIMIT 1`,
        )
        .get(id) as { unit_cost_minor: number } | undefined;
      return purchase?.unit_cost_minor;
    },
  );
}

function latestPurchaseCosts(db: Db): Map<string, number> {
  const rows = db
    .prepare(
      `WITH latest_pc AS (
          SELECT purchase_item_id, corrected_product_id
          FROM (
            SELECT purchase_item_id, corrected_product_id,
              ROW_NUMBER() OVER (PARTITION BY purchase_item_id ORDER BY purchase_revision DESC) AS rn
            FROM purchase_item_product_corrections
          )
          WHERE rn = 1
        ),
        latest_cc AS (
          SELECT purchase_item_id, corrected_unit_cost_minor
          FROM (
            SELECT purchase_item_id, corrected_unit_cost_minor,
              ROW_NUMBER() OVER (PARTITION BY purchase_item_id ORDER BY purchase_revision DESC) AS rn
            FROM purchase_item_cost_corrections
          )
          WHERE rn = 1
        ),
        ranked AS (
          SELECT COALESCE(pc.corrected_product_id, pi.product_id) AS product_id,
            COALESCE(cc.corrected_unit_cost_minor, pi.unit_cost_minor) AS unit_cost_minor,
            ROW_NUMBER() OVER (
              PARTITION BY COALESCE(pc.corrected_product_id, pi.product_id)
              ORDER BY p.created_at DESC, pi.rowid DESC
            ) AS rn
          FROM purchase_items pi
          JOIN purchases p ON p.id = pi.purchase_id
          LEFT JOIN latest_pc pc ON pc.purchase_item_id = pi.id
          LEFT JOIN latest_cc cc ON cc.purchase_item_id = pi.id
          WHERE p.cancelled_at IS NULL
        )
        SELECT product_id, unit_cost_minor FROM ranked WHERE rn = 1`,
    )
    .all() as { product_id: string; unit_cost_minor: number }[];
  return new Map(rows.map((row) => [row.product_id, row.unit_cost_minor]));
}

export function readProductCosts(db: Db, scope: "all" | "active"): ProductCost[] {
  const where = scope === "active" ? " WHERE p.active = 1" : "";
  const rows = db
    .prepare(productCostSql + where + " ORDER BY p.name COLLATE NOCASE")
    .all() as ProductRow[];

  // These indexes are lazy and local to this read. A purchase or a price change
  // must be visible on the very next request.
  let calculate: ReturnType<typeof createRecipeCostCalculator> | undefined;
  let purchases: Map<string, number> | undefined;
  const recipeCost = (items: RecipeIngredientDto[]) => {
    calculate ??= createRecipeCostCalculator(readIngredients(db));
    return calculate(items);
  };
  const purchaseCost = (id: string) => {
    purchases ??= latestPurchaseCosts(db);
    return purchases.get(id);
  };
  return rows.map((row) => ({
    productId: row.productId,
    productName: row.productName,
    ...resolveCost(row, recipeCost, purchaseCost),
  }));
}
