import type { BusinessDate, Id, MoneyMinor } from "./index";

export interface DiningPerformanceInput {
  from: BusinessDate;
  to: BusinessDate;
}

export interface DiningPerformanceDto {
  from: BusinessDate;
  to: BusinessDate;
  openedServices: number;
  completedServices: number;
  abandonedServices: number;
  activeServices: number;
  legacyUnknownServices: number;
  registeredGuests: number;
  eligibleGuests: number;
  eligibleSpendMinor: MoneyMinor;
  spendPerGuestMinor: MoneyMinor | null;
  medianDurationMinutes: number | null;
  coverage: {
    totalCompleted: number;
    withKnownGuests: number;
    withEligibleSpend: number;
  };
}

export interface DiningServiceFact {
  /** Stable order/group identity across table transfers and reopens. */
  groupId?: Id;
  businessDate: BusinessDate;
  status: "OPEN" | "COMPLETED" | "ABANDONED";
  openedAt: string;
  releasedAt: string | null;
  guests: number | null;
  /** Salon consumption: max(0, subtotal_minor - discount_minor), excluding delivery and deposits. Null means no observed eligible consumption. */
  spendMinor: MoneyMinor | null;
}

/** Pure aggregation shared by the POS and demo; only observed facts are counted. */
export function summarizeDiningPerformance(
  input: DiningPerformanceInput,
  services: DiningServiceFact[],
): DiningPerformanceDto {
  const inRangeSegments = services.filter(
    (service) =>
      service.businessDate >= input.from && service.businessDate <= input.to,
  );
  const grouped = new Map<string, DiningServiceFact[]>();
  inRangeSegments.forEach((service, index) => {
    const key = service.groupId ?? `segment:${index}`;
    const segments = grouped.get(key);
    if (segments) segments.push(service);
    else grouped.set(key, [service]);
  });
  const inRange = [...grouped.values()].map((segments) => {
    const latest = segments
      .sort((a, b) => a.openedAt.localeCompare(b.openedAt))
      .at(-1)!;
    const minutes = segments
      .filter((s) => s.status === "COMPLETED")
      .map((s) =>
        s.releasedAt
          ? (Date.parse(s.releasedAt) - Date.parse(s.openedAt)) / 60000
          : NaN,
      );
    const duration =
      minutes.length && minutes.every((n) => Number.isFinite(n) && n >= 0)
        ? minutes.reduce((sum, n) => sum + n, 0)
        : null;
    const spend = segments.reduce<number | null>(
      (sum, s) => (s.spendMinor == null ? sum : (sum ?? 0) + s.spendMinor),
      null,
    );
    return {
      status: latest.status,
      guests: latest.guests,
      spendMinor: spend,
      duration,
    };
  });
  const completed = inRange.filter((service) => service.status === "COMPLETED");
  const guestServices = completed.filter(
    (service) => service.guests != null && service.guests > 0,
  );
  const eligible = guestServices.filter(
    (service) => service.spendMinor != null,
  );
  const eligibleGuests = eligible.reduce(
    (total, service) => total + (service.guests ?? 0),
    0,
  );
  const eligibleSpendMinor = eligible.reduce(
    (total, service) => total + (service.spendMinor ?? 0),
    0,
  );
  const durations = completed
    .flatMap((s) => (s.duration == null ? [] : [s.duration]))
    .sort((a, b) => a - b);
  const middle = Math.floor(durations.length / 2);
  const medianDurationMinutes =
    durations.length === 0
      ? null
      : durations.length % 2
        ? durations[middle]!
        : (durations[middle - 1]! + durations[middle]!) / 2;
  return {
    from: input.from,
    to: input.to,
    openedServices: inRange.length,
    completedServices: completed.length,
    abandonedServices: inRange.filter(
      (service) => service.status === "ABANDONED",
    ).length,
    activeServices: inRange.filter((service) => service.status === "OPEN")
      .length,
    legacyUnknownServices: 0,
    registeredGuests: guestServices.reduce((n, s) => n + s.guests!, 0),
    eligibleGuests,
    eligibleSpendMinor,
    spendPerGuestMinor:
      eligibleGuests > 0 ? eligibleSpendMinor / eligibleGuests : null,
    medianDurationMinutes: medianDurationMinutes ?? null,
    coverage: {
      totalCompleted: completed.length,
      withKnownGuests: guestServices.length,
      withEligibleSpend: eligible.length,
    },
  };
}

export interface SetDiningGuestsInput {
  orderId: Id;
  guests: number | null;
}
