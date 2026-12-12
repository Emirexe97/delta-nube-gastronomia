import { channelMarginLeader, channelMarginRows } from "../channel-margin";
import { useState } from "react";
import { rangeLabel, shiftDay } from "./owner-period";
import type {
  BootstrapDto,
  DetailedReportDto,
  FinanceReportDto,
} from "@gastronomy/contracts";
import { Link } from "react-router-dom";
import { formatMoney } from "../lib";
import { Info, Line, Metric, Panel } from "./owner-ui";

const can = (data: BootstrapDto, permission: string) =>
  data.currentUser.permissions.includes("*") ||
  data.currentUser.permissions.includes(permission);

export function dueBuckets(finance: FinanceReportDto, today: string) {
  const seen = new Set<string>();
  const unpaid = finance.dueAgenda.filter((item) => {
    if (item.paidAt || item.forecast || item.cancelledAt || seen.has(item.id))
      return false;
    seen.add(item.id);
    return true;
  });
  return {
    overdue: unpaid.filter((item) => item.dueOn < today),
    nextSevenDays: unpaid.filter(
      (item) => item.dueOn >= today && item.dueOn <= shiftDay(today, 6),
    ),
  };
}

export function costCoverage(finance: FinanceReportDto) {
  const coveredSales = Math.max(
    0,
    finance.salesMinor - finance.unknownCostSalesMinor,
  );
  return {
    salesPercent:
      finance.salesMinor > 0
        ? Math.min(100, Math.round((coveredSales * 100) / finance.salesMinor))
        : null,
    linePercent:
      finance.costedItems + finance.unknownCostItems > 0
        ? Math.round(
            (finance.costedItems * 100) /
              (finance.costedItems + finance.unknownCostItems),
          )
        : null,
    incomplete:
      finance.unknownCostItems > 0 || finance.unknownCostSalesMinor > 0,
  };
}

export function recordedBreakEven(finance: FinanceReportDto) {
  const expenses = finance.netExpensesMinor ?? finance.expensesMinor;
  if (
    finance.unknownCostItems ||
    finance.unknownCostSalesMinor ||
    !finance.costedItems ||
    finance.salesMinor <= 0 ||
    finance.grossProfitMinor <= 0 ||
    expenses <= 0
  )
    return null;
  const required = Math.ceil(
    expenses / (finance.grossProfitMinor / finance.salesMinor),
  );
  return Number.isSafeInteger(required) ? required : null;
}

function MarginGoal({
  scope,
  finance,
}: {
  scope: string;
  finance: FinanceReportDto;
}) {
  const key = "gastronomy.summary.margin:" + scope;
  const [goal, setGoal] = useState(() => {
    try {
      const n = Number(window.localStorage.getItem(key));
      if (n > 0 && n <= 100) return n;
    } catch {
      /* Browser storage may be unavailable. */
    }
    return null;
  });
  const [error, setError] = useState(false);
  const margin =
    finance.salesMinor > 0 && !costCoverage(finance).incomplete
      ? (finance.grossProfitMinor / finance.salesMinor) * 100
      : null;
  return (
    <>
      <Line
        label="Margen bruto sobre ventas"
        value={
          margin == null
            ? "—"
            : margin.toLocaleString("es-AR", { maximumFractionDigits: 1 }) + "%"
        }
        detail={
          goal
            ? "Meta: " +
              goal.toLocaleString("es-AR") +
              "%" +
              (margin == null
                ? " · Sin base completa"
                : margin >= goal
                  ? " · Alcanzada"
                  : " · Por debajo de la meta")
            : undefined
        }
      />
      <details className="owner-config">
        <summary>Objetivo de margen mensual</summary>
        <form
          className="owner-sales-goal-form"
          onSubmit={(e) => {
            e.preventDefault();
            const raw = new FormData(e.currentTarget).get("margin");
            try {
              if (raw) window.localStorage.setItem(key, String(raw));
              else window.localStorage.removeItem(key);
              setGoal(raw ? Number(raw) : null);
              setError(false);
            } catch {
              setError(true);
            }
          }}
        >
          <label>
            Margen bruto deseado (%)
            <input
              type="number"
              name="margin"
              min="0.1"
              max="100"
              step="0.1"
              defaultValue={goal ?? ""}
            />
          </label>
          <div className="owner-actions">
            <button type="submit">Guardar margen</button>
          </div>
        </form>
        <Info>Dejá el campo vacío para quitar el objetivo de este equipo.</Info>
        {error && <p role="alert">No se pudo guardar el objetivo.</p>}
      </details>
    </>
  );
}

const sum = (rows: Array<{ amountMinor: number }>) =>
  rows.reduce((total, row) => total + row.amountMinor, 0);
const pct = (n: number | null) => (n === null ? "Sin base" : `${n}%`);

function ChannelMargins({ finance }: { finance: FinanceReportDto }) {
  const rows = channelMarginRows(finance);
  const complete =
    finance.unknownCostItems === 0 &&
    finance.unknownCostSalesMinor === 0 &&
    (finance.unknownCostOrders?.length ?? 0) === 0;
  const winner = complete ? channelMarginLeader(rows) : null;
  return (
    <Panel title="Qué canal deja más" kicker="Margen bruto estimado · mes">
      {!complete && (
        <Info>
          Hay costos de venta incompletos; no se puede comparar el margen de los
          canales.
        </Info>
      )}
      {rows.map((row) => (
        <Line
          key={row.channel}
          label={`${row.name} · ${row.orderCount} pedidos`}
          value={`${formatMoney(row.salesMinor)} ventas · ${row.marginAvailable ? `${formatMoney(row.grossMarginMinor)} (${row.marginPercent}%) · ${formatMoney(row.marginPerOrder ?? 0)}/pedido` : "margen sin base"}`}
          detail={
            winner?.channel === row.channel
              ? "Mayor margen bruto estimado entre canales con ventas."
              : undefined
          }
        />
      ))}
      {!rows.some((row) => row.salesMinor > 0) && complete && (
        <Info>Sin ventas por canal en este período.</Info>
      )}
    </Panel>
  );
}

export function OwnerMoney({
  data,
  report,
  finance,
  today,
  scope,
}: {
  scope: string;
  data: BootstrapDto;
  report?: DetailedReportDto;
  finance?: FinanceReportDto;
  today: string;
}) {
  const session = data.cashSession;
  const lastClosed = report?.cash.sessions
    .filter((item) => item.closedAt && item.differenceMinor !== null)
    .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""))[0];
  const due = finance ? dueBuckets(finance, today) : null;
  const coverage = finance ? costCoverage(finance) : null;
  const expenses = finance
    ? (finance.netExpensesMinor ?? finance.expensesMinor)
    : 0;
  const operatingExpenses = finance
    ? Math.max(0, expenses - finance.payrollMinor)
    : 0;
  const costTotal = finance
    ? finance.cogsMinor +
      finance.deliveryCostsMinor +
      (finance.commissionCostsMinor ?? 0) +
      expenses
    : 0;
  const breakEven = finance ? recordedBreakEven(finance) : null;
  const costRate =
    finance && finance.salesMinor > 0
      ? Math.round((costTotal * 100) / finance.salesMinor)
      : null;
  const reportsEnabled = can(data, "reports.view");
  const financeEnabled = can(data, "finance.view");
  const deliveryEnabled =
    data.settings.modules.delivery && data.settings.deliverySettlementEnabled;

  return (
    <div className="owner-grid">
      {reportsEnabled && report && (
        <>
          <Panel title="Ventas del día" kicker="Jornada comercial">
            <div className="owner-metrics">
              <Metric
                label="Ventas netas"
                value={formatMoney(report.salesTotalMinor)}
                note="Envíos incluidos"
              />
              <Metric label="Pedidos" value={report.orderCount} />
              <Metric
                label="Ticket promedio"
                value={formatMoney(report.averageTicketMinor)}
              />
            </div>
            <Line
              label="Detalle de ventas y cobros"
              value={
                <Link
                  to={`/informes?desde=${encodeURIComponent(report.filters.dateFrom)}&hasta=${encodeURIComponent(report.filters.dateTo)}`}
                >
                  Ver informes
                </Link>
              }
            />
          </Panel>
          <Panel title="Cobros y caja" kicker="Período diario">
            <div className="owner-metrics">
              <Metric
                label="Cobros registrados"
                value={formatMoney(sum(report.byPaymentMethod))}
              />
              <Metric
                label="Efectivo esperado · turno abierto"
                value={
                  session
                    ? formatMoney(session.expectedAmountMinor)
                    : "Sin caja abierta"
                }
              />
            </div>
            <Line
              label="Última diferencia de cierre"
              value={
                lastClosed
                  ? formatMoney(lastClosed.differenceMinor ?? 0)
                  : "Sin cierre"
              }
              detail={
                lastClosed
                  ? `Turno ${lastClosed.number} · ${lastClosed.businessDate}`
                  : undefined
              }
            />
            {deliveryEnabled && (
              <Line
                label="Rendiciones pendientes"
                value={`${formatMoney(report.delivery.pendingDriverOwesMinor)} a favor del negocio · ${formatMoney(report.delivery.pendingBusinessOwesMinor)} a favor de repartidores`}
              />
            )}
            <div className="owner-actions">
              <Link to="/caja">Caja</Link>
              {data.settings.modules.delivery && (
                <Link to="/repartidores">Repartidores</Link>
              )}
            </div>
          </Panel>
        </>
      )}
      {financeEnabled && finance && (
        <>
          <Panel title="Finanzas del mes" kicker="Mes calendario hasta hoy">
            <div className="owner-metrics">
              <Metric
                label="Ventas"
                value={formatMoney(finance.salesMinor)}
                note={rangeLabel({
                  dateFrom: finance.from,
                  dateTo: finance.to,
                })}
              />
              <Metric
                label="Margen bruto estimado"
                value={
                  coverage?.incomplete
                    ? "—"
                    : formatMoney(finance.grossProfitMinor)
                }
              />
              <Metric
                label="Resultado operativo estimado"
                value={
                  coverage?.incomplete
                    ? "—"
                    : formatMoney(finance.estimatedOperatingProfitMinor)
                }
                note={
                  coverage?.incomplete
                    ? "No se calcula con costos incompletos."
                    : "Estimación según costos registrados."
                }
              />
            </div>
            {coverage?.incomplete && (
              <Info>
                {finance.unknownCostItems} líneas sin costo ·{" "}
                {formatMoney(finance.unknownCostSalesMinor)} en ventas
                afectadas.
              </Info>
            )}
            <MarginGoal scope={scope} finance={finance} />
            <Line
              label="Costos y gastos registrados / ventas"
              value={pct(costRate)}
            />
            <Line
              label="Mercadería vendida / ventas"
              value={
                finance.salesMinor > 0 && !coverage?.incomplete
                  ? pct(
                      Math.round(
                        (finance.cogsMinor * 100) / finance.salesMinor,
                      ),
                    )
                  : "Sin base"
              }
            />
            {breakEven !== null && (
              <Line
                label="Punto de equilibrio estimado"
                value={formatMoney(breakEven)}
                detail="Ventas para cubrir los gastos netos ya registrados, al margen bruto actual. Sin gastos futuros ni ajustes extraordinarios."
              />
            )}
            <Line
              label="Gastos operativos / ventas"
              value={
                finance.salesMinor > 0
                  ? pct(
                      Math.round(
                        (operatingExpenses * 100) / finance.salesMinor,
                      ),
                    )
                  : "Sin base"
              }
              detail="Sin sueldos"
            />
            <Line
              label="Sueldos / ventas"
              value={
                finance.salesMinor > 0
                  ? pct(
                      Math.round(
                        (finance.payrollMinor * 100) / finance.salesMinor,
                      ),
                    )
                  : "Sin base"
              }
            />
            <Line
              label="Cobertura de costos de venta"
              value={`${pct(coverage?.salesPercent ?? null)} del importe · ${pct(coverage?.linePercent ?? null)} de líneas`}
            />
            <div className="owner-actions">
              <Link to="/finanzas">Abrir finanzas</Link>
            </div>
          </Panel>
          <ChannelMargins finance={finance} />
          <Panel title="Vencimientos" kicker="Obligaciones sin pagar">
            {due && (
              <>
                <Line
                  label="Importe de conceptos vencidos"
                  value={formatMoney(sum(due.overdue))}
                  detail={`${due.overdue.length} conceptos sin marcar como pagados`}
                />
                <Line
                  label="Vencen entre hoy y los próximos 6 días"
                  value={formatMoney(sum(due.nextSevenDays))}
                  detail={`${due.nextSevenDays.length} conceptos sin marcar como pagados`}
                />
              </>
            )}
            <div className="owner-actions">
              <Link to="/finanzas">Abrir Finanzas</Link>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
