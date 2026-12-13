import { describe, expect, it } from "vitest";
import type { OrderDto } from "@gastronomy/contracts";
import {
  elapsedLabel,
  duplicatePhoneGroups,
  intakeChannel,
  intakeTitle,
  isIntakeOverdue,
  sortIntakeDrafts,
} from "./draft-intake";
import { dispatchIndex } from "./dispatch-queue";

function order(id: string, overrides: Partial<OrderDto> = {}) {
  return {
    id,
    number: Number(id),
    type: "TAKEAWAY",
    lifecycleStatus: "DRAFT",
    createdAt: "2026-12-13T10:00:00.000Z",
    promisedAt: null,
    customerNameSnapshot: null,
    customerPhoneSnapshot: null,
    ...overrides,
  } as OrderDto;
}

describe("intake draft presentation", () => {
  it("keeps only pickup/delivery drafts and orders oldest first", () => {
    const drafts = sortIntakeDrafts([
      order("3", { createdAt: "2026-12-13T12:00:00.000Z" }),
      order("1", { createdAt: "2026-12-13T10:00:00.000Z" }),
      order("2", { type: "DELIVERY", createdAt: "2026-12-13T11:00:00.000Z" }),
      order("4", { type: "DINE_IN" }),
      order("5", { lifecycleStatus: "CONFIRMED" }),
    ]);
    expect(drafts.map((draft) => draft.id)).toEqual(["1", "2", "3"]);
  });

  it("defaults legacy drafts to counter channel and an anonymous title to its number", () => {
    const draft = order("21");
    expect(intakeChannel(draft)).toBe("COUNTER");
    expect(intakeTitle(draft)).toBe("Pedido #21");
  });

  it("shows sensible elapsed time and flags elapsed promises", () => {
    const now = Date.parse("2026-12-13T12:10:00.000Z");
    expect(elapsedLabel("2026-12-13T12:09:30.000Z", now)).toBe("recién");
    expect(elapsedLabel("2026-12-13T10:00:00.000Z", now)).toBe("2 h 10 min");
    expect(
      isIntakeOverdue(
        order("8", { promisedAt: "2026-12-13T12:00:00.000Z" }),
        now,
      ),
    ).toBe(true);
    expect(
      isIntakeOverdue(
        order("9", { createdAt: "2026-12-13T12:08:00.000Z" }),
        now,
      ),
    ).toBe(false);
    expect(
      isIntakeOverdue(
        order("10", { createdAt: "2026-12-13T12:00:00.000Z" }),
        now,
      ),
    ).toBe(true);
  });

  it("warns only when distinct drafts share a normalized phone", () => {
    const first = order("1", { customerPhoneSnapshot: "+54 11 5555-1234" });
    const second = order("2", { customerPhoneSnapshot: "011-5555-1234" });
    const unrelated = order("3", { customerPhoneSnapshot: "351-1234567" });
    expect(duplicatePhoneGroups([first, second, unrelated])).toHaveLength(1);
    expect(duplicatePhoneGroups([first, unrelated])).toHaveLength(0);
  });

  it("keeps in-load drafts out of the dispatch queue until confirmed", () => {
    const draft = order("1");
    const confirmed = order("2", { lifecycleStatus: "CONFIRMED" });
    expect(
      dispatchIndex([draft, confirmed]).map(({ order: row }) => row.id),
    ).toEqual(["2"]);
  });
});
