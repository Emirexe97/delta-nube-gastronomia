import { SortHeader, useTableSort } from "./table-sort";
import { useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { BootstrapDto, DelayedWaiterBatch } from "@gastronomy/contracts";
import {
  Check,
  Clock,
  PaperPlaneTilt,
  Tray,
  User,
  Warning,
} from "@phosphor-icons/react";
import { humanError } from "../lib";
import "./delayed-waiter-inbox.css";

export const delayedWaiterKey = ["delayed-waiter-batches"] as const;
export function waiterReceiptNotice(status: string) {
  if (status.toUpperCase() === "RECORDED")
    return "Pedido registrado en la mesa, sin impresión.";
  if (status.toUpperCase() === "QUEUED")
    return "Pedido incorporado a la mesa. Comanda en preparación.";
  return "Pedido incorporado a la mesa.";
}
export function canReviewDelayedWaiters(data: BootstrapDto) {
  return (
    ["ADMIN", "MANAGER", "CASHIER"].includes(data.currentUser.roleCode) &&
    data.currentUser.permissions.includes("orders.create")
  );
}
export function useDelayedWaiters(data: BootstrapDto, active: boolean) {
  return useQuery({
    queryKey: [...delayedWaiterKey, data.currentUser.id],
    queryFn: () => window.gastronomy.listDelayedWaiterBatches(),
    enabled: active && canReviewDelayedWaiters(data),
    refetchInterval: active ? 5000 : false,
    retry: false,
  });
}
export function DelayedWaiterCount({
  data,
  active,
}: {
  data: BootstrapDto;
  active: boolean;
}) {
  const entries = useDelayedWaiters(data, active);
  return entries.data?.length ? (
    <span className="ml-1 rounded bg-amber-100 px-1.5 text-amber-950">
      {entries.data.length}
    </span>
  ) : null;
}
const clock = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const day = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "short",
});

function SentTime({
  value,
  withDay = false,
}: {
  value: string | null;
  withDay?: boolean;
}) {
  const ts = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(ts)) return <>Hora no verificable</>;
  return (
    <time dateTime={value!} title={new Date(ts).toLocaleString("es-AR")}>
      {clock.format(ts)}
      {withDay && <span> · {day.format(ts)}</span>}
    </time>
  );
}

function unitCount(entry: DelayedWaiterBatch) {
  const total = entry.lines.reduce((n, line) => n + line.quantity, 0);
  return total + (total === 1 ? " unidad" : " unidades");
}

function DuplicateWarning({ id }: { id?: string }) {
  return (
    <div className="warn" role="note" id={id}>
      <Warning aria-hidden="true" />
      <div>
        <b>Antes de aprobar, consultá con el mozo</b>
        <p>
          Preguntale si ya lo cargó manualmente para no duplicarlo. Este envío
          todavía no se agregó a la mesa ni se mandó a cocina.
        </p>
      </div>
    </div>
  );
}

type ReviewProps = {
  entry: DelayedWaiterBatch;
  cashOpen: boolean;
  busy: boolean;
  onResolve: (entry: DelayedWaiterBatch, accept: boolean) => void;
};

export function DelayedWaiterReview({
  entry,
  cashOpen,
  busy,
  onResolve,
}: ReviewProps) {
  const sort = useTableSort();
  const lines = sort.rows(entry.lines, {
    quantity: (line) => line.quantity,
    product: (line) => line.name,
    note: (line) => line.note,
  });
  const warningId = useId(),
    cashHintId = useId();
  return (
    <article className="box" aria-label="Detalle del envío">
      <header className="head">
        <div>
          <p className="k">Detalle del envío</p>
          <h4>Mesa {entry.tableNumber}</h4>
          <p className="by">
            <User aria-hidden="true" />
            {entry.waiterName}
          </p>
        </div>
        <span className="pill">Sin aprobar</span>
      </header>
      <dl className="times">
        <div>
          <dt>
            <PaperPlaneTilt aria-hidden="true" />
            Enviado desde el celular
          </dt>
          <dd>
            <SentTime value={entry.submittedAt} withDay />
          </dd>
        </div>
        <div>
          <dt>
            <Tray aria-hidden="true" />
            Recibido en caja
          </dt>
          <dd>
            <SentTime value={entry.receivedAt} withDay />
          </dd>
        </div>
      </dl>
      <section className="products">
        <div className="band">
          <h4>Productos del envío</h4>
          <small>{unitCount(entry)}</small>
        </div>
        <table aria-label="Productos del envío">
          <thead>
            <tr>
              <SortHeader sort={sort} column="quantity">Cant.</SortHeader>
              <SortHeader sort={sort} column="product">Producto</SortHeader>
              <SortHeader sort={sort} column="note">Nota del mozo</SortHeader>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => (
              <tr key={index}>
                <td>
                  <span className="qty">{line.quantity}</span>
                </td>
                <td>{line.name}</td>
                <td>
                  {line.note || (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">Sin nota</span>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <DuplicateWarning id={warningId} />
      <footer className="act">
        <button
          type="button"
          className="control reject"
          disabled={busy}
          onClick={() => onResolve(entry, false)}
        >
          Descartar pedido
        </button>
        <div className="actionblock">
          {!cashOpen && (
            <span id={cashHintId} className="explain">
              Abrí caja para aprobar pedidos.
            </span>
          )}
          <button
            type="button"
            className="control approve"
            disabled={busy || !cashOpen}
            aria-describedby={
              cashOpen ? warningId : warningId + " " + cashHintId
            }
            onClick={() => onResolve(entry, true)}
          >
            <Check aria-hidden="true" />
            Aprobar pedido
          </button>
        </div>
      </footer>
    </article>
  );
}

export function DelayedWaiterInbox({
  data,
  active,
}: {
  data: BootstrapDto;
  active: boolean;
}) {
  const entries = useDelayedWaiters(data, active);
  const client = useQueryClient();
  const [selectedId, select] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selected = entries.data?.find((e) => e.requestId === selectedId);
  const cashOpen = data.cashSession?.status === "OPEN";
  if (!canReviewDelayedWaiters(data)) return null;
  async function resolve(entry: DelayedWaiterBatch, accept: boolean) {
    if (
      inFlight.current ||
      entry.requestId !== selectedId ||
      (accept && !cashOpen)
    )
      return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (accept) {
        const receipt = await window.gastronomy.confirmDelayedWaiterBatch({
          requestId: entry.requestId,
        });
        setNotice(waiterReceiptNotice(receipt.status));
      } else {
        await window.gastronomy.rejectDelayedWaiterBatch({
          requestId: entry.requestId,
        });
        setNotice("Pedido descartado. No se agregó a la mesa.");
      }
      select(null);
      await client.invalidateQueries({ queryKey: delayedWaiterKey });
      await client.invalidateQueries({ queryKey: ["bootstrap"] });
    } catch (e) {
      setError(humanError(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="mw" aria-label="Pedidos de mozos">
      <header className="bar">
        <div>
          <p className="k">Recepción desde el celular</p>
          <h3>Pedidos de mozos</h3>
          <p className="sub">
            Revisá los envíos demorados antes de agregarlos a la mesa.
          </p>
        </div>
      </header>
      {entries.isLoading && (
        <p className="mw-state" role="status">
          Cargando pedidos…
        </p>
      )}
      {entries.error && (
        <div className="mw-state error" role="alert">
          {humanError(entries.error)}{" "}
          <button
            type="button"
            className="control"
            onClick={() => void entries.refetch()}
          >
            Reintentar
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mw-state error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mw-state success">
          {notice}
        </p>
      )}
      {entries.data?.length === 0 && (
        <div className="empty">
          <b>No hay pedidos pendientes de revisión.</b>
          <p>Los pedidos ya aceptados aparecen dentro de su mesa.</p>
        </div>
      )}
      {!!entries.data?.length && (
        <div className="board">
          <aside className="box" aria-label="Pendientes de revisión">
            <div className="qtitle">
              <h4>Pendientes de revisión</h4>
              <span className="count">{entries.data.length}</span>
            </div>
            <ul className="queue" aria-label="Pedidos por aprobar">
              {entries.data.map((entry) => {
                const pressed = entry.requestId === selectedId;
                return (
                  <li key={entry.requestId}>
                    <button
                      type="button"
                      className={"qrow" + (pressed ? " on" : "")}
                      disabled={busy}
                      aria-pressed={pressed}
                      onClick={() => {
                        select(entry.requestId);
                        setError("");
                        setNotice("");
                      }}
                    >
                      <span className="qline">
                        <strong>Mesa {entry.tableNumber}</strong>
                        <span className="qt">
                          <Clock aria-hidden="true" />
                          <span className="sr-only">Enviado: </span>
                          <SentTime value={entry.submittedAt} />
                        </span>
                      </span>
                      <span className="by">
                        <User aria-hidden="true" />
                        {entry.waiterName}
                      </span>
                      <span className="small">{unitCount(entry)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
          {selected ? (
            <DelayedWaiterReview
              entry={selected}
              cashOpen={cashOpen}
              busy={busy}
              onResolve={resolve}
            />
          ) : (
            <div className="box">
              <p className="empty">Elegí un pedido para ver sus productos.</p>
              <DuplicateWarning />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
