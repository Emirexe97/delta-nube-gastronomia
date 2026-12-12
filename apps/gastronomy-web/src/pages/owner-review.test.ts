import { describe, expect, it } from "vitest";
import type { AuditEntryDto, CustomerDto } from "@gastronomy/contracts";
import {
  selectMeaningfulAuditEvents,
  summarizeCustomers,
} from "./owner-review";

const customer = (overrides: Partial<CustomerDto> = {}): CustomerDto => ({
  id: "c1",
  name: "Ana",
  phone: "",
  notes: null,
  preferences: null,
  tags: [],
  preferredPaymentMethodCode: null,
  active: true,
  mergedIntoCustomerId: null,
  addresses: [],
  updatedAt: "2026-01-01T00:00:00Z",
  ...overrides,
});
const event = (action: string): AuditEntryDto => ({
  id: action,
  timestamp: "2026-01-01T10:00:00Z",
  businessDate: "2026-01-01",
  operatorName: null,
  authorizerName: null,
  permissionUsed: null,
  entityType: "PRODUCT",
  entityId: "p1",
  action,
  reason: null,
  beforeJson: null,
  afterJson: null,
});

describe("owner review helpers", () => {
  it("sums only when the page contains known receivables and derives recurrence/lapse", () => {
    const result = summarizeCustomers(
      [
        customer({
          orderCount: 4,
          outstandingMinor: 1250,
          lastOrderAt: "2026-01-01T10:00:00Z",
        }),
        customer({
          id: "c2",
          orderCount: 1,
          outstandingMinor: 500,
          lastOrderAt: "2026-03-15T10:00:00Z",
        }),
      ],
      "2026-04-01",
    );
    expect(result).toEqual({
      count: 2,
      receivable: 1750,
      repeat: 1,
      lapsed: 1,
    });
    expect(
      summarizeCustomers([customer()], "2026-04-01").receivable,
    ).toBeNull();
  });

  it("keeps significant audit action types and discards unrelated events", () => {
    expect(
      selectMeaningfulAuditEvents([
        event("ORDER_DISCOUNTED"),
        event("PAYMENT_REFUNDED"),
        event("PRICE_UPDATED"),
        event("LOGIN"),
      ]).map((e) => e.action),
    ).toEqual(["ORDER_DISCOUNTED", "PAYMENT_REFUNDED", "PRICE_UPDATED"]);
  });
});
