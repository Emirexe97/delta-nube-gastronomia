import test from "node:test";
import assert from "node:assert/strict";
import {
  deliveryQuote,
  matchesCatalog,
  orderAcceptance,
} from "../dist/storefront-rules.js";

test("delivery bills each started km beyond the included radius, with minimum and conditional free delivery", () => {
  const origin = { latitude: 0, longitude: 0 };
  const policy = {
    ...origin,
    radiusMeters: 5000,
    includedMeters: 1000,
    baseFeeMinor: 1200,
    perKmMinor: 400,
    minimumMinor: 1000,
    freeFromMinor: 5000,
  };
  const quote = (lat, subtotal = 1000) =>
    deliveryQuote(policy, { ...origin, latitude: lat }, subtotal);
  assert.equal(quote(0, 999).reason, "minimum");
  assert.equal(quote(0).feeMinor, 1200);
  assert.equal(quote(0.009).feeMinor, 1600);
  assert.equal(quote(0.019).feeMinor, 2000);
  assert.equal(quote(0.019, 5000).feeMinor, 0);
  assert.equal(quote(0.046, 5000).reason, "coverage");
});

test("overnight opening wraps Saturday into Sunday in Argentina; offline and manual pauses take precedence", () => {
  const policy = {
    paused: false,
    pauseOffline: true,
    weeklyHours: [{ day: 6, open: "20:00", close: "02:00" }],
  };
  const now = Date.parse("2026-12-13T04:59:00Z");
  assert.equal(orderAcceptance(policy, now - 90000, now).accepting, true);
  assert.equal(orderAcceptance(policy, now - 90001, now).accepting, false);
  assert.equal(orderAcceptance(policy, now, now + 60000).accepting, false);
  assert.equal(
    orderAcceptance({ ...policy, paused: true }, now, now).accepting,
    false,
  );
  assert.equal(orderAcceptance(undefined, 0, now).accepting, true);
});

test("multiple weekly ranges use Buenos Aires time and include opening but exclude closing", () => {
  const policy = {
    weeklyHours: [
      { day: 1, open: "09:00", close: "12:00" },
      { day: 1, open: "13:00", close: "18:00" },
    ],
  };
  const accepts = (instant) => orderAcceptance(policy, instant, instant).accepting;
  assert.equal(accepts(Date.parse("2026-12-14T12:00:00Z")), true); // 09:00 ART
  assert.equal(accepts(Date.parse("2026-12-14T15:00:00Z")), false); // 12:00
  assert.equal(accepts(Date.parse("2026-12-14T16:00:00Z")), true); // 13:00
  assert.equal(accepts(Date.parse("2026-12-14T21:00:00Z")), false); // 18:00
});

test("date exception replaces weekly schedule and cancels prior overnight carry", () => {
  const policy = {
    weeklyHours: [{ day: 0, open: "20:00", close: "03:00" }],
    dateExceptions: [{ date: "2026-12-14", hours: [] }],
  };
  const overnight = Date.parse("2026-12-14T04:30:00Z"); // Monday 01:30 in Buenos Aires
  assert.equal(orderAcceptance({...policy, dateExceptions: []}, 0, overnight).accepting, true);
  assert.equal(orderAcceptance(policy, 0, overnight).accepting, false);
});

test("overnight exception extends into next date unless that date has its own exception", () => {
  const base = {
    weeklyHours: [{ day: 1, open: "12:00", close: "14:00" }],
    dateExceptions: [{ date: "2026-12-14", hours: [{ open: "22:00", close: "02:00" }] }],
  };
  assert.equal(orderAcceptance(base, 0, Date.parse("2026-12-14T16:00:00Z")).accepting, false);
  assert.equal(orderAcceptance(base, 0, Date.parse("2026-12-15T04:30:00Z")).accepting, true);
  assert.equal(orderAcceptance(base, 0, Date.parse("2026-12-15T05:00:00Z")).accepting, false);
  const overridden = { ...base, dateExceptions: [...base.dateExceptions, { date: "2026-12-15", hours: [] }] };
  assert.equal(orderAcceptance(overridden, 0, Date.parse("2026-12-15T04:30:00Z")).accepting, false);
});

test("single items, halves and combo slots draw from the same stock with authoritative channel prices", () => {
  const half = { groupRef: "pizza", pricing: "HALF_PLUS_HALF" };
  const a = {
    productRef: "a",
    name: "A",
    category: "Pizzas",
    deliveryPriceMinor: 1000,
    availableQuantity: 1,
    half,
  };
  const b = { ...a, productRef: "b", name: "B", deliveryPriceMinor: 1201 };
  const combo = {
    productRef: "combo",
    name: "Combo",
    deliveryPriceMinor: 1700,
    comboSlots: [{ id: "main", quantity: 1, productRefs: ["a"] }],
  };
  const snapshot = { products: [a, b, combo] };
  const item = {
    productRef: "a",
    name: "A",
    unitPriceMinor: 1000,
    quantity: 1,
  };
  const both = { ...item, secondHalfRef: "b", unitPriceMinor: 1101 };
  const pack = {
    productRef: "combo",
    name: "Combo",
    quantity: 1,
    unitPriceMinor: 1700,
    selections: [{ slotId: "main", productId: "a" }],
  };
  const check = (...items) =>
    matchesCatalog(
      snapshot,
      { items, fulfillment: { type: "DELIVERY" } },
      true,
    );
  assert.equal(check(pack), true);
  assert.equal(check(pack, item), false);
  assert.equal(check(pack, both), false);
  assert.equal(
    check({ ...pack, selections: [{ slotId: "main", productId: "b" }] }),
    false,
  );
  assert.equal(check(both, both), true);
  assert.equal(check(both, both, both), false);
  assert.equal(check(item, item), false);
  half.pricing = "MOST_EXPENSIVE";
  assert.equal(check(both), false);
  assert.equal(check({ ...both, unitPriceMinor: 1201 }), true);
});
