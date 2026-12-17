import { useId, useMemo, useState } from "react";
import { useStore } from "zustand";
import { ArrowRight, CaretDown, Globe, NotePencil, Printer, Tray } from "@phosphor-icons/react";
import { orderPrintCoordinator } from "../order-print";
import { formatTime } from "../lib";
import { elapsedLabel } from "./draft-intake";
import {
  pendingCenter,
  type CenterInput,
  type PendingCategory,
  type PendingTask,
} from "./pending-center";
import type { WebInbox } from "./use-web-inbox";
import "./pending-center.css";

const categories = {
  WEB: { icon: Globe, label: "Web" },
  PRINT: { icon: Printer, label: "Impresiones" },
  DRAFT: { icon: NotePencil, label: "Borradores" },
};

export function PendingCenterPanel({
  data,
  now,
  inbox,
  expanded,
  onToggle,
  onOpen,
  onInbox,
  busy,
}: {
  data: CenterInput;
  now: number;
  inbox: WebInbox;
  expanded: boolean;
  onToggle: () => void;
  onOpen: (task: PendingTask) => void;
  onInbox: () => void;
  busy: boolean;
}) {
  const panelId = useId();
  const [filter, setFilter] = useState<PendingCategory | null>(null);
  const jobs = useStore(orderPrintCoordinator.store, (state) => state.jobs);
  const model = useMemo(
    () => pendingCenter(data, now, jobs, inbox.snapshot),
    [data, now, jobs, inbox.snapshot],
  );
  if (!model) return null;
  const { counts, total, tasks, desk } = model;
  const groups = (Object.keys(categories) as PendingCategory[]).filter((key) => counts[key] > 0);
  const active = filter && groups.includes(filter) && groups.length > 1 ? filter : null;
  const rows = active ? tasks.filter((row) => row.category === active) : tasks;
  const webUncertain =
    desk && !inbox.status.current && (inbox.snapshot != null || inbox.status.warning);
  const loading =
    desk &&
    !inbox.status.warning &&
    (inbox.snapshot === undefined || (counts.WEB > 0 && !inbox.snapshot?.pending));
  const role = data.currentUser.roleCode === "WAITER" ? "Mis mesas" : data.currentUser.roleName;
  return (
    <section className="shift-pending" aria-label="Centro de pendientes" data-has-tasks={total > 0}>
      <button
        type="button"
        className="sp-toggle"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => {
          setFilter(null);
          onToggle();
        }}
      >
        <span className="sp-heading">
          <Tray size={19} aria-hidden="true" weight="bold" />
          Pendientes {total > 0 && <strong>{total}</strong>}
          <span className="sp-role">{role}</span>
        </span>
        <span className="sp-summary">
          {groups.map((key) => (
            <span key={key}>
              {categories[key].label} <b>{counts[key]}</b>
            </span>
          ))}
          {webUncertain && <span className="sp-warning">Web sin verificar</span>}
          {!total && !webUncertain && (
            <span>{desk && inbox.snapshot === undefined ? "Consultando…" : "Sin pendientes"}</span>
          )}
        </span>
        <CaretDown className="sp-caret" size={16} weight="bold" aria-hidden="true" />
      </button>
      <div id={panelId} hidden={!expanded}>
        {expanded && (
          <>
            <div className="sp-tools">
              {groups.length > 1 && (
                <div role="group" aria-label="Filtrar pendientes">
                  <button type="button" aria-pressed={!active} onClick={() => setFilter(null)}>
                    Todos
                  </button>
                  {groups.map((key) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={active === key}
                      onClick={() => setFilter(key)}
                    >
                      {categories[key].label}
                    </button>
                  ))}
                </div>
              )}
              {rows.length > 0 && <small>Más antiguos primero</small>}
            </div>
            {webUncertain && (
              <div className="sp-caution">
                <span>
                  {inbox.status.label}. {inbox.status.detail}
                </span>
                <button type="button" onClick={onInbox}>
                  Ir a Pedidos web
                </button>
              </div>
            )}
            {loading && (
              <p className="sp-note" role="status">
                Buscando las solicitudes en esta caja…
              </p>
            )}
            {!rows.length && !loading && !webUncertain && (
              <p className="sp-note">
                {data.currentUser.roleCode === "WAITER"
                  ? "No hay impresiones por revisar en tus mesas."
                  : "No hay tareas pendientes para tu rol en este turno."}
              </p>
            )}
            {rows.length > 0 && (
              <ul className="sp-list" aria-label="Pendientes por antigüedad">
                {rows.map((row) => {
                  const Icon = categories[row.category].icon;
                  return (
                    <li key={row.category + row.id} data-kind={row.category}>
                      <Icon size={19} weight="bold" aria-hidden="true" />
                      <div className="sp-subject">
                        <b>{row.title}</b>
                        <small>{row.detail}</small>
                      </div>
                      <div className="sp-owner">
                        <small>A cargo de</small>
                        <span>{row.owner}</span>
                      </div>
                      <div className="sp-age">
                        <b>
                          {Number.isFinite(Date.parse(row.at)) ? elapsedLabel(row.at, now) : "—"}
                        </b>
                        <small>Desde {formatTime(row.at)}</small>
                      </div>
                      <button
                        type="button"
                        aria-label={row.action + " · " + row.title}
                        disabled={busy}
                        onClick={() => onOpen(row)}
                      >
                        {row.action}
                        <ArrowRight size={14} weight="bold" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
