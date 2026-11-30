import { useRef, type KeyboardEvent, type ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle,
  Info,
  ListDashes,
  Motorcycle,
  Receipt,
  Wallet,
} from "@phosphor-icons/react";
import { formatMoney } from "../lib";
import "./driver-workspace.css";

export type DriverView = "rendiciones" | "envios";
const choices = [
  { value: "rendiciones", label: "Rendiciones", Icon: Wallet },
  { value: "envios", label: "Pedidos con envío", Icon: Motorcycle },
] as const;
export function DriverViews({
  view,
  change,
}: {
  view: DriverView;
  change: (v: DriverView) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  function onKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const other =
      event.key === "ArrowLeft" || event.key === "ArrowRight"
        ? 1 - index
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? 1
            : -1;
    if (other < 0) return;
    event.preventDefault();
    const id = choices[other]!.value;
    change(id);
    group.current?.querySelector<HTMLButtonElement>("#rep-tab-" + id)?.focus();
  }
  return (
    <div
      className="rep-tabs"
      ref={group}
      role="tablist"
      aria-label="Vistas de repartidores"
    >
      {choices.map(({ value, label, Icon }, i) => (
        <button
          type="button"
          key={value}
          id={"rep-tab-" + value}
          role="tab"
          aria-selected={view === value}
          aria-controls={"rep-panel-" + value}
          tabIndex={view === value ? 0 : -1}
          onKeyDown={(e) => onKey(e, i)}
          onClick={() => change(value)}
        >
          <Icon size={17} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}
function Figure({
  label,
  value,
  Icon,
  tone,
}: {
  label: string;
  value: string;
  Icon: typeof Motorcycle;
  tone: string;
}) {
  return (
    <div className="rep-figure" data-tone={tone}>
      <Icon size={18} aria-hidden="true" />
      <p>{label}</p>
      <strong>{value}</strong>
    </div>
  );
}
export function DriverAmounts({
  totals,
  settled,
}: {
  totals: {
    earnings: number;
    deliveries: number;
    DRIVER_OWES_BUSINESS: number;
    BUSINESS_OWES_DRIVER: number;
  };
  settled: number;
}) {
  return (
    <section
      className="rep-summary"
      aria-label="Importes y actividad de la selección"
    >
      <div className="rep-figures">
        <Figure
          Icon={Motorcycle}
          label="Envíos registrados"
          value={String(totals.deliveries)}
          tone="default"
        />
        <Figure
          Icon={Receipt}
          label="Ganancia de repartidores"
          value={formatMoney(totals.earnings)}
          tone="default"
        />
        <Figure
          Icon={ArrowDownLeft}
          label="Pendiente: repartidor rinde al negocio"
          value={formatMoney(totals.DRIVER_OWES_BUSINESS)}
          tone="receive"
        />
        <Figure
          Icon={ArrowUpRight}
          label="Pendiente: negocio paga al repartidor"
          value={formatMoney(totals.BUSINESS_OWES_DRIVER)}
          tone="pay"
        />
        <Figure
          Icon={CheckCircle}
          label="Ya liquidado en el período"
          value={formatMoney(settled)}
          tone="done"
        />
      </div>
      <details className="rep-key">
        <summary>
          <Info size={15} aria-hidden="true" />
          Ganancia y saldo pendiente son conceptos distintos.
        </summary>
        <p>
          La ganancia suma las remuneraciones de los envíos. El saldo pendiente
          indica quién tiene que entregar dinero: el repartidor al negocio, o el
          negocio al repartidor.
        </p>
        <p>
          La ganancia incluye el envío cuando corresponde al repartidor; si el
          negocio lo retiene, el repartidor rinde el cobro completo.
        </p>
      </details>
    </section>
  );
}
export function DriverSectionHead({
  kicker,
  title,
  sub,
  children,
}: {
  kicker: string;
  title: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <header className="rep-panel-head">
      <div>
        <p className="rep-kicker">{kicker}</p>
        <h3>{title}</h3>
        {sub && <p className="rep-copy">{sub}</p>}
      </div>
      {children ?? <ListDashes size={22} aria-hidden="true" />}
    </header>
  );
}
