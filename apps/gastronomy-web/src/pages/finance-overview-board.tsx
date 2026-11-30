import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { FinanceReportDto } from "@gastronomy/contracts";
import { ChartDonut, TrendUp } from "@phosphor-icons/react";
import { formatMoney } from "../lib";
import "./finance-overview-board.css";

export interface FinanceOverviewBoardProps {
  report: FinanceReportDto;
  previousReport: FinanceReportDto | null;
  comparisonLabel: string;
  /** Presentational slot; caller owns agenda contents and all interactions. */
  agenda: ReactNode;
}

const netExpenses = (report: FinanceReportDto) =>
  report.netExpensesMinor ?? report.expensesMinor;
const signedAmount = (amount: number) =>
  amount === 0
    ? formatMoney(0)
    : `${amount > 0 ? "+" : "−"} ${formatMoney(Math.abs(amount))}`;

function ComparisonMetric({
  label,
  current,
  previous,
  lowerIsBetter = false,
}: {
  label: string;
  current: number;
  previous: number;
  lowerIsBetter?: boolean;
}) {
  const delta = current - previous;
  const change = previous === 0 ? null : (100 * delta) / Math.abs(previous);
  const favorable = lowerIsBetter ? delta < 0 : delta > 0;
  return (
    <div className="finance-board__comparison-metric">
      <span>{label}</span>
      <b>{formatMoney(current)}</b>
      <small className="finance-board__previous">
        Anterior: {formatMoney(previous)}{" "}
        <span
          className={
            delta === 0
              ? "is-neutral"
              : favorable
                ? "is-positive"
                : "is-negative"
          }
        >
          · Δ {signedAmount(delta)}
          {change === null ? "" : ` (${change.toFixed(1)}%)`}
          {change === null && (
            <span className="sr-only"> · sin base porcentual</span>
          )}
        </span>
      </small>
    </div>
  );
}

export function FinanceOverviewBoard({
  report,
  previousReport,
  comparisonLabel,
  agenda,
}: FinanceOverviewBoardProps) {
  const totalItems = report.costedItems + report.unknownCostItems;
  const lineCoverage =
    totalItems > 0 ? Math.round((100 * report.costedItems) / totalItems) : null;
  const coveredSales = Math.max(
    0,
    report.salesMinor - report.unknownCostSalesMinor,
  );
  const salesCoverage =
    report.salesMinor > 0
      ? Math.min(100, Math.round((100 * coveredSales) / report.salesMinor))
      : null;
  const expenses = netExpenses(report);
  const costedCost = report.cogsMinor + report.deliveryCostsMinor;

  return (
    <div className="finance-board">
      <div className="finance-board__grid">
        <section
          className="finance-board__panel finance-board__result"
          aria-labelledby="finance-board-result-title"
        >
          <header className="finance-board__hero">
            <p className="finance-board__eyebrow">
              <TrendUp size={16} weight="regular" aria-hidden="true" />
              Desempeño del período
            </p>
            <h2 id="finance-board-result-title">
              Resultado operativo estimado
            </h2>
            <strong className="finance-board__total">
              {formatMoney(report.estimatedOperatingProfitMinor)}
            </strong>
            {report.unknownCostItems > 0 && (
              <p className="finance-board__warning" role="note">
                <b>Costo parcial</b>
                <span aria-hidden="true">·</span>No descuenta los costos que
                faltan cargar.
              </p>
            )}
          </header>
          <div className="finance-board__composition">
            <p className="finance-board__eyebrow">
              Cómo se compone el resultado
            </p>
            <div className="finance-board__row">
              <span>
                Ventas confirmadas{" "}
                <Link
                  to={`/informes?desde=${encodeURIComponent(report.from)}&hasta=${encodeURIComponent(report.to)}`}
                >
                  Ver detalle
                </Link>
                {report.refundsMinor !== 0 && (
                  <small className="finance-board__detail">
                    Devoluciones descontadas: {formatMoney(report.refundsMinor)}
                  </small>
                )}
              </span>
              <b>{formatMoney(report.salesMinor)}</b>
            </div>
            <div className="finance-board__row finance-board__sub">
              <div>
                {report.unknownCostItems ? "Costo conocido" : "Costo vendido"}{" "}
                <small>· comida y reparto</small>
                <details>
                  <summary>Desglose</summary>
                  <span>
                    Comida {formatMoney(report.cogsMinor)} · Reparto{" "}
                    {formatMoney(report.deliveryCostsMinor)}
                  </span>
                </details>
              </div>
              <b>{signedAmount(-costedCost)}</b>
            </div>
            <div className="finance-board__row finance-board__sub">
              <span>Comisiones</span>
              <b>{signedAmount(-(report.commissionCostsMinor ?? 0))}</b>
            </div>
            <div className="finance-board__row finance-board__sum">
              <span>Margen bruto estimado</span>
              <b>{formatMoney(report.grossProfitMinor)}</b>
            </div>
            <div className="finance-board__row finance-board__sub">
              <div>
                Gastos operativos netos{" "}
                <details>
                  <summary>Desglose</summary>
                  <span>
                    Fijos {formatMoney(report.fixedMinor)} · Reintegros{" "}
                    {formatMoney(report.expenseReturnsMinor ?? 0)}
                  </span>
                </details>
              </div>
              <b>{signedAmount(-(expenses - report.payrollMinor))}</b>
            </div>
            <div className="finance-board__row finance-board__sub">
              <span>Sueldos</span>
              <b>{signedAmount(-report.payrollMinor)}</b>
            </div>
            <div className="finance-board__row">
              <span>Ajustes de gestión</span>
              <b>{formatMoney(report.managementAdjustmentMinor ?? 0)}</b>
            </div>
          </div>
          <div className="finance-board__pending">
            <span>Pendiente de pago del período</span>
            <b>{formatMoney(report.unpaidMinor)}</b>
          </div>
          <p className="finance-board__footnote">
            Las ventas incluyen pendientes de cobro; las compras de stock se
            muestran aparte.
          </p>
        </section>

        <aside className="finance-board__aside">
          <div className="finance-board__agenda-slot">{agenda}</div>
          <section
            className="finance-board__panel finance-board__coverage"
            aria-labelledby="finance-board-coverage-title"
          >
            <p className="finance-board__eyebrow">
              <ChartDonut size={16} weight="regular" aria-hidden="true" />
              Calidad de los datos
            </p>
            <h2 id="finance-board-coverage-title">Cobertura de costos</h2>
            <div className="finance-board__bars">
              <CoverageBar label="Líneas con costo" value={lineCoverage} />
              <CoverageBar
                label="Importe de ventas con costo"
                value={salesCoverage}
                detail={
                  formatMoney(coveredSales) + " de ventas con costo conocido"
                }
              />
            </div>
            <div className="finance-board__coverage-note">
              {report.unknownCostItems > 0 ? (
                <>
                  <div className="finance-board__coverage-actions">
                    <b>
                      {report.unknownCostItems}{" "}
                      {report.unknownCostItems === 1
                        ? "línea sin"
                        : "líneas sin"}{" "}
                      costo cargado
                    </b>
                    <Link
                      className="finance-board__unknown-link"
                      to="/catalogo?costo=sin"
                    >
                      Ver productos sin costo
                    </Link>
                  </div>
                  <p>
                    {report.unknownCostItems === 1
                      ? "Representa"
                      : "Representan"}{" "}
                    {formatMoney(report.unknownCostSalesMinor)} en ventas, no en
                    costos.
                  </p>
                </>
              ) : (
                <b>
                  {totalItems
                    ? "Todas las líneas vendidas tienen costo conocido."
                    : "Sin líneas de venta en el período."}
                </b>
              )}
            </div>
          </section>
        </aside>
      </div>

      {previousReport && (
        <section
          className="finance-board__panel finance-board__comparison"
          aria-labelledby="finance-board-comparison-title"
        >
          <div className="finance-board__comparison-heading">
            <div>
              <p className="finance-board__eyebrow">Evolución</p>
              <h2 id="finance-board-comparison-title">
                Comparación con el período anterior
              </h2>
            </div>
            <p>
              {comparisonLabel}
              {[
                previousReport.salesMinor,
                previousReport.grossProfitMinor,
                netExpenses(previousReport),
                previousReport.estimatedOperatingProfitMinor,
              ].every((v) => v === 0)
                ? " · sin base porcentual"
                : ""}
            </p>
          </div>
          <div className="finance-board__comparison-grid">
            <ComparisonMetric
              label="Ventas confirmadas"
              current={report.salesMinor}
              previous={previousReport.salesMinor}
            />
            <ComparisonMetric
              label="Margen bruto estimado"
              current={report.grossProfitMinor}
              previous={previousReport.grossProfitMinor}
            />
            <ComparisonMetric
              label="Gastos netos"
              current={expenses}
              previous={netExpenses(previousReport)}
              lowerIsBetter
            />
            <ComparisonMetric
              label="Resultado operativo estimado"
              current={report.estimatedOperatingProfitMinor}
              previous={previousReport.estimatedOperatingProfitMinor}
            />
          </div>
        </section>
      )}
    </div>
  );
}

function CoverageBar({
  label,
  value,
  detail,
}: {
  label: string;
  value: number | null;
  detail?: string;
}) {
  return (
    <div className="finance-board__coverage-bar" title={detail}>
      <div>
        <span>{label}</span>
        <b>{value === null ? "Sin base" : value + "%"}</b>
      </div>
      <div
        className="finance-board__track"
        role={value === null ? undefined : "meter"}
        aria-label={value === null ? undefined : label}
        aria-valuemin={value === null ? undefined : 0}
        aria-valuemax={value === null ? undefined : 100}
        aria-valuenow={value ?? undefined}
        aria-valuetext={
          value !== null && detail ? value + "% · " + detail : undefined
        }
      >
        <span style={{ width: (value ?? 0) + "%" }} />
      </div>
    </div>
  );
}
