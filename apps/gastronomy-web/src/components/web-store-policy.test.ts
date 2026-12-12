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
  it("limits one interval per valid weekday", () => {
    expect(
      validateWebStorePolicy({
        ...base,
        weeklyHours: [
          { day: 1, open: "09:00", close: "17:00" },
          { day: 1, open: "19:00", close: "22:00" },
        ],
      }),
    ).toContain("un solo horario");
    expect(
      validateWebStorePolicy({
        ...base,
        weeklyHours: [{ day: 7, open: "09:00", close: "17:00" }],
      }),
    ).toContain("un solo horario");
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
