import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { WebOrderRecord } from "@gastronomy/contracts";
import { SqliteGastronomyRepository } from "./sqlite-repository";
import { configuredTestRepository } from "./configured-test-repository";

const runSameCashRush = () => {
  const dir = mkdtempSync(join(tmpdir(), "web-commerce-rush-"));
  const repo = configuredTestRepository(join(dir, "rush.sqlite"), {
    adminPin: "2468",
    seedStarterCatalog: true,
  });
  try {
    const productId = "starter-muzza-grande";
    const cashSession = repo.openCashSession({ openingAmountMinor: 100_000 });
    repo.saveSettings({ ...repo.getSettings(), stockEnabled: true });
    const prices = repo.db
      .prepare(
        `
      SELECT pl.code, pp.amount_minor AS amountMinor
      FROM product_prices pp JOIN price_lists pl ON pl.id=pp.price_list_id
      WHERE pp.product_id=?
    `,
      )
      .all(productId) as Array<{ code: string; amountMinor: number }>;
    const priceByCode = new Map(
      prices.map((row) => [row.code, Number(row.amountMinor)]),
    );
    const salonPrice = priceByCode.get("SALON")!;
    const takeawayPrice = priceByCode.get("TAKEAWAY")!;
    assert.ok(salonPrice > 0 && takeawayPrice > 0);
    repo.setWebPublication({ productId, enabled: true });

    repo.db
      .prepare(
        "UPDATE categories SET stock_control_enabled=1 WHERE id=(SELECT category_id FROM products WHERE id=?)",
      )
      .run(productId);
    repo.db
      .prepare("UPDATE products SET stock_minor=31000 WHERE id=?")
      .run(productId);
    const stock = () =>
      Number(
        (
          repo.db
            .prepare("SELECT stock_minor FROM products WHERE id=?")
            .get(productId) as { stock_minor: number }
        ).stock_minor,
      );
    assert.equal(stock(), 31_000);

    const sellInSalon = (index: number) => {
      const table = repo.ensureTable(700 + index);
      const draft = repo.createOrder({ type: "DINE_IN", tableId: table.id });
      repo.addOrderItem({ orderId: draft.id, productId, quantity: 1 });
      const input = {
        orderId: draft.id,
        idempotencyKey: `rush-salon-confirm-${String(index).padStart(2, "0")}`,
        terminalId: "rush-shared-cash",
      };
      const first = repo.confirmOrder(input);
      assert.deepEqual(
        repo.confirmOrder(input),
        first,
        "retrying a salon confirmation is idempotent",
      );
      return first;
    };
    const sellAtCounter = (index: number) => {
      const draft = repo.createOrder({
        type: "TAKEAWAY",
        customerName: `Mostrador ${index}`,
        customerPhone: "1112345678",
      });
      repo.addOrderItem({ orderId: draft.id, productId, quantity: 1 });
      const input = {
        orderId: draft.id,
        idempotencyKey: `rush-counter-confirm-${String(index).padStart(2, "0")}`,
        terminalId: "rush-shared-cash",
      };
      const first = repo.confirmOrder(input);
      assert.deepEqual(
        repo.confirmOrder(input),
        first,
        "retrying a counter confirmation is idempotent",
      );
      return first;
    };

    const salonSales = Array.from({ length: 10 }, (_, i) => sellInSalon(i + 1));
    const counterSales = Array.from({ length: 10 }, (_, i) =>
      sellAtCounter(i + 1),
    );
    assert.equal(
      stock(),
      11_000,
      "salon and counter share and deplete the same product stock",
    );

    const makeWebRecord = (sequence: number): WebOrderRecord => ({
      id: `rush-web-${String(sequence).padStart(3, "0")}`,
      reference: `WEB-RUSH-${sequence}`,
      storeId: "rush-store",
      siteId: "rush-site",
      sequence,
      createdAt: new Date(Date.UTC(2026, 11, 12, 12, sequence)).toISOString(),
      receivedAt: null,
      status: "PENDING_CONFIRMATION",
      paymentStatus: "UNVERIFIED",
      quotedTotalMinor: takeawayPrice,
      submission: {
        schemaVersion: 1,
        currency: "ARS",
        customer: { name: `Web QA ${sequence}`, phone: "1112345678" },
        fulfillment: { type: "TAKEAWAY" },
        items: [
          {
            productRef: productId,
            name: "Pizza de prueba",
            quantity: 1,
            unitPriceMinor: takeawayPrice,
          },
        ],
        deliveryFeeMinor: 0,
        paymentMethod: "CASH",
      },
    });
    const confirmWeb = (incoming: WebOrderRecord) => {
      repo.ingestWebOrder("rush-store", incoming);
      repo.ingestWebOrder("rush-store", incoming); // duplicate delivery is a no-op
      const entry = repo
        .listWebOrders("rush-store")
        .find((row) => row.original.id === incoming.id)!;
      const input = {
        id: incoming.id,
        revision: entry.revision,
        expectedTotalMinor: takeawayPrice,
      };
      const first = repo.confirmWebOrder("rush-store", input);
      assert.equal(first.created, true);
      const retry = repo.confirmWebOrder("rush-store", input);
      assert.equal(
        retry.created,
        false,
        "a repeated web confirmation returns the existing POS order",
      );
      assert.equal(retry.order.id, first.order.id);
      return first.order;
    };

    const webSales = Array.from({ length: 10 }, (_, i) =>
      confirmWeb(makeWebRecord(i + 1)),
    );
    assert.equal(
      stock(),
      1_000,
      "the shared stock reaches its final sellable unit",
    );
    const lastUnit = confirmWeb(makeWebRecord(11));
    assert.ok(lastUnit.id);
    assert.equal(stock(), 0);

    // Insufficient stock must roll back the entire web-confirm transaction: no POS order,
    // no stock change, no inbox confirmation and no outbound success update.
    const insufficient = makeWebRecord(12);
    repo.ingestWebOrder("rush-store", insufficient);
    const failedEntry = repo
      .listWebOrders("rush-store")
      .find((row) => row.original.id === insufficient.id)!;
    const orderCountBeforeFailure = Number(
      (
        repo.db.prepare("SELECT COUNT(*) AS n FROM orders").get() as {
          n: number;
        }
      ).n,
    );
    assert.throws(
      () =>
        repo.confirmWebOrder("rush-store", {
          id: insufficient.id,
          revision: failedEntry.revision,
          expectedTotalMinor: takeawayPrice,
        }),
      /stock insuficiente/i,
    );
    assert.equal(stock(), 0);
    assert.equal(
      Number(
        (
          repo.db.prepare("SELECT COUNT(*) AS n FROM orders").get() as {
            n: number;
          }
        ).n,
      ),
      orderCountBeforeFailure,
    );
    assert.equal(
      repo
        .listWebOrders("rush-store")
        .find((row) => row.original.id === insufficient.id)?.status,
      "PENDING",
    );

    const confirmedOrders = repo.db
      .prepare(
        "SELECT id,type,total_minor,cash_session_created_id,lifecycle_status FROM orders WHERE lifecycle_status='CONFIRMED'",
      )
      .all() as Array<{
      id: string;
      type: string;
      total_minor: number;
      cash_session_created_id: string;
      lifecycle_status: string;
    }>;
    assert.equal(
      confirmedOrders.length,
      31,
      "10 salon + 10 counter + 11 unique web orders; retries create no duplicates",
    );
    assert.ok(
      confirmedOrders.every(
        (order) => order.cash_session_created_id === cashSession.id,
      ),
      "all channels settle into the same open cash session",
    );
    assert.equal(
      confirmedOrders.filter((order) => order.type === "DINE_IN").length,
      10,
    );
    assert.equal(
      confirmedOrders.filter((order) => order.type === "TAKEAWAY").length,
      21,
    );
    assert.equal(
      confirmedOrders.reduce(
        (sum, order) => sum + Number(order.total_minor),
        0,
      ),
      10 * salonPrice + 21 * takeawayPrice,
    );
    assert.equal(
      Number(
        (
          repo.db.prepare("SELECT COUNT(*) AS n FROM payments").get() as {
            n: number;
          }
        ).n,
      ),
      0,
      "web confirmations remain unpaid requests",
    );

    const pendingUpdates = repo.getWebOrderUpdates("rush-store");
    assert.equal(pendingUpdates.length, 11);
    assert.ok(
      pendingUpdates.every(
        (update) =>
          update.status === "CONFIRMED" && update.totalMinor === takeawayPrice,
      ),
    );
    assert.ok(
      !pendingUpdates.some((update) => update.id === insufficient.id),
      "failed confirmation creates no success outbox message",
    );
    repo.markWebOrderUpdatesSent(
      "rush-store",
      pendingUpdates.map((update) => update.id),
    );
    assert.deepEqual(
      repo.getWebOrderUpdates("rush-store"),
      [],
      "delivered status outbox drains without duplicate messages",
    );
    assert.equal(
      Number(
        (
          repo.db
            .prepare(
              "SELECT COUNT(*) AS n FROM web_order_inbox WHERE store_id='rush-store' AND status='CONFIRMED'",
            )
            .get() as { n: number }
        ).n,
      ),
      11,
    );
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
};

test(
  "same-cash rush mixes salon, counter and web orders through the last stock unit",
  runSameCashRush,
);
