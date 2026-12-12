import type { DesktopApi, FinanceReportDto } from "@gastronomy/contracts";
import { channelMarginLeader, channelMarginRows } from "./channel-margin";
import { formatMoney, localDateValue } from "./lib";
import { rangeFor, rangeLabel } from "./pages/owner-period";
import type { PosAssistantContext } from "./pos-assistant";

export type OwnerReaders = Pick<
  DesktopApi,
  | "getFinanceReport"
  | "getOwnerPace"
  | "getOwnerExceptions"
  | "getDiningPerformance"
>;

// Only an authorized local answer invokes a reader. No report enters the AI request.
export const ownerReaders: OwnerReaders = {
  getFinanceReport: (input) => window.gastronomy.getFinanceReport(input),
  getOwnerPace: (input) => window.gastronomy.getOwnerPace(input),
  getOwnerExceptions: (input) => window.gastronomy.getOwnerExceptions(input),
  getDiningPerformance: (input) =>
    window.gastronomy.getDiningPerformance(input),
};

const unavailable = "El informe no está disponible en este momento.";
function marginAnswer(report: FinanceReportDto) {
  const rows = channelMarginRows(report).filter((row) => row.salesMinor > 0);
  if (!rows.length) return "No hay ventas por canal para comparar.";
  if (rows.some((row) => !row.marginAvailable))
    return "Faltan costos de venta. No puedo comparar el margen bruto entre canales.";
  const leader = channelMarginLeader(rows);
  const summary = leader
    ? `Mayor margen bruto total estimado: ${leader.name}.`
    : rows.length === 1
      ? "Hay ventas en un solo canal. No hay otro para comparar el margen bruto."
      : "Hay empate en el mayor margen bruto total.";
  return [
    summary,
    ...rows.map(
      (row) =>
        `${row.name}: ${formatMoney(row.grossMarginMinor)} de margen (${row.marginPercent}%) sobre ${formatMoney(row.salesMinor)} en ventas${row.marginPerOrder == null ? "" : `, ${formatMoney(row.marginPerOrder)} por pedido`}.`,
    ),
  ].join(" ");
}

export async function ownerAnswer(
  id: string,
  context: PosAssistantContext,
  day: string,
) {
  const now = new Date();
  if (id === "owner-channel-margin") {
    if (!context.getFinanceReport) return unavailable;
    // Dinero uses the calendar month, even when an earlier shift is still open.
    const range = rangeFor(localDateValue(now), "month");
    const report = await context.getFinanceReport({
      from: range.dateFrom,
      to: range.dateTo,
      readOnly: true,
    });
    return `${rangeLabel(range)}. ${marginAnswer(report)}`;
  }
  if (id === "owner-pace") {
    const closed = "No hay una caja abierta para comparar el ritmo del turno.";
    if (!context.data.cashSession) return closed;
    if (!context.getOwnerPace) return unavailable;
    const pace = await context.getOwnerPace({ now: now.toISOString() });
    if (pace.status === "no-open-session") return closed;
    const time = new Date(pace.cutoffAt ?? now).toLocaleTimeString("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const count = `Hasta las ${time}: ${pace.currentOrders} ${pace.currentOrders === 1 ? "pedido confirmado" : "pedidos confirmados"} en este turno.`;
    if (pace.status !== "ready" || pace.comparisonOrders == null)
      return `${count} Hace falta un mínimo de 3 turnos comparables. Hay ${pace.sampleSize}.`;
    const delta =
      pace.percent === null
        ? ""
        : ` (${pace.percent > 0 ? "+" : ""}${pace.percent}%)`;
    return `${count} Promedio de ${pace.sampleSize} turnos comparables del mismo día de la semana y en esa franja: ${pace.comparisonOrders.toLocaleString("es-AR", { maximumFractionDigits: 1 })} ${pace.comparisonOrders === 1 ? "pedido" : "pedidos"}${delta}.`;
  }
  if (id === "owner-dining") {
    if (!context.data.settings?.modules?.diningRoom)
      return "El módulo Salón está desactivado.";
    if (!context.getDiningPerformance) return unavailable;
    const r = await context.getDiningPerformance({ from: day, to: day });
    const date = rangeLabel(rangeFor(day, "day"));
    const status = [
      r.activeServices ? `Grupos en curso: ${r.activeServices}.` : "",
      r.legacyUnknownServices
        ? `Sin seguimiento histórico: ${r.legacyUnknownServices}.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    if (!r.completedServices)
      return `${date}: todavía no hay mesas finalizadas con seguimiento. ${status}`.trim();
    const guests = r.coverage.withKnownGuests
      ? `${r.registeredGuests} ${r.registeredGuests === 1 ? "comensal registrado" : "comensales registrados"} en ${r.coverage.withKnownGuests} de ${r.completedServices} ${r.completedServices === 1 ? "grupo finalizado" : "grupos finalizados"}.`
      : "No se registraron comensales en los grupos finalizados.";
    const spend =
      r.spendPerGuestMinor == null
        ? "Sin base para calcular el consumo por persona."
        : `Consumo por persona: ${formatMoney(Math.round(r.spendPerGuestMinor))}.`;
    const duration =
      r.medianDurationMinutes == null
        ? "sin datos"
        : r.medianDurationMinutes < 1
          ? "menos de 1 min"
          : Math.round(r.medianDurationMinutes) + " min";
    return `${date}: ${guests} ${spend} Permanencia típica: ${duration}. ${status}`.trim();
  }
  if (
    id === "owner-exceptions" ||
    id === "owner-exceptions-week" ||
    id === "owner-exceptions-month"
  ) {
    if (!context.getOwnerExceptions) return unavailable;
    const range = rangeFor(
      day,
      id.endsWith("-week") ? "week" : id.endsWith("-month") ? "month" : "day",
    );
    const { discounts, refunds, voids } =
      await context.getOwnerExceptions(range);
    const summary = (group: typeof discounts) =>
      `${group.count} por ${formatMoney(group.amountMinor)}`;
    return `${rangeLabel(range)}. Descuentos de pedido: ${summary(discounts)}. Devoluciones: ${summary(refunds)}. Cancelaciones: ${summary(voids)}.${voids.count ? " El importe cancelado es nominal, no necesariamente se cobró." : ""}`;
  }
  return unavailable;
}
