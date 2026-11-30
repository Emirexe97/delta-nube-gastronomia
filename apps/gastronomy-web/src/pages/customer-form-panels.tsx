import { ArrowUp, Plus, Trash } from "@phosphor-icons/react";
import { Button, Field, Input } from "@gastronomy/ui";
import {
  parseCustomerDeliveryFee,
  type AddressField,
  type AddressRowIssue,
  type EditableAddress,
} from "./customer-form-model";

export function CustomerFormHeading({
  titleId,
  customerName,
}: {
  titleId: string;
  customerName?: string;
}) {
  const words = customerName?.trim().split(/\s+/);
  const initials = words
    ? (words[0]?.[0] ?? "") +
      (words.length > 1 ? (words.at(-1)?.[0] ?? "") : "")
    : "+";
  return (
    <div className="cfe-identity">
      <span className="cfe-avatar" aria-hidden="true">
        {initials.toLocaleUpperCase("es-AR")}
      </span>
      <div>
        <p className="cfe-eyebrow">
          Clientes &nbsp;/&nbsp;{" "}
          {customerName ? "Editar datos" : "Alta de cliente"}
        </p>
        <h2 id={titleId}>
          {customerName && <span className="sr-only">Editar · </span>}
          {customerName ?? "Nuevo cliente"}
        </h2>
        <p className="cfe-subtitle">
          {customerName
            ? "Actualizá el contacto, las preferencias y las direcciones de entrega."
            : "Completá el contacto y, si corresponde, agregá una dirección de entrega."}
        </p>
      </div>
    </div>
  );
}

export function CustomerFormAddresses({
  addresses,
  issues,
  update,
  add,
  remove,
  makePrimary,
}: {
  addresses: EditableAddress[];
  issues: AddressRowIssue[];
  update(key: string, field: AddressField, value: string): void;
  add(): void;
  remove(key: string): void;
  makePrimary(key: string): void;
}) {
  const filled = addresses.filter((row) => row.address.trim()).length;
  // Empty draft rows are not saved; show the same default that will persist.
  const primaryIndex = Math.max(
    0,
    addresses.findIndex((row) => row.address.trim()),
  );
  return (
    <section
      className="cfe-panel cfe-delivery"
      aria-labelledby="cfe-address-title"
    >
      <header className="cfe-band">
        <h3 id="cfe-address-title">Direcciones de entrega</h3>
        <span className="cfe-pill">
          {filled
            ? `${filled} ${filled === 1 ? "dirección" : "direcciones"}`
            : "Sin direcciones cargadas"}
        </span>
      </header>
      <p className="cfe-helper">
        La principal se selecciona por defecto en delivery.
      </p>
      <div className="cfe-addrlist">
        {addresses.map((row, i) => {
          const errors = issues.filter((issue) => issue.key === row.key);
          const invalidFee = parseCustomerDeliveryFee(row.deliveryFee) === null;
          const errorId = errors.length ? `cfe-address-error-${i}` : undefined;
          return (
            <article
              className="cfe-addr"
              key={row.key}
              aria-labelledby={`cfe-address-row-${i}`}
            >
              <div className="cfe-address-head">
                <span className="cfe-addrno" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <b id={`cfe-address-row-${i}`}>
                  {row.label.trim() || "Dirección"}
                </b>
                {i === primaryIndex && (
                  <span className="cfe-pill cfe-principal">Principal</span>
                )}
                <div className="cfe-addr-actions">
                  {i !== primaryIndex && (
                    <button
                      type="button"
                      className="cfe-mini"
                      disabled={!row.address.trim()}
                      aria-label={`Hacer principal ${row.label || i + 1}`}
                      onClick={() => makePrimary(row.key)}
                    >
                      <ArrowUp size={14} aria-hidden="true" /> Hacer principal
                    </button>
                  )}
                  {addresses.length > 1 && (
                    <button
                      type="button"
                      className="cfe-delete"
                      title="Eliminar dirección"
                      aria-label={`Eliminar dirección ${i + 1}`}
                      onClick={() => remove(row.key)}
                    >
                      <Trash size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
              <div className="cfe-addrtop">
                <Field label="Etiqueta">
                  <Input
                    name={`addressLabel-${i}`}
                    value={row.label}
                    onChange={(e) => update(row.key, "label", e.target.value)}
                    placeholder={i === 0 ? "Casa" : "Trabajo, Familiar…"}
                    maxLength={60}
                  />
                </Field>
                <Field label="Dirección">
                  <Input
                    name={`addressValue-${i}`}
                    value={row.address}
                    onChange={(e) => update(row.key, "address", e.target.value)}
                    placeholder="Calle, número y referencia"
                    maxLength={240}
                    aria-invalid={Boolean(errorId) && !invalidFee}
                    aria-describedby={errorId}
                  />
                </Field>
              </div>
              <div className="cfe-addrbottom">
                <Field label="Referencia">
                  <Input
                    name={`addressNotes-${i}`}
                    value={row.notes ?? ""}
                    onChange={(e) => update(row.key, "notes", e.target.value)}
                    placeholder="Timbre, piso, color del portón…"
                    maxLength={500}
                  />
                </Field>
                <Field
                  label="Valor del envío"
                  hint="Se completa al elegir esta dirección."
                >
                  <span className="cfe-fee">
                    <span className="cfe-currency" aria-hidden="true">
                      $
                    </span>
                    <Input
                      name={`addressFee-${i}`}
                      value={row.deliveryFee}
                      onChange={(e) =>
                        update(row.key, "deliveryFee", e.target.value)
                      }
                      inputMode="decimal"
                      aria-label="Valor del envío"
                      aria-invalid={invalidFee}
                      aria-describedby={invalidFee ? errorId : undefined}
                    />
                  </span>
                </Field>
              </div>
              {errorId && (
                <div
                  id={errorId}
                  role="alert"
                  className="mt-2 text-xs font-semibold text-rose-700"
                >
                  {errors.map(({ message }) => (
                    <p key={message}>{message}</p>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
      <Button
        type="button"
        className="cfe-add"
        variant="secondary"
        onClick={add}
      >
        <Plus size={14} aria-hidden="true" /> Agregar dirección
      </Button>
    </section>
  );
}
