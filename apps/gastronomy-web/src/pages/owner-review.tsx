import type {
  BootstrapDto,
  CustomerDto,
  AuditEntryDto,
  CustomerSearchPageDto,
} from "@gastronomy/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  auditActionLabel,
  auditEntityLabel,
  formatMoney,
  localDateValue,
} from "../lib";
import { shiftDay } from "./owner-period";
import { Info, Line, Metric, Panel } from "./owner-ui";
import { OwnerExceptions } from "./owner-exceptions";

type ReviewProps = { data: BootstrapDto; today: string; scope: string };
type CustomerStats = Pick<
  CustomerDto,
  "id" | "name" | "orderCount" | "outstandingMinor" | "lastOrderAt"
>;
const dateLabel = (raw: string) => new Date(raw).toLocaleDateString("es-AR");
const can = (data: BootstrapDto, permission: string) =>
  data.currentUser.permissions.some((p) => p === "*" || p === permission);

// Never present the first page of the directory as a total. Keep neither
// addresses nor contact details in the summary cache.
export async function readActiveCustomers(
  load: (page: number) => Promise<CustomerSearchPageDto>,
  signal: AbortSignal,
) {
  const result = new Map<string, CustomerStats>();
  let total: number | undefined;
  for (let page = 1; ; page++) {
    signal.throwIfAborted();
    const chunk = await load(page);
    total ??= chunk.total;
    if (
      chunk.page !== page ||
      chunk.total !== total ||
      (!chunk.items.length && total)
    )
      throw new Error("Cambió el directorio.");
    for (const {
      id,
      name,
      orderCount,
      outstandingMinor,
      lastOrderAt,
    } of chunk.items) {
      result.set(id, { id, name, orderCount, outstandingMinor, lastOrderAt });
    }
    if (page >= chunk.pageCount) break;
  }
  if (result.size !== total) throw new Error("El directorio está incompleto.");
  return [...result.values()];
}

function lapsed(c: CustomerStats, cutoff: string) {
  return (
    c.lastOrderAt &&
    Number.isFinite(Date.parse(c.lastOrderAt)) &&
    localDateValue(new Date(c.lastOrderAt)) <= cutoff
  );
}
export function summarizeCustomers(
  customers: readonly CustomerStats[],
  today: string,
) {
  const receivableKnown = customers.every(
    (c) => typeof c.outstandingMinor === "number",
  );
  const receivable = receivableKnown
    ? customers.reduce((sum, c) => sum + (c.outstandingMinor ?? 0), 0)
    : null;
  const repeat = customers.filter((c) => (c.orderCount ?? 0) > 1).length;
  const cutoff = shiftDay(today, -60);
  return {
    count: customers.length,
    receivable,
    repeat,
    lapsed: customers.filter((c) => lapsed(c, cutoff)).length,
  };
}

export function OwnerCustomers({ data, today, scope }: ReviewProps) {
  const enabled = can(data, "customers.manage");
  const query = useQuery({
    queryKey: [
      "bootstrap",
      "owner-customers",
      scope,
      data.currentUser.permissions,
      today,
    ],
    enabled,
    networkMode: "always",
    retry: false,
    staleTime: 0,
    queryFn: ({ signal }) =>
      readActiveCustomers(
        (page) =>
          window.gastronomy.searchCustomersPage({
            query: "",
            page,
            pageSize: 200,
            status: "ACTIVE",
          }),
        signal,
      ),
  });
  if (!enabled) return null;
  if (query.isError)
    return (
      <div className="owner-actions" role="alert">
        No se pudo leer el directorio completo.
        <button type="button" onClick={() => void query.refetch()}>
          Reintentar
        </button>
      </div>
    );
  if (!query.data) return <p role="status">Consultando clientes activos…</p>;
  const customers = query.data;
  const summary = summarizeCustomers(customers, today);
  const cutoff = shiftDay(today, -60);
  const followup = customers
    .filter((c) => lapsed(c, cutoff))
    .sort((a, b) => (b.orderCount ?? 0) - (a.orderCount ?? 0))
    .slice(0, 5);
  const debt = customers
    .filter((c) => (c.outstandingMinor ?? 0) > 0)
    .sort((a, b) => b.outstandingMinor! - a.outstandingMinor!);
  const knownOrders = customers.every((c) => c.orderCount != null);
  return (
    <div className="owner-grid">
      <div className="owner-metrics owner-hero owner-full">
        <Metric
          label="Clientes activos"
          value={summary.count}
          note="Fichas no archivadas"
        />
        <Metric
          label="Recurrentes"
          value={knownOrders ? summary.repeat : "—"}
          note="Dos o más pedidos confirmados"
        />
        <Metric
          label="Saldo por cobrar"
          value={
            summary.receivable === null ? "—" : formatMoney(summary.receivable)
          }
          note="Cuentas de clientes activos"
        />
      </div>
      <Panel title="Saldos pendientes" kicker="Cuenta corriente">
        {debt.slice(0, 5).map((c) => (
          <Line
            key={c.id}
            label={c.name}
            value={formatMoney(c.outstandingMinor!)}
          />
        ))}
        <Info>
          {summary.receivable === null
            ? "Faltan datos de cuenta corriente."
            : debt.length
              ? "Mostrando los mayores saldos de " +
                debt.length +
                " cuentas con deuda."
              : "No hay saldos pendientes."}
        </Info>
        <div className="owner-actions">
          <Link to="/clientes">Ver clientes</Link>
        </div>
      </Panel>
      <Panel title="Sin pedidos hace 60 días o más" kicker="Seguimiento">
        {followup.map((c) => (
          <Line
            key={c.id}
            label={c.name}
            value={dateLabel(c.lastOrderAt!)}
            detail={(c.orderCount ?? 0) + " pedidos históricos"}
          />
        ))}
        <Info>
          {summary.lapsed
            ? summary.lapsed + " clientes. Primero, quienes más pidieron."
            : "No hay clientes con una última compra registrada hace 60 días o más."}
        </Info>
      </Panel>
    </div>
  );
}

export function selectMeaningfulAuditEvents(entries: readonly AuditEntryDto[]) {
  return entries.filter((e) =>
    /DISCOUNT|REFUND|PRICE|STOCK|ADJUST|VOID|CANCEL|REOPENED|WITHDRAWAL|EXPENSE|BULK_UPDATED/.test(
      e.action,
    ),
  );
}
export function OwnerControl({ data, scope, today }: ReviewProps) {
  const enabled = can(data, "reports.view") || can(data, "audit.view");
  const query = useQuery({
    queryKey: [
      "bootstrap",
      "owner-audit",
      scope,
      data.currentUser.permissions,
      today,
    ],
    enabled,
    networkMode: "always",
    retry: false,
    staleTime: 0,
    queryFn: async () =>
      (await window.gastronomy.getAuditLog({ limit: 100 })).map(
        ({ beforeJson, afterJson, ...event }) => ({
          ...event,
          beforeJson: null,
          afterJson: null,
        }),
      ),
  });
  const entries = query.data ?? [];
  const closed = entries.findIndex(
    (e) => e.action === "CASH_CLOSED" || e.action === "CASH_FORCE_CLOSED",
  );
  const since = closed < 0 ? entries : entries.slice(0, closed);
  const events = selectMeaningfulAuditEvents(since);
  const counts = new Map<string, number>();
  for (const e of events) counts.set(e.action, (counts.get(e.action) ?? 0) + 1);
  return (
    <>
      <OwnerExceptions data={data} scope={scope} today={today} />
      {enabled && (
        <div className="owner-grid">
          {query.isError ? (
            <div role="alert" className="owner-actions">
              No se pudo consultar la auditoría.
              <button type="button" onClick={() => void query.refetch()}>
                Reintentar
              </button>
            </div>
          ) : !query.data ? (
            <p role="status">Consultando movimientos…</p>
          ) : (
            <>
              <Panel
                title="Movimientos para revisar"
                kicker={
                  closed >= 0
                    ? "Desde el último cierre"
                    : entries.length === 0 ? undefined
                    : entries.length === 1 ? "Último movimiento"
                    : "Últimos " + entries.length + " movimientos"
                }
              >
                {closed >= 0 && (
                  <Info>
                    Cierre del{" "}
                    {new Date(entries[closed]!.timestamp).toLocaleString(
                      "es-AR",
                    )}
                  </Info>
                )}
                {[...counts]
                  .sort((a, b) => b[1] - a[1])
                  .map(([action, n]) => (
                    <Line
                      key={action}
                      label={auditActionLabel(action)}
                      value={n}
                    />
                  ))}
                {!events.length && (
                  <Info>Sin movimientos destacados en esta selección.</Info>
                )}
                <div className="owner-actions">
                  <Link to="/auditoria">Abrir auditoría</Link>
                </div>
              </Panel>
              <Panel
                title="Actividad reciente"
                kicker={events.length > 6 ? "Últimos 6 eventos" : undefined}
                help="Esta lista muestra la actividad más reciente. Los totales de descuentos, devoluciones y cancelaciones incluyen todo el período elegido."
              >
                {events.slice(0, 6).map((e) => (
                  <Line
                    key={e.id}
                    label={auditActionLabel(e.action)}
                    value={new Date(e.timestamp).toLocaleTimeString("es-AR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                    detail={[
                      dateLabel(e.timestamp),
                      auditEntityLabel(e.entityType),
                      e.operatorName || "Sistema",
                      e.reason,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  />
                ))}
                {!events.length && <Info>No hay actividad reciente para mostrar.</Info>}
              </Panel>
            </>
          )}
        </div>
      )}
    </>
  );
}
