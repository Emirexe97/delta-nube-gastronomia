import { useEffect, useRef, useState } from "react";
import type { DetailedReportDto } from "@gastronomy/contracts";
import { formatMoney, typeLabels } from "../lib";
import { Info, Line, Metric, Panel } from "./owner-ui";

export function priorComparableDays(day: string) {
  const date = new Date(`${day}T12:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    Number.isNaN(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== day
  )
    return [];
  return [7, 14, 21, 28].map((offset) => {
    const previous = new Date(date);
    previous.setUTCDate(previous.getUTCDate() - offset);
    return previous.toISOString().slice(0, 10);
  });
}

type ProductAverage = { name: string; averageQuantity: number };
export function summarizeDemand(reports: DetailedReportDto[]) {
  const valid = reports.filter(isRecordedReport);
  if (valid.length < 3) return null;
  const products = new Map<string, number>();
  const hours = new Map<number, number>();
  const channels = new Map<string, number>();
  for (const report of valid) {
    for (const row of report.byProduct)
      products.set(row.name, (products.get(row.name) ?? 0) + row.quantity);
    for (const row of report.byHour)
      hours.set(row.hour, (hours.get(row.hour) ?? 0) + row.orderCount);
    for (const row of report.byType)
      channels.set(row.type, (channels.get(row.type) ?? 0) + row.orderCount);
  }
  const averageProducts: ProductAverage[] = [...products]
    .map(([name, total]) => ({ name, averageQuantity: total / valid.length }))
    .sort((a, b) => b.averageQuantity - a.averageQuantity)
    .slice(0, 5);
  const topHour = [...hours].sort((a, b) => b[1] - a[1])[0];
  const topChannel = [...channels].sort((a, b) => b[1] - a[1])[0];
  return {
    days: valid.length,
    avgSalesMinor: Math.round(
      valid.reduce((sum, r) => sum + r.salesTotalMinor, 0) / valid.length,
    ),
    avgOrders: valid.reduce((sum, r) => sum + r.orderCount, 0) / valid.length,
    products: averageProducts,
    topHour: topHour?.[1] ? { hour: topHour[0], orders: topHour[1] } : null,
    topChannel: topChannel?.[1]
      ? { type: topChannel[0], orders: topChannel[1] }
      : null,
    truncatedProducts: valid.some((r) => r.byProduct.length >= 50),
  };
}

function isRecordedReport(report: DetailedReportDto) {
  return (
    Number.isFinite(report.orderCount) &&
    report.orderCount >= 0 &&
    Number.isFinite(report.salesTotalMinor) &&
    Boolean(report.cash?.sessions.length) &&
    report.cash.sessions.every((s) => s.status === "CLOSED")
  );
}

export function OwnerDemand({ day, scope }: { day: string; scope: string }) {
  const [state, setState] = useState<{
    status: "idle" | "loading" | "done" | "error";
    value?: ReturnType<typeof summarizeDemand>;
    message?: string;
  }>({ status: "idle" });
  const requestId = useRef(0);
  useEffect(() => {
    requestId.current += 1;
    setState({ status: "idle" });
    return () => {
      requestId.current += 1;
    };
  }, [day, scope]);
  const estimate = async () => {
    const currentRequest = ++requestId.current;
    const days = priorComparableDays(day);
    if (!days.length) {
      setState({
        status: "error",
        message: "La fecha comercial no es válida.",
      });
      return;
    }
    setState({ status: "loading" });
    try {
      const reports: DetailedReportDto[] = [];
      for (const date of days) {
        if (requestId.current !== currentRequest) return;
        reports.push(
          await window.gastronomy.getDetailedReport({
            dateFrom: date,
            dateTo: date,
          }),
        );
      }
      if (requestId.current === currentRequest)
        setState({ status: "done", value: summarizeDemand(reports) });
    } catch {
      if (requestId.current === currentRequest)
        setState({
          status: "error",
          message:
            "No se pudieron consultar los días comparables. Intentá nuevamente.",
        });
    }
  };
  return (
    <Panel title="Demanda histórica" kicker="Mismo día de la semana">
      <div className="owner-actions">
        <button
          type="button"
          onClick={estimate}
          disabled={state.status === "loading"}
        >
          {state.status === "loading" ? "Consultando…" : "Estimar demanda"}
        </button>
      </div>
      {state.status === "error" ? <Info>{state.message}</Info> : null}
      {state.status === "done" && !state.value ? (
        <Info>
          Hay menos de 3 días comparables registrados; no alcanza la muestra
          mínima.
        </Info>
      ) : null}
      {state.value ? (
        <>
          <Info>
            Referencia orientativa: promedio histórico de {state.value.days}{" "}
            días comparables. No es ritmo en tiempo real ni pronóstico
            garantizado.
          </Info>
          <div className="owner-metrics">
            <Metric
              label="Venta neta promedio"
              value={formatMoney(state.value.avgSalesMinor)}
              note="Por día comparable"
            />
            <Metric
              label="Pedidos promedio"
              value={new Intl.NumberFormat("es-AR", {
                maximumFractionDigits: 1,
              }).format(state.value.avgOrders)}
              note="Por día comparable"
            />
          </div>
          {state.value.topHour ? (
            <Line
              label="Hora pico por pedidos"
              value={`${String(state.value.topHour.hour).padStart(2, "0")}:00`}
              detail={`${state.value.topHour.orders} pedidos acumulados en la muestra`}
            />
          ) : null}
          {state.value.topChannel ? (
            <Line
              label="Canal con más pedidos"
              value={
                typeLabels[
                  state.value.topChannel.type as keyof typeof typeLabels
                ] ?? state.value.topChannel.type
              }
              detail="Acumulado de la muestra"
            />
          ) : null}
          {state.value.products.length ? (
            <>
              <p>Productos con mayor cantidad promedio por día</p>
              {state.value.products.map((product) => (
                <Line
                  key={product.name}
                  label={product.name}
                  value={new Intl.NumberFormat("es-AR", {
                    maximumFractionDigits: 2,
                  }).format(product.averageQuantity)}
                  detail="Unidades por día comparable"
                />
              ))}
              {state.value.truncatedProducts ? (
                <Info>
                  Los informes diarios incluyen hasta 50 productos. Fuera de ese
                  ranking, las cantidades pueden estar subestimadas.
                </Info>
              ) : null}
            </>
          ) : (
            <Info>Sin productos registrados en la muestra comparable.</Info>
          )}
        </>
      ) : null}
    </Panel>
  );
}
