import { useEffect, useRef, useState } from "react";
import type { CustomerDto } from "@gastronomy/contracts";
import { Button, Field, Input, Modal } from "@gastronomy/ui";
import {
  ArrowRight,
  ArrowsMerge,
  LockSimple,
  MagnifyingGlass,
  MapPin,
  Phone,
} from "@phosphor-icons/react";
import { useApiMutation } from "../api";
import { AUTOCOMPLETE_DELAY_MS } from "../hooks/use-debounced-value";
import { humanError } from "../lib";
import "./customer-merge-workspace.css";

type Identity = Pick<CustomerDto, "id" | "active">;
export function canConfirmCustomerMerge(
  source: Identity,
  target: Identity | null,
  reason: string,
  pin: string,
) {
  return (
    source.active &&
    !!target?.active &&
    source.id !== target.id &&
    reason.trim().length >= 4 &&
    /^[0-9]{4,8}$/.test(pin)
  );
}

function MergeHeading({ titleId }: { titleId: string }) {
  return (
    <div className="cmg-identity">
      <span className="cmg-symbol" aria-hidden="true">
        <ArrowsMerge size={29} />
      </span>
      <div>
        <p className="cmg-crumb">Clientes &nbsp;/&nbsp; Gestión de fichas</p>
        <h2 id={titleId}>Fusionar ficha duplicada</h2>
        <p className="cmg-subtitle">
          Revisá qué ficha se archiva y cuál conserva los datos.
        </p>
      </div>
    </div>
  );
}

export function MergeIdentity({
  customer,
  receiver = false,
}: {
  customer: CustomerDto;
  receiver?: boolean;
}) {
  const role = receiver ? "Ficha receptora" : "Ficha de origen";
  const count = customer.addresses.length;
  return (
    <article
      className={`cmg-who ${receiver ? "cmg-receiver" : "cmg-source"}`}
      aria-label={role}
    >
      <div className="cmg-role">
        <span className="cmg-kicker">{role}</span>
        <span className="cmg-status">
          {receiver ? "Se conserva" : "Se archiva"}
        </span>
      </div>
      <h4>{customer.name}</h4>
      <p className="cmg-detail">
        <Phone size={14} aria-hidden="true" />
        {customer.phone || "Sin teléfono"}
      </p>
      <p className="cmg-detail">
        <MapPin size={14} aria-hidden="true" />
        {count} {count === 1 ? "dirección guardada" : "direcciones guardadas"}
      </p>
    </article>
  );
}

type SearchResult = { term: string; items: CustomerDto[]; error?: string };
function ReceiverPicker({
  sourceId,
  onSelect,
}: {
  sourceId: string;
  onSelect: (customer: CustomerDto) => void;
}) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const term = query.trim();
  useEffect(() => {
    if (term.length < 2) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void window.gastronomy
        .searchCustomersPage({
          query: term,
          page: 1,
          pageSize: 8,
          status: "ACTIVE",
        })
        .then((page) => {
          if (current)
            setResult({
              term,
              items: page.items.filter((c) => c.active && c.id !== sourceId),
            });
        })
        .catch((cause) => {
          if (current) setResult({ term, items: [], error: humanError(cause) });
        });
    }, AUTOCOMPLETE_DELAY_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [sourceId, term]);

  const matching = term.length >= 2 && result?.term === term ? result : null;
  return (
    <article className="cmg-who cmg-picker" aria-label="Ficha receptora">
      <div className="cmg-role">
        <span className="cmg-kicker">Ficha receptora</span>
      </div>
      <Field label="Buscar ficha receptora">
        <Input
          autoFocus
          value={query}
          onChange={(e) => {
            if (e.target.value.trim() !== term) setResult(null);
            setQuery(e.target.value);
          }}
          placeholder="Nombre o teléfono"
          autoComplete="off"
        />
      </Field>
      {matching?.items.length ? (
        <ul className="cmg-results" aria-label="Fichas receptoras disponibles">
          {matching.items.map((customer) => (
            <li key={customer.id}>
              <button type="button" onClick={() => onSelect(customer)}>
                <strong>{customer.name}</strong>
                <span>{customer.phone || "Sin teléfono"}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : matching?.error ? (
        <p role="alert" className="cmg-error">
          {matching.error}
        </p>
      ) : (
        <p role="status" className="cmg-hint">
          {term.length < 2
            ? "Ingresá al menos dos caracteres para buscar la ficha que se conservará."
            : matching
              ? "No hay otras fichas activas que coincidan."
              : "Buscando fichas…"}
        </p>
      )}
    </article>
  );
}

export function MergeCustomerModal({
  source,
  onClose,
  onMerged,
}: {
  source: CustomerDto;
  onClose(): void;
  onMerged(customer: CustomerDto): void;
}) {
  const [target, setTarget] = useState<CustomerDto | null>(null);
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const reasonInput = useRef<HTMLInputElement>(null);
  const pinInput = useRef<HTMLInputElement>(null);
  const ready = canConfirmCustomerMerge(source, target, reason, pin);
  const mutation = useApiMutation<CustomerDto, void>(
    () => {
      if (!ready || !target)
        throw new Error(
          "Elegí otra ficha activa y completá el motivo y el PIN de autorización.",
        );
      return window.gastronomy.mergeCustomers({
        sourceCustomerId: source.id,
        targetCustomerId: target.id,
        reason: reason.trim(),
        authorizerPin: pin,
      });
    },
    { retry: false, gcTime: 0, networkMode: "always" },
  );
  const pending = mutation.isPending;
  useEffect(() => {
    if (target) reasonInput.current?.focus();
  }, [target]);
  useEffect(() => {
    if (error) pinInput.current?.focus();
  }, [error]);

  function requestClose() {
    if (!submitting.current) onClose();
  }
  function selectTarget(next: CustomerDto | null) {
    if (submitting.current) return;
    // An authorization entered for one recipient must not carry over to another.
    setPin("");
    setReason("");
    setError(null);
    setTarget(next);
  }
  return (
    <Modal
      open
      onClose={requestClose}
      closeDisabled={pending}
      width="cmg-dialog"
      title="Fusionar ficha duplicada"
      renderHeading={(titleId) => <MergeHeading titleId={titleId} />}
    >
      <form
        className="cmg-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready || submitting.current) return;
          submitting.current = true;
          setError(null);
          try {
            const updated = await mutation.mutateAsync();
            onMerged(updated);
          } catch (cause) {
            setPin("");
            setError(humanError(cause));
          } finally {
            submitting.current = false;
          }
        }}
      >
        <div className="cmg-workspace">
          <section className="cmg-panel" aria-labelledby="cmg-compare-title">
            <header className="cmg-band">
              <h3 id="cmg-compare-title">Comparar fichas</h3>
              {target && (
                <Button
                  type="button"
                  variant="secondary"
                  className="cmg-change"
                  disabled={pending}
                  onClick={() => selectTarget(null)}
                >
                  <MagnifyingGlass size={14} aria-hidden="true" /> Cambiar
                  receptora
                </Button>
              )}
            </header>
            <div className="cmg-identities">
              <MergeIdentity customer={source} />
              <div className="cmg-flow" aria-hidden="true">
                <ArrowRight size={24} />
              </div>
              {target ? (
                <MergeIdentity customer={target} receiver />
              ) : (
                <ReceiverPicker sourceId={source.id} onSelect={selectTarget} />
              )}
            </div>
            <p className="cmg-transfer">
              <strong>Qué se traslada:</strong> pedidos, direcciones, etiquetas
              y preferencias a la ficha receptora.
            </p>
          </section>
          <section className="cmg-panel" aria-labelledby="cmg-auth-title">
            <header className="cmg-band">
              <h3 id="cmg-auth-title">Autorizar la fusión</h3>
            </header>
            <div className="cmg-fields">
              <Field label="Motivo de la fusión" className="cmg-required">
                <Input
                  ref={reasonInput}
                  aria-label="Motivo de la fusión"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={!target || pending}
                  required
                  minLength={4}
                  placeholder="Ej.: la misma persona tiene dos fichas"
                  aria-describedby="cmg-auth-help"
                />
              </Field>
              <Field label="PIN de autorización" className="cmg-required">
                <span className="cmg-pin">
                  <LockSimple size={16} aria-hidden="true" />
                  <Input
                    ref={pinInput}
                    aria-label="PIN de autorización"
                    value={pin}
                    onChange={(e) => {
                      setPin(e.target.value);
                      setError(null);
                    }}
                    disabled={!target || pending}
                    type="password"
                    autoComplete="off"
                    inputMode="numeric"
                    pattern="[0-9]{4,8}"
                    required
                    minLength={4}
                    maxLength={8}
                    placeholder="Ingresá el PIN"
                    aria-describedby="cmg-auth-help"
                  />
                </span>
              </Field>
            </div>
            <p className="cmg-audit">
              El motivo y quién autoriza quedan registrados en Auditoría.
            </p>
            <p id="cmg-auth-help" className="sr-only">
              Motivo de al menos 4 caracteres. PIN de 4 a 8 dígitos de un
              usuario autorizado.
            </p>
            {reason.length > 0 && reason.trim().length < 4 && (
              <p className="cmg-hint" role="status">
                Escribí un motivo de al menos 4 caracteres.
              </p>
            )}
            {pin.length > 0 && !/^[0-9]{4,8}$/.test(pin) && (
              <p className="cmg-hint" role="status">
                El PIN debe tener entre 4 y 8 dígitos.
              </p>
            )}
            {error && (
              <p className="cmg-error" role="alert">
                {error}
              </p>
            )}
          </section>
        </div>
        <footer className="cmg-footer">
          <span className="cmg-pending" role="status">
            <LockSimple size={14} aria-hidden="true" />
            {pending
              ? "Fusión en curso…"
              : ready
                ? "Listo para confirmar"
                : "Pendiente de autorización"}
          </span>
          <div className="cmg-footer-actions">
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={requestClose}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="cmg-submit"
              disabled={!ready || pending}
            >
              Fusionar en ficha receptora
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
