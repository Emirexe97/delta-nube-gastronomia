import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { DetailedReportDto } from "@gastronomy/contracts";
import {
  formatMoney,
  parsePriceInput,
  moneyInputValue,
  typeLabels,
} from "../lib";
import { Info, Line, Metric, Panel } from "./owner-ui";

export type SalesGoal = {
  amountMinor?: number;
  orders?: number;
  ticketMinor?: number;
};
export type SalesGoals = Partial<Record<"day" | "week" | "month", SalesGoal>>;

/** Parses persisted goals defensively; malformed or stale values become empty goals. */
export function parseSalesGoals(raw: string | null): SalesGoals {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const result: SalesGoals = {};
    for (const period of ["day", "week", "month"] as const) {
      const candidate = (value as Record<string, unknown>)[period];
      if (
        !candidate ||
        typeof candidate !== "object" ||
        Array.isArray(candidate)
      )
        continue;
      const goal: SalesGoal = {};
      for (const metric of ["amountMinor", "orders", "ticketMinor"] as const) {
        const n = (candidate as Record<string, unknown>)[metric];
        if (typeof n === "number" && Number.isSafeInteger(n) && n > 0)
          goal[metric] = n;
      }
      if (Object.keys(goal).length) result[period] = goal;
    }
    return result;
  } catch {
    return {};
  }
}

export function goalProgress(actual: number, goal?: number) {
  if (!goal || !Number.isFinite(goal) || goal <= 0 || !Number.isFinite(actual))
    return null;
  return actual >= goal
    ? 100
    : Math.max(0, Math.min(99, Math.floor((actual / goal) * 100)));
}

export function demandPeakHour(rows: DetailedReportDto["byHour"]) {
  return rows.reduce<{
    hour: number;
    orderCount: number;
    amountMinor: number;
  } | null>(
    (peak, row) =>
      row.orderCount > 0 && (!peak || row.orderCount > peak.orderCount)
        ? row
        : peak,
    null,
  );
}

export function peakHour(rows: DetailedReportDto["byHour"]) {
  return rows.reduce<{
    hour: number;
    orderCount: number;
    amountMinor: number;
  } | null>(
    (peak, row) =>
      row.orderCount > 0 && (!peak || row.amountMinor > peak.amountMinor)
        ? row
        : peak,
    null,
  );
}

const periods = {
  day: "Día comercial",
  week: "Últimos 7 días",
  month: "Mes a la fecha",
} as const;
const number = (n: number) =>
  new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(n);
const ordersLabel = (n: number) => n === 1 ? "1 pedido" : `${number(n)} pedidos`;

export function OwnerSales({
  report,
  period,
  storageKey,
}: {
  report: DetailedReportDto;
  period: "day" | "week" | "month";
  storageKey: string;
}) {
  const key = `owner-sales-goals:${storageKey}`;
  const [goals, setGoals] = useState<SalesGoals>({});
  const [amountInput, setAmountInput] = useState("");
  const [ordersInput, setOrdersInput] = useState("");
  const [ticketInput, setTicketInput] = useState("");
  const [goalError, setGoalError] = useState("");
  useEffect(() => {
    try {
      setGoals(parseSalesGoals(window.localStorage.getItem(key)));
      setGoalError("");
    } catch {
      setGoals({});
      setGoalError(
        "No se pudieron leer los objetivos guardados en este dispositivo.",
      );
    }
  }, [key]);
  const goal = goals[period] ?? {};
  useEffect(() => {
    setAmountInput(goal.amountMinor ? moneyInputValue(goal.amountMinor) : "");
    setOrdersInput(goal.orders ? String(goal.orders) : "");
    setTicketInput(goal.ticketMinor ? moneyInputValue(goal.ticketMinor) : "");
  }, [period, goal.amountMinor, goal.orders, goal.ticketMinor]);
  const peak = useMemo(() => peakHour(report.byHour), [report.byHour]);
  const channels = [...report.byType].sort(
    (a, b) => b.amountMinor - a.amountMinor,
  );
  const payments = [...report.byPaymentMethod].sort(
    (a, b) => b.amountMinor - a.amountMinor,
  );
  const topChannel = channels[0];
  const topPayment = payments[0];
  const save = (event: FormEvent) => {
    event.preventDefault();
    const amount = amountInput.trim()
      ? (parsePriceInput(amountInput) ?? undefined)
      : undefined;
    const ticket = ticketInput.trim()
      ? (parsePriceInput(ticketInput) ?? undefined)
      : undefined;
    const orders = ordersInput.trim() ? Number(ordersInput) : undefined;
    if (
      (amountInput.trim() && !amount) ||
      (ticketInput.trim() && !ticket) ||
      (ordersInput.trim() && (!Number.isSafeInteger(orders) || orders! <= 0))
    ) {
      setGoalError(
        "Ingresá un importe válido (hasta 2 decimales) y/o una cantidad entera positiva de pedidos.",
      );
      return;
    }
    const next = { ...goals };
    if (amount || orders || ticket)
      next[period] = { amountMinor: amount, orders, ticketMinor: ticket };
    else delete next[period];
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
      setGoals(next);
      setGoalError("");
    } catch {
      setGoalError(
        "No se pudieron guardar los objetivos. Revisá el almacenamiento disponible del dispositivo.",
      );
    }
  };
  const reset = () => {
    const next = { ...goals };
    delete next[period];
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
      setGoals(next);
      setAmountInput("");
      setOrdersInput("");
      setTicketInput("");
      setGoalError("");
    } catch {
      setGoalError("No se pudieron restablecer los objetivos guardados.");
    }
  };
  const amountProgress = goalProgress(report.salesTotalMinor, goal.amountMinor);
  const orderProgress = goalProgress(report.orderCount, goal.orders);
  const demandPeak = useMemo(
    () => demandPeakHour(report.byHour),
    [report.byHour],
  );

  return (
    <div className="owner-grid">
      <Panel title="Ventas por canal" kicker={periods[period]}>
        {channels.length ? (
          channels.map((row) => (
            <Line
              key={row.type}
              label={typeLabels[row.type] ?? row.type}
              value={formatMoney(row.amountMinor)}
              detail={ordersLabel(row.orderCount)}
            />
          ))
        ) : (
          <Info>No hay ventas por canal en este período.</Info>
        )}
        {topChannel && (
          <Info>
            Canal principal: {typeLabels[topChannel.type] ?? topChannel.type},
            con {formatMoney(topChannel.amountMinor)}.
          </Info>
        )}
      </Panel>
      <Panel title="Medios de pago" kicker="Importes registrados">
        {payments.length ? (
          payments.map((row) => (
            <Line
              key={row.code}
              label={row.name}
              value={formatMoney(row.amountMinor)}
            />
          ))
        ) : (
          <Info>No hay cobros registrados en este período.</Info>
        )}
        {topPayment && (
          <Info>Medio más utilizado por importe: {topPayment.name}.</Info>
        )}
      </Panel>
      <Panel title="Ritmo de ventas" kicker="Horas pico"
        help="Las horas corresponden a la creación del pedido, no al cobro.">
        {peak || demandPeak ? (
          <>
            {peak ? (
              <Metric
                label="Hora pico por importe"
                value={`${String(peak.hour).padStart(2, "0")}:00`}
                note={`${ordersLabel(peak.orderCount)} · ${formatMoney(peak.amountMinor)}`}
              />
            ) : null}
            {demandPeak ? (
              <Metric
                label="Hora pico por demanda"
                value={`${String(demandPeak.hour).padStart(2, "0")}:00`}
                note={ordersLabel(demandPeak.orderCount)}
              />
            ) : null}
            {[...report.byHour]
              .filter((row) => row.orderCount > 0)
              .sort((a, b) => b.amountMinor - a.amountMinor)
              .slice(0, 3)
              .map((row) => (
                <Line
                  key={row.hour}
                  label={`${String(row.hour).padStart(2, "0")}:00`}
                  value={formatMoney(row.amountMinor)}
                  detail={ordersLabel(row.orderCount)}
                />
              ))}
          </>
        ) : (
          <Info>Sin actividad por hora para este período.</Info>
        )}
      </Panel>
      <Panel title="Objetivos" kicker={periods[period]}
        help="Los objetivos se guardan en este dispositivo para este usuario, negocio y período.">
        <div className="owner-metrics">
          {goal.amountMinor ? (
            <Metric
              label="Objetivo de venta"
              value={formatMoney(goal.amountMinor)}
              note={`${Math.round(amountProgress ?? 0)}% alcanzado`}
            />
          ) : null}
          {goal.orders ? (
            <Metric
              label="Objetivo de pedidos"
              value={number(goal.orders)}
              note={`${Math.round(orderProgress ?? 0)}% alcanzado`}
            />
          ) : null}
        </div>
        <form className="owner-sales-goal-form" onSubmit={save}>
          <label>
            Venta neta objetivo <span>($)</span>
            <input
              aria-label="Objetivo de venta en pesos"
              inputMode="decimal"
              type="text"
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                setGoalError("");
              }}
            />
          </label>
          <label>
            Pedidos objetivo
            <input
              aria-label="Objetivo de pedidos"
              inputMode="numeric"
              type="number"
              min="0"
              step="1"
              value={ordersInput}
              onChange={(e) => {
                setOrdersInput(e.target.value);
                setGoalError("");
              }}
            />
          </label>
          <label>
            Ticket promedio ($)
            <input
              aria-label="Objetivo de ticket promedio"
              inputMode="decimal"
              value={ticketInput}
              onChange={(e) => {
                setTicketInput(e.target.value);
                setGoalError("");
              }}
            />
          </label>
          <div className="owner-actions">
            <button type="submit">Guardar objetivos</button>
            <button type="button" onClick={reset}>
              Restablecer
            </button>
          </div>
        </form>
        {goalError ? <p role="alert">{goalError}</p> : null}
        {goal.amountMinor ? (
          <Progress
            label="Venta"
            value={amountProgress ?? 0}
            remaining={Math.max(0, goal.amountMinor - report.salesTotalMinor)}
          />
        ) : null}
        {goal.orders ? (
          <Progress
            label="Pedidos"
            value={orderProgress ?? 0}
            remaining={Math.max(0, goal.orders - report.orderCount)}
          />
        ) : null}
        {goal.ticketMinor ? (
          <Line
            label="Ticket promedio objetivo"
            value={formatMoney(goal.ticketMinor)}
            detail={
              report.orderCount
                ? report.averageTicketMinor >= goal.ticketMinor
                  ? "Objetivo alcanzado"
                  : "Diferencia: " +
                    formatMoney(goal.ticketMinor - report.averageTicketMinor)
                : "Sin pedidos con cobro neto"
            }
          />
        ) : null}
      </Panel>
    </div>
  );
}

function Progress({
  label,
  value,
  remaining,
}: {
  label: string;
  value: number;
  remaining: number;
}) {
  const left = label === "Venta" ? formatMoney(remaining) : number(remaining);
  return (
    <div className="owner-sales-progress">
      <Line
        label={`${label} · ${value}%`}
        value={remaining === 0 ? "Objetivo alcanzado" : `Faltan ${left}`}
      />
      <progress
        aria-label={`Progreso del objetivo de ${label}`}
        max={100}
        value={value}
      />
    </div>
  );
}
