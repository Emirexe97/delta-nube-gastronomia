import { describe, expect, it } from "vitest";
import { parseDiningGuests } from "./dining-guests";

describe("parseDiningGuests", () => {
  it("allows an empty value or whole numbers from 1 through 999", () => {
    expect(parseDiningGuests("")).toBeNull();
    expect(parseDiningGuests("1")).toBe(1);
    expect(parseDiningGuests("999")).toBe(999);
  });
  it("rejects fractions, zero, negatives, and values above the limit", () => {
    for (const value of ["0", "-1", "1.5", "1000", "abc"]) {
      expect(parseDiningGuests(value)).toBeUndefined();
    }
  });
});
