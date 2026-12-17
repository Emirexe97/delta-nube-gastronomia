import { describe, expect, it } from "vitest";
import type { WebStorePolicy } from "@gastronomy/contracts";
import { validateWebStorePolicy } from "./web-store-policy";

const base: WebStorePolicy = {
  paused: false,
  pauseOffline: false,
  weeklyHours: [],
  upsells: [],
  delivery: null,
};

describe("web store policy validation", () => {
  it("accepts empty weekly hours as always available and overnight close", () => {
    expect(validateWebStorePolicy(base)).toBeNull();
    expect(
      validateWebStorePolicy({
        ...base,
        weeklyHours: [{ day: 0, open: "18:00", close: "02:00" }],
      }),
    ).toBeNull();
  });
  it("allows lunch and dinner but rejects overlaps and invalid weekdays", () => {
    expect(
      validateWebStorePolicy({
        ...base,
        weeklyHours: [
          { day: 1, open: "09:00", close: "17:00" },
          { day: 1, open: "19:00", close: "22:00" },
        ],
      }),
    ).toBeNull();
    expect(
      validateWebStorePolicy({
        ...base,
        weeklyHours: [
          { day: 1, open: "12:00", close: "16:00" },
          { day: 1, open: "15:00", close: "17:00" },
        ],
      }),
    ).toContain("superponen");
    expect(
      validateWebStorePolicy({
        ...base,
        weeklyHours: [{ day: 7, open: "09:00", close: "17:00" }],
      }),
    ).toContain("día");
  });
  it("allows closures and custom dates but not duplicate or incomplete dates", () => {
    const closed = { date: "2026-12-25", hours: [] };
    expect(
      validateWebStorePolicy({ ...base, dateExceptions: [closed] }),
    ).toBeNull();
    expect(
      validateWebStorePolicy({ ...base, dateExceptions: [closed, closed] }),
    ).toContain("Ya hay");
    expect(
      validateWebStorePolicy({
        ...base,
        dateExceptions: [{ date: "", hours: [] }],
      }),
    ).toContain("fecha");
    expect(
      validateWebStorePolicy({
        ...base,
        dateExceptions: [
          { date: closed.date, hours: [{ open: "12:00", close: "12:00" }] },
        ],
      }),
    ).toContain("diferentes");
  });
  it("enforces rule, item and delivery limits", () => {
    expect(
      validateWebStorePolicy({
        ...base,
        upsells: [
          {
            category: "Bebidas",
            productRefs: ["a", "b", "c", "d", "e", "f", "g"],
          },
        ],
      }),
    ).toContain("1 y 6");
    expect(
      validateWebStorePolicy({
        ...base,
        delivery: {
          latitude: 0,
          longitude: 0,
          radiusMeters: 100_001,
          baseFeeMinor: 0,
          includedMeters: 0,
          perKmMinor: 0,
          minimumMinor: 0,
          freeFromMinor: null,
        },
      }),
    ).toContain("100 km");
    expect(
      validateWebStorePolicy({
        ...base,
        delivery: {
          latitude: -34.123456,
          longitude: -58.123456,
          radiusMeters: 5_000,
          baseFeeMinor: 100,
          includedMeters: 0,
          perKmMinor: 100,
          minimumMinor: 0,
          freeFromMinor: 0,
        },
      }),
    ).toContain("por encima de $ 0");
  });
});
