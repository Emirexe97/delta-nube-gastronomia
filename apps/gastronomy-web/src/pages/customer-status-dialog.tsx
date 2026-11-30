import { useId, useRef, useState, type FormEvent } from "react";
import type { CustomerDto } from "@gastronomy/contracts";
import { Button, Field, Input, Modal } from "@gastronomy/ui";
import { Archive, ArrowRight } from "@phosphor-icons/react";
import { useApiMutation } from "../api";
import { humanError } from "../lib";
import "./customer-status-workspace.css";

function StatusChip({ active }: { active: boolean }) {
  return (
    <span className="cst-state" data-status={active ? "active" : "archived"}>
      {active ? "Activa" : "Archivada"}
    </span>
  );
}

export function CustomerStatusModal({
  customer,
  onClose,
  onSaved,
}: {
  customer: CustomerDto;
  onClose(): void;
  onSaved(updated: CustomerDto): void;
}) {
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const id = useId();
  const archiving = customer.active;
  const title = archiving ? "Archivar cliente" : "Reactivar cliente";
  const reasonValid = reason.trim().length >= 4;
  const pinValid = /^[0-9]{4,8}$/.test(pin);
  const ready = !customer.mergedIntoCustomerId && reasonValid && pinValid;
  const mutation = useApiMutation<CustomerDto, void>(
    () =>
      window.gastronomy.setCustomerActive({
        customerId: customer.id,
        active: !archiving,
        reason: reason.trim(),
        authorizerPin: pin,
      }),
    { retry: false, gcTime: 0, networkMode: "always" },
  );

  const close = () => {
    if (!inFlight.current) onClose();
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    try {
      const updated = await mutation.mutateAsync();
      onSaved(updated);
    } catch (cause) {
      setPin("");
      setError(humanError(cause));
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <Modal
      open
      title={title}
      width="cst-dialog"
      onClose={close}
      closeDisabled={mutation.isPending}
      renderHeading={(titleId) => (
        <div className="cst-identity">
          <span className="cst-mark" aria-hidden="true">
            <Archive size={25} />
          </span>
          <div>
            <p className="cst-crumb">
              Clientes &nbsp;/&nbsp; Gestión de fichas
            </p>
            <h2 id={titleId}>{title}</h2>
          </div>
        </div>
      )}
    >
      <form className="cst-form" onSubmit={submit}>
        <div className="cst-body">
          <section className="cst-card" aria-labelledby={id + "-change"}>
            <h3 className="cst-band" id={id + "-change"}>
              Cambio de estado
            </h3>
            <div className="cst-person">
              <span className="cst-label">Ficha seleccionada</span>
              <strong>{customer.name}</strong>
              <p className="cst-phone">{customer.phone || "Sin teléfono"}</p>
            </div>
            <div className="cst-flow">
              <span className="sr-only">Estado actual:</span>
              <StatusChip active={archiving} />
              <ArrowRight size={16} aria-hidden="true" />
              <span className="sr-only">Estado al confirmar:</span>
              <StatusChip active={!archiving} />
            </div>
            <p className="cst-note">
              {archiving
                ? "La ficha pasa a Archivados. Su historial se conserva."
                : "La ficha vuelve al listado de activos con su historial."}
            </p>
          </section>
          <section className="cst-card" aria-labelledby={id + "-authorize"}>
            <h3 className="cst-band" id={id + "-authorize"}>
              Autorizar el cambio
            </h3>
            <div className="cst-fields">
              <Field label="Motivo" className="cst-required">
                <Input
                  required
                  minLength={4}
                  aria-label="Motivo"
                  aria-describedby={id + "-help"}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={mutation.isPending}
                  placeholder={
                    archiving
                      ? "Ej.: ya no utiliza esta ficha"
                      : "Ej.: volvió a comprar"
                  }
                />
              </Field>
              <Field label="PIN de autorización" className="cst-required">
                <Input
                  required
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  pattern="[0-9]{4,8}"
                  minLength={4}
                  maxLength={8}
                  aria-label="PIN de autorización"
                  aria-describedby={id + "-help"}
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value);
                    setError(null);
                  }}
                  disabled={mutation.isPending}
                  placeholder="Ingresá el PIN"
                />
              </Field>
            </div>
            <p className="sr-only" id={id + "-help"}>
              Motivo de al menos 4 caracteres y PIN de 4 a 8 dígitos de un
              usuario autorizado.
            </p>
            {reason && !reasonValid && (
              <p className="cst-hint" role="status">
                Escribí un motivo de al menos 4 caracteres.
              </p>
            )}
            {pin && !pinValid && (
              <p className="cst-hint" role="status">
                El PIN debe tener entre 4 y 8 dígitos.
              </p>
            )}
            {error && (
              <p className="cst-error" role="alert">
                {error}
              </p>
            )}
          </section>
        </div>
        <footer className="cst-foot">
          <span className="cst-pending" role="status">
            {mutation.isPending
              ? "Guardando cambio…"
              : ready
                ? "Listo para confirmar"
                : "Pendiente de autorización"}
          </span>
          <div className="cst-actions">
            <Button
              type="button"
              variant="secondary"
              disabled={mutation.isPending}
              onClick={close}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="cst-submit"
              disabled={!ready || mutation.isPending}
            >
              {title}
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
