import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WebOrderRecord } from "@gastronomy/contracts";
import { configuredTestRepository } from "./configured-test-repository";

const arrivals = [
  ["mesa", "web", "llamada"],
  ["mesa", "llamada", "web"],
  ["web", "mesa", "llamada"],
  ["web", "llamada", "mesa"],
  ["llamada", "mesa", "web"],
  ["llamada", "web", "mesa"],
] as const;

// The POS serializes SQLite writes. Cover every arrival order without depending
// on the scheduler. The Electron test also issues the IPC calls without awaiting.
for (const [first, second, third] of arrivals) {
  test(`última unidad: ${first} → ${second} → ${third}, incluso con reintentos`, () => {
    const repo = configuredTestRepository(":memory:", {
      seedStarterCatalog: true,
    });
    try {
      repo.saveSettings({ ...repo.getSettings(), stockEnabled: true });
      const category = repo.createCategory({
        name: "Hamburguesas QA",
        stockControlEnabled: true,
      });
      const item = repo.createProduct({
        name: "Clásica QA",
        categoryId: category.id,
        stockMinor: 1000,
        prices: [],
        priceBook: { baseMinor: 650000, overrides: {} },
      });
      repo.setWebPublication({ productId: item.id, enabled: true });
      const alternative = repo.createProduct({
        name: "Doble QA",
        categoryId: category.id,
        stockMinor: 2000,
        prices: [],
        priceBook: { baseMinor: 730000, overrides: {} },
      });
      const shift = repo.openCashSession({ openingAmountMinor: 0 });
      const pair = (roleCode: "WAITER" | "CASHIER", pin: string) => {
        const user = repo.createUser({
          fullName: "QA " + roleCode,
          roleCode,
          pin,
          authorizerPin: "2468",
        });
        const { challengeId } = repo.createWaiterChallenge(user.id, roleCode);
        return repo.pairWaiterSession({ challengeId, pin }).sessionToken;
      };
      const waiter = pair("WAITER", "1357");
      const cashier = pair("CASHIER", "5731");
      const table = repo.ensureTable(42);
      const batch = {
        requestId: randomUUID(),
        tableId: table.id,
        expectedCashSessionId: shift.id,
        submittedAt: new Date().toISOString(),
        lines: [{ lineId: randomUUID(), productId: item.id, quantity: 1 }],
      };
      const { orderId } = repo.submitCashierCommand(cashier, {
        requestId: randomUUID(),
        action: "CREATE",
        type: "TAKEAWAY",
        channel: "PHONE",
      });
      repo.submitCashierCommand(cashier, {
        requestId: randomUUID(),
        action: "ADD",
        orderId,
        revision: 1,
        productId: item.id,
        quantity: 1,
      });
      repo.submitCashierCommand(cashier, {
        requestId: randomUUID(),
        action: "DETAILS",
        orderId,
        revision: 2,
        customerName: "Llamada QA",
        customerPhone: "1155550142",
      });
      const call = {
        requestId: randomUUID(),
        action: "CONFIRM",
        orderId,
        revision: 3,
        print: true,
      };
      const incoming: WebOrderRecord = {
        id: randomUUID(),
        storeId: "local-qa",
        siteId: "carta-qa",
        reference: "WEB-ULTIMA",
        sequence: 1,
        status: "PENDING_CONFIRMATION",
        paymentStatus: "UNVERIFIED",
        createdAt: new Date().toISOString(),
        receivedAt: null,
        quotedTotalMinor: 650000,
        submission: {
          schemaVersion: 1,
          currency: "ARS",
          paymentMethod: "CASH",
          deliveryFeeMinor: 0,
          customer: { name: "Web QA", phone: "1155550153" },
          fulfillment: { type: "TAKEAWAY" },
          items: [
            {
              productRef: item.id,
              name: item.name,
              quantity: 1,
              unitPriceMinor: 650000,
            },
          ],
        },
      };
      const store = incoming.storeId;
      repo.ingestWebOrder(store, incoming);
      repo.ingestWebOrder(store, incoming);
      const web = {
        id: incoming.id,
        revision: repo.listWebOrders(store)[0]!.revision,
        expectedTotalMinor: 650000,
      };
      const submit = {
        mesa: () => repo.submitWaiterBatch(waiter, batch).orderId!,
        llamada: () => repo.submitCashierCommand(cashier, call).orderId,
        web: () => repo.confirmWebOrder(store, web).order.id,
      };
      const stock = () =>
        repo.db
          .prepare("SELECT stock_minor FROM products WHERE id=?")
          .pluck()
          .get(item.id);
      assert.equal(
        stock(),
        1000,
        "ni el borrador ni el ingreso web reservan stock",
      );
      const winner = submit[first]();
      assert.ok(winner);
      assert.equal(stock(), 0);
      for (const channel of [second, third, third, second]) {
        assert.throws(
          submit[channel],
          channel === "web"
            ? /stock insuficiente/i
            : /Stock insuficiente para Clásica QA.*ofrecer Doble QA.*7\.300/,
        );
        assert.equal(stock(), 0);
      }
      assert.equal(submit[first](), winner);
      const count = (sql: string) => repo.db.prepare(sql).pluck().get();
      assert.equal(
        count("SELECT COUNT(*) FROM orders WHERE lifecycle_status='CONFIRMED'"),
        1,
      );
      assert.equal(
        count("SELECT COUNT(*) FROM orders"),
        first === "llamada" ? 1 : 2,
      );
      assert.equal(
        count("SELECT COUNT(*) FROM waiter_batches"),
        first === "mesa" ? 1 : 0,
      );
      assert.equal(
        count("SELECT COUNT(*) FROM waiter_batch_lines"),
        first === "mesa" ? 1 : 0,
      );
      assert.equal(count("SELECT COUNT(*) FROM payments"), 0);
      assert.equal(
        repo.db
          .prepare("SELECT COUNT(*) FROM print_jobs WHERE order_id IS NOT ?")
          .pluck()
          .get(winner),
        0,
      );
      assert.ok(Number(count("SELECT COUNT(*) FROM print_jobs")) <= 1);
      assert.equal(
        repo.getOrder(orderId).lifecycleStatus,
        first === "llamada" ? "CONFIRMED" : "DRAFT",
      );
      assert.equal(repo.getOrder(orderId).intake?.channel, "PHONE");
      assert.equal(repo.getOrder(orderId).items[0]?.quantity, 1);
      assert.equal(repo.listWebOrders(store).length, 1);
      assert.equal(
        repo.listWebOrders(store)[0]?.status,
        first === "web" ? "CONFIRMED" : "PENDING",
      );
      assert.equal(
        repo.getWebOrderUpdates(store).length,
        first === "web" ? 1 : 0,
      );

      const charge = {
        orderId: winner,
        cashSessionId: shift.id,
        finalStatus: "DELIVERED" as const,
        payments: [{ methodCode: "CASH", amountMinor: 650000 }],
        idempotencyKey: randomUUID(),
      };
      const receipt = repo.completeOrder(charge);
      assert.equal(receipt.payments.length, 1);
      assert.deepEqual(repo.completeOrder(charge).payments, receipt.payments);
      assert.equal(count("SELECT COUNT(*) FROM payments"), 1);
      assert.equal(stock(), 0);
      assert.equal(
        repo.db
          .prepare("SELECT stock_minor FROM products WHERE id=?")
          .pluck()
          .get(alternative.id),
        2000,
      );
      assert.deepEqual(repo.db.pragma("foreign_key_check"), []);
    } finally {
      repo.close();
    }
  });
}
