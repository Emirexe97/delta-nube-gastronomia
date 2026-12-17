import type { BootstrapDto, OrderDto } from "@gastronomy/contracts";
import {
  ArrowRight,
  Clock,
  Keyboard,
  Motorcycle,
  ShoppingBag,
  SquaresFour,
} from "@phosphor-icons/react";
import { HelpTip } from "@gastronomy/ui";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  countPendingCashOrders,
  formatMoney,
  localDateValue,
  salesRowsForShift,
  statusLabels,
  typeLabels,
} from "../lib";
import { buildShiftSummary, type ShiftSummary } from "./shift-summary";
import { OwnerWorkspace } from "./owner-workspace";
import { OwnerDiningPerformance } from "./owner-dining-performance";
import { ShiftDiagnosticsButton } from "./shift-diagnostics-panel";
import { KitchenCircuitButton } from "./kitchen-circuit-panel";
import "./shift-summary.css";
import { SortHeader, useTableSort } from "../components/table-sort";

const clock = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const day = new Intl.DateTimeFormat("es-AR", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const shortDay = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
});
const channels = [
  ["DINE_IN", "#547789"],
  ["TAKEAWAY", "#b8562c"],
  ["DELIVERY", "#799683"],
] as const;
const shortcuts = [
  ["F2", "Salón"],
  ["F3", "Retiro"],
  ["F4", "Envío"],
  ["F6", "Buscar"],
] as const;

function tableName(order: OrderDto) {
  return order.tableNumber == null
    ? "Mesa sin número"
    : `Mesa ${String(order.tableNumber).padStart(2, "0")}`;
}

function DispatchRow({
  entry,
  now,
}: {
  entry: ShiftSummary["dispatch"][number];
  now: number;
}) {
  const { order, lateMinutes, ready } = entry;
  const delivery = order.type === "DELIVERY";
  const Icon = delivery ? Motorcycle : ShoppingBag;
  const status =
    order.lifecycleStatus === "DRAFT"
      ? "Borrador"
      : ready
        ? delivery
          ? "Listo para enviar"
          : "Listo para retirar"
        : statusLabels[order.operationalStatus];
  const promised = order.promisedAt ? new Date(order.promisedAt) : null;
  const showPromise = promised && Number.isFinite(promised.getTime());
  return (
    <li
      data-order-id={order.id}
      className={lateMinutes !== null ? "row late" : "row"}
    >
      <span className="ri">
        <Icon size={21} aria-hidden="true" />
      </span>
      <div className="grow">
        <b>
          {delivery ? "Envío" : "Retiro"} #{order.number} ·{" "}
          {order.customerNameSnapshot || "Sin cliente"}
        </b>
        <p className="sub">
          {showPromise ? (
            <>
              Hora prometida{" "}
              <time dateTime={order.promisedAt!}>
                {promised.toDateString() !== new Date(now).toDateString()
                  ? shortDay.format(promised) + " "
                  : ""}
                {clock.format(promised)}
              </time>
            </>
          ) : (
            "Sin hora prometida"
          )}
          {lateMinutes !== null && <> · {status}</>} ·{" "}
          <span className="amount">{formatMoney(order.totalMinor)}</span>
        </p>
      </div>
      <span
        className={`badge ${lateMinutes !== null ? "danger" : ready ? "good" : "neutral"}`}
      >
        {lateMinutes !== null ? `Atrasado ${lateMinutes} min` : status}
      </span>
    </li>
  );
}

function CashRail({ data }: { data: BootstrapDto }) {
  const { cashSession: session, dashboard } = data;
  return (
    <section className="rail card" aria-label="Control de caja">
      <div className="railhead titles">
        <div>
          <div className="ey">Control de caja</div>
          <h3>{session ? `Caja #${session.number}` : "Caja cerrada"}</h3>
        </div>
        <span className={`status${session ? "" : " closed"}`}>
          {session ? "Abierta" : "Cerrada"}
        </span>
      </div>
      <div className="metric" role="group" aria-label="Pagos registrados">
        <p>
          Pagos registrados{" "}
          <HelpTip label="Pagos registrados">
            Incluye pagos parciales y ventas a cuenta corriente.
          </HelpTip>
        </p>
        <strong>{formatMoney(dashboard.salesTotalMinor)}</strong>
        <div className="sub">
          Día comercial · {dashboard.orderCount}{" "}
          {dashboard.orderCount === 1 ? "pedido" : "pedidos"} con pago
        </div>
      </div>
      <div className="metric sml" role="group" aria-label="Efectivo esperado">
        <p>Efectivo esperado</p>
        <strong>
          {session ? formatMoney(session.expectedAmountMinor) : "—"}
        </strong>
        <div className="sub">
          {session
            ? `Incluye ${formatMoney(session.openingAmountMinor)} de cambio inicial`
            : "Abrí una caja para ver el efectivo esperado."}
        </div>
      </div>
      <div className="channels">
        <h4 className="mini">Pagos por canal · día comercial</h4>
        <div className="dist" aria-hidden="true">
          {channels.map(([type, color]) => (
            <i
              key={type}
              style={{
                width: `${dashboard.salesTotalMinor > 0 ? (100 * dashboard.byType[type]) / dashboard.salesTotalMinor : 0}%`,
                background: color,
              }}
            />
          ))}
        </div>
        {channels.map(([type, color]) => (
          <div className="chan" key={type}>
            <span>
              <i className="bullet" style={{ background: color }} />
              {typeLabels[type]}
            </span>
            <b>{formatMoney(dashboard.byType[type])}</b>
          </div>
        ))}
      </div>
      <Link
        className="cashfoot"
        to={session ? "/caja?vista=movimientos" : "/caja"}
      >
        {session ? "Ver movimientos de caja" : "Ir a abrir caja"}
        <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </section>
  );
}

function PaymentLedger({
  orders,
  hasSession,
}: {
  orders: ReturnType<typeof salesRowsForShift>;
  hasSession: boolean;
}) {
  const sort = useTableSort();
  const displayed = sort.rows(orders.slice(0, 12), {
    number: ({ order }) => order.number,
    type: ({ order }) => typeLabels[order.type],
    table: ({ order }) => order.type === "DINE_IN" ? tableName(order) : order.customerNameSnapshot,
    methods: ({ sale }) => sale.methodNames.join(" · "),
    status: ({ order }) => order.type === "DINE_IN" && order.operationalStatus === "DELIVERED"
      ? "Mesa cerrada" : statusLabels[order.operationalStatus],
    amount: ({ sale }) => sale.amountMinor,
  });
  return (
    <section className="card ledger" aria-label="Últimos pedidos con pago">
      <div className="pad titles">
        <div>
          <div className="ey">Movimientos del turno</div>
          <h3>Últimos pedidos con pago</h3>
        </div>
        <span className="gray">
          {hasSession ? "Caja actual" : "Sin caja abierta"}
        </span>
      </div>
      {orders.length ? (
        <div className="table-list">
          <table className="paytable" aria-label="Últimos pedidos con pago">
            <thead>
              <tr>
                <SortHeader sort={sort} column="number">Pedido</SortHeader>
                <SortHeader sort={sort} column="type">Canal</SortHeader>
                <SortHeader sort={sort} column="table">Mesa / cliente</SortHeader>
                <SortHeader sort={sort} column="methods">Medio de pago</SortHeader>
                <SortHeader sort={sort} column="status">Estado</SortHeader>
                <SortHeader sort={sort} column="amount" className="right">Pago registrado</SortHeader>
              </tr>
            </thead>
            <tbody>
              {displayed.map(({ order, sale }) => (
                <tr key={order.id} data-order-id={order.id}>
                  <td>
                    <b>#{order.number}</b>
                  </td>
                  <td>{typeLabels[order.type]}</td>
                  <td>
                    {order.type === "DINE_IN"
                      ? tableName(order)
                      : order.customerNameSnapshot || "Sin cliente"}
                  </td>
                  <td>{sale.methodNames.join(" · ") || "Sin cobro neto"}</td>
                  <td>
                    {order.type === "DINE_IN" &&
                    order.operationalStatus === "DELIVERED"
                      ? "Mesa cerrada"
                      : statusLabels[order.operationalStatus]}
                  </td>
                  <td className="right amount">
                    <b>{formatMoney(sale.amountMinor)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">
          {hasSession
            ? "Todavía no hay pagos registrados en esta caja."
            : "No hay una caja abierta para consultar los pagos del turno."}
        </p>
      )}
    </section>
  );
}

export function DashboardPage({
  data,
  summaryScope,
}: {
  data: BootstrapDto;
  summaryScope: string;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 15_000);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, []);
  return (
    <OwnerWorkspace data={data} now={now} scope={summaryScope}>
      <ShiftOverview data={data} now={now} scope={summaryScope} />
    </OwnerWorkspace>
  );
}

function ShiftOverview({ data, now, scope }: { data: BootstrapDto; now: number; scope: string }) {
  const { dispatch, tables } = useMemo(
    () => buildShiftSummary(data.orders, now),
    [data.orders, now],
  );
  const session = data.cashSession;
  const pending = countPendingCashOrders(data.orders, session?.id);
  const payments = useMemo(
    () => salesRowsForShift(data.orders, session?.salesByOrder),
    [data.orders, session?.salesByOrder],
  );
  const date = day.format(
    session ? new Date(session.businessDate + "T12:00:00") : now,
  );
  return (
    <div className="shift-summary panel-enter">
      <div className="head">
        <div>
          <h2>Resumen del turno</h2>
          <p>
            {date.charAt(0).toUpperCase() + date.slice(1)} ·{" "}
            {session ? `Caja #${session.number}` : "Sin caja abierta"}
          </p>
        </div>
        {typeof window !== "undefined" && window.gastronomy && (
          <div className="shift-tools" key={session?.id ?? "closed"}>
            {window.gastronomy.getKitchenCircuit &&
              data.currentUser.permissions.some(p => p === "*" || p === "reports.view") && (
                <KitchenCircuitButton scope={scope} canMark={data.currentUser.permissions.some(p => p === "*" || p === "orders.reprint")} />
              )}
            {window.gastronomy.getShiftDiagnostics &&
              data.currentUser.permissions.some(p => p === "*" || p === "settings.manage") && (
                <ShiftDiagnosticsButton
                  scope={scope}
                  session={session}
                  canReviewWeb={data.currentUser.permissions.includes("orders.edit")}
                />
              )}
          </div>
        )}
        {session && (
          <div className="headaside">
            <Clock size={15} aria-hidden="true" /> Apertura de caja{" "}
            <strong>
              <time dateTime={session.openedAt}>
                {clock.format(new Date(session.openedAt))}
              </time>
            </strong>
            <p>
              {pending
                ? `${pending} ${pending === 1 ? "pedido abierto" : "pedidos abiertos"} antes del cierre`
                : "Sin pedidos abiertos"}
            </p>
          </div>
        )}
      </div>
      <div className="dashgrid">
        <div className="leftstack">
          <section className="card" aria-label="Qué atender ahora">
            <div className="pad titles">
              <div>
                <div className="ey">Retiros y envíos</div>
                <div className="flex items-center gap-1">
                  <h3>Qué atender ahora</h3>
                  <HelpTip label="Prioridad de los pedidos del turno">Primero se muestran los atrasados y después los que ya están listos.</HelpTip>
                </div>
              </div>
              <span className="tag">{dispatch.length} en curso</span>
            </div>
            {dispatch.length ? (
              <ul className="work-list">
                {dispatch.slice(0, 12).map((entry) => (
                  <DispatchRow key={entry.order.id} entry={entry} now={now} />
                ))}
              </ul>
            ) : (
              <div className="empty">
                <b>No hay retiros ni envíos abiertos</b>
                <p>F3 crea un pedido para retirar · F4 crea un envío</p>
              </div>
            )}
            <div className="footlink">
              <span>
                {dispatch.length > 12
                  ? `Mostrando 12 de ${dispatch.length}. `
                  : ""}
              </span>
              <Link className="link" to="/pedidos">
                Ver retiros y envíos <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </section>
          <section className="card" aria-label="Mesas con saldo">
            <div className="pad titles">
              <div>
                <div className="ey">Salón</div>
                <h3>Mesas con saldo</h3>
              </div>
              <Link className="link" to="/salon">
                Ver Salón <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            {tables.length ? (
              <ul className="work-list">
                {tables.map(({ order, balanceMinor }) => (
                  <li className="row" key={order.id} data-order-id={order.id}>
                    <span className="ri">
                      <SquaresFour size={21} aria-hidden="true" />
                    </span>
                    <div className="grow">
                      <b>{tableName(order)}</b>
                      <p className="sub">
                        Pedido #{order.number}
                        {order.waiterName ? ` · ${order.waiterName}` : ""}
                      </p>
                    </div>
                    <div className="right">
                      <div className="balance">{formatMoney(balanceMinor)}</div>
                      <div className="sub">Pendiente de cobro</div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">No hay mesas con saldo pendiente.</p>
            )}
            {tables.length > 1 && (
              <div className="footlink">
                <span>{tables.length} mesas con saldo</span>
                <b>
                  Total pendiente:{" "}
                  {formatMoney(
                    tables.reduce((sum, table) => sum + table.balanceMinor, 0),
                  )}
                </b>
              </div>
            )}
          </section>
          <div className="keybar">
            <strong>
              <Keyboard size={17} aria-hidden="true" /> Atajos rápidos
            </strong>
            {shortcuts.map(([key, name]) => (
              <span key={key} className="key">
                <kbd>{key}</kbd>
                {name}
              </span>
            ))}
          </div>
        </div>
        <CashRail data={data} />
      </div>
      <PaymentLedger orders={payments} hasSession={!!session} />
      {data.settings.modules.diningRoom && data.currentUser.permissions.some(p => p === "*" || p === "reports.view") &&
        <OwnerDiningPerformance day={session?.businessDate ?? localDateValue(new Date(now))} scope={JSON.stringify([scope, data.currentUser.permissions])} />}
    </div>
  );
}
