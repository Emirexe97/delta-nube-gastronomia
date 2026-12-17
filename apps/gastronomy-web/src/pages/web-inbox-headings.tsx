import type { ReactNode } from "react";
import type { WebInboxEntry } from "@gastronomy/contracts";
import {
  ArrowClockwise,
  FileText,
  Handbag,
  Truck,
} from "@phosphor-icons/react";
import { formatMoney } from "../lib";
import type { WebInbox } from "./use-web-inbox";

type InboxQueueProps = {
  entries: readonly WebInboxEntry[];
  selectedId: string | null;
  busy: boolean;
  status: WebInbox["status"];
  loading: boolean;
  onSelect: (id: string) => void;
  onReload: () => void;
};

type ReviewHeaderProps = {
  entry: WebInboxEntry;
  customerName: string;
};

const statusLabel: Record<WebInboxEntry["status"], string> = {
  PENDING: "Pendiente",
  CONFIRMED: "Confirmado",
  REJECTED: "Rechazado",
  REVIEW_RESTORE: "Revisar copia",
};

export function paymentLabel(value: string): string {
  const labels: Record<string, string> = {
    CASH: "Efectivo",
    TRANSFER: "Transferencia",
    OTHER: "A coordinar",
  };
  return labels[value] ?? value;
}

function Status({ status }: { status: WebInboxEntry["status"] }) {
  const tone =
    status === "CONFIRMED" ? "ok" : status === "REJECTED" ? "off" : "";
  return (
    <span className={`wb-pill ${tone}`.trim()}>{statusLabel[status]}</span>
  );
}

function fulfillmentLabel(type: WebInboxEntry["draft"]["type"]) {
  return type === "DELIVERY" ? "Envío" : "Retiro";
}

function receivedAt(entry: WebInboxEntry) {
  return entry.original.receivedAt ?? entry.original.createdAt;
}

function localClock(value: string) {
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.valueOf())
    ? "—"
    : new Intl.DateTimeFormat("es-AR", {
        timeZone: "America/Argentina/Buenos_Aires",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(timestamp);
}

function OrderIcon({ type }: { type: WebInboxEntry["draft"]["type"] }) {
  const Icon = type === "DELIVERY" ? Truck : Handbag;
  return <Icon className="wb-icon" aria-hidden="true" />;
}

export function InboxQueue({
  entries,
  selectedId,
  busy,
  status,
  loading,
  onSelect,
  onReload,
}: InboxQueueProps) {
  return (
    <aside className="wb-box" aria-label="Bandeja de pedidos web">
      <div className="wb-qhead">
        <div>
          <div className="wb-k">Canal web</div>
          <h3>Solicitudes recibidas</h3>
        </div>
        <button
          type="button"
          className="wb-refresh"
          onClick={onReload}
          disabled={busy || loading}
          aria-label={status.warning ? "Reintentar: actualizar solicitudes" : "Actualizar solicitudes"}
          title="Actualizar solicitudes"
        >
          <ArrowClockwise className="wb-icon" aria-hidden="true" />
          {status.warning && "Reintentar"}
        </button>
      </div>
      <div className="wb-qsub" role="status" data-warning={status.warning}>
        {status.detail && <div>{status.detail}</div>}
        {loading ? "Actualizando…" : entries.length > 0 ? (
          <span>
            {entries.length} {entries.length === 1 ? "solicitud" : "solicitudes"}
            {!status.current && " en esta caja"}
            {status.count !== null && ` · ${status.count} ${status.count === 1 ? "pendiente" : "pendientes"}`}
          </span>
        ) : status.current ? "No hay solicitudes web." : null}
      </div>
      {entries.length > 0 &&
        entries.map((entry) => {
          const selected = entry.original.id === selectedId;
          return (
            <button
              key={entry.original.id}
              disabled={busy}
              type="button"
              className={`wb-qrow${selected ? " sel" : ""}`}
              aria-pressed={selected}
              onClick={() => onSelect(entry.original.id)}
            >
              <span className="wb-line">
                <span className="wb-id">{entry.original.reference}</span>
                <Status status={entry.status} />
              </span>
              <h4>
                {entry.draft.customerName ||
                  entry.original.submission.customer.name}
              </h4>
              <span className="wb-line wb-tiny">
                <span>
                  <OrderIcon type={entry.draft.type} />{" "}
                  {fulfillmentLabel(entry.draft.type)} ·{" "}
                  {localClock(receivedAt(entry))}
                </span>
                <span className="wb-strong">
                  {formatMoney(entry.original.quotedTotalMinor)}
                </span>
              </span>
            </button>
          );
        })}
    </aside>
  );
}

function OriginalValue({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <p>
      <b>{label}:</b> {children}
    </p>
  );
}

function OriginalOrder({ entry }: { entry: WebInboxEntry }) {
  const original = entry.original;
  const submission = original.submission;
  const fulfillment = submission.fulfillment;
  return (
    <details className="wb-original">
      <summary className="wb-origin">
        <FileText className="wb-icon" aria-hidden="true" /> Ver original
      </summary>
      <div className="wb-origbody">
        <OriginalValue label="Referencia">{original.reference}</OriginalValue>
        <OriginalValue label="Cliente">
          {submission.customer.name} · {submission.customer.phone}
        </OriginalValue>
        <OriginalValue label="Modalidad">
          {fulfillment.type === "DELIVERY" ? "Envío" : "Retiro"}
          {fulfillment.address ? ` · ${fulfillment.address}` : ""}
        </OriginalValue>
        <div>
          <b>Productos originales:</b>
          {submission.items.length ? (
            <ul>
              {submission.items.map((item, index) => (
                <li key={`${index}-${item.productRef}`}>
                  {item.quantity} × {item.name} —{" "}
                  {formatMoney(item.unitPriceMinor)}
                  {item.options?.length
                    ? ` (${item.options.map((option) => `${option.group}: ${option.name}`).join(", ")})`
                    : ""}
                  {item.notes ? ` · ${item.notes}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p>Sin productos informados.</p>
          )}
        </div>
        <OriginalValue label="Costo de envío">
          {formatMoney(submission.deliveryFeeMinor)}
        </OriginalValue>
        <OriginalValue label="Total cotizado">
          {formatMoney(original.quotedTotalMinor)}
        </OriginalValue>
        <OriginalValue label="Notas">{submission.notes || "—"}</OriginalValue>
        <OriginalValue label="Solicitado para">
          {submission.requestedFor || "Lo antes posible"}
        </OriginalValue>
        <OriginalValue label="Pago informado (no verificado)">
          {paymentLabel(submission.paymentMethod)}
        </OriginalValue>
      </div>
    </details>
  );
}

export function ReviewHeader({ entry, customerName }: ReviewHeaderProps) {
  const time = receivedAt(entry);
  const date = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(time));
  return (
    <>
      <header className="wb-dhead">
        <div>
          <div className="wb-k">
            Revisión &nbsp;/&nbsp; {entry.original.reference}
          </div>
          <h3>{customerName || entry.original.submission.customer.name}</h3>
          <div className="wb-tiny">
            <OrderIcon type={entry.draft.type} />{" "}
            {fulfillmentLabel(entry.draft.type)} &nbsp;·&nbsp; Recibido el{" "}
            {date} a las {localClock(time)}
          </div>
        </div>
        <div
          className="wb-review-actions"
          style={{ display: "grid", justifyItems: "end", gap: 6 }}
        >
          <Status status={entry.status} />
          <OriginalOrder entry={entry} />
        </div>
      </header>
      {entry.status === "REVIEW_RESTORE" ? (
        <div className="wb-notice" role="note">
          La solicitud pudo haberse recibido en el servidor, pero esta copia
          local no tiene el pedido original. Revisá manualmente antes de crear
          otro pedido para evitar duplicados. Este registro es de solo lectura.
        </div>
      ) : null}
    </>
  );
}
