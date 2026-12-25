import { useEffect, useRef, type ReactNode } from "react";
import type {
  ShiftAuditEvent,
  ShiftOrderAuditDto,
} from "@gastronomy/contracts";
import { sortShiftMovements } from "@gastronomy/domain";
import {
  formatMoney,
  paymentStatusLabels,
  statusLabels,
  typeLabels,
} from "../lib";
import { SortHeader, useTableSort } from "./table-sort";

const when = (value?: string | null) =>
  value ? new Date(value).toLocaleString("es-AR") : "—";
const money = (value?: number | null) =>
  value == null ? "—" : formatMoney(value);
const duration = (from?: string | null, to?: string | null) => {
  if (!from || !to) return "—";
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const mins = Math.floor(ms / 60000);
  return mins >= 60
    ? `${Math.floor(mins / 60)} h ${mins % 60} min`
    : `${mins} min`;
};
const directions = {
  DRIVER_OWES_BUSINESS: "El repartidor debe al local",
  BUSINESS_OWES_DRIVER: "El local debe al repartidor",
};

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <h4 className="mb-2 text-sm font-bold text-slate-900">{title}</h4>
      {children}
    </section>
  );
}
function Facts({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] gap-x-3 gap-y-1.5 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-slate-600">{label}</dt>
          <dd className="min-w-0 break-words font-semibold text-slate-900">
            {value ?? "—"}
          </dd>
        </div>
      ))}
    </dl>
  );
}
function Amounts({
  rows,
}: {
  rows: Array<[string, number | null | undefined]>;
}) {
  return (
    <dl className="space-y-1 text-sm">
      {rows.map(([label, amount]) => (
        <div
          key={label}
          className={`flex justify-between gap-3 ${label === "Total" ? "border-t border-slate-200 pt-2 text-base font-bold" : ""}`}
        >
          <dt className="text-slate-600">{label}</dt>
          <dd className="whitespace-nowrap text-right font-semibold tabular-nums text-slate-900">
            {money(amount)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function History({ rows }: { rows: ShiftAuditEvent[] }) {
  const sort = useTableSort();
  if (!rows.length)
    return <p className="text-sm text-slate-500">Sin eventos registrados.</p>;
  const sorted = sortShiftMovements(
    [...rows].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)),
    sort.request,
  );
  return (
    <div className="overflow-x-auto">
      <table className="dn-table w-full text-sm">
        <thead>
          <tr>
            <SortHeader sort={sort} column="occurredAt">
              Fecha y turno
            </SortHeader>
            <SortHeader sort={sort} column="label">
              Actividad
            </SortHeader>
            <SortHeader sort={sort} column="amountMinor">
              Importe
            </SortHeader>
            <SortHeader sort={sort} column="cashEffectMinor">
              Impacto en caja
            </SortHeader>
            <SortHeader sort={sort} column="operator">
              Responsable
            </SortHeader>
          </tr>
        </thead>
        <tbody>
          {sorted.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap">
                {when(e.occurredAt)}
                <small className="block text-slate-600">
                  {e.sessionNumber == null
                    ? "Turno sin identificar"
                    : `Caja #${e.sessionNumber}`}
                </small>
              </td>
              <td>
                <strong>{e.label}</strong>
                {e.method && <small className="block">{e.method}</small>}
                {e.detail && <small className="block">{e.detail}</small>}
                {e.reason && (
                  <small className="block">Motivo: {e.reason}</small>
                )}
                {e.reference && (
                  <small className="block">Ref. {e.reference}</small>
                )}
                {e.receivedMinor != null && (
                  <small className="block">
                    Recibido {money(e.receivedMinor)}
                  </small>
                )}
              </td>
              <td className="whitespace-nowrap text-right tabular-nums">
                {money(e.amountMinor)}
              </td>
              <td className="whitespace-nowrap text-right tabular-nums">
                {money(e.cashEffectMinor)}
              </td>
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

export function ShiftAuditDetail({ data }: { data: ShiftOrderAuditDto }) {
  const order = data.orderAtClose ?? data.order;
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    header.current?.scrollIntoView({ block: "nearest" });
  }, [order.id]);
  const inShift = data.events.filter(
    (e) => e.cashSessionId === data.session.id,
  );
  const outside = data.events.filter(
    (e) => e.cashSessionId !== data.session.id,
  );
  const incidents = inShift.filter(
    (e) =>
      e.incident &&
      (!data.orderAtClose ||
        !data.session.closedAt ||
        e.occurredAt <= data.session.closedAt),
  );
  const settlement = data.context?.settlement;
  const account = data.context?.account;
  // Keep the full timeline below; the summary only describes the selected close.
  const orderedEvents = [...data.events]
    .filter(
      (e) =>
        !data.orderAtClose ||
        !data.session.closedAt ||
        e.occurredAt <= data.session.closedAt,
    )
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const lastRestart = orderedEvents.reduce(
    (last, e, i) =>
      e.status &&
      ["PENDING", "IN_PREPARATION", "READY", "CANCELLED", "REOPENED"].includes(
        e.status,
      )
        ? i
        : last,
    -1,
  );
  const cycle = orderedEvents.slice(lastRestart + 1);
  const isDelivered = order.operationalStatus === "DELIVERED";
  const departure = cycle.filter((e) => e.status === "OUT_FOR_DELIVERY").at(-1);
  const delivered = isDelivered
    ? cycle.filter((e) => e.status === "DELIVERED").at(-1)
    : undefined;
  const completed = isDelivered
    ? cycle.filter((e) => e.status === "COMPLETED").at(-1)
    : undefined;
  const hasDiscount =
    order.discountMinor > 0 &&
    !incidents.some((e) => e.incident === "discount");
  const cancelled =
    order.operationalStatus === "CANCELLED" &&
    !incidents.some((e) => e.incident === "cancellation");
  const pending = settlement?.status === "PENDING";
  const chargedBy = [
    ...new Set(
      inShift.filter((e) => e.isCharge && e.operator).map((e) => e.operator),
    ),
  ];
  const pendingSettlement =
    settlement?.amountDueMinor != null && settlement.settledAmountMinor != null
      ? Math.max(0, settlement.amountDueMinor - settlement.settledAmountMinor)
      : null;
  const channelRows: Array<[string, ReactNode]> = [
    ["Cliente", order.customerNameSnapshot],
    ["Teléfono", order.customerPhoneSnapshot],
  ];
  if (order.type === "DELIVERY") {
    channelRows.push(
      [
        isDelivered && order.driverName
          ? "Repartidor al entregar"
          : "Repartidor asignado",
        order.driverName ?? (isDelivered ? "No registrado" : "Sin asignar"),
      ],
      ["Dirección", order.deliveryAddressSnapshot],
      ...(order.deliveryAddressNotesSnapshot
        ? [
            ["Referencias", order.deliveryAddressNotesSnapshot] as [
              string,
              string,
            ],
          ]
        : []),
      ["Salida", when(departure?.occurredAt)],
      ["Entrega", when(delivered?.occurredAt)],
      ["Tiempo total", duration(order.createdAt, delivered?.occurredAt)],
    );
  } else if (order.type === "DINE_IN") {
    channelRows.push(
      ["Mesa", order.tableNumber],
      ["Sector", data.context?.sectorName],
      ["Mozo", order.waiterName],
      ["Comensales", order.diningGuests],
      [
        "Duración",
        duration(
          order.createdAt,
          completed?.occurredAt ?? delivered?.occurredAt,
        ),
      ],
    );
  } else {
    channelRows.push(
      ["Horario pactado", when(order.promisedAt)],
      ["Retiro", when(delivered?.occurredAt ?? completed?.occurredAt)],
    );
  }
  if (order.notes) channelRows.push(["Notas", order.notes]);
  if (
    order.paidMinor > 0 &&
    order.payments.some(
      (p) => p.methodCode !== "ACCOUNT" && p.status !== "REFUNDED",
    )
  )
    channelRows.push([
      "Cobró",
      order.collectedByDriver ? "Repartidor" : "Local",
    ]);
  if (chargedBy.length)
    channelRows.push(["Registró en caja", chargedBy.join(" · ")]);
  return (
    <div className="space-y-3 text-slate-900">
      <header
        ref={header}
        className="scroll-mt-14 rounded-xl border border-slate-200 bg-slate-50 p-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-xl font-bold">
              Pedido #{order.number} · {typeLabels[order.type]}
            </h3>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
            <span
              className={`rounded-full px-2.5 py-1 ${isDelivered ? "bg-emerald-100 text-emerald-900" : order.operationalStatus === "CANCELLED" ? "bg-red-100 text-red-900" : "bg-slate-200"}`}
            >
              {statusLabels[order.operationalStatus] ?? order.operationalStatus}
            </span>
            <span className="rounded-full bg-blue-100 px-2.5 py-1">
              {paymentStatusLabels[order.paymentStatus]}
            </span>
            {order.type === "DELIVERY" && (
              <span
                className={`rounded-full px-2.5 py-1 ${pending ? "bg-amber-100 text-amber-900" : "bg-slate-200"}`}
              >
                {pending
                  ? "Rendición pendiente"
                  : settlement?.status === "SETTLED"
                    ? "Rendido"
                    : "Sin rendición"}
              </span>
            )}
          </div>
        </div>
        <div className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs text-slate-600">
          <span>Registrado {when(order.createdAt)}</span>
          <span>
            {data.orderAtClose
              ? "Detalle guardado al cierre."
              : data.session.status === "OPEN"
                ? "Estado actual del pedido."
                : "Este cierre es anterior al guardado de copias. Se muestra el pedido actual."}
          </span>
        </div>
      </header>
      {(incidents.length > 0 ||
        hasDiscount ||
        cancelled ||
        pending ||
        account) && (
        <section
          aria-label="Incidencias"
          className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
        >
          <h4 className="mb-1 font-bold">Incidencias y pendientes</h4>
          <ul className="space-y-1">
            {hasDiscount && (
              <li>
                <strong>Descuento:</strong> {money(order.discountMinor)}
              </li>
            )}
            {cancelled && (
              <li>
                <strong>Pedido cancelado</strong>
              </li>
            )}
            {incidents.map((e) => (
              <li key={e.id}>
                <strong>{e.label}</strong>
                {e.amountMinor != null && <> · {money(e.amountMinor)}</>}
                {e.detail && <> · {e.detail}</>}
                {e.method && !e.detail && <> · {e.method}</>}
                <small className="block">
                  {when(e.occurredAt)} · Operador: {e.operator ?? "—"}
                  {e.authorizer && <> · Autorizó: {e.authorizer}</>}
                  {e.reason && <> · Motivo: {e.reason}</>}
                </small>
              </li>
            ))}
            {pending && (
              <li>
                <strong>Rendición pendiente:</strong>{" "}
                {settlement.direction
                  ? directions[settlement.direction]
                  : "Sentido no registrado"}{" "}
                ·{" "}
                {pendingSettlement == null
                  ? "Importe no registrado"
                  : money(pendingSettlement)}
              </li>
            )}
            {account && (
              <li>
                <strong>Cuenta corriente:</strong>{" "}
                {order.customerNameSnapshot && (
                  <>{order.customerNameSnapshot} · </>
                )}
                Cargo {money(account.chargedMinor)} · Saldo del pedido{" "}
                {account.outstandingMinor == null
                  ? "No registrado"
                  : money(account.outstandingMinor)}
              </li>
            )}
          </ul>
        </section>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <Panel title="Datos del pedido">
          <Facts rows={channelRows} />
        </Panel>
        <Panel title="Resumen financiero">
          <Amounts
            rows={[
              ["Subtotal", order.subtotalMinor],
              ["Descuento", order.discountMinor],
              ...(order.type === "DELIVERY"
                ? [["Envío", order.deliveryFeeMinor] as [string, number]]
                : []),
              ...(order.depositMinor || order.type === "TAKEAWAY"
                ? [["Seña", order.depositMinor] as [string, number]]
                : []),
              ["Total", order.totalMinor],
              ["Pagado / imputado acumulado", order.paidMinor],
              [
                "Saldo de la venta",
                order.operationalStatus === "CANCELLED"
                  ? null
                  : Math.max(0, order.totalMinor - order.paidMinor),
              ],
              ["Vuelto", order.changeAmountMinor ?? 0],
              ["Cobrado neto en este turno", data.collectedMinor],
            ]}
          />
          {order.depositNotes && (
            <p className="mt-2 text-xs text-slate-600">
              Seña: {order.depositNotes}
            </p>
          )}
          {order.changeMethodName && (
            <p className="text-xs text-slate-600">
              Medio de vuelto: {order.changeMethodName}
            </p>
          )}
          {order.type === "DELIVERY" && (
            <div className="mt-3 border-t border-slate-200 pt-2">
              <Facts
                rows={[
                  ...(order.collectedByDriver && order.paidMinor > 0
                    ? [
                        [
                          "Efectivo cobrado por repartidor (neto)",
                          money(order.paidMinor),
                        ] as [string, ReactNode],
                      ]
                    : []),

                  [
                    "Pago al repartidor",
                    money(
                      order.driverRemunerationMinor ??
                        (order.deliveryFeeBelongsToDriver === undefined &&
                        order.deliveryFeeMinor > 0
                          ? null
                          : order.deliveryFeeBelongsToDriver
                            ? order.deliveryFeeMinor
                            : 0),
                    ),
                  ],
                  ...(pending && settlement?.direction
                    ? [
                        ["Sentido", directions[settlement.direction]] as [
                          string,
                          ReactNode,
                        ],
                      ]
                    : []),
                  ...(settlement?.amountDueMinor != null
                    ? [
                        [
                          "Importe de la liquidación",
                          money(settlement.amountDueMinor),
                        ] as [string, ReactNode],
                      ]
                    : []),
                  ...(settlement?.settledAmountMinor != null &&
                  settlement.settledAmountMinor > 0
                    ? [
                        [
                          "Importe rendido",
                          money(settlement.settledAmountMinor),
                        ] as [string, ReactNode],
                      ]
                    : []),
                  ...(settlement?.settledAt
                    ? [
                        ["Fecha de rendición", when(settlement.settledAt)] as [
                          string,
                          ReactNode,
                        ],
                      ]
                    : []),
                ]}
              />
            </div>
          )}
        </Panel>
        <Panel title="Productos">
          {order.items.length ? (
            <ul className="divide-y divide-slate-200 text-sm">
              {order.items.map((i) => (
                <li key={i.id} className="flex justify-between gap-2 py-1.5">
                  <div className="min-w-0">
                    <strong>
                      {i.quantity} × {i.productNameSnapshot}
                    </strong>
                    {i.halves.map((h) => (
                      <small className="block text-slate-600" key={h.position}>
                        Mitad: {h.nameSnapshot}
                      </small>
                    ))}
                    {i.modifiers.map((m) => (
                      <small className="block text-slate-600" key={m.id}>
                        Agregado: {m.nameSnapshot}
                      </small>
                    ))}
                    {i.notes && (
                      <small className="block text-slate-600">
                        Nota: {i.notes}
                      </small>
                    )}
                  </div>
                  <strong className="whitespace-nowrap tabular-nums">
                    {money(i.lineTotalMinor)}
                  </strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Sin productos.</p>
          )}
        </Panel>
        <Panel title="Pagos del pedido">
          {order.payments.length ? (
            <ul className="divide-y divide-slate-200 text-sm">
              {order.payments.map((p) => (
                <li key={p.id} className="py-1.5">
                  <div className="flex justify-between gap-2">
                    <strong>
                      {p.methodCode === "ACCOUNT"
                        ? "Cuenta corriente · imputado"
                        : p.methodName}
                    </strong>
                    <strong className="tabular-nums">
                      {money(p.amountMinor)}
                    </strong>
                  </div>
                  <small className="block text-slate-600">
                    {when(p.createdAt)}
                  </small>
                  {p.receivedMinor != null && (
                    <small className="block">
                      Recibido {money(p.receivedMinor)}
                    </small>
                  )}
                  {p.refundedMinor > 0 && (
                    <small className="block">
                      Devuelto {money(p.refundedMinor)}
                    </small>
                  )}
                  {p.reference && (
                    <small className="block">Ref. {p.reference}</small>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Sin pagos registrados.</p>
          )}
        </Panel>
      </div>
      <Panel title={`Actividad en la caja #${data.session.number}`}>
        <History rows={inShift} />
      </Panel>
      {outside.length > 0 && (
        <Panel title="Actividad en otros turnos">
          <History rows={outside} />
        </Panel>
      )}
    </div>
  );
}
