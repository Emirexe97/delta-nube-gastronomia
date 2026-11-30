import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { useId } from "react";
import { Modal } from "@gastronomy/ui";
import {
  Bank,
  CashRegister,
  ForkKnife,
  Info,
  Package,
  Receipt,
  ShoppingCart,
  Truck,
  Users,
  WarningCircle,
} from "@phosphor-icons/react";
import "./operation-dialog.css";

const marks = {
  Pedidos: Receipt,
  Compras: ShoppingCart,
  Usuarios: Users,
  Repartidores: Truck,
  Productos: Package,
  Caja: CashRegister,
  Finanzas: Bank,
  Salón: ForkKnife,
};

type DialogProps = Omit<
  ComponentProps<typeof Modal>,
  "renderHeading" | "width" | "dialogStyle"
> & {
  area: keyof typeof marks;
  crumb: string;
  width?: number;
  /** Optional product name or task heading; title still names the dialog for assistive technology. */
  headingText?: string;
  headingBadge?: string;
};

/** Shares the POS modal stack, close guards and keyboard/focus management. */
export function OperationDialog({
  area,
  crumb,
  title,
  width = 760,
  headingText,
  headingBadge,
  children,
  ...props
}: DialogProps) {
  const Mark = marks[area];
  return (
    <Modal
      {...props}
      title={title}
      width="op-dialog"
      dialogStyle={{ "--op-width": `${width}px` } as CSSProperties}
      renderHeading={(titleId) => (
        <div className="op-heading">
          <span className="op-mark" aria-hidden="true">
            <Mark size={25} />
          </span>
          <div>
            <p className="op-crumb">
              {area} / {crumb}
            </p>
            <h2 id={titleId}>{headingText && headingText !== title
              ? <><span className="sr-only">{title}</span><span aria-hidden="true">{headingText}</span></>
              : title}</h2>
          </div>
          {headingBadge && <span className="op-heading-badge">{headingBadge}</span>}
        </div>
      )}
    >
      <div className="op-content">{children}</div>
    </Modal>
  );
}

export function OperationSection({
  title,
  aside,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="op-section" aria-labelledby={id}>
      <div className="op-band">
        <h3 id={id}>{title}</h3>
        {aside != null && <span>{aside}</span>}
      </div>
      <div className="op-inner">{children}</div>
    </section>
  );
}

export function OperationGrid({
  children,
  columns = 2,
}: {
  children: ReactNode;
  columns?: 1 | 2 | 3;
}) {
  return <div className={`op-grid op-grid-${columns}`}>{children}</div>;
}

export function OperationMetric({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "neutral" | "positive" | "warning";
}) {
  return (
    <div className={`op-metric op-metric-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint != null && <p className="op-hint">{hint}</p>}
    </div>
  );
}

export function OperationNote({
  children,
  tone = "info",
}: {
  children: ReactNode;
  tone?: "info" | "warning";
}) {
  const Icon = tone === "warning" ? WarningCircle : Info;
  return (
    <div className={`op-note op-note-${tone}`}>
      <Icon size={17} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function OperationFooter({ children }: { children: ReactNode }) {
  return <footer className="op-foot">{children}</footer>;
}

export function OperationIdentity({
  name,
  detail,
  badge,
}: {
  name: ReactNode;
  detail?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <div className="op-identity">
      <div>
        <strong>{name}</strong>
        {detail != null && <small>{detail}</small>}
      </div>
      {badge != null && <span>{badge}</span>}
    </div>
  );
}
