import {
  priorOwnerPaceDates,
  type CashSessionDto,
  type CashSessionReportDto,
  type CashSessionReportFilters,
  type CashSessionReportPrintSections,
  type ProductDto,
} from "@gastronomy/contracts";
import { rankProductSales } from "./product-ranking";

type StockProduct = Pick<
  ProductDto,
  "id" | "name" | "stockMinor" | "stockCriticalMinor" | "stockMinMinor"
>;
type Alerts = NonNullable<CashSessionReportDto["restockAlerts"]>;
const priority = { OUT: 0, CRITICAL: 1, LOW: 2 };

/** The caller limits the catalog to tracked, active products sold in this report. */
export function cashRestockAlerts(products: StockProduct[]): Alerts {
  const alerts: Alerts = [];
  for (const {
    id,
    name,
    stockMinor,
    stockCriticalMinor,
    stockMinMinor,
  } of products) {
    if (stockMinor == null || !Number.isFinite(stockMinor)) continue;
    const level =
      stockMinor <= 0
        ? "OUT"
        : stockMinor <= (stockCriticalMinor ?? 0)
          ? "CRITICAL"
          : stockMinor <= (stockMinMinor ?? 0)
            ? "LOW"
            : null;
    if (level) alerts.push({ productId: id, name, stockMinor, level });
  }
  return alerts.sort(
    (a, b) =>
      priority[a.level] - priority[b.level] ||
      a.stockMinor - b.stockMinor ||
      a.name.localeCompare(b.name, "es"),
  );
}

type Shift = Pick<
  CashSessionDto,
  "id" | "businessDate" | "openedAt" | "closedAt"
>;

export function canCompareCashSession(
  session: CashSessionDto,
  filters: CashSessionReportFilters,
) {
  return (
    session.status === "CLOSED" &&
    !!session.closedAt &&
    !Object.entries(filters).some(
      ([key, value]) => key !== "cashSessionId" && value,
    )
  );
}

/** Compare whole, unfiltered shifts, never one shift against the whole business day. */
export function cashWeeklyComparison(
  session: CashSessionDto,
  filters: CashSessionReportFilters,
  history: Shift[],
  netSales: (sessionId: string) => number | undefined,
): CashSessionReportDto["weeklyComparison"] {
  if (!canCompareCashSession(session, filters)) return;
  const start = Date.parse(session.openedAt);
  const end = Date.parse(session.closedAt!);
  const duration = end - start;
  if (!(duration > 0)) return;
  const samples: number[] = [];
  for (const [week, date] of priorOwnerPaceDates(
    session.businessDate,
  ).entries()) {
    // Buenos Aires has a fixed offset. Shifting both endpoints also handles overnight service.
    const offset = (week + 1) * 7 * 86_400_000;
    let closest: { id: string; distance: number } | undefined;
    for (const shift of history) {
      if (shift.businessDate !== date || !shift.closedAt) continue;
      const opened = Date.parse(shift.openedAt);
      const closed = Date.parse(shift.closedAt);
      if (!(closed > opened)) continue;
      const from = Math.abs(opened + offset - start);
      const to = Math.abs(closed + offset - end);
      // Exclude other services and unusually short or long shifts.
      if (
        Math.max(from, to) > 3_600_000 ||
        Math.abs(closed - opened - duration) > duration / 4
      )
        continue;
      const distance = from + to;
      if (
        !closest ||
        distance < closest.distance ||
        (distance === closest.distance && shift.id < closest.id)
      ) {
        closest = { id: shift.id, distance };
      }
    }
    if (!closest) continue;
    const sales = netSales(closest.id);
    if (sales != null && Number.isFinite(sales) && sales >= 0)
      samples.push(sales);
  }
  if (!samples.length) return;
  return {
    sampleSize: samples.length,
    averageSalesMinor: Math.round(
      samples.reduce((sum, value) => sum + value, 0) / samples.length,
    ),
  };
}

const localHour = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Buenos_Aires",
  hour: "2-digit",
  hourCycle: "h23",
});

function peakHours(report: CashSessionReportDto) {
  const counts = new Map<number, number>();
  for (const order of report.orders) {
    // Count an order once, by intake (not payment), excluding carry-over from another shift.
    if (
      order.cashSessionCreatedId !== report.session.id ||
      order.operationalStatus === "CANCELLED" ||
      order.lifecycleStatus !== "CONFIRMED" ||
      !(order.paidMinor > 0)
    )
      continue;
    const at = Date.parse(order.createdAt);
    if (!Number.isFinite(at)) continue;
    const hour = Number(
      localHour.formatToParts(at).find((part) => part.type === "hour")?.value,
    );
    counts.set(hour, (counts.get(hour) ?? 0) + 1);
  }
  return [...counts].sort(([a, x], [b, y]) => y - x || a - b).slice(0, 3);
}

function tableAverage(report: CashSessionReportDto) {
  // byTable is already grouped by table ID, including a separate null bucket for off-premise sales.
  const tables = report.byTable.filter(
    ({ tableId, orderCount }) => tableId != null && orderCount > 0,
  );
  if (!tables.length) return;
  const sales = tables.reduce((sum, table) => sum + table.amountMinor, 0);
  return {
    count: tables.length,
    averageMinor: Math.round(sales / tables.length),
  };
}

/** The picker requests availability for all blocks; printing computes only the ones selected. */
export function cashTicketMetrics(
  report: CashSessionReportDto,
  sections?: CashSessionReportPrintSections,
) {
  const show = (key: keyof CashSessionReportPrintSections) =>
    report.detailAvailable && (!sections || sections[key]);
  return {
    topProducts: show("topProducts")
      ? rankProductSales(report.byProduct, 3)
      : [],
    topRevenue: show("topRevenue")
      ? rankProductSales(
          report.byProduct.filter(
            (p) => Number.isFinite(p.amountMinor) && p.amountMinor > 0,
          ),
          3,
          "amount",
        )
      : [],
    restock: show("restock") ? (report.restockAlerts ?? []) : [],
    peakHours: show("peakHours") ? peakHours(report) : [],
    tableAverage: show("tableAverage") ? tableAverage(report) : undefined,
    cancellations:
      show("cancellations") && !report.filters.paymentMethodCode
        ? report.cancellations
        : undefined,
    weeklyComparison:
      show("weeklyComparison") &&
      canCompareCashSession(report.session, report.filters)
        ? report.weeklyComparison
        : undefined,
  };
}
