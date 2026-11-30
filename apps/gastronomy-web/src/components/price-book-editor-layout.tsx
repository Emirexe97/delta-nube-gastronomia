import { useId, type ReactNode } from "react";
import { ArrowLeft, CaretDown, LockSimple } from "@phosphor-icons/react";
import type { PriceBookRoundingIncrementMinor } from "@gastronomy/contracts";
import "./price-book-editor.css";

const roundingLabels: Record<PriceBookRoundingIncrementMinor, string> = {
  1: "Sin redondeo",
  1000: "A las decenas",
  10000: "A las centenas",
  100000: "A las unidades de mil",
};

type Props = {
  mode: "new" | "edit" | "view";
  isBase: boolean;
  name: string;
  percent: string;
  rounding: PriceBookRoundingIncrementMinor;
  percentError: string | null;
  reason: string;
  pin: string;
  busy: boolean;
  canSave: boolean;
  error: string | null;
  onName: (name: string) => void;
  onPercent: (percent: string) => void;
  onRounding: (rounding: PriceBookRoundingIncrementMinor) => void;
  onReason: (reason: string) => void;
  onPin: (pin: string) => void;
  onBack: () => void;
  onDiscard: () => void;
  onSave: () => void;
  children: ReactNode;
};

export function PriceBookEditorLayout({
  mode,
  isBase,
  name,
  percent,
  rounding,
  percentError,
  reason,
  pin,
  busy,
  canSave,
  error,
  onName,
  onPercent,
  onRounding,
  onReason,
  onPin,
  onBack,
  onDiscard,
  onSave,
  children,
}: Props) {
  const id = useId();
  const viewing = mode === "view";
  const title =
    mode === "new"
      ? "Nueva lista derivada"
      : viewing
        ? `Lista · ${name}`
        : `Editar lista · ${name || "Sin nombre"}`;
  return (
    <section className="pe-editor" aria-label="Editor de lista de precios">
      <header className="pe-top">
        <div>
          <p className="pe-kicker">
            Tarifas del local &nbsp;/&nbsp;{" "}
            {isBase ? "Lista base" : "Lista derivada"}
          </p>
          <h3>{title}</h3>
          <p className="pe-intro">
            {viewing
              ? "Consultá el importe que usa esta lista para cada producto."
              : "Revisá la regla de la lista y los precios por producto antes de guardar."}
          </p>
        </div>
        <button
          type="button"
          className="pe-btn pe-back"
          onClick={onBack}
          disabled={busy}
        >
          <ArrowLeft aria-hidden="true" /> Volver al resumen
        </button>
      </header>
      <section className="pe-card pe-rule" aria-label="Regla de precio">
        <div>
          <p className="pe-kicker">01 &nbsp;/&nbsp; Regla de precio</p>
          <h4>{isBase ? "Precio de referencia" : "Cómo se calcula"}</h4>
          {!isBase && (
            <p className="pe-reference">
              Lista de referencia: <b>Principal</b>
            </p>
          )}
        </div>
        {viewing ? (
          isBase ? (
            <p className="pe-reference">
              Los precios de Principal se definen en la ficha de cada producto.
            </p>
          ) : (
            <dl className="pe-readout">
              <div>
                <dt>Porcentaje sobre Principal</dt>
                <dd>{percent}%</dd>
              </div>
              <div>
                <dt>Redondeo</dt>
                <dd>{roundingLabels[rounding]}</dd>
              </div>
            </dl>
          )
        ) : (
          <div className="pe-fields">
            <label>
              <span className="pe-caption">Nombre</span>
              <input
                className="pe-ctrl"
                value={name}
                maxLength={80}
                required
                disabled={busy}
                placeholder="Por ejemplo, Delivery premium"
                onChange={(e) => onName(e.target.value)}
              />
            </label>
            <label>
              <span className="pe-caption">Porcentaje sobre Principal</span>
              <span className="pe-compound">
                <input
                  className="pe-ctrl"
                  inputMode="decimal"
                  value={percent}
                  aria-label="Porcentaje sobre Principal"
                  aria-invalid={Boolean(percentError)}
                  aria-describedby={percentError ? id + "-error" : id + "-hint"}
                  disabled={busy}
                  title="Admite descuentos y hasta dos decimales."
                  onChange={(e) => onPercent(e.target.value)}
                />
                <span aria-hidden="true">%</span>
              </span>
            </label>
            <span className="sr-only" id={id + "-hint"}>
              Admite descuentos y hasta dos decimales.
            </span>
            <label>
              <span className="pe-caption">Redondeo</span>
              <span className="pe-compound">
                <select
                  className="pe-ctrl"
                  aria-label="Redondeo de precios calculados"
                  aria-describedby={id + "-round"}
                  value={rounding}
                  disabled={busy}
                  onChange={(e) =>
                    onRounding(
                      Number(e.target.value) as PriceBookRoundingIncrementMinor,
                    )
                  }
                >
                  {Object.entries(roundingLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <CaretDown aria-hidden="true" />
              </span>
            </label>
            <span className="sr-only" id={id + "-round"}>
              Al valor más cercano; los empates suben.
            </span>
            {percentError && (
              <p className="pe-alert" role="alert" id={id + "-error"}>
                {percentError}
              </p>
            )}
          </div>
        )}
      </section>
      <div className={viewing ? "pe-board pe-consult" : "pe-board"}>
        {children}
        {!viewing && (
          <form
            className="pe-card"
            aria-label="Autorización para guardar la lista"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSave) onSave();
            }}
          >
            <header className="pe-cardhead">
              <div>
                <p className="pe-kicker">03 &nbsp;/&nbsp; Autorización</p>
                <h4>Guardar la lista</h4>
                <p className="pe-info">
                  Ingresá un motivo y tu PIN para confirmar.
                </p>
              </div>
            </header>
            <div className="pe-auth-fields">
              <label>
                <span className="pe-caption">Motivo de la lista</span>
                <input
                  className="pe-ctrl"
                  value={reason}
                  placeholder="Actualización de lista"
                  required
                  disabled={busy}
                  onChange={(e) => onReason(e.target.value)}
                />
              </label>
              <label>
                <span className="pe-caption">PIN para guardar la lista</span>
                <input
                  className="pe-ctrl"
                  value={pin}
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  maxLength={8}
                  disabled={busy}
                  onChange={(e) => onPin(e.target.value.replace(/\D/g, ""))}
                />
              </label>
              {error && (
                <p className="pe-alert" role="alert">
                  {error}
                </p>
              )}
            </div>
            <footer className="pe-foot">
              <button
                className="pe-btn"
                type="button"
                onClick={onDiscard}
                disabled={busy}
              >
                Descartar cambios
              </button>
              <button
                className="pe-btn pe-save"
                type="submit"
                disabled={!canSave}
              >
                <LockSimple aria-hidden="true" />
                {busy ? "Guardando…" : "Guardar lista"}
              </button>
            </footer>
          </form>
        )}
      </div>
    </section>
  );
}
