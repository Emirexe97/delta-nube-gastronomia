import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  CashSessionDto,
  ShiftOrderFilters,
  ShiftOrderOptions,
  ShiftAuditEvent,
  ShiftAuditOrder,
  ShiftAuditSection,
} from "@gastronomy/contracts";
import { Button, Field, Input, Select } from "@gastronomy/ui";
import { OperationDialog } from "./operation-dialog";
import { OperationReview } from "./operation-review";
import { ShiftAuditDetail } from "./shift-audit-detail";
import { SortHeader, useTableSort, type TableSort } from "./table-sort";
import {
  formatMoney,
  humanError,
  paymentStatusLabels,
  statusLabels,
  typeLabels,
} from "../lib";

const when = (value: string | null) =>
  value ? new Date(value).toLocaleString("es-AR") : "—";
const money = (value: number | null | undefined) =>
  value == null ? "—" : formatMoney(value);
const label = (value: string) =>
  statusLabels[value as keyof typeof statusLabels] ?? value;
const tabs = [
  ["closing", "Cierre"],
  ["orders", "Pedidos"],
  ["movements", "Cobros y movimientos"],
  ["deliveries", "Repartidores"],
] as const;
export function ShiftAuditModal({
  open,
  sessionId,
  onClose,
}: {
  open: boolean;
  sessionId: string | null;
  onClose: () => void;
}) {
  return (
    <OperationDialog
      area="Caja"
      crumb="Cierre y trazabilidad"
      open={open}
      onClose={onClose}
      title="Auditar turno"
      headingBadge="Consulta"
      width={1140}
    >
      {open && sessionId && <Audit key={sessionId} sessionId={sessionId} />}
    </OperationDialog>
  );
}
function Audit({ sessionId }: { sessionId: string }) {
  const [section, setSection] = useState<"closing" | ShiftAuditSection>(
    "closing",
  );
  const [query, setQuery] = useState(""),
    [page, setPage] = useState(1),
    [filters, setFilters] = useState<ShiftOrderFilters>({}),
    [selection, setSelection] = useState<{
      ids: string[];
      index: number;
    } | null>(null);
  const orderId = selection?.ids[selection.index];
  const sort = useTableSort(() => setPage(1));
  const result = useQuery({
    queryKey: [
      "shift-audit",
      sessionId,
      section,
      query,
      filters,
      page,
      sort.request,
    ],
    queryFn: () =>
      window.gastronomy.getShiftAudit({
        cashSessionId: sessionId,
        section: section === "closing" ? "movements" : section,
        search: query,
        filters,
        page,
        pageSize: section === "closing" ? 1 : 12,
        sort: sort.request,
      }),
    networkMode: "always",
  });
  const session = result.data?.session;
  function select(id: string) {
    const ids = result.data?.orderIds ?? [];
    const index = ids.indexOf(id);
    setSelection(index < 0 ? { ids: [id], index: 0 } : { ids, index });
  }
  function back() {
    if (selection && section !== "movements" && result.data) {
      setPage(Math.floor(selection.index / result.data.pageSize) + 1);
    }
    setSelection(null);
  }
  function clear() {
    setFilters({});
    setQuery("");
    setPage(1);
  }
  return (
    <OperationReview
      id="caja-auditar-turno"
      facts={
        session
          ? [
              { label: "Turno", value: `Caja #${session.number}` },
              {
                label: "Fecha",
                value: session.businessDate.split("-").reverse().join("/"),
              },
              {
                label: "Estado",
                value: session.status === "OPEN" ? "Abierta" : "Cerrada",
              },
            ]
          : []
      }
    >
      <div className="space-y-3">
        {orderId && selection ? (
          <>
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white pb-2">
              <Button variant="secondary" onClick={back}>
                Volver al turno
              </Button>
              {section !== "movements" && (
                <nav
                  aria-label="Recorrer pedidos"
                  className="flex flex-wrap items-center gap-2"
                >
                  <Button
                    variant="secondary"
                    disabled={!selection.index}
                    onClick={() =>
                      setSelection({ ...selection, index: selection.index - 1 })
                    }
                  >
                    Pedido anterior
                  </Button>
                  <span
                    aria-live="polite"
                    className="text-sm font-semibold tabular-nums"
                  >
                    {selection.index + 1} de {selection.ids.length}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={selection.index + 1 >= selection.ids.length}
                    onClick={() =>
                      setSelection({ ...selection, index: selection.index + 1 })
                    }
                  >
                    Pedido siguiente
                  </Button>
                </nav>
              )}
            </div>
            <OrderDetail
              key={orderId}
              sessionId={sessionId}
              orderId={orderId}
            />
          </>
        ) : (
          <>
            <nav
              role="tablist"
              aria-label="Vistas de auditoría"
              className="flex flex-wrap gap-1"
            >
              {tabs.map(([id, name]) => (
                <Button
                  key={id}
                  role="tab"
                  className="!transition-none"
                  aria-selected={section === id}
                  variant={section === id ? "primary" : "secondary"}
                  onClick={() => {
                    setSection(id);
                    clear();
                    sort.reset();
                  }}
                >
                  {name}
                </Button>
              ))}
            </nav>
            {section !== "closing" && (
              <Field
                label={
                  section === "movements"
                    ? "Buscar por pedido, movimiento, medio u operador"
                    : "Buscar por pedido, cliente, teléfono, mesa, mozo o repartidor"
                }
              >
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                />
              </Field>
            )}
            {(section === "orders" || section === "deliveries") && (
              <OrderFilters
                filters={filters}
                options={result.data?.options}
                deliveries={section === "deliveries"}
                change={(next) => {
                  setFilters(next);
                  setPage(1);
                }}
                clear={clear}
              />
            )}
            {result.isError ? (
              <p role="alert">
                {humanError(result.error)}{" "}
                <Button
                  variant="secondary"
                  onClick={() => void result.refetch()}
                >
                  Reintentar
                </Button>
              </p>
            ) : !result.data ? (
              <p role="status">Cargando turno…</p>
            ) : section === "closing" ? (
              <Closing session={result.data.session} />
            ) : (
              <>
                {result.data.totalCount === 0 ? (
                  <p className="py-5 text-sm text-slate-600">
                    No se encontraron registros.
                  </p>
                ) : section === "movements" ? (
                  <Events
                    rows={result.data.movements}
                    select={select}
                    sort={sort}
                  />
                ) : (
                  <OrderList
                    rows={result.data.orders}
                    deliveries={section === "deliveries"}
                    closed={session?.status === "CLOSED"}
                    select={select}
                    sort={sort}
                  />
                )}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>
                    {result.data.totalCount}{" "}
                    {result.data.totalCount === 1 ? "registro" : "registros"} ·
                    Página {result.data.page} de{" "}
                    {Math.max(
                      1,
                      Math.ceil(result.data.totalCount / result.data.pageSize),
                    )}
                  </span>
                  <div className="flex gap-1">
                    <Button
                      variant="secondary"
                      disabled={result.data.page <= 1}
                      onClick={() => setPage(page - 1)}
                    >
                      Anterior
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={
                        result.data.page * result.data.pageSize >=
                        result.data.totalCount
                      }
                      onClick={() => setPage(page + 1)}
                    >
                      Siguiente
                    </Button>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </OperationReview>
  );
}
function OrderFilters({
  options,
  filters,
  deliveries,
  change,
  clear,
}: {
  options?: ShiftOrderOptions;
  filters: ShiftOrderFilters;
  deliveries: boolean;
  change: (next: ShiftOrderFilters) => void;
  clear: () => void;
}) {
  const control = (
    key: keyof ShiftOrderFilters,
    name: string,
    values: string[] = [],
    format: (v: string) => string = (v) => v,
  ) => (
    <Field label={name}>
      <Select
        aria-label={name}
        value={filters[key] ?? ""}
        onChange={(e) =>
          change({ ...filters, [key]: e.target.value || undefined })
        }
      >
        <option value="">Todos</option>
        {values.map((value) => (
          <option key={value} value={value}>
            {format(value)}
          </option>
        ))}
      </Select>
    </Field>
  );
  return (
    <div
      className={`grid grid-cols-2 items-end gap-2 ${deliveries ? "md:grid-cols-4" : "md:grid-cols-3 lg:grid-cols-6"}`}
    >
      {!deliveries &&
        control(
          "type",
          "Canal",
          options?.types,
          (v) => typeLabels[v as keyof typeof typeLabels],
        )}
      {control("driverName", "Repartidor", options?.drivers)}
      {!deliveries && control("waiterName", "Mozo", options?.waiters)}
      {control("method", "Medio de pago", options?.methods)}
      {control("status", "Estado", options?.statuses, label)}
      <Button variant="secondary" onClick={clear}>
        Limpiar filtros
      </Button>
    </div>
  );
}
function Facts({ values }: { values: Array<[string, string]> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-slate-50 p-4 text-sm md:grid-cols-3">
      {values.map(([key, value]) => (
        <div key={key}>
          <dt className="text-xs text-slate-600">{key}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
function Closing({ session: s }: { session: CashSessionDto }) {
  return (
    <Facts
      values={[
        ["Abrió", s.openedByName],
        ["Apertura", when(s.openedAt)],
        ["Cambio inicial", money(s.openingAmountMinor)],
        ["Cerró", s.closedByName ?? "—"],
        ["Cierre", when(s.closedAt)],
        ["Ventas del turno", money(s.salesTotalMinor)],
        ["Efectivo esperado", money(s.expectedAmountMinor)],
        ["Efectivo contado", money(s.countedAmountMinor)],
        ["Diferencia", money(s.differenceMinor)],
        ["Cambio final", money(s.closingFloatAmountMinor)],
        ["Efectivo retirado", money(s.cashRemovedAmountMinor)],
        ...(s.forcedClose
          ? ([["Tipo de cierre", "Forzado"]] as Array<[string, string]>)
          : []),
        ...(s.closingReason
          ? ([["Motivo del cierre", s.closingReason]] as Array<
              [string, string]
            >)
          : []),
        ...(s.closingAuthorizedBy
          ? ([["Autorizó", s.closingAuthorizedBy]] as Array<[string, string]>)
          : []),
      ]}
    />
  );
}
function OrderList({
  rows,
  deliveries,
  closed,
  select,
  sort,
}: {
  rows: ShiftAuditOrder[];
  deliveries: boolean;
  closed: boolean;
  select: (id: string) => void;
  sort: TableSort;
}) {
  return (
    <div className="max-h-[46vh] overflow-auto">
      <table className="dn-table w-full">
        <thead>
          <tr>
            <SortHeader sort={sort} column="number">
              Pedido
            </SortHeader>
            <SortHeader
              sort={sort}
              column={deliveries ? "driverName" : "customerName"}
            >
              {deliveries ? "Repartidor" : "Cliente y canal"}
            </SortHeader>
            <SortHeader
              sort={sort}
              column={deliveries ? "deliveryFeeMinor" : "totalMinor"}
            >
              {deliveries ? "Envío al cliente" : "Total del pedido"}
            </SortHeader>
            <SortHeader
              sort={sort}
              column={deliveries ? "driverPayMinor" : "collectedMinor"}
            >
              {deliveries ? "Pago al repartidor" : "Cobrado en el turno"}
            </SortHeader>
            <SortHeader
              sort={sort}
              column={deliveries ? "settlementLabel" : "reasons"}
            >
              {deliveries ? "Rendición" : "Actividad en el turno"}
            </SortHeader>
            {!deliveries && (
              <SortHeader sort={sort} column="methods">
                Pago
              </SortHeader>
            )}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.orderId}>
              <td>
                <strong>#{r.number}</strong>
                <small
                  className={
                    r.status === "CANCELLED"
                      ? "block font-bold text-red-700"
                      : "block"
                  }
                >
                  {label(r.status)}
                </small>
                {closed && !r.hasClosingSnapshot && (
                  <small>Estado actual</small>
                )}
              </td>
              <td>
                {deliveries
                  ? (r.driverName ?? "Sin asignar")
                  : (r.customerName ??
                    (r.tableNumber != null
                      ? `Mesa ${r.tableNumber}`
                      : "Sin cliente"))}
                <small className="block">
                  {deliveries
                    ? r.customerName
                    : [
                        typeLabels[r.type],
                        r.customerName && r.tableNumber != null
                          ? `Mesa ${r.tableNumber}`
                          : null,
                        r.type === "DELIVERY"
                          ? (r.driverName ?? "Sin asignar")
                          : r.waiterName,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </small>
              </td>
              <td>{money(deliveries ? r.deliveryFeeMinor : r.totalMinor)}</td>
              <td>{money(deliveries ? r.driverPayMinor : r.collectedMinor)}</td>
              <td>
                {deliveries ? (
                  r.settlementLabel
                ) : (
                  <details>
                    <summary className="cursor-pointer text-xs font-semibold">
                      {r.reasons.length ? "Ver actividad" : "Sin actividad"}
                    </summary>
                    <div className="max-w-48 whitespace-normal text-xs">
                      {r.reasons.join(" · ")}
                    </div>
                  </details>
                )}
              </td>
              {!deliveries && (
                <td className="max-w-40 whitespace-normal">
                  {r.methods.join(" + ") || "—"}
                  <small className="block">
                    {paymentStatusLabels[r.paymentStatus]}
                  </small>
                </td>
              )}
              <td>
                <Button
                  variant="secondary"
                  aria-label={`Ver pedido #${r.number}`}
                  onClick={() => select(r.orderId)}
                >
                  Ver pedido
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Events({
  rows,
  select,
  sort,
}: {
  rows: ShiftAuditEvent[];
  select?: (id: string) => void;
  sort: TableSort;
}) {
  if (!rows.length)
    return <p className="text-xs text-slate-500">Sin eventos registrados.</p>;
  return (
    <div className="max-h-[42vh] overflow-auto">
      <table className="dn-table w-full">
        <thead>
          <tr>
            <SortHeader sort={sort} column="occurredAt">
              Fecha y turno
            </SortHeader>
            <SortHeader sort={sort} column="label">
              Operación
            </SortHeader>
            <SortHeader sort={sort} column="amountMinor">
              Importe
            </SortHeader>
            <SortHeader sort={sort} column="cashEffectMinor">
              Efectivo en caja
            </SortHeader>
            <SortHeader sort={sort} column="operator">
              Responsable
            </SortHeader>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id}>
              <td>
                {when(e.occurredAt)}
                <small className="block">
                  {e.sessionNumber == null
                    ? "Turno sin identificar"
                    : `Caja #${e.sessionNumber}`}
                </small>
              </td>
              <td>
                <strong>{e.label}</strong>
                {e.method && <small className="block">{e.method}</small>}
                {e.reason && <small className="block">{e.reason}</small>}
                {e.reference && (
                  <small className="block">Ref. {e.reference}</small>
                )}
                {select && e.orderId && (
                  <button
                    type="button"
                    className="block font-bold underline"
                    onClick={() => select(e.orderId!)}
                  >
                    Pedido #{e.orderNumber}
                  </button>
                )}
              </td>
              <td>
                {money(e.amountMinor)}
                {e.receivedMinor != null && (
                  <small className="block">
                    Recibido {money(e.receivedMinor)}
                  </small>
                )}
              </td>
              <td>{money(e.cashEffectMinor)}</td>
              <td>
                {e.operator ?? "—"}
                {e.authorizer && (
                  <small className="block">Autorizó {e.authorizer}</small>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function OrderDetail({
  sessionId,
  orderId,
}: {
  sessionId: string;
  orderId: string;
}) {
  const query = useQuery({
    queryKey: ["shift-order-audit", sessionId, orderId],
    queryFn: () =>
      window.gastronomy.getShiftOrderAudit({
        cashSessionId: sessionId,
        orderId,
      }),
    networkMode: "always",
  });
  if (query.isError) return <p role="alert">{humanError(query.error)}</p>;
  return query.data ? (
    <ShiftAuditDetail data={query.data} />
  ) : (
    <p role="status">Cargando pedido…</p>
  );
}
