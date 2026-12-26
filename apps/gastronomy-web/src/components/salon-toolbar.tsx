import {
  ListBullets,
  MapTrifold,
  SlidersHorizontal,
  SquaresFour,
} from "@phosphor-icons/react";
import type { KeyboardEvent } from "react";
import { availabilityFilters, availabilityLabels, type TableAvailability } from "./salon-collection";

export type SalonView = "CLASSIC" | "PLAN" | "LIST";
const views = [
  { id: "CLASSIC", short: "Clásica", name: "Vista clásica", Icon: SquaresFour },
  { id: "PLAN", short: "Plano", name: "Plano por sectores", Icon: MapTrifold },
  { id: "LIST", short: "Lista", name: "Lista de servicio", Icon: ListBullets },
] as const;

export function navigateSalonTabs(event: KeyboardEvent<HTMLButtonElement>) {
  const tabs = Array.from(
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
      '[role="tab"]',
    ) ?? [],
  );
  const i = tabs.indexOf(event.currentTarget);
  const target =
    event.key === "ArrowRight"
      ? (i + 1) % tabs.length
      : event.key === "ArrowLeft"
        ? (i + tabs.length - 1) % tabs.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? tabs.length - 1
            : -1;
  if (target >= 0) {
    event.preventDefault();
    tabs[target]?.focus();
    tabs[target]?.click();
  }
}

export function SalonToolbar({
  view,
  setView,
  filter,
  setFilter,
  count,
  occupied,
  due,
  manage,
}: {
  view: SalonView;
  setView(v: SalonView): void;
  filter: TableAvailability;
  setFilter(v: TableAvailability): void;
  count: number;
  occupied: number;
  due: number;
  manage?: () => void;
}) {
  const counts: Record<TableAvailability, number> = {
    ALL: count,
    OPEN: occupied + due,
    OCCUPIED: occupied,
    FREE: count - occupied - due,
    DUE: due,
  };
  return (
    <div className="salon-toolbar">
      <div className="salon-toolbar-row">
        <div>
          <p className="salon-kicker">Vista del salón</p>
          <h3>Mesas del local</h3>
        </div>
        <div
          className="salon-views"
          role="tablist"
          aria-label="Vista del salón"
        >
          {views.map(({ id, short, name, Icon }) => (
            <button
              key={id}
              type="button"
              id={`salon-view-${id}`}
              role="tab"
              aria-label={name}
              title={name}
              aria-selected={view === id}
              tabIndex={view === id ? 0 : -1}
              onKeyDown={navigateSalonTabs}
              onClick={() => setView(id)}
            >
              <Icon size={16} />
              {short}
            </button>
          ))}
        </div>
      </div>
      <div className="salon-toolbar-row">
        <div
          className="salon-filters"
          role="group"
          aria-label="Disponibilidad de mesas"
        >
          {availabilityFilters.map((value) => (
            <button
              key={value}
              type="button"
              aria-label={availabilityLabels[value]}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              data-filter={value}
            >
              {availabilityLabels[value]} <span>· {counts[value]}</span>
            </button>
          ))}
        </div>
        {manage && (
          <button className="salon-manage" type="button" onClick={manage}>
            <SlidersHorizontal size={16} />
            Administrar mesas
          </button>
        )}
      </div>
    </div>
  );
}
