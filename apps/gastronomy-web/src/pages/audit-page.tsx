import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AUDIT_FILTER_ACTIONS,
  type AuditEntryDto,
} from "@gastronomy/contracts";
import {
  ArrowClockwise,
  ArrowLeft,
  ArrowRight,
  CalendarBlank,
  CaretRight,
  ClockCounterClockwise,
  FunnelSimple,
  ListBullets,
  LockSimple,
  MagnifyingGlass,
  ShieldCheck,
} from "@phosphor-icons/react";
import {
  auditActionLabel,
  auditEntityLabel,
  humanError,
  localDateValue,
  permissionLabel,
} from "../lib";
import { validReportPeriod } from "./reports-period";
import "./audit-page.css";

const PAGE_SIZE = 100;
const clock = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const day = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const defaultDates = () => {
  const last = new Date();
  const first = new Date(last);
  first.setDate(first.getDate() - 30);
  return { dateFrom: localDateValue(first), dateTo: localDateValue(last) };
};
function EventDetail({ event }: { event: AuditEntryDto }) {
  const time = new Date(event.timestamp);
  return (
    <>
      <header className="aud-detail-head">
        <p className="aud-kicker">
          <ShieldCheck size={16} aria-hidden="true" /> Detalle del evento
        </p>
        <h3>{auditActionLabel(event.action)}</h3>
        <time dateTime={event.timestamp}>
          {day.format(time)} · {clock.format(time)}
        </time>
      </header>
      <div className="aud-detail-section">
        <h4>Referencia</h4>
        <dl>
          <div>
            <dt>Entidad</dt>
            <dd>{auditEntityLabel(event.entityType)}</dd>
          </div>
          <div>
            <dt>ID de entidad</dt>
            <dd>
              <code>{event.entityId}</code>
            </dd>
          </div>
        </dl>
      </div>
      <div className="aud-detail-section">
        <h4>Responsables</h4>
        <dl>
          <div>
            <dt>Operador</dt>
            <dd>{event.operatorName ?? "Sistema"}</dd>
          </div>
          <div>
            <dt>Autorizante</dt>
            <dd>{event.authorizerName ?? "No consta"}</dd>
          </div>
          <div>
            <dt>Permiso</dt>
            <dd>{permissionLabel(event.permissionUsed)}</dd>
          </div>
        </dl>
      </div>
      <div className="aud-detail-section aud-reason">
        <h4>Motivo registrado</h4>
        <p>{event.reason || "Sin motivo registrado"}</p>
      </div>
      <div className="aud-event-id">
        <span>ID del evento</span>
        <code>{event.id}</code>
      </div>
    </>
  );
}
export function AuditPage() {
  const [dates, setDates] = useState(defaultDates),
    [action, setAction] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(0),
    [selectedId, setSelectedId] = useState<string | null>(null);
  const inspector = useRef<HTMLElement>(null),
    list = useRef<HTMLDivElement>(null);
  const valid = validReportPeriod(dates.dateFrom, dates.dateTo),
    needle = search.trim();
  const filters = {
    ...dates,
    action: action || undefined,
    search: needle || undefined,
    offset: page * PAGE_SIZE,
    limit: PAGE_SIZE + 1,
  };
  const query = useQuery({
    queryKey: ["audit", dates.dateFrom, dates.dateTo, action, needle, page],
    enabled: valid,
    queryFn: () => window.gastronomy.getAuditLog(filters),
  });
  const ready = valid && query.isSuccess,
    rows = ready ? query.data.slice(0, PAGE_SIZE) : [],
    hasNext = ready && query.data.length > PAGE_SIZE;
  const selected = rows.find((e) => e.id === selectedId) ?? rows[0];
  const actions = [
    ...new Set([
      ...AUDIT_FILTER_ACTIONS,
      ...rows.map((row) => row.action),
      ...(action ? [action] : []),
    ]),
  ].sort((a, b) =>
    auditActionLabel(a).localeCompare(auditActionLabel(b), "es"),
  );
  const resetPage = () => {
    setPage(0);
    setSelectedId(null);
  };
  const reset = () => {
    setDates(defaultDates());
    setAction("");
    setSearch("");
    resetPage();
  };
  function pick(id: string) {
    setSelectedId(id);
    if (window.matchMedia("(max-width: 920px)").matches)
      requestAnimationFrame(() => {
        inspector.current?.focus({ preventScroll: true });
        inspector.current?.scrollIntoView({ block: "start" });
      });
  }
  return (
    <section className="audit-page panel-enter" aria-labelledby="aud-title">
      <header className="aud-head">
        <div>
          <p className="aud-kicker">Control &nbsp;/&nbsp; Trazabilidad</p>
          <h2 id="aud-title">Auditoría operativa</h2>
          <p className="aud-sub">
            Consultá qué cambió, quién intervino y qué motivo quedó registrado.
          </p>
        </div>
        <span className="aud-readonly">
          <LockSimple size={14} aria-hidden="true" />
          Solo lectura
        </span>
      </header>
      <section className="aud-filters" aria-label="Filtros de auditoría">
        <div className="aud-filter-title">
          <FunnelSimple size={19} aria-hidden="true" />
          <strong>Filtros</strong>
        </div>
        {(["dateFrom", "dateTo"] as const).map((key, i) => (
          <label key={key}>
            <span>{i ? "Hasta" : "Desde"}</span>
            <input
              type="date"
              value={dates[key]}
              aria-invalid={!valid || undefined}
              aria-describedby={!valid ? "aud-invalid" : undefined}
              onChange={(e) => {
                setDates({ ...dates, [key]: e.target.value });
                resetPage();
              }}
            />
          </label>
        ))}
        <label>
          <span>Acción</span>
          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              resetPage();
            }}
          >
            <option value="">Todas</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {auditActionLabel(a)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Buscar</span>
          <span className="aud-search">
            <MagnifyingGlass size={15} aria-hidden="true" />
            <input
              placeholder="Entidad, usuario o motivo"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                resetPage();
              }}
            />
          </span>
        </label>
        <button type="button" onClick={reset} className="aud-reset">
          <ArrowClockwise size={15} aria-hidden="true" />
          Restablecer filtros
        </button>
      </section>
      {!valid && (
        <p id="aud-invalid" role="alert" className="aud-error">
          {!dates.dateFrom || !dates.dateTo
            ? "Completá ambas fechas para consultar."
            : "Revisá el período: la fecha desde no puede ser posterior a la fecha hasta."}
        </p>
      )}
      <div className="aud-layout">
        <section className="aud-panel aud-list" aria-labelledby="aud-register">
          <header className="aud-list-head">
            <div>
              <p className="aud-kicker">Historial operativo</p>
              <h3 id="aud-register">Registro de eventos</h3>
            </div>
            {ready && (
              <span className="aud-count">
                <ListBullets size={14} aria-hidden="true" />
                {rows.length} {rows.length === 1 ? "evento" : "eventos"} en esta
                página
              </span>
            )}
          </header>
          {!valid ? (
            <div className="aud-state">
              <CalendarBlank size={30} aria-hidden="true" />
              <p>Elegí un período válido para ver los eventos.</p>
            </div>
          ) : query.isError ? (
            <div role="alert" className="aud-state">
              <strong>No se pudo cargar la auditoría</strong>
              <p>{humanError(query.error)}</p>
              <button
                type="button"
                className="aud-btn"
                onClick={() => void query.refetch()}
              >
                Reintentar
              </button>
            </div>
          ) : !ready ? (
            <div role="status" className="aud-state">
              Cargando auditoría…
            </div>
          ) : rows.length ? (
            <div className="aud-scroll" ref={list}>
              <table aria-label="Registro de eventos">
                <thead>
                  <tr>
                    <th scope="col">Fecha y hora</th>
                    <th scope="col">Evento y motivo</th>
                    <th scope="col">Operador</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const active = row.id === selected?.id,
                      t = new Date(row.timestamp),
                      actionName = auditActionLabel(row.action);
                    return (
                      <tr
                        key={row.id}
                        className={active ? "is-selected" : undefined}
                        onClick={() => pick(row.id)}
                      >
                        <td>
                          <time dateTime={row.timestamp}>
                            <strong>{clock.format(t)}</strong>
                            <small>{day.format(t)}</small>
                          </time>
                        </td>
                        <td>
                          <button
                            className="aud-event-button"
                            type="button"
                            aria-pressed={active}
                            onClick={(e) => {
                              e.stopPropagation();
                              pick(row.id);
                            }}
                          >
                            <span
                              className="aud-action-mark"
                              data-tone={
                                row.action.includes("CANCEL")
                                  ? "cancel"
                                  : row.entityType === "PRODUCT"
                                    ? "product"
                                    : "default"
                              }
                            />
                            {actionName}
                            <CaretRight size={12} aria-hidden="true" />
                          </button>
                          <small className="aud-snippet">
                            {auditEntityLabel(row.entityType)}
                            {row.reason ? " · " + row.reason : ""}
                          </small>
                        </td>
                        <td>{row.operatorName ?? "Sistema"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="aud-state">
              <ClockCounterClockwise size={32} aria-hidden="true" />
              <strong>No hay eventos para este filtro</strong>
              <p>Probá otra búsqueda o restablecé los filtros.</p>
            </div>
          )}
          {ready && (
            <footer className="aud-pager">
              <span>Página {page + 1}</span>
              <button
                type="button"
                className="aud-btn"
                disabled={!page || query.isFetching}
                onClick={() => {
                  setPage((p) => p - 1);
                  setSelectedId(null);
                  if (list.current) list.current.scrollTop = 0;
                }}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                Anterior
              </button>
              <button
                type="button"
                className="aud-btn"
                disabled={!hasNext || query.isFetching}
                onClick={() => {
                  setPage((p) => p + 1);
                  setSelectedId(null);
                  if (list.current) list.current.scrollTop = 0;
                }}
              >
                Siguiente
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </footer>
          )}
        </section>
        <section
          ref={inspector}
          tabIndex={-1}
          className="aud-panel aud-detail"
          aria-label="Detalle del evento"
        >
          {selected ? (
            <>
              <EventDetail event={selected} />
              <button
                type="button"
                className="aud-back aud-btn"
                onClick={() =>
                  list.current
                    ?.querySelector<HTMLButtonElement>(
                      'button[aria-pressed="true"]',
                    )
                    ?.focus()
                }
              >
                <ArrowLeft size={14} aria-hidden="true" />
                Volver al registro
              </button>
            </>
          ) : (
            <div className="aud-state">
              <ShieldCheck size={30} aria-hidden="true" />
              <strong>Detalle del evento</strong>
              <p>Seleccioná un evento del registro para ver el detalle.</p>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
