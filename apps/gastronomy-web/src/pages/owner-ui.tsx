import type { ReactNode } from "react";
import { HelpTip } from "@gastronomy/ui";

export function Panel({
  title,
  kicker,
  help,
  children,
}: {
  title: string;
  kicker?: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <section className="owner-panel" aria-label={title}>
      <header>
        {kicker && <p className="ey">{kicker}</p>}
        <div className="flex items-center gap-1">
          <h3>{title}</h3>
          {help && <HelpTip label={`Ayuda: ${title}`}>{help}</HelpTip>}
        </div>
      </header>
      {children}
    </section>
  );
}

export function Metric({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="owner-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {note != null && <small>{note}</small>}
    </div>
  );
}

export function Line({
  label,
  value,
  detail,
}: {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <div className="owner-line">
      <div>
        {label}
        {detail != null && <small>{detail}</small>}
      </div>
      <strong>{value}</strong>
    </div>
  );
}

export function Info({ children }: { children: ReactNode }) {
  return <p className="owner-info">{children}</p>;
}
