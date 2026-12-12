import assert from "node:assert/strict";
import test from "node:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import type { WebOrderRecord } from "@gastronomy/contracts";
import { calculateHalfAndHalfBase } from "@gastronomy/domain";
import { SqliteGastronomyRepository } from "./sqlite-repository";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";

function fixture(
  run: (repo: SqliteGastronomyRepository, path: string) => void,
) {
  const path = join(tmpdir(), `web-commerce-configured-${randomUUID()}.sqlite`);
  const repo = new SqliteGastronomyRepository(path, {
    adminPin: "2468",
    seedStarterCatalog: true,
  });
  repo.db
    .prepare("UPDATE users SET must_change_pin=0 WHERE id='user-admin'")
    .run();
  try {
    run(repo, path);
  } finally {
    if (repo.db.open) repo.close();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
}

function webRecord(
  id: string,
  items: WebOrderRecord["submission"]["items"],
  sequence = 1,
): WebOrderRecord {
  return {
    id,
    reference: `WEB-${sequence}`,
    storeId: "store-composition",
    siteId: "site-test",
    sequence,
    createdAt: new Date().toISOString(),
    receivedAt: null,
    status: "PENDING_CONFIRMATION",
    paymentStatus: "UNVERIFIED",
    quotedTotalMinor: items.reduce(
      (sum, item) => sum + item.unitPriceMinor * item.quantity,
      0,
    ),
    submission: {
      schemaVersion: 1,
      currency: "ARS",
      customer: { name: "Prueba", phone: "1123456789" },
      fulfillment: { type: "TAKEAWAY" },
      items,
      deliveryFeeMinor: 0,
      paymentMethod: "CASH",
    },
  };
}

function price(
  repo: SqliteGastronomyRepository,
  productId: string,
  code: string,
): number {
  return Number(
    (
      repo.db
        .prepare(
          `SELECT pp.amount_minor FROM product_prices pp JOIN price_lists pl ON pl.id=pp.price_list_id
    WHERE pp.product_id=? AND pl.code=? AND pl.active=1`,
        )
        .get(productId, code) as { amount_minor: number }
    ).amount_minor,
  );
}

function insertCombo(
  repo: SqliteGastronomyRepository,
  id: string,
  categoryId: string,
  slot: { id: string; name: string; quantity: number; productIds: string[] },
) {
  const timestamp = new Date().toISOString();
  repo.db
    .prepare(
      `INSERT INTO products(id,category_id,name,created_at,updated_at,combo_definition_json,web_published)
    VALUES(?,?,?, ?,?,?,1)`,
    )
    .run(
      id,
      categoryId,
      "Combo prueba",
      timestamp,
      timestamp,
      JSON.stringify({ slots: [slot] }),
    );
  for (const code of ["TAKEAWAY", "DELIVERY"]) {
    repo.db
      .prepare(
        `INSERT INTO product_prices(product_id,price_list_id,amount_minor,updated_at)
      SELECT ?,id,1500,? FROM price_lists WHERE code=?`,
      )
      .run(id, timestamp, code);
  }
}

test("web snapshot exposes half groups and only combos with published sellable choices", () =>
  fixture((repo) => {
    const first = "starter-muzza-grande",
      second = "starter-napo-grande",
      drink = "starter-gaseosa";
    const category = (
      repo.db
        .prepare("SELECT category_id FROM products WHERE id=?")
        .get(first) as { category_id: string }
    ).category_id;
    assert.equal(
      (
        repo.db
          .prepare("SELECT category_id FROM products WHERE id=?")
          .get(second) as { category_id: string }
      ).category_id,
      category,
    );
    const beforeGroups = repo.getWebCommerceCatalogRevision();
    repo.db
      .prepare(
        "UPDATE categories SET half_and_half_groups_json=?,default_half_and_half_group_id=? WHERE id=?",
      )
      .run(
        JSON.stringify([
          {
            id: "web-pizza-group",
            name: "Pizzas",
            pricingMode: "MOST_EXPENSIVE",
          },
        ]),
        "web-pizza-group",
        category,
      );
    assert.equal(repo.getWebCommerceCatalogRevision(), beforeGroups + 1);
    repo.db
      .prepare(
        "UPDATE products SET half_and_half_group_override=NULL WHERE id IN (?,?)",
      )
      .run(first, second);
    repo.setWebPublication({ productId: first, enabled: true });
    repo.setWebPublication({ productId: second, enabled: true });
    const halfOne = repo
      .getWebCommerceCatalogSnapshot()
      .products.find((product) => product.productRef === first)!;
    const halfTwo = repo
      .getWebCommerceCatalogSnapshot()
      .products.find((product) => product.productRef === second)!;
    assert.equal(halfOne.half?.pricing, "MOST_EXPENSIVE");
    assert.match(halfOne.half!.groupRef, /^half-[a-f0-9]{40}$/);
    assert.equal(halfOne.half?.groupRef, halfTwo.half?.groupRef);
    const beforePricing = repo.getWebCommerceCatalogRevision();
    repo.db
      .prepare("UPDATE categories SET half_and_half_groups_json=? WHERE id=?")
      .run(
        JSON.stringify([
          {
            id: "web-pizza-group",
            name: "Pizzas",
            pricingMode: "HALF_PLUS_HALF",
          },
        ]),
        category,
      );
    assert.equal(repo.getWebCommerceCatalogRevision(), beforePricing + 1);
    const app = repo.getSettings();
    const beforeGlobal = repo.getWebCommerceCatalogRevision();
    repo.db
      .prepare("UPDATE settings SET value_json=? WHERE key='app'")
      .run(
        JSON.stringify({ ...app, halfAndHalfEnabled: !app.halfAndHalfEnabled }),
      );
    assert.equal(repo.getWebCommerceCatalogRevision(), beforeGlobal + 1);
    repo.db
      .prepare("UPDATE settings SET value_json=? WHERE key='app'")
      .run(JSON.stringify(app));

    const comboId = "qa-web-combo";
    const categoryRow = repo.db
      .prepare("SELECT category_id FROM products WHERE id=?")
      .get(drink) as { category_id: string };
    insertCombo(repo, comboId, categoryRow.category_id, {
      id: "drink",
      name: "Bebida",
      quantity: 1,
      productIds: [drink],
    });
    // The combo itself is published, but its only allowed component is not.
    assert.ok(
      !repo
        .getWebCommerceCatalogSnapshot()
        .products.some((product) => product.productRef === comboId),
    );
    repo.setWebPublication({ productId: drink, enabled: true });
    let combo = repo
      .getWebCommerceCatalogSnapshot()
      .products.find((product) => product.productRef === comboId)!;
    assert.deepEqual(combo.comboSlots, [
      { id: "drink", name: "Bebida", quantity: 1, productRefs: [drink] },
    ]);
    const comboRevision = repo.getWebCommerceCatalogRevision();
    repo.db
      .prepare("UPDATE products SET combo_definition_json=? WHERE id=?")
      .run(
        JSON.stringify({
          slots: [
            {
              id: "drink",
              name: "Bebida grande",
              quantity: 1,
              productIds: [drink],
            },
          ],
        }),
        comboId,
      );
    assert.equal(repo.getWebCommerceCatalogRevision(), comboRevision + 1);
    repo.setWebSnooze({ productId: drink, paused: true });
    assert.ok(
      !repo
        .getWebCommerceCatalogSnapshot()
        .products.some((product) => product.productRef === comboId),
    );
    repo.setWebSnooze({ productId: drink, paused: false });
    repo.setWebSnooze({ productId: comboId, paused: true });
    assert.ok(
      !repo
        .getWebCommerceCatalogSnapshot()
        .products.some((product) => product.productRef === comboId),
    );
  }));

test("new combo configuration requires explicit web republishing", () =>
  fixture((repo) => {
    const productId = "starter-napo-grande";
    repo.setWebPublication({ productId, enabled: true });
    repo.configureProductCombo({
      productId,
      definition: {
        slots: [
          {
            id: "drink",
            name: "Bebida",
            quantity: 1,
            productIds: ["starter-gaseosa"],
          },
        ],
      },
      reason: "Publicar como combo",
      authorizerPin: "2468",
    });
    assert.equal(
      repo.bootstrap().products.find((product) => product.id === productId)
        ?.webPublished,
      false,
    );
    assert.ok(
      !repo
        .getWebCommerceCatalogSnapshot()
        .products.some((product) => product.productRef === productId),
    );
    repo.setWebPublication({ productId, enabled: true });
    assert.ok(
      !repo
        .getWebCommerceCatalogSnapshot()
        .products.some((product) => product.productRef === productId),
    );
    repo.setWebPublication({ productId: "starter-gaseosa", enabled: true });
    assert.ok(
      repo
        .getWebCommerceCatalogSnapshot()
        .products.some((product) => product.productRef === productId),
    );
  }));

test("upgrading existing database unpublishes legacy combos", () =>
  fixture((repo, path) => {
    const comboId = "starter-napo-grande";
    repo.db
      .exec(`DROP TRIGGER IF EXISTS web_catalog_revision_half_groups_update;
    DROP TRIGGER IF EXISTS web_catalog_revision_half_settings_update;`);
    rewindPurchaseTestSchema(repo.db, 63);
    repo.db
      .prepare("UPDATE products SET combo_definition_json=? WHERE id=?")
      .run(
        JSON.stringify({
          slots: [
            {
              id: "slot",
              name: "Opción",
              quantity: 1,
              productIds: ["starter-gaseosa"],
            },
          ],
        }),
        comboId,
      );
    repo.db
      .prepare("UPDATE products SET web_published=1 WHERE id=?")
      .run(comboId);
    repo.close();
    const upgraded = new SqliteGastronomyRepository(path, { adminPin: "2468" });
    try {
      assert.equal(
        (
          upgraded.db
            .prepare("SELECT web_published FROM products WHERE id=?")
            .get(comboId) as { web_published: number }
        ).web_published,
        0,
      );
    } finally {
      upgraded.close();
    }
  }));

test("web order validates and confirms current half and combo choices with POS prices and stock", () =>
  fixture((repo) => {
    const first = "starter-muzza-grande",
      second = "starter-napo-grande",
      drink = "starter-gaseosa",
      comboId = "qa-web-order-combo";
    const pizzaCategory = (
      repo.db
        .prepare("SELECT category_id FROM products WHERE id=?")
        .get(first) as { category_id: string }
    ).category_id;
    repo.db
      .prepare(
        "UPDATE categories SET half_and_half_groups_json=?,default_half_and_half_group_id=?,stock_control_enabled=1 WHERE id=?",
      )
      .run(
        JSON.stringify([
          {
            id: "web-pizza-group",
            name: "Pizzas",
            pricingMode: "HALF_PLUS_HALF",
          },
        ]),
        "web-pizza-group",
        pizzaCategory,
      );
    repo.db
      .prepare(
        "UPDATE products SET half_and_half_group_override=NULL WHERE id IN (?,?)",
      )
      .run(first, second);
    repo.db
      .prepare("UPDATE products SET stock_minor=1000 WHERE id IN (?,?,?)")
      .run(first, second, drink);
    const drinkCategory = (
      repo.db
        .prepare("SELECT category_id FROM products WHERE id=?")
        .get(drink) as { category_id: string }
    ).category_id;
    repo.db
      .prepare("UPDATE categories SET stock_control_enabled=1 WHERE id=?")
      .run(drinkCategory);
    const settings = repo.getSettings();
    repo.db
      .prepare("UPDATE settings SET value_json=? WHERE key='app'")
      .run(JSON.stringify({ ...settings, stockEnabled: true }));
    repo.setWebPublication({ productId: first, enabled: true });
    repo.setWebPublication({ productId: second, enabled: true });
    repo.setWebPublication({ productId: drink, enabled: true });
    insertCombo(repo, comboId, drinkCategory, {
      id: "drink-slot",
      name: "Bebida",
      quantity: 1,
      productIds: [drink],
    });
    repo.setWebPublication({ productId: comboId, enabled: true });
    repo.openCashSession({ openingAmountMinor: 0 });

    const halfPrice = calculateHalfAndHalfBase(
      price(repo, first, "TAKEAWAY"),
      price(repo, second, "TAKEAWAY"),
      "HALF_PLUS_HALF",
    );
    const comboPrice = price(repo, comboId, "TAKEAWAY");
    const id = randomUUID();
    const incoming = webRecord(id, [
      {
        productRef: first,
        secondHalfRef: second,
        name: "Mitad y mitad",
        quantity: 1,
        unitPriceMinor: halfPrice,
      },
      {
        productRef: comboId,
        selections: [{ slotId: "drink-slot", productId: drink }],
        name: "Combo",
        quantity: 1,
        unitPriceMinor: comboPrice,
      },
    ]);
    repo.ingestWebOrder("store-composition", incoming);
    const entry = repo
      .listWebOrders("store-composition")
      .find((row) => row.original.id === id)!;
    assert.equal(entry.draft.items[0]?.secondHalfRef, second);
    assert.deepEqual(entry.draft.items[1]?.selections, [
      { slotId: "drink-slot", productId: drink },
    ]);
    const confirmed = repo.confirmWebOrder("store-composition", {
      id,
      revision: entry.revision,
      expectedTotalMinor: halfPrice + comboPrice,
    });
    assert.equal(confirmed.order.totalMinor, halfPrice + comboPrice);
    assert.equal(
      confirmed.order.items.some((item) =>
        item.productNameSnapshot.includes("mitad y mitad"),
      ),
      true,
    );
    assert.equal(
      confirmed.order.items.some((item) => item.comboComponents?.length),
      true,
    );
    const stocks = repo.db
      .prepare(
        "SELECT id,stock_minor FROM products WHERE id IN (?,?,?) ORDER BY id",
      )
      .all(first, second, drink) as Array<{ id: string; stock_minor: number }>;
    assert.deepEqual(
      Object.fromEntries(stocks.map((row) => [row.id, row.stock_minor])),
      { [first]: 500, [second]: 500, [drink]: 0 },
    );
  }));

test("saved web composition is revalidated when an alternative is unpublished", () =>
  fixture((repo) => {
    const first = "starter-muzza-grande",
      second = "starter-napo-grande";
    const category = (
      repo.db
        .prepare("SELECT category_id FROM products WHERE id=?")
        .get(first) as { category_id: string }
    ).category_id;
    repo.db
      .prepare(
        "UPDATE categories SET half_and_half_groups_json=?,default_half_and_half_group_id=? WHERE id=?",
      )
      .run(
        JSON.stringify([{ id: "web-pizza-group", name: "Pizzas" }]),
        "web-pizza-group",
        category,
      );
    repo.db
      .prepare(
        "UPDATE products SET half_and_half_group_override=NULL WHERE id IN (?,?)",
      )
      .run(first, second);
    repo.setWebPublication({ productId: first, enabled: true });
    repo.setWebPublication({ productId: second, enabled: true });
    const amount = calculateHalfAndHalfBase(
      price(repo, first, "TAKEAWAY"),
      price(repo, second, "TAKEAWAY"),
      "HALF_PLUS_HALF",
    );
    const id = randomUUID();
    repo.ingestWebOrder(
      "store-composition",
      webRecord(id, [
        {
          productRef: first,
          secondHalfRef: second,
          name: "Mitad",
          quantity: 1,
          unitPriceMinor: amount,
        },
      ]),
    );
    const entry = repo.listWebOrders("store-composition")[0]!;
    repo.saveWebOrderDraft("store-composition", {
      id,
      revision: entry.revision,
      draft: entry.draft,
    });
    repo.setWebPublication({ productId: second, enabled: false });
    repo.openCashSession({ openingAmountMinor: 0 });
    assert.throws(
      () =>
        repo.confirmWebOrder("store-composition", {
          id,
          revision: entry.revision + 1,
          expectedTotalMinor: amount,
        }),
      /publicadas|disponibles|grupo/i,
    );
    assert.equal(
      repo
        .listWebOrders("store-composition")
        .find((row) => row.original.id === id)?.status,
      "PENDING",
    );
  }));
