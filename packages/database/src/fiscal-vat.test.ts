import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { FiscalVatChange, FiscalVatCode } from "@gastronomy/contracts";
import { configuredTestRepository } from "./configured-test-repository";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";
import { migrations } from "./migrations";
import { readVatSnapshots } from "./fiscal-vat";

const muz = "starter-muzza-grande",
  nap = "starter-napo-grande";
const customer = {
  customerName: "Cliente de prueba",
  customerPhone: "1112345678",
};
const profile = {
  enabled: true,
  taxpayerName: "QA local",
  taxId: "30123456781",
  issuerTaxCondition: "RESPONSABLE_INSCRIPTO",
  pointOfSaleNumber: 7,
} as const;
function change(
  id: string,
  code: FiscalVatCode | null,
  previous: FiscalVatCode | null = null,
  kind: FiscalVatChange["kind"] = "PRODUCT",
): FiscalVatChange {
  return { kind, id, code, previous };
}
function fixture(t: TestContext) {
  const repo = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  t.after(() => repo.close());
  repo.saveFiscalProfile(profile);
  repo.openCashSession({ openingAmountMinor: 0 });
  const create = () => repo.createOrder({ type: "TAKEAWAY", ...customer }).id;
  const pay = (orderId: string) => {
    const { totalMinor } = repo.confirmOrder({ orderId });
    const paid = repo.payOrder({
      orderId,
      payments: [{ methodCode: "CASH", amountMinor: totalMinor }],
    });
    return {
      orderId,
      version: paid.version!,
      receiver: "CONSUMIDOR_FINAL" as const,
    };
  };
  return { repo, create, pay };
}

test("reglas explícitas, atómicas y con conflicto de edición; no se aceptan conceptos inexistentes", (t) => {
  const { repo } = fixture(t);
  assert.ok(repo.getFiscalVatRules().every((r) => r.code === null));
  const current = () =>
    repo.getFiscalVatRules().find((r) => r.id === muz)!.code;
  for (const invalid of [
    change("missing", "IVA_21"),
    change(nap, "IVA_99" as FiscalVatCode),
    change(muz, "EXEMPT"),
  ]) {
    assert.throws(() =>
      repo.saveFiscalVatRules([change(muz, "IVA_21"), invalid]),
    );
    assert.equal(current(), null);
  }
  repo.saveFiscalVatRules([change(muz, "IVA_21")]);
  assert.throws(
    () => repo.saveFiscalVatRules([change(muz, "IVA_27")]),
    /cambió/,
  );
  assert.equal(current(), "IVA_21");
  repo.saveFiscalVatRules([change(muz, null, "IVA_21")]);
  assert.equal(current(), null);
  assert.equal(
    repo.db
      .prepare(
        "SELECT COUNT(*) FROM audit_log WHERE entity_id='fiscal_vat_rules'",
      )
      .pluck()
      .get(),
    2,
  );
});

test("congela el tratamiento al cargar la línea y el extra; no fusiona dos tasas del mismo producto", (t) => {
  const { repo, create, pay } = fixture(t);
  const extra = repo.createModifier({
    groupName: "Adicionales",
    name: "Opción QA",
    priceMinor: 12100,
  });
  repo.saveFiscalVatRules([
    change(muz, "IVA_21"),
    change(extra.id, "EXEMPT", null, "MODIFIER"),
  ]);
  const orderId = create();
  repo.addOrderItem({ orderId, productId: muz });
  assert.equal(repo.addOrderItem({ orderId, productId: muz }).items.length, 1);
  repo.saveFiscalVatRules([change(muz, "IVA_10_5", "IVA_21")]);
  const changed = repo.addOrderItem({ orderId, productId: muz });
  assert.equal(changed.items.length, 2);
  repo.addOrderItemModifier({
    orderId,
    itemId: changed.items[0]!.id,
    modifierId: extra.id,
    scope: "FULL_PIZZA",
  });
  repo.applyOrderDiscount({
    orderId,
    mode: "PERCENTAGE",
    value: 10,
    reason: "QA",
    authorizerPin: "2468",
  });
  const request = pay(orderId);
  const review = repo.reviewFiscalOrder(request);
  const vat = review.vat;
  assert.ok(vat && vat.status === "CALCULATED");
  assert.deepEqual(
    vat.rates.map((r) => r.rateBps),
    [1050, 2100],
  );
  assert.equal(vat.exemptMinor, 21780);
  assert.equal(vat.totalMinor, review.amountMinor);
  assert.equal(vat.discountMinor, repo.getOrder(orderId).discountMinor);
  repo.saveFiscalVatRules([
    change(muz, "NON_TAXED", "IVA_10_5"),
    change(extra.id, null, "EXEMPT", "MODIFIER"),
  ]);
  const before = repo.db.prepare("SELECT total_changes()").pluck().get();
  assert.deepEqual(repo.reviewFiscalOrder(request), review);
  assert.equal(repo.db.prepare("SELECT total_changes()").pluck().get(), before);
  repo.saveFiscalProfile({ ...profile, issuerTaxCondition: "MONOTRIBUTO" });
  assert.deepEqual(repo.reviewFiscalOrder(request).vat, {
    status: "NOT_APPLICABLE",
  });
});

test("subir de v66 no rellena IVA de ventas históricas con el catálogo actual", (t) => {
  const { repo, create, pay } = fixture(t);
  const orderId = create();
  repo.addOrderItem({ orderId, productId: muz });
  const request = pay(orderId);
  const original = repo.getOrder(orderId);
  rewindPurchaseTestSchema(repo.db, 66);
  // Repository calls below also load the operator's permissions from the current schema.
  for (const migration of migrations.filter((m) => m.version > 66))
    repo.db.transaction(() => repo.db.exec(migration.sql))();
  repo.saveFiscalVatRules([change(muz, "IVA_21")]);
  const result = repo.reviewFiscalOrder(request);
  assert.equal(result.vat?.status, "INCOMPLETE");
  assert.equal(result.amountMinor, original.totalMinor);
  // v66 payments predate operator snapshots. Compare every historical field
  // and require the migrated order to leave that name absent.
  assert.ok(original.payments[0]?.operatorName);
  assert.deepEqual(repo.getOrder(orderId), {
    ...original,
    payments: original.payments.map(({ operatorName: _, ...payment }) => payment),
  });
  assert.deepEqual(repo.db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("combos y mitades congelan la distribución original por tratamiento y no inventan las antiguas", (t) => {
  const { repo, create, pay } = fixture(t);
  const combo = repo.createCombo({
    categoryId: "category-1",
    name: "Combo prueba IVA",
    prices: (["SALON", "TAKEAWAY", "DELIVERY"] as const).map(
      (priceListCode) => ({ priceListCode, amountMinor: 12100 }),
    ),
    definition: {
      slots: [
        { id: "a", name: "Primero", quantity: 1, productIds: [muz] },
        { id: "b", name: "Segundo", quantity: 1, productIds: [nap] },
      ],
    },
    reason: "Combo IVA",
    authorizerPin: "2468",
    idempotencyKey: "combo-fiscal",
  });
  assert.ok(!repo.getFiscalVatRules().some((r) => r.id === combo.id));
  const both = () => {
    const orderId = create();
    repo.addHalfAndHalfItem({
      orderId,
      firstProductId: muz,
      secondProductId: nap,
    });
    repo.addComboItem({
      orderId,
      comboProductId: combo.id,
      selections: [
        { slotId: "a", productId: muz },
        { slotId: "b", productId: nap },
      ],
    });
    return pay(orderId);
  };
  repo.saveFiscalVatRules([change(muz, "IVA_21"), change(nap, "IVA_10_5")]);
  const mixed = both();
  repo.saveFiscalVatRules([change(nap, "IVA_21", "IVA_10_5")]);
  const saved = repo.reviewFiscalOrder(mixed).vat;
  assert.ok(saved && saved.status === "CALCULATED");
  assert.equal(saved.lines.length, 4);
  assert.deepEqual(
    saved.rates.map((r) => r.rateBps),
    [1050, 2100],
  );
  assert.equal(
    saved.lines.reduce((sum, l) => sum + l.grossMinor, 0),
    repo.getOrder(mixed.orderId).totalMinor,
  );
  repo.db
    .prepare("UPDATE order_items SET fiscal_parts_json=NULL WHERE order_id=?")
    .run(mixed.orderId);
  const blocked = repo.reviewFiscalOrder(mixed).vat;
  assert.ok(blocked && blocked.status === "INCOMPLETE");
  assert.equal(blocked.reasons.length, 2);
  const vat = repo.reviewFiscalOrder(both()).vat;
  assert.ok(vat && vat.status === "CALCULATED");
  assert.equal(vat.lines.length, 2);
  assert.equal(vat.rates[0]?.rateBps, 2100);
});

test("el envío toma su propia regla: editar notas no lo reclasifica y editar el precio sí", (t) => {
  const { repo, pay } = fixture(t);
  repo.saveSettings({
    ...repo.getSettings(),
    deliveryFeeBelongsToDriver: false,
  });
  repo.saveFiscalVatRules([
    change("store", "EXEMPT", null, "DELIVERY"),
    change(muz, "IVA_21"),
  ]);
  const input = {
    ...customer,
    type: "DELIVERY" as const,
    deliveryAddress: "Calle 123",
    deliveryFeeMinor: 10000,
  };
  const orderId = repo.createOrder(input).id;
  repo.addOrderItem({ orderId, productId: muz });
  repo.saveFiscalVatRules([change("store", "NON_TAXED", "EXEMPT", "DELIVERY")]);
  repo.updateDraftOrder({ ...input, orderId, notes: "Nota QA" });
  assert.equal(readVatSnapshots(repo.db, orderId).delivery, "EXEMPT");
  repo.updateDraftOrder({ ...input, orderId, deliveryFeeMinor: 11000 });
  const result = repo.reviewFiscalOrder(pay(orderId));
  assert.ok(
    result.vat && result.vat.status === "CALCULATED",
    JSON.stringify(result),
  );
  assert.equal(result.vat.nonTaxedMinor, 11000);
});

test("combo con dos porciones, extra exento y promoción guarda importes de origen sin recalcular con precios nuevos", (t) => {
  const { repo, create, pay } = fixture(t);
  const extra = repo.createModifier({
    groupName: "Extras",
    name: "Adicional QA",
    priceMinor: 100,
  });
  repo.saveFiscalVatRules([
    change(muz, "IVA_21"),
    change(nap, "IVA_10_5"),
    change(extra.id, "EXEMPT", null, "MODIFIER"),
  ]);
  const combo = repo.createCombo({
    categoryId: "category-1",
    name: "Doble QA",
    prices: (["SALON", "TAKEAWAY", "DELIVERY"] as const).map(
      (priceListCode) => ({ priceListCode, amountMinor: 10000 }),
    ),
    definition: {
      slots: [
        { id: "a", name: "Doble", quantity: 2, productIds: [muz] },
        { id: "b", name: "Simple", quantity: 1, productIds: [nap] },
      ],
    },
    reason: "Ensayo",
    authorizerPin: "2468",
    idempotencyKey: "combo-iva-oferta",
  });
  const orderId = create();
  repo.addComboItem({
    orderId,
    comboProductId: combo.id,
    quantity: 2,
    selections: [
      { slotId: "a", productId: muz, modifierIds: [extra.id] },
      { slotId: "b", productId: nap },
    ],
  });
  repo.applyOrderDiscount({
    orderId,
    mode: "PERCENTAGE",
    value: 10,
    authorizerPin: "2468",
    reason: "Promoción QA",
  });
  const input = pay(orderId);
  const original = repo.reviewFiscalOrder(input).vat;
  assert.ok(original && original.status === "CALCULATED");
  assert.equal(original.totalMinor, 18360);
  assert.equal(original.discountMinor, 2040);
  assert.equal(original.exemptMinor, 360);
  assert.equal(
    original.lines.find((l) => l.code === "EXEMPT")?.discountMinor,
    40,
  );
  assert.deepEqual(
    original.rates.map((r) => r.rateBps),
    [1050, 2100],
  );
  repo.db
    .prepare(
      "UPDATE product_prices SET amount_minor=amount_minor*2 WHERE product_id=?",
    )
    .run(muz);
  repo.saveFiscalVatRules([
    change(muz, "NON_TAXED", "IVA_21"),
    change(extra.id, "IVA_21", "EXEMPT", "MODIFIER"),
  ]);
  assert.deepEqual(repo.reviewFiscalOrder(input).vat, original);
});
