import type {
  KitchenMarkInput,
  KitchenMilestone,
  KitchenTimingRow,
} from "@gastronomy/contracts";
import { ArrowClockwise, Timer } from "@phosphor-icons/react";
import { Button, Modal } from "@gastronomy/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { humanError } from "../lib";
import "./kitchen-circuit.css";

const stages = [
  ["confirmationToArrival", "Confirmación → cocina"],
  ["arrivalToAck", "Llegada → OK de cocina"],
  ["confirmationToAck", "Confirmación → OK"],
  ["confirmationToQueue", "Confirmación → cola"],
  ["queueToDriver", "Cola → controlador"],
  ["driverToArrival", "Controlador → llegada"],
] as const;
const interruptions = {
  REPORTED: "Corte registrado",
  MANUAL: "Salida resuelta a mano",
  RETRY: "Reintento",
  FAILED: "Falló la impresión",
};
const scopeNames = {
  FULL: "Completa",
  ADDED: "Agregado",
  CHANGES: "Modificación",
};
const clock = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
function time(iso: string | null) {
  const at = Date.parse(iso ?? "");
  return Number.isFinite(at) ? clock.format(at) : "—";
}
function duration(ms: number | null) {
  if (ms === null) return "—";
  if (ms < 1000) return ms + " ms";
  if (ms < 60_000)
    return (
      (ms / 1000).toLocaleString("es-AR", { maximumFractionDigits: 2 }) + " s"
    );
  return (
    Math.floor(ms / 60_000) + " min " + Math.floor((ms % 60_000) / 1000) + " s"
  );
}

type Props = { scope: string; canMark: boolean };

export function KitchenCircuitButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Timer size={18} weight="bold" aria-hidden="true" /> Tiempos de cocina
      </Button>
      {open && <CircuitDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}

function CircuitDialog({ scope, canMark, close }: Props & { close(): void }) {
  const [selected, setSelected] = useState<string>();
  const [filter, setFilter] = useState<"all" | "pending" | "cuts">("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(20);
  const report = useQuery({
    queryKey: ["kitchen-circuit", scope, selected],
    queryFn: () =>
      window.gastronomy.getKitchenCircuit!({ cashSessionId: selected }),
    networkMode: "always",
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: (query) =>
      query.state.data?.session?.status === "CLOSED" ? false : 5000,
  });
  const mark = useMutation({
    mutationFn: (input: KitchenMarkInput) =>
      window.gastronomy.recordKitchenMilestone!(input),
    retry: false,
    networkMode: "always",
    onSuccess: async () => {
      await report.refetch();
    },
  });
  const data = report.isError ? undefined : report.data;
  const session = data?.session;
  const rows = data?.rows ?? [];
  const pending = rows.filter((r) => !r.acknowledgedAt);
  const cuts = rows.filter((r) => r.interruption);
  const visible = (
    filter === "all" ? rows : filter === "pending" ? pending : cuts
  ).filter((row) => String(row.orderNumber).includes(search.trim()));
  const writable = !!(
    session?.status === "OPEN" &&
    canMark &&
    window.gastronomy.recordKitchenMilestone
  );
  return (
    <Modal
      open
      title="Tiempos de cocina"
      width="max-w-5xl"
      onClose={close}
      description="Registrá cuándo llegó el papel y, por separado, cuándo cocina confirmó que lo leyó. No se imprimen tickets ni se cambia el pedido."
    >
      <div className="kc-panel">
        <div className="kc-toolbar">
          {session && (
            <select
              aria-label="Turno de cocina"
              value={session.id}
              disabled={mark.isPending}
              onChange={(e) => {
                setSelected(e.target.value);
                setFilter("all");
                setSearch("");
                setLimit(20);
                mark.reset();
              }}
            >
              {data.sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  Caja #{s.number} ·{" "}
                  {s.businessDate.split("-").reverse().join("/")} ·{" "}
                  {s.status === "OPEN" ? "Abierta" : "Cerrada"}
                </option>
              ))}
            </select>
          )}
          <span>
            {session && (writable ? "Actualización cada 5 s" : "Solo lectura")}
          </span>
          <Button
            type="button"
            variant="secondary"
            disabled={report.isFetching || mark.isPending}
            onClick={() => void report.refetch()}
          >
            <ArrowClockwise size={16} aria-hidden="true" /> Actualizar
          </Button>
        </div>
        {report.isPending && <p role="status">Consultando comandas…</p>}
        {report.isError && (
          <p role="alert">
            No se pudieron consultar los tiempos. Volvé a actualizar.
          </p>
        )}
        {data && !session && (
          <p className="kc-blank">Todavía no hay turnos registrados.</p>
        )}
        {session && data && (
          <div className="kc-grid">
            <section aria-label="Tiempos por etapa">
              <h3>Duración por etapa</h3>
              <table aria-label="Percentiles de tiempos de cocina">
                <thead>
                  <tr>
                    <th>Etapa</th>
                    <th>P50</th>
                    <th>P95</th>
                    <th>Casos</th>
                  </tr>
                </thead>
                <tbody>
                  {stages.map(([key, title]) => {
                    const stats = data.stages[key];
                    return (
                      <tr key={key}>
                        <th scope="row">{title}</th>
                        <td>{duration(stats.p50Ms)}</td>
                        <td>{duration(stats.p95Ms)}</td>
                        <td>{stats.samples}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="kc-note">
                P50: la mitad tardó ese tiempo o menos. P95: el 95 % tardó ese
                tiempo o menos. Cada etapa usa solo sus marcas disponibles.
              </p>
              <div className="kc-excluded">
                <strong>Fuera de los tiempos habituales</strong>
                <p>
                  Cortes y recuperaciones: {cuts.length} · Reimpresiones:{" "}
                  {data.reprints} · Reloj inválido:{" "}
                  {rows.filter((r) => r.invalidTime).length}
                </p>
              </div>
              <p className="kc-note">
                Las etapas desde la confirmación usan solo la primera comanda.
                Los agregados y cambios posteriores se miden desde la cola. El
                controlador no confirma la llegada del papel.
              </p>
            </section>
            <section aria-label="Seguimiento de comandas">
              <h3>Comandas del turno</h3>
              <div className="kc-filters">
                <select
                  aria-label="Filtrar comandas"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value as typeof filter);
                    setLimit(20);
                  }}
                >
                  <option value="all">Todas ({rows.length})</option>
                  <option value="pending">Sin OK ({pending.length})</option>
                  <option value="cuts">
                    Cortes y recuperaciones ({cuts.length})
                  </option>
                </select>
                <input
                  type="search"
                  inputMode="numeric"
                  aria-label="Número de pedido"
                  placeholder="N.º de pedido"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setLimit(20);
                  }}
                />
              </div>
              {mark.isError && <p role="alert">{humanError(mark.error)}</p>}
              {!visible.length && (
                <p className="kc-blank">
                  {rows.length
                    ? "No hay comandas para este filtro."
                    : "No se enviaron comandas originales a cocina en este turno."}
                </p>
              )}
              <div className="kc-list" key={session.id}>
                {visible.slice(0, limit).map((row) => (
                  <Ticket
                    key={row.jobId}
                    row={row}
                    writable={writable}
                    busy={mark.isPending}
                    onMark={(milestone) =>
                      mark.mutate({
                        milestone,
                        jobId: row.jobId,
                        cashSessionId: session.id,
                      })
                    }
                  />
                ))}
                {visible.length > limit && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setLimit(limit + 20)}
                  >
                    Ver más comandas
                  </Button>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Ticket({
  row,
  writable,
  busy,
  onMark,
}: {
  row: KitchenTimingRow;
  writable: boolean;
  busy: boolean;
  onMark(m: KitchenMilestone): void;
}) {
  const [checking, setChecking] = useState(false);
  const ready = row.status === "PRINTED" && !row.invalidTime;
  const status = row.invalidTime
    ? "Revisá el reloj"
    : row.interruption
      ? interruptions[row.interruption]
      : !ready
        ? "En cola"
        : row.acknowledgedAt
          ? "Con OK"
          : row.arrivedAt
            ? "Falta el OK"
            : "Sin llegada registrada";
  const label =
    "Pedido #" +
    row.orderNumber +
    " · " +
    scopeNames[row.scope] +
    (row.sequence > 1 ? " · Envío " + row.sequence : "");
  return (
    <article
      aria-label={label}
      data-warning={!!row.interruption || row.invalidTime}
    >
      <div className="kc-ticket-top">
        <strong>{label}</strong>
        <span>
          {status}
          {row.interruptedAt && " · " + time(row.interruptedAt)}
        </span>
      </div>
      <p className="kc-note">
        {row.confirmedAt && "Confirmación " + time(row.confirmedAt) + " · "}
        Cola {time(row.queuedAt)} · Controlador {time(row.driverAt)}
      </p>
      {row.arrivedAt && !row.invalidTime && (
        <p className="kc-elapsed">
          {row.confirmedAt ? "Desde confirmación: " : "Desde cola: "}
          {duration(
            Date.parse(row.arrivedAt) -
              Date.parse(row.confirmedAt ?? row.queuedAt),
          )}{" "}
          hasta cocina
          {row.acknowledgedAt &&
            " · OK " +
              duration(
                Date.parse(row.acknowledgedAt) - Date.parse(row.arrivedAt),
              ) +
              " después"}
        </p>
      )}
      {ready ? (
        <div className="kc-actions">
          <Button
            type="button"
            variant="secondary"
            disabled={!writable || busy || !!row.arrivedAt}
            onClick={() => onMark("ARRIVAL")}
          >
            {row.arrivedAt
              ? "Llegó " + time(row.arrivedAt)
              : writable
                ? "1. Llegó el papel"
                : "Sin llegada"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={
              !writable || busy || !row.arrivedAt || !!row.acknowledgedAt
            }
            onClick={() => onMark("ACK")}
          >
            {row.acknowledgedAt
              ? "OK " + time(row.acknowledgedAt)
              : writable
                ? "2. Cocina dio el OK"
                : "Sin OK"}
          </Button>
        </div>
      ) : (
        <p className="kc-note">
          {row.invalidTime
            ? "Hay horarios incompatibles. No se incluyen en las estadísticas."
            : "Revisá el envío en Pedidos antes de marcar la llegada."}
        </p>
      )}
      {writable && ready && !row.interruption && (
        <div className="kc-cut">
          {checking ? (
            <>
              <span>¿Excluir esta comanda por un corte?</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => setChecking(false)}
              >
                Volver
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onMark("CUT")}
              >
                Confirmar corte
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setChecking(true)}
            >
              Registrar corte
            </button>
          )}
        </div>
      )}
    </article>
  );
}
