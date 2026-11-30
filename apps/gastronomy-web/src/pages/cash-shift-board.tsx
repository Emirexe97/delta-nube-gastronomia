import type { CashSessionDto } from "@gastronomy/contracts";
import {
  Bank,
  CashRegister,
  CreditCard,
  Info,
  Lock,
  Money,
  PlusCircle,
  ShieldCheck,
} from "@phosphor-icons/react";
import { formatMoney } from "../lib";
import type { CashMethodSummaryRow } from "./cash-method-summary";
import { cashDrawerComposition } from "./cash-drawer-composition";
import "./cash-shift-board.css";

const day = new Intl.DateTimeFormat("es-AR", {
  weekday: "long",
  month: "long",
  day: "numeric",
});
const clock = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dateLabel = (businessDate: string) => {
  const date = new Date(businessDate + "T12:00:00");
  if (!Number.isFinite(date.getTime())) return businessDate;
  const text = day.format(date);
  return text.charAt(0).toLocaleUpperCase("es-AR") + text.slice(1);
};

const displayAmount = (amount: number) =>
  amount < 0 ? "− " + formatMoney(-amount) : formatMoney(amount || 0);

export function CashShiftHeader({
  session,
  onAudit,
  onMovement,
}: {
  session: CashSessionDto;
  onAudit: () => void;
  onMovement: () => void;
}) {
  return (
    <header className="cash-shift-head">
      <div className="cash-shift-overline">
        Control&nbsp; / &nbsp;Día comercial
      </div>
      <div className="cash-shift-intro">
        <div className="cash-shift-title-block">
          <div className="cash-shift-titleline">
            <h2>Caja del turno</h2>
            <span className="cash-shift-status">
              <i aria-hidden="true" />
              Abierta
            </span>
          </div>
          <p>
            Caja #{session.number} <span>·</span>{" "}
            {dateLabel(session.businessDate)} <span>·</span> Apertura{" "}
            <time dateTime={session.openedAt}>
              {clock.format(new Date(session.openedAt))}
            </time>
          </p>
        </div>
        <div className="cash-shift-actions">
          <button type="button" className="cash-shift-button" onClick={onAudit}>
            <ShieldCheck size={17} aria-hidden="true" />
            Auditar turno
          </button>
          <button
            type="button"
            className="cash-shift-button cash-shift-button-primary"
            title="Ingreso, gasto, retiro o ajuste con motivo"
            onClick={onMovement}
          >
            <PlusCircle size={17} aria-hidden="true" />
            Registrar movimiento
          </button>
        </div>
      </div>
    </header>
  );
}

export function CashShiftBoard({
  session,
  methods,
  onClose,
}: {
  session: CashSessionDto;
  methods: readonly CashMethodSummaryRow[];
  onClose: () => void;
}) {
  const initial = session.openingAmountMinor;
  const retained = session.closingFloatAmountMinor ?? initial;
  const sales =
    session.salesTotalMinor ??
    methods.reduce((sum, method) => sum + method.salesMinor, 0);
  const breakdown = cashDrawerComposition(session);
  return (
    <div className="cash-shift-board">
      <section
        className="cash-shift-panel cash-shift-control"
        aria-label="Control de caja"
      >
        <div className="cash-shift-hero">
          <div className="cash-shift-overline">Control de caja</div>
          <span className="cash-shift-mark">
            <CashRegister size={23} aria-hidden="true" />
          </span>
          <h3>Efectivo esperado en caja</h3>
          <strong className="cash-shift-big">
            {formatMoney(session.expectedAmountMinor)}
          </strong>
          <p>Incluye el cambio inicial</p>
        </div>
        <div className="cash-shift-labelrow">Composición del efectivo</div>
        <div className="cash-shift-facts">
          {breakdown.map(({ label, amountMinor, detail }) => (
            <div className="cash-shift-fact" key={label}>
              <span>
                {label}
                {detail && (
                  <span className="cash-shift-detail"> · {detail}</span>
                )}
              </span>
              <b className={amountMinor < 0 ? "is-negative" : undefined}>
                {displayAmount(amountMinor)}
              </b>
            </div>
          ))}
        </div>
        <div className="cash-shift-retained">
          <div className="cash-shift-retained-line">
            <span>Cambio a dejar en caja</span>
            <b>{displayAmount(-retained)}</b>
          </div>

          <div className="cash-shift-retained-total">
            <span>Esperado sin cambio</span>
            <b>{formatMoney(session.expectedAmountMinor - retained)}</b>
          </div>
          <p className="cash-shift-caption">Descontado el cambio a dejar</p>
        </div>
      </section>
      <div className="cash-shift-stack">
        <section
          className="cash-shift-panel cash-shift-methods"
          aria-label="Medios de cobro"
        >
          <div className="cash-shift-panel-head">
            <div className="cash-shift-overline">Actividad del turno</div>
            <h3>Medios de cobro</h3>
            <div className="cash-shift-sales-total">
              <span>Ventas cobradas</span>
              <b>{formatMoney(sales)}</b>
            </div>
          </div>
          <div className="cash-shift-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Medio</th>
                  <th scope="col">Ventas</th>
                  <th scope="col">Mov. manuales</th>
                  <th scope="col">Neto</th>
                </tr>
              </thead>
              <tbody>
                {methods.map((method) => {
                  const netMovement = method.incomeMinor - method.outMinor;
                  const Icon =
                    method.code === "CASH"
                      ? Money
                      : method.code === "TRANSFER"
                        ? Bank
                        : CreditCard;
                  return (
                    <tr key={method.code}>
                      <td>
                        <span className="cash-shift-method-name">
                          <Icon size={16} aria-hidden="true" />
                          {method.name}
                        </span>
                      </td>
                      <td>{displayAmount(method.salesMinor)}</td>
                      <td
                        className={netMovement < 0 ? "is-negative" : undefined}
                      >
                        {displayAmount(netMovement)}
                      </td>
                      <td>{displayAmount(method.netMinor)}</td>
                    </tr>
                  );
                })}
                {methods.length === 0 && (
                  <tr>
                    <td colSpan={4} className="cash-shift-empty">
                      Sin movimientos por medio de cobro
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="cash-shift-note">
            <Info size={15} aria-hidden="true" />
            <span>
              El neto de cada medio no incluye el cambio inicial. Las
              transferencias y tarjetas no suman efectivo al cajón.
            </span>
          </div>
        </section>
        <section
          className="cash-shift-panel cash-shift-closing"
          aria-label="Conciliación y cierre"
        >
          <div className="cash-shift-overline">Fin del turno</div>
          <h3>Conciliación y cierre</h3>
          <p>
            Contá el efectivo, definí el cambio a dejar y revisá las diferencias
            antes de confirmar el cierre.
          </p>
          <button
            type="button"
            className="cash-shift-button cash-shift-close-button"
            onClick={onClose}
          >
            <Lock size={16} aria-hidden="true" />
            Conciliar y cerrar caja
          </button>
        </section>
      </div>
    </div>
  );
}
