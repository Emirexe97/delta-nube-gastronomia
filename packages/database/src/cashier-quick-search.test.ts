import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { configuredTestRepository } from "./configured-test-repository";

function setup() {
  const repo = configuredTestRepository(":memory:", { adminPin: "2468", seedStarterCatalog: true });
  repo.openCashSession({ openingAmountMinor: 0 });
  const user = repo.createUser({ fullName: "Caja", roleCode: "CASHIER", pin: "1357", authorizerPin: "2468" });
  const { challengeId } = repo.createWaiterChallenge(user.id, "CASHIER");
  const { sessionToken } = repo.pairWaiterSession({ challengeId, pin: "1357" });
  return { repo, token: sessionToken };
}

test("frecuentes: unidades confirmadas recientes, sin borradores, anulados ni duplicación de mitades", () => {
  const { repo, token } = setup();
  try {
    const [a, b, c] = repo.bootstrap().products.filter(p => p.active);
    assert.ok(a && b && c);
    function order(productId: string, quantity: number, state: "confirmed" | "draft" | "cancelled" | "old") {
      const o = repo.createOrder({ type: "TAKEAWAY", customerName: "Cliente prueba", customerPhone: "1155551234" });
      repo.addOrderItem({ orderId: o.id, productId, quantity });
      if (state !== "draft") repo.confirmOrder({ orderId: o.id });
      if (state === "cancelled") repo.db.prepare("UPDATE orders SET operational_status='CANCELLED' WHERE id=?").run(o.id);
      if (state === "old") repo.db.prepare("UPDATE orders SET created_at='2000-01-01T00:00:00.000Z' WHERE id=?").run(o.id);
      return o.id;
    }
    order(a.id, 3, "confirmed");
    order(b.id, 2, "confirmed");
    order(c.id, 40, "draft");
    order(c.id, 40, "cancelled");
    order(c.id, 40, "old");
    const splitOrder = order(a.id, 2, "confirmed");
    const line = repo.db.prepare("SELECT id FROM order_items WHERE order_id=?").get(splitOrder) as { id: string };
    const half = repo.db.prepare("INSERT INTO order_item_halves(id,order_item_id,product_id,position,product_name_snapshot,price_minor_snapshot) VALUES(?,?,?,?,?,0)");
    half.run(randomUUID(), line.id, b.id, "FIRST", b.name);
    half.run(randomUUID(), line.id, c.id, "SECOND", c.name);
    const expected = [a.id, b.id, c.id];
    assert.deepEqual(repo.bootstrap().frequentProductIds, expected);
    assert.deepEqual(repo.getCashierMenu(token, 0).frequentProductIds, expected);
    assert.equal(repo.getCashierMenu(token, 1).frequentProductIds, undefined);
  } finally { repo.close(); }
});

test("caja busca nombre, dirección y teléfono normalizados sin exponer directorio ni notas", () => {
  const { repo, token } = setup();
  try {
    const c = repo.createCustomer({ name: "HÉCTOR Pérez", phone: "+54 11 5555-1234", notes: "Secreto especial",
      addresses: [{ label: "Casa", address: "Córdoba 123" }, { label: "Trabajo", address: "San Juan 456" }] });
    repo.createCustomer({ name: "Otra persona 1234", phone: "1122334455" });
    for (const q of ["hector", "cordoba", "San Juan", "+54 11 5555-1234", "1234"]) {
      const found = repo.getCashierCustomers(token, q).customers;
      assert.deepEqual(found.map(x => x.id), [c.id], q);
      assert.equal(found[0]?.addresses[0]?.label, "Casa");
      assert.equal(found[0]?.addresses[0]?.isDefault, true);
    }
    for (const q of ["", "he", "123", "Secreto especial"]) {
      assert.equal(repo.getCashierCustomers(token, q).customers.length, 0, q);
    }
    assert.equal(repo.searchCustomersPage({ query: "cordoba", page: 1, pageSize: 10 }).items[0]?.id, c.id);
    assert.throws(() => repo.getCashierCustomers("invalid", "hector"));
  } finally { repo.close(); }
});
