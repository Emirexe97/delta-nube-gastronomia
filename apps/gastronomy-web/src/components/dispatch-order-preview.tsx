import { ArrowUpRight } from "@phosphor-icons/react";
import { FocusedOrderActions } from "./operation-desk";
import type { OrderDto, OrderOperationalStatus } from "@gastronomy/contracts";
import {
  formatMoney,
  formatTime,
  paymentStatusLabels,
  statusLabels,
  typeLabels,
} from "../lib";

type StatusTone = "amber" | "green" | "red" | "muted" | "blue";

const statusTones: Record<OrderOperationalStatus, StatusTone> = {
  PENDING: "amber",
  IN_PREPARATION: "amber",
  READY: "green",
  OUT_FOR_DELIVERY: "blue",
  DELIVERED: "green",
  CANCELLED: "red",
};

export function dispatchOrderStatus(order: OrderDto): {
  label: string;
  tone: StatusTone;
} {
  return order.lifecycleStatus === "DRAFT"
    ? { label: "Borrador", tone: "muted" }
    : {
        label: statusLabels[order.operationalStatus],
        tone: statusTones[order.operationalStatus],
      };
}

export function DispatchOrderPreview({
  order,
  onOpen,
}: {
  order: OrderDto | undefined;
  onOpen: (id: string) => void;
}) {
  if (!order) {
    return (
      <aside
        className="dispatch-detail"
        role="region"
        aria-label="Pedido en foco"
      >
        <header>
          <span className="dispatch-kicker">Pedido en foco</span>
          <h3 className="dispatch-headline">Sin pedido seleccionado</h3>
          <p>Elegí un pedido de la bandeja para ver su resumen.</p>
        </header>
        <div className="dispatch-detail-body" aria-live="polite">
          <p className="dispatch-empty">
            Todavía no hay un pedido para mostrar.
          </p>
        </div>
      </aside>
    );
  }

  const status = dispatchOrderStatus(order);
  const customer = order.customerNameSnapshot?.trim() || "Sin nombre";
  const address = [
    order.deliveryAddressSnapshot,
    order.deliveryAddressNotesSnapshot,
  ]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(" · ");

  return (
    <aside
      className="dispatch-detail"
      role="region"
      aria-label="Pedido en foco"
    >
      <header>
        <span className="dispatch-kicker">Pedido en foco</span>
        <div className="dispatch-headline">
          <h3>#{order.number}</h3>
          <span className="dispatch-status" data-tone={status.tone}>
            {status.label}
          </span>
        </div>
        <p>
          {customer} · {typeLabels[order.type]}
        </p>
      </header>
      <div className="dispatch-detail-body">
        <div className="dispatch-total">
          <span>Total</span>
          <b>{formatMoney(order.totalMinor)}</b>
        </div>
        <button
          className="dispatch-open"
          type="button"
          onClick={() => onOpen(order.id)}
        >
          Abrir pedido <ArrowUpRight size={15} aria-hidden="true" />
        </button>
        <FocusedOrderActions order={order} />
        <dl>
          <div>
            <dt>Ingresó</dt>
            <dd>{formatTime(order.createdAt)}</dd>
          </div>
          <div>
            <dt>Hora prometida</dt>
            <dd>
              {order.promisedAt ? formatTime(order.promisedAt) : "Sin horario"}
            </dd>
          </div>
          {order.customerPhoneSnapshot && (
            <div>
              <dt>Teléfono</dt>
              <dd>{order.customerPhoneSnapshot}</dd>
            </div>
          )}
          {order.type === "DELIVERY" && (
            <div>
              <dt>Dirección</dt>
              <dd>{address || "Sin dirección"}</dd>
            </div>
          )}
          <div>
            <dt>Estado de pago</dt>
            <dd>{paymentStatusLabels[order.paymentStatus]}</dd>
          </div>
        </dl>
        <section className="dispatch-items" aria-label="Productos del pedido">
          <h4>Detalle del pedido</h4>
          {order.items.length ? (
            <ul>
              {order.items.map((item) => (
                <li className="dispatch-item" key={item.id}>
                  <span>
                    {item.quantity} × {item.productNameSnapshot}
                  </span>
                  <b>{formatMoney(item.lineTotalMinor)}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p>Sin productos cargados.</p>
          )}
        </section>
        {(order.deliveryFeeMinor > 0 || order.discountMinor > 0) && (
          <dl className="dispatch-charges" aria-label="Cargos y descuentos">
            {order.deliveryFeeMinor > 0 && (
              <div>
                <dt>Envío</dt>
                <dd>{formatMoney(order.deliveryFeeMinor)}</dd>
              </div>
            )}
            {order.discountMinor > 0 && (
              <div>
                <dt>Descuento</dt>
                <dd>−{formatMoney(order.discountMinor)}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </aside>
  );
}
