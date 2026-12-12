import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import type {
  BootstrapDto,
  DetailedReportDto,
  ReportFilters,
} from "@gastronomy/contracts";
import { formatMoney } from "../lib";
import { OwnerControl, OwnerCustomers } from "./owner-review";
import { OwnerProducts } from "./owner-products";
import { OwnerMoney } from "./owner-money";
import { OwnerSales } from "./owner-sales";
import { OwnerDemand } from "./owner-demand";
import { OwnerOverview } from "./owner-overview";
import {
  comparisonRanges,
  deltaPercent,
  rangeFor,
  rangeLabel,
  reportsLink,
  type OwnerPeriod,
} from "./owner-period";
import { Info, Line, Metric, Panel } from "./owner-ui";
import type { OwnerTab } from "./owner-workspace";

interface Props {
  data: BootstrapDto;
  day: string;
  calendar: string;
  now: number;
  scope: string;
  active: Exclude<OwnerTab, "turno">;
}

// Each report is local, opt-in and invalidated together with the bootstrap
// after a mutation. No reports are read when showing the operational shift.
function useReport(scope: string, range: ReportFilters, enabled = true) {
  return useQuery({
    queryKey: ["bootstrap", "summary", scope, range.dateFrom, range.dateTo],
    queryFn: () => window.gastronomy.getDetailedReport(range),
    networkMode: "always",
    retry: false,
    staleTime: 0,
    enabled,
  });
}

function ReportMessage({
  error,
  retry,
  label,
}: {
  error: boolean;
  retry: () => void;
  label: string;
}) {
  return error ? (
    <div className="owner-actions" role="alert">
      No se pudo cargar {label}.{" "}
      <button type="button" onClick={retry}>
        Reintentar
      </button>
    </div>
  ) : (
    <p className="owner-info" role="status">
      Cargando {label}…
    </p>
  );
}

export function SalesMetrics({ report }: { report: DetailedReportDto }) {
  return (
    <div className="owner-metrics owner-hero">
      <Metric
        label="Ventas netas"
        value={formatMoney(report.salesTotalMinor)}
        note={rangeLabel(report.filters)}
      />
      <Metric
        label="Pedidos"
        value={report.orderCount.toLocaleString("es-AR")}
        note="Con cobro neto"
      />
      <Metric
        label="Ticket promedio"
        value={report.orderCount ? formatMoney(report.averageTicketMinor) : "—"}
        note="Por pedido"
      />
    </div>
  );
}

function Comparison({
  day,
  period,
  scope,
}: {
  day: string;
  period: OwnerPeriod;
  scope: string;
}) {
  const [recent, base] = comparisonRanges(day, period);
  const current = useReport(scope, recent);
  const previous = useReport(scope, base);
  const a = current.data,
    b = previous.data;
  return (
    <Panel title="Cómo cambió la venta" kicker="Jornadas completas">
      <Info>
        {rangeLabel(recent)} frente a {rangeLabel(base)}
      </Info>
      {current.isError || previous.isError || !a || !b ? (
        <ReportMessage
          label="la comparación"
          error={current.isError || previous.isError}
          retry={() => {
            void current.refetch();
            void previous.refetch();
          }}
        />
      ) : !a.cash.sessions.length ||
        !b.cash.sessions.length ||
        [...a.cash.sessions, ...b.cash.sessions].some(
          (s) => s.status !== "CLOSED",
        ) ? (
        <Info>Faltan cierres para comparar estos períodos.</Info>
      ) : (
        <>
          <Line
            label="Ventas netas"
            detail={
              formatMoney(a.salesTotalMinor) +
              " vs. " +
              formatMoney(b.salesTotalMinor)
            }
            value={deltaPercent(a.salesTotalMinor, b.salesTotalMinor)}
          />
          <Line
            label="Pedidos"
            detail={a.orderCount + " vs. " + b.orderCount}
            value={deltaPercent(a.orderCount, b.orderCount)}
          />
          {a.orderCount > 0 && b.orderCount > 0 && (
            <Line
              label="Ticket promedio"
              detail={
                formatMoney(a.averageTicketMinor) +
                " vs. " +
                formatMoney(b.averageTicketMinor)
              }
              value={deltaPercent(a.averageTicketMinor, b.averageTicketMinor)}
            />
          )}
        </>
      )}
    </Panel>
  );
}

const periodLabels = {
  day: "Día comercial",
  week: "Últimos 7 días",
  month: "Mes a la fecha",
} as const;
export default function OwnerSections(props: Props) {
  const { active, scope, data, day, calendar, now } = props;
  const permissions = data.currentUser.permissions;
  const reports =
    permissions.includes("reports.view") || permissions.includes("*");
  const finance =
    permissions.includes("finance.view") || permissions.includes("*");
  const cacheScope = JSON.stringify([scope, permissions]);
  const [period, setPeriod] = useState<OwnerPeriod>(
    active === "productos" ? "week" : "day",
  );
  const selectable = active === "ventas" || active === "productos";
  const range = rangeFor(day, selectable ? period : "day");
  const showReport =
    reports && (selectable || active === "general" || active === "dinero");
  const report = useReport(cacheScope, range, showReport);
  const week = useReport(
    cacheScope,
    rangeFor(day, "week"),
    reports && active === "general",
  );
  const financialRange =
    active === "dinero" ? rangeFor(calendar, "month") : range;
  const showFinance =
    finance && (active === "productos" || active === "dinero");
  const financial = useQuery({
    queryKey: [
      "bootstrap",
      "owner-finance",
      cacheScope,
      financialRange.dateFrom,
      financialRange.dateTo,
    ],
    queryFn: () =>
      window.gastronomy.getFinanceReport({
        from: financialRange.dateFrom,
        to: financialRange.dateTo,
      }),
    enabled: showFinance,
    networkMode: "always",
    retry: false,
    staleTime: 0,
  });
  if (active === "clientes")
    return <OwnerCustomers data={data} today={calendar} scope={scope} />;
  if (active === "control")
    return <OwnerControl data={data} today={day} scope={scope} />;
  const result = showReport && !report.isError ? report.data : undefined;
  const money = showFinance && !financial.isError ? financial.data : undefined;
  return (
    <>
      {selectable && (
        <div className="owner-period">
          <div
            className="owner-actions"
            role="group"
            aria-label="Período del resumen"
          >
            {(["day", "week", "month"] as const).map((id) => (
              <button
                type="button"
                key={id}
                aria-pressed={period === id}
                onClick={() => setPeriod(id)}
              >
                {periodLabels[id]}
              </button>
            ))}
          </div>
          <Link to={reportsLink(range)}>
            {rangeLabel(range)} · Ver en Informes →
          </Link>
        </div>
      )}
      {showReport && !result && (
        <ReportMessage
          label="el informe de ventas"
          error={report.isError}
          retry={() => void report.refetch()}
        />
      )}
      {showFinance && !money && (
        <ReportMessage
          label="los datos financieros"
          error={financial.isError}
          retry={() => void financial.refetch()}
        />
      )}
      {active === "general" && (
        <>
          {result && <SalesMetrics report={result} />}
          {reports && week.isError && (
            <ReportMessage
              label="el ranking de productos"
              error
              retry={() => void week.refetch()}
            />
          )}
          <OwnerOverview
            scope={scope}
            data={data}
            now={now}
            report={result}
            week={reports && !week.isError ? week.data : undefined}
          />
        </>
      )}
      {active === "dinero" && (
        <OwnerMoney
          scope={scope}
          data={data}
          report={result}
          finance={money}
          today={calendar}
        />
      )}
      {active === "productos" && result && (
        <OwnerProducts
          data={data}
          report={result}
          finance={money}
          scope={cacheScope}
        />
      )}
      {active === "ventas" && result && (
        <>
          <SalesMetrics report={result} />
          <OwnerSales report={result} period={period} storageKey={scope} />
          <div className="owner-grid">
            <Comparison scope={cacheScope} day={day} period={period} />
            <OwnerDemand key={day} day={day} scope={cacheScope} />
          </div>
        </>
      )}
    </>
  );
}
