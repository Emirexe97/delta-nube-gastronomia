import assert from "node:assert/strict";
import test from "node:test";
import { configuredTestRepository } from "./configured-test-repository";

test("ordena todos los clientes antes de paginar, con números, tildes y faltantes", () => {
  const repo = configuredTestRepository(":memory:", {});
  try {
    for (const [index, name] of [
      "Ñandú",
      "Ángel 10",
      "Ángel 2",
      "Nora",
    ].entries()) {
      repo.createCustomer({
        name,
        phone: "115555100" + index,
        address: index === 0 ? undefined : "Calle " + index,
      });
    }
    const read = (
      column: string,
      page: number,
      direction: "ascending" | "descending",
    ) =>
      repo
        .searchCustomersPage({
          query: "",
          page,
          pageSize: 2,
          sort: { column, direction },
        })
        .items.map((row) => row.name);
    assert.deepEqual(read("name", 1, "ascending"), ["Ángel 2", "Ángel 10"]);
    assert.deepEqual(read("name", 2, "ascending"), ["Nora", "Ñandú"]);
    assert.deepEqual(read("address", 2, "descending"), ["Ángel 10", "Ñandú"]);
    const original = repo.searchCustomersPage({
      query: "",
      page: 1,
      pageSize: 2,
    });
    assert.deepEqual(
      read("unknown", 1, "descending"),
      original.items.map((row) => row.name),
    );
  } finally {
    repo.close();
  }
});

test("ordenar envíos por importe no cambia el filtro ni los totales", () => {
  const repo = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  try {
    repo.openCashSession({ openingAmountMinor: 0 });
    for (const deliveryFeeMinor of [2000, 10000, 1500]) {
      repo.createOrder({
        type: "DELIVERY",
        customerName: "Pedido de prueba",
        customerPhone: "1144444444",
        deliveryAddress: "Calle 1",
        deliveryFeeMinor,
      });
    }
    const input = { scope: "ALL", query: "prueba", pageSize: 1 } as const;
    const original = repo.getDeliveryShipments(input);
    assert.equal(original.totalCount, 3);
    const sorted = repo.getDeliveryShipments({
      ...input,
      sort: { column: "charge", direction: "descending" },
    });
    assert.equal(sorted.items[0]?.customerChargeMinor, 10000);
    assert.deepEqual(sorted.totals, original.totals);
  } finally {
    repo.close();
  }
});
