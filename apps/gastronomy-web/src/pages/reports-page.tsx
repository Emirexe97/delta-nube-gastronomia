import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { DetailedReportDto, ReportFilters } from "@gastronomy/contracts";
import {
  CalendarDots,
  CashRegister,
  ChartPieSlice,
  Clock,
  DownloadSimple,
  Package,
  Wallet,
} from "@phosphor-icons/react";
import { Card, HelpTip } from "@gastronomy/ui";
import { formatMoney, humanError, typeLabels } from "../lib";
import { SortHeader, formattedSortValue, useTableSort } from "../components/table-sort";
import { ReportsOverview } from "./reports-overview";
import { ReportsCashTable } from "./reports-cash-table";
import { initialReportPeriod, validReportPeriod } from "./reports-period";
import "./reports-page.css";

const sections = [
  ["summary", "Resumen", ChartPieSlice],
  ["products", "Productos y categorías", Package],
  ["payments", "Canales y cobros", Wallet],
  ["people", "Personal y horarios", Clock],
  ["cash", "Caja y reparto", CashRegister],
] as const;
type Section = (typeof sections)[number][0];

export function ReportsPage() {
  const [params] = useSearchParams();
  const from = params.get("desde") ?? "",
    to = params.get("hasta") ?? "";
  return (
    <ReportsWorkspace key={JSON.stringify([from, to])} from={from} to={to} />
  );
}

function ReportsWorkspace({ from, to }: { from: string; to: string }) {
  const [range, setRange] = useState(() => initialReportPeriod(from, to));
  const [section, setSection] = useState<Section>("summary");
  const validPeriod = validReportPeriod(range.dateFrom, range.dateTo);
  const report = useQuery({
    queryKey: ["detailed-report", range.dateFrom, range.dateTo],
    queryFn: () => window.gastronomy.getDetailedReport(range),
    enabled: validPeriod,
  });
  // This export reads confirmed orders; unlike an order/payment mutation it must not
  // invalidate or rewrite business state. Bind the dialog to the range that was clicked.
  const csv = useMutation({
    mutationFn: (selected: ReportFilters) =>
      window.gastronomy.exportSalesCsv(selected),
  });
  const currentExport =
    csv.variables?.dateFrom === range.dateFrom &&
    csv.variables?.dateTo === range.dateTo;
  const result = report.data;
  return (
    <div data-enter-navigation className="reports-page panel-enter">
      <header className="reports-page__head">
        <div>
          <h2>Informes operativos</h2>
        </div>
        <button
          type="button"
          className="reports-page__export"
          disabled={csv.isPending || !validPeriod}
          title="Exporta los pedidos confirmados por su día comercial de creación, incluidos su total y el importe pagado"
          onClick={() => csv.mutate({ ...range })}
        >
          <DownloadSimple aria-hidden="true" size={16} />
          {csv.isPending ? "Exportando…" : "Exportar ventas CSV"}
        </button>
      </header>
      <nav className="reports-page__tabs" aria-label="Secciones de Informes">
        {sections.map(([key, label, Icon]) => (
          <button
            type="button"
            key={key}
            aria-current={section === key ? "page" : undefined}
            onClick={() => setSection(key)}
          >
            <Icon aria-hidden="true" size={16} />
            {label}
          </button>
        ))}
      </nav>
      <div
        className="reports-period"
        role="group"
        aria-label="Período del informe"
      >
        <span className="reports-period__title">
          <CalendarDots aria-hidden="true" size={31} />
          Período
          <HelpTip label="Fechas de ventas y devoluciones">
            Las ventas netas corresponden al día original de la venta. Las devoluciones de caja se muestran el día en que se hicieron.
          </HelpTip>
        </span>
        <label>
          Día comercial desde
          <input
            type="date"
            value={range.dateFrom}
            onChange={(e) => setRange({ ...range, dateFrom: e.target.value })}
          />
        </label>
        <label>
          Hasta
          <input
            type="date"
            value={range.dateTo}
            onChange={(e) => setRange({ ...range, dateTo: e.target.value })}
          />
        </label>
      </div>
      {currentExport && csv.isSuccess && (
        <p role="status" className="reports-notice">
          {csv.data.path
            ? "Archivo guardado en " + csv.data.path
            : "Exportación cancelada"}
        </p>
      )}
      {currentExport && csv.isError && (
        <p role="alert" className="reports-notice error">
          {humanError(csv.error)}
        </p>
      )}
      {!validPeriod ? (
        <p role="alert" className="reports-notice error">
          Ingresá un período válido: la fecha inicial no puede ser posterior a
          la final.
        </p>
      ) : report.isError ? (
        <p role="alert" className="reports-notice error">
          {humanError(report.error, "No se pudo calcular el informe.")}
        </p>
      ) : !result || report.isLoading ? (
        <p role="status" className="reports-loading">
          Calculando informe…
        </p>
      ) : (
        <ReportSection section={section} report={result} />
      )}
    </div>
  );
}

function ReportSection({
  section,
  report: r,
}: {
  section: Section;
  report: DetailedReportDto;
}) {
  switch (section) {
    case "summary":
      return (
        <ReportsOverview
          report={r}
          cashTable={<ReportsCashTable cash={r.cash} />}
        />
      );
    case "products":
      return (
        <div className="reports-detail-grid">
          <ReportTable
            title="Productos más vendidos"
            headers={["Producto", "Cantidad", "Facturación"]}
            rows={r.byProduct.map((row) => [
              row.name,
              String(row.quantity),
              formatMoney(row.amountMinor),
            ])}
          />
          <ReportTable
            title="Categorías"
            headers={["Categoría", "Cantidad", "Facturación"]}
            rows={r.byCategory.map((row) => [
              row.name,
              String(row.quantity),
              formatMoney(row.amountMinor),
            ])}
          />
        </div>
      );
    case "payments": {
      const total = r.byPaymentMethod.reduce(
        (sum, row) => sum + row.amountMinor,
        0,
      );
      const canShare =
        total > 0 && r.byPaymentMethod.every((row) => row.amountMinor >= 0);
      return (
        <div className="reports-detail-grid">
          <ReportTable
            title="Canales"
            headers={["Canal", "Pedidos", "Facturación"]}
            rows={r.byType.map((row) => [
              typeLabels[row.type],
              String(row.orderCount),
              formatMoney(row.amountMinor),
            ])}
          />
          <ReportTable
            title="Medios de pago"
            headers={["Medio", "Participación", "Importe"]}
            rows={r.byPaymentMethod.map((row) => [
              row.name,
              canShare ? percent.format(row.amountMinor / total) : "—",
              formatMoney(row.amountMinor),
            ])}
          />
        </div>
      );
    }
    case "people":
      return (
        <div className="reports-detail-grid">
          <ReportTable
            title="Ventas por hora"
            headers={["Hora", "Pedidos", "Facturación"]}
            rows={r.byHour.map((row) => [
              String(row.hour).padStart(2, "0") + ":00",
              String(row.orderCount),
              formatMoney(row.amountMinor),
            ])}
          />
          <ReportTable
            title="Por mozo / operador"
            headers={["Usuario", "Pedidos", "Facturación"]}
            rows={r.byWaiter.map((row) => [
              row.name,
              String(row.orderCount),
              formatMoney(row.amountMinor),
            ])}
          />
        </div>
      );
    case "cash":
      return (
        <>
          <ReportsCashTable cash={r.cash} />
          <div className="reports-detail-grid">
            <ReportStats
              title="Caja acumulada"
              rows={[
                ["Cambio inicial", r.cash.openingMinor],
                ["Ingresos", r.cash.incomeMinor],
                ["Gastos", r.cash.expenseMinor],
                ["Retiros", r.cash.withdrawalMinor],
                ["Devoluciones", r.cash.refundMinor],
              ]}
            />
            <ReportStats
              title="Saldos de reparto"
              rows={[
                ["Repartidores deben", r.delivery.pendingDriverOwesMinor],
                ["Negocio debe", r.delivery.pendingBusinessOwesMinor],
              ]}
            />
          </div>
        </>
      );
  }
}
const percent = new Intl.NumberFormat("es-AR", {
  style: "percent",
  maximumFractionDigits: 1,
});

function ReportTable({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: string[];
  rows: string[][];
}) {
  const sort = useTableSort();
  const sortedRows = sort.rows(rows, (row, column) => formattedSortValue(row[headers.indexOf(column)] ?? ""));
  return (
    <Card className="reports-detail-card">
      <h3>{title}</h3>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table aria-label={title} className="dn-table">
            <thead>
              <tr>
                {headers.map((h, k) => (
                  <SortHeader scope="col" key={h} sort={sort} column={h} className={k ? "text-right" : ""}>
                    {h}
                  </SortHeader>
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((cells, index) => (
                <tr key={index}>
                  {cells.map((cell, k) => (
                    <td
                      key={k}
                      className={
                        k
                          ? "text-right whitespace-nowrap"
                          : "[overflow-wrap:anywhere]"
                      }
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="reports-empty">Sin datos para el rango</p>
      )}
    </Card>
  );
}
function ReportStats({
  title,
  rows,
}: {
  title: string;
  rows: [string, number][];
}) {
  return (
    <Card className="reports-detail-card">
      <h3>{title}</h3>
      <dl className="reports-stat-list">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{formatMoney(value)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
