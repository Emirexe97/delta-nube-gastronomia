import { Clock, Plus } from "@phosphor-icons/react";
import type { OrderType } from "@gastronomy/contracts";
import { useLayoutEffect, useRef } from "react";
import { formatMoney, typeLabels } from "../lib";
import {
  channelLabel,
  elapsedLabel,
  intakeChannel,
  intakeTitle,
  isIntakeOverdue,
  duplicatePhoneGroups,
  type IntakeOrder,
} from "./draft-intake";

export function DraftIntakeTabs({
  orders,
  selectedId,
  now,
  canCreate,
  onSelect,
  onNew,
  onWaitToggle,
  onRelease,
  compact = false,
  disabled = false,
}: {
  compact?: boolean;
  disabled?: boolean;
  orders: IntakeOrder[];
  selectedId: string | null;
  now: number;
  canCreate: boolean;
  onSelect(id: string): void;
  onNew(type: OrderType): void;
  onWaitToggle?(order: IntakeOrder): void;
  onRelease?(order: IntakeOrder): void;
}) {
  const drafts = orders;
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = strip.current;
    const tab = list?.querySelector<HTMLButtonElement>(
      '[aria-selected="true"]',
    );
    if (list && tab)
      list.scrollLeft =
        tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2;
  }, [selectedId]);
  if (!drafts.length) return null;
  const selected = drafts.find((order) => order.id === selectedId);
  const duplicatePhones = duplicatePhoneGroups(drafts);
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    const tabs = Array.from(
      event.currentTarget
        .closest("[role='tablist']")
        ?.querySelectorAll<HTMLButtonElement>("[role='tab']") ?? [],
    );
    const index = tabs.indexOf(event.currentTarget);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? tabs.length - 1
          : event.key === "ArrowRight"
            ? (index + 1) % tabs.length
            : (index - 1 + tabs.length) % tabs.length;
    event.preventDefault();
    tabs[next]?.focus();
  };
  return (
    <section
      className={compact ? "intake-tray is-compact" : "intake-tray"}
      aria-label="Pedidos en carga"
    >
      {!compact && <h3>Borradores · {drafts.length}</h3>}
      <div className="intake-line">
        <div
          ref={strip}
          className="intake-tabs"
          role="tablist"
          aria-label="Borradores de pedidos"
        >
          {drafts.map((order) => {
            const overdue = isIntakeOverdue(order, now);
            const state = order.intake?.state ?? "EDITING";
            const owner = order.intake?.owner ?? "DESKTOP";
            const ownerName =
              order.intake?.ownerName ||
              (owner === "DESKTOP" ? "Esta caja" : "Disponible");
            return (
              <button
                key={order.id}
                type="button"
                role="tab"
                disabled={disabled}
                title={
                  owner === "FREE"
                    ? "Tomar pedido disponible"
                    : owner === "MOBILE"
                      ? "Tomar carga de " + ownerName
                      : "Retomar pedido"
                }
                tabIndex={
                  selectedId === order.id ||
                  (!selected && order === drafts[0])
                    ? 0
                    : -1
                }
                aria-selected={selectedId === order.id}
                aria-label={`${intakeTitle(order)}, ${typeLabels[order.type]}, ${channelLabel(intakeChannel(order))}, ${owner === "FREE" ? "Disponible" : state === "WAITING" ? "En espera" : "En carga"}, ${formatMoney(order.totalMinor)}, ${elapsedLabel(order.createdAt, now)}`}
                className="intake-tab"
                data-overdue={overdue || undefined}
                onKeyDown={onTabKeyDown}
                onClick={() => onSelect(order.id)}
              >
                <span className="intake-tab-top">
                  <strong>{intakeTitle(order)}</strong>
                  <span className="intake-number">
                    {overdue
                      ? "Demorado"
                      : order.customerNameSnapshot ||
                          order.customerPhoneSnapshot
                        ? "#" + order.number
                        : ""}
                  </span>
                </span>
                <span className="intake-meta">
                  <span>
                    {typeLabels[order.type]} ·{" "}
                    {channelLabel(intakeChannel(order))}
                  </span>
                  <span>
                    <Clock size={12} /> {elapsedLabel(order.createdAt, now)}
                  </span>
                </span>
                <span className="intake-meta">
                  <span className="intake-owner" data-owner={owner}>
                    {owner === "FREE"
                      ? "Disponible · Tomar"
                      : (state === "WAITING" ? "En espera" : "En carga") +
                        (compact && owner === "DESKTOP" ? "" : " · " + ownerName)}
                  </span>
                  <span className="intake-total">
                    {formatMoney(order.totalMinor)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {compact && (
          <div className="intake-actions">
            <button
              type="button"
              title="Nuevo retiro (F3)"
              disabled={!canCreate || disabled}
              onClick={() => onNew("TAKEAWAY")}
            >
              <Plus size={14} /> Retiro
            </button>
            <button
              type="button"
              title="Nuevo envío (F4)"
              disabled={!canCreate || disabled}
              onClick={() => onNew("DELIVERY")}
            >
              <Plus size={14} /> Envío
            </button>
            {selected &&
              (selected.intake?.owner ?? "DESKTOP") === "DESKTOP" && (
                <>
                  {onWaitToggle && <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onWaitToggle?.(selected)}
                  >
                    {selected.intake?.state === "WAITING"
                      ? "Retomar pedido"
                      : "Pausar pedido"}
                  </button>}
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onRelease?.(selected)}
                  >
                    Traspasar
                  </button>
                </>
              )}
          </div>
        )}
      </div>
      {duplicatePhones.length > 0 ? (
        <p className="intake-duplicate-warning" role="status">
          Atención: hay borradores distintos con el mismo teléfono (
          {duplicatePhones
            .map((group) =>
              group.map((order) => `#${order.number}`).join(" / "),
            )
            .join(", ")}
          ). Revisá antes de confirmar.
        </p>
      ) : null}
    </section>
  );
}
