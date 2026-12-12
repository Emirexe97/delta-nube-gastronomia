import { lazy, Suspense, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AddressBook,
  CashRegister,
  ChartLineUp,
  ClipboardText,
  Package,
  ShieldCheck,
  SquaresFour,
} from "@phosphor-icons/react";
import type { BootstrapDto } from "@gastronomy/contracts";
import { localDateValue } from "../lib";
import "./owner-workspace.css";

const OwnerSections = lazy(() => import("./owner-sections"));
const sections = [
  ["turno", "Turno", CashRegister],
  ["general", "Vista general", SquaresFour],
  ["ventas", "Ventas", ChartLineUp],
  ["productos", "Productos", Package],
  ["clientes", "Clientes", AddressBook],
  ["dinero", "Dinero", ClipboardText],
  ["control", "Control", ShieldCheck],
] as const;
export type OwnerTab = (typeof sections)[number][0];

export function visibleSections(permissions: readonly string[]) {
  const can = (p: string) =>
    permissions.includes("*") || permissions.includes(p);
  return sections.filter(([id]) => {
    if (id === "turno" || id === "general") return true;
    if (id === "clientes") return can("customers.manage");
    if (id === "dinero") return can("reports.view") || can("finance.view");
    return can("reports.view");
  });
}

export function OwnerWorkspace({
  data,
  now,
  scope,
  children,
}: {
  data: BootstrapDto;
  now: number;
  scope: string;
  children: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const tabs = visibleSections(data.currentUser.permissions);
  const [active, title] =
    tabs.find(([id]) => id === params.get("vista")) ?? tabs[0]!;
  const calendar = localDateValue(new Date(now));
  const day = data.cashSession?.businessDate ?? calendar;
  const select = (id: OwnerTab) => {
    setParams(id === "turno" ? {} : { vista: id }, { replace: true });
  };
  return (
    <div className="owner-workspace">
      <div
        className="owner-tabs"
        role="tablist"
        aria-label="Secciones de Resumen"
        aria-orientation="horizontal"
        onKeyDown={(event) => {
          const index = tabs.findIndex(([id]) => id === active);
          const to = {
            ArrowRight: index + 1,
            ArrowLeft: index - 1,
            Home: 0,
            End: tabs.length - 1,
          };
          if (!Object.prototype.hasOwnProperty.call(to, event.key)) return;
          event.preventDefault();
          const next =
            tabs[
              (to[event.key as keyof typeof to] + tabs.length) % tabs.length
            ]![0];
          select(next);
          document.getElementById("summary-tab-" + next)?.focus();
        }}
      >
        {tabs.map(([id, label, Icon]) => (
          <button
            key={id}
            id={"summary-tab-" + id}
            role="tab"
            type="button"
            aria-controls={"summary-panel-" + id}
            tabIndex={id === active ? 0 : -1}
            aria-selected={id === active}
            onClick={() => select(id)}
          >
            <Icon size={17} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      {tabs.map(([id]) => (
        <div
          key={id}
          role="tabpanel"
          tabIndex={0}
          id={"summary-panel-" + id}
          aria-labelledby={"summary-tab-" + id}
          hidden={active !== id}
        >
          {id !== active ? null : active === "turno" ? (
            children
          ) : (
            <div className="shift-summary owner-content panel-enter">
              <div className="head">
                <div>
                  <h2>{title}</h2>
                </div>
                <div className="headaside">
                  {active === "clientes"
                    ? "Al " + calendar.split("-").reverse().join("/")
                    : "Día comercial · " + day.split("-").reverse().join("/")}
                </div>
              </div>
              <Suspense fallback={<p role="status">Preparando el resumen…</p>}>
                <OwnerSections
                  data={data}
                  day={day}
                  calendar={calendar}
                  scope={scope}
                  active={active}
                  now={now}
                />
              </Suspense>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
