import test from "node:test";
import assert from "node:assert/strict";
import type { OrderDto, OrderItemDto, PaymentDto, TableSplitRequest, PayOrderInput } from "@gastronomy/contracts";
import { canAddTableRound, hasActiveTableSplit, quoteTableSplit, tableSplitView, validateTableSplitPayment } from "./table-split";

const item = (id: string, unit: number, quantity = 1): OrderItemDto => ({
  id, productId: id, productNameSnapshot: id, quantity, unitPriceMinorSnapshot: unit,
  discountMinorSnapshot: 0, notes: null, halves: [], modifiers: [], lineTotalMinor: unit * quantity,
});
function order(items = [item("a", 101), item("b", 100)]): OrderDto {
  const subtotalMinor = items.reduce((sum, line) => sum + line.lineTotalMinor, 0);
  return {
    id: "order", number: 1, type: "DINE_IN", lifecycleStatus: "CONFIRMED", operationalStatus: "IN_PREPARATION",
    paymentStatus: "UNPAID", version: 7, cashSessionCreatedId: "cash", cashSessionPaidId: null,
    tableId: "table", tableNumber: 1, customerId: null, customerNameSnapshot: null, customerPhoneSnapshot: null,
    deliveryAddressSnapshot: null, deliveryAddressNotesSnapshot: null, deliveryFeeMinor: 0,
    promisedAt: null, scheduled: false, waiterUserId: null, waiterName: null, driverUserId: null, driverName: null,
    collectedByDriver: false, notes: null, subtotalMinor, discountMinor: 0, depositMinor: 0,
    totalMinor: subtotalMinor, paidMinor: 0, printedAt: null, printCount: 0, createdAt: "2026-01-01", updatedAt: "2026-01-01",
    items, payments: [],
  };
}
function payment(amountMinor: number, split: NonNullable<PaymentDto["split"]>, refundedMinor = 0): PaymentDto {
  return { id: "payment", methodCode: "CASH", methodName: "Efectivo", operatorName: "Ana", amountMinor,
    receivedMinor: null, reference: null, createdAt: "2026-01-01", refundedMinor,
    refundableMinor: amountMinor - refundedMinor, status: refundedMinor === amountMinor ? "REFUNDED" : "ACTIVE", split };
}
function collected(source: OrderDto, split: TableSplitRequest): OrderDto {
  const quote = quoteTableSplit(source, split);
  return { ...source, version: (source.version ?? 0) + 1, paidMinor: source.paidMinor + quote.amountMinor,
    paymentStatus: quote.receipt.balanceAfterMinor ? "PARTIALLY_PAID" : "PAID",
    payments: [...source.payments, payment(quote.amountMinor, quote.receipt)] };
}

test("prorratea descuentos y señas sin perder centavos al cobrar cuartos sucesivos", () => {
  let current = { ...order([item("a", 101, 2), item("b", 100)]), discountMinor: 13, depositMinor: 7, totalMinor: 282 };
  const initial = tableSplitView(current);
  assert.equal(initial.items.reduce((sum, line) => sum + line.totalMinor, 0), 282);
  let sum = 0;
  for (const [itemId, quarters] of [["a", 1], ["a", 3], ["a", 4], ["b", 2], ["b", 2]] as const) {
    const split: TableSplitRequest = { mode: "ITEMS", expectedVersion: current.version!, items: [{ itemId, quarters }] };
    sum += quoteTableSplit(current, split).amountMinor;
    current = collected(current, split);
  }
  assert.equal(sum, 282);
  assert.equal(tableSplitView(current).balanceMinor, 0);
  assert.deepEqual(tableSplitView(current).items.map(i => i.paidQuarters), [8, 4]);
});

test("una ronda con descuento no reasigna centavos a consumos ya cobrados", () => {
  const initial = { ...order(), discountMinor: 1, totalMinor: 200 };
  const paid = collected(initial, { mode: "ITEMS", expectedVersion: 7, items: [{ itemId: "a", quarters: 4 }] });
  const next = { ...paid, items: [...paid.items, item("c", 100)], subtotalMinor: 301, totalMinor: 300 };
  const quote = quoteTableSplit(next, { mode: "ITEMS", expectedVersion: 8,
    items: [{ itemId: "b", quarters: 4 }, { itemId: "c", quarters: 4 }] });
  assert.equal(quote.receipt.balanceAfterMinor, 0);
  assert.equal(quote.amountMinor, 200);
});

test("partes iguales redondean hacia arriba y el último saldo conserva el centavo", () => {
  let current = order();
  const amounts: number[] = [];
  for (const parts of [3, 2]) {
    const split: TableSplitRequest = { mode: "EQUAL", parts, expectedVersion: current.version! };
    amounts.push(quoteTableSplit(current, split).amountMinor);
    current = collected(current, split);
  }
  amounts.push(quoteTableSplit(current, { mode: "AMOUNT", amountMinor: 67, expectedVersion: current.version! }).amountMinor);
  assert.deepEqual(amounts, [67, 67, 67]);
  const odd = order([item("odd", 100)]);
  assert.equal(quoteTableSplit(odd, { mode: "EQUAL", parts: 3, expectedVersion: 7 }).amountMinor, 34);
});

test("mezcla monto, consumos y partes sobre el saldo real, sin excederlo", () => {
  let current = order();
  const modes: Array<Omit<Extract<TableSplitRequest, { mode: "AMOUNT" }>, "expectedVersion"> |
    Omit<Extract<TableSplitRequest, { mode: "ITEMS" }>, "expectedVersion"> |
    Omit<Extract<TableSplitRequest, { mode: "EQUAL" }>, "expectedVersion">> = [
    { mode: "AMOUNT", amountMinor: 20 }, { mode: "ITEMS", items: [{ itemId: "a", quarters: 4 }] },
    { mode: "EQUAL", parts: 2 }, { mode: "AMOUNT", amountMinor: 40 },
  ];
  for (const mode of modes) current = collected(current, { ...mode, expectedVersion: current.version! });
  assert.equal(current.paidMinor, 201);
  assert.equal(tableSplitView(current).balanceMinor, 0);
  assert.deepEqual(tableSplitView(current).history.map(row => row.mode), ["AMOUNT", "ITEMS", "EQUAL", "AMOUNT"]);
  assert.throws(() => quoteTableSplit(current, { mode: "AMOUNT", amountMinor: 1, expectedVersion: current.version! }));
});

test("rechaza versiones viejas, estados no elegibles, montos y selecciones inválidas", () => {
  const current = order();
  const amount = { mode: "AMOUNT" as const, amountMinor: 10, expectedVersion: 7 };
  assert.throws(() => quoteTableSplit(current, { ...amount, expectedVersion: 6 }));
  for (const bad of [{ ...current, type: "TAKEAWAY" as const }, { ...current, tableId: null },
    { ...current, lifecycleStatus: "DRAFT" as const }, { ...current, operationalStatus: "CANCELLED" as const },
    { ...current, operationalStatus: "DELIVERED" as const }, { ...current, paidMinor: current.totalMinor }])
    assert.throws(() => quoteTableSplit(bad, amount));
  for (const amountMinor of [0, -1, 202, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => quoteTableSplit(current, { ...amount, amountMinor }));
  for (const parts of [0, 1, 100, 2.5, NaN])
    assert.throws(() => quoteTableSplit(current, { mode: "EQUAL", parts, expectedVersion: 7 }));
  for (const items of [[], [{ itemId: "missing", quarters: 1 }], [{ itemId: "a", quarters: 0 }],
    [{ itemId: "a", quarters: 5 }], [{ itemId: "a", quarters: 0.5 }],
    [{ itemId: "a", quarters: 1 }, { itemId: "a", quarters: 1 }]])
    assert.throws(() => quoteTableSplit(current, { mode: "ITEMS", items, expectedVersion: 7 }));
});

test("valida medio único, importe exacto y ausencia de vuelto o responsable de delivery", () => {
  const current = order();
  const input: PayOrderInput = { orderId: current.id, split: { mode: "AMOUNT", amountMinor: 50, expectedVersion: 7 },
    payments: [{ methodCode: "CASH", amountMinor: 50, receivedMinor: 50 }] };
  assert.deepEqual(validateTableSplitPayment(current, input), { mode: "AMOUNT", balanceAfterMinor: 151 });
  for (const invalid of [
    { ...input, payments: [] }, { ...input, payments: [...input.payments, ...input.payments] },
    ...["ACCOUNT", "MP_QR"].map(methodCode => ({ ...input, payments: [{ methodCode, amountMinor: 50 }] })),
    { ...input, payments: [{ methodCode: "CASH", amountMinor: 49 }] },
    { ...input, payments: [{ methodCode: "CASH", amountMinor: 50, receivedMinor: 100 }] },
    { ...input, change: { methodCode: "CASH", amountMinor: 50 } }, { ...input, driverUserId: "driver" },
    { ...input, collectedByDriver: true }, { ...input, payDriverNow: true },
  ]) assert.throws(() => validateTableSplitPayment(current, invalid));
});

test("anular libera consumos y rondas sólo con pagos parciales activos de mesa", () => {
  const initial = order();
  const split: TableSplitRequest = { mode: "ITEMS", expectedVersion: 7, items: [{ itemId: "a", quarters: 4 }] };
  const paid = collected(initial, split);
  assert.equal(canAddTableRound(paid), true);
  assert.equal(hasActiveTableSplit(paid), true);
  assert.throws(() => quoteTableSplit(paid, { ...split, expectedVersion: paid.version! }));
  const withRound = { ...paid, items: [...paid.items, item("c", 70)], subtotalMinor: 271, totalMinor: 271, version: 9 };
  assert.equal(tableSplitView(withRound).items.find(i => i.itemId === "a")?.paidQuarters, 4);
  assert.equal(quoteTableSplit(withRound, { mode: "ITEMS", expectedVersion: 9, items: [{ itemId: "c", quarters: 4 }] }).amountMinor, 70);
  const refunded = { ...paid, paidMinor: 0, payments: [payment(101, paid.payments[0]!.split!, 101)] };
  assert.equal(canAddTableRound(refunded), false);
  assert.equal(hasActiveTableSplit(refunded), false);
  assert.equal(tableSplitView(refunded).items[0]?.paidQuarters, 0);
  assert.equal(quoteTableSplit(refunded, { ...split, expectedVersion: refunded.version! }).amountMinor, 101);
  assert.equal(canAddTableRound({ ...paid, operationalStatus: "DELIVERED" }), false);
  assert.equal(canAddTableRound({ ...paid, type: "TAKEAWAY" }), false);
});
