import { useEffect, useState, useRef } from "react";
import {
  CaretDown,
  CaretUp,
  CalendarBlank,
  Printer,
} from "@phosphor-icons/react";
import type {
  FiscalCreditInput,
  FiscalCreditReason,
  FiscalDocument,
  FiscalHistoryInput,
} from "@gastronomy/contracts";
import { Button, Input, Modal, Select, Field } from "@gastronomy/ui";
import { formatMoney, humanError, parsePriceInput } from "../lib";

const reasons: Record<FiscalCreditReason, string> = {
  RETURN: "Devolución",
  PRICE: "Ajuste de precio",
  CANCEL: "Anulación",
};
const dateFormat = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "short",
  timeStyle: "short",
});
function number(d: FiscalDocument, serial = d.serial) {
  return (
    String(d.point).padStart(5, "0") + "-" + String(serial).padStart(8, "0")
  );
}
function status(d: FiscalDocument) {
  switch (d.state) {
    case "PENDING":
      return "Pendiente";
    case "MISMATCH":
      return "Para revisar";
    case "NOT_FOUND":
      return "Sin recibir";
    case "REJECTED":
      return "Rechazada";
    case "AUTHORIZED":
      return !d.creditedMinor
        ? "Aprobada"
        : d.creditedMinor === d.amountMinor
          ? "Acreditada"
          : "Crédito parcial";
  }
}

function CreditForm({
  invoice: d,
  cancel,
  submit,
}: {
  invoice: FiscalDocument;
  cancel(): void;
  submit(input: FiscalCreditInput): void;
}) {
  const balance = d.amountMinor - d.creditedMinor;
  const [partial, setPartial] = useState(false);
  const [raw, setRaw] = useState("");
  const [reason, setReason] = useState<FiscalCreditReason>("RETURN");
  const [intent, setIntent] = useState<FiscalCreditInput | null>(null);
  const amount = partial ? parsePriceInput(raw) : balance;
  const valid = amount !== null && amount > 0 && amount <= balance;
  return (
    <div className="grid gap-3">
      {intent ? (
        <p>
          ¿Confirmás una nota de crédito por{" "}
          <strong>{formatMoney(intent.amountMinor)}</strong> por{" "}
          {reasons[intent.reason].toLowerCase()}?
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Importe a acreditar">
            <Select
              value={partial ? "part" : "all"}
              onChange={(e) => setPartial(e.target.value === "part")}
            >
              <option value="all">
                {d.creditedMinor ? "Saldo" : "Total"} · {formatMoney(balance)}
              </option>
              <option value="part">Parcial</option>
            </Select>
          </Field>
          <Field label="Motivo">
            <Select
              value={reason}
              onChange={(e) => setReason(e.target.value as FiscalCreditReason)}
            >
              {Object.entries(reasons).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          {partial && (
            <Field label="Monto parcial">
              <Input
                autoFocus
                inputMode="decimal"
                placeholder="0,00"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
              />
            </Field>
          )}
          {partial && raw && !valid && (
            <p className="self-center text-rose-800">
              Ingresá un importe mayor a cero y hasta {formatMoney(balance)}.
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs text-slate-600">
          No devuelve dinero.
        </span>
        <Button
          type="button"
          variant="secondary"
          onClick={() => (intent ? setIntent(null) : cancel())}
        >
          {intent ? "Volver" : "Cancelar"}
        </Button>
        {intent ? (
          <Button key="confirm" type="button" onClick={() => submit(intent)}>
            Confirmar nota
          </Button>
        ) : (
          <Button
            key="review"
            type="button"
            disabled={!valid}
            onClick={() =>
              valid &&
              setIntent({
                invoiceId: d.id,
                amountMinor: amount,
                expectedBalanceMinor: balance,
                reason,
                requestId: crypto.randomUUID(),
              })
            }
          >
            Revisar nota
          </Button>
        )}
      </div>
    </div>
  );
}

export function FiscalHistory({
  permissions,
  onClose,
}: {
  permissions: readonly string[];
  onClose(): void;
}) {
  const [filters, setFilters] = useState<FiscalHistoryInput>({});
  const [dates, setDates] = useState(false);
  const [page, setPage] = useState<{ rows: FiscalDocument[]; more: boolean }>();
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [revision, setRevision] = useState(0);
  const api = window.gastronomy;
  const offset = filters.offset ?? 0;
  useEffect(() => {
    let current = true;
    setLoading(true);
    const timer = setTimeout(
      () => {
        api.fiscalHistory!(filters)
          .then((result) => {
            if (current) setPage(result);
          })
          .catch((e) => {
            if (current) {
              setPage(undefined);
              setError(humanError(e));
            }
          })
          .finally(() => {
            if (current) setLoading(false);
          });
      },
      filters.query ? 180 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [filters, revision, api]);

  function select(id?: string) {
    setSelected(id);
    setEditing(false);
    setError("");
    setMessage("");
  }
  function change(update: FiscalHistoryInput) {
    select();
    setLoading(true);
    setFilters({ ...filters, offset: 0, ...update });
  }
  async function act(fn: () => Promise<string>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await fn();
      setMessage(result);
      setEditing(false);
      setLoading(true);
      setRevision((r) => r + 1);
    } catch (e) {
      setError(humanError(e));
      setEditing(false);
      setLoading(true);
      setRevision((r) => r + 1);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  return (
    <Modal
      open
      title="Comprobantes"
      description="Simulación · Sin valor fiscal"
      width="max-w-2xl"
      onClose={onClose}
      closeDisabled={busy}
    >
      <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-44 flex-1">
            <Input
              aria-label="Buscar comprobante"
              placeholder="Nº de pedido o comprobante"
              maxLength={50}
              value={filters.query ?? ""}
              onChange={(e) => change({ query: e.target.value })}
            />
          </div>
          <div>
            <Select
              aria-label="Filtrar comprobantes"
              value={filters.filter ?? "ALL"}
              onChange={(e) =>
                change({
                  filter: e.target.value as FiscalHistoryInput["filter"],
                })
              }
            >
              <option value="ALL">Todos</option>
              <option value="APPROVED">Facturas aprobadas</option>
              <option value="CREDIT">Notas de crédito</option>
              <option value="PENDING">Pendientes</option>
              <option value="REJECTED">No aprobadas</option>
            </Select>
          </div>
          <Button
            type="button"
            variant="secondary"
            aria-expanded={dates}
            onClick={() => {
              setDates(!dates);
              if (dates) change({ from: "", to: "" });
            }}
          >
            <CalendarBlank size={16} aria-hidden />
            Fechas
          </Button>
        </div>
        {dates && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Desde">
              <Input
                type="date"
                value={filters.from ?? ""}
                onChange={(e) => change({ from: e.target.value })}
              />
            </Field>
            <Field label="Hasta">
              <Input
                type="date"
                value={filters.to ?? ""}
                onChange={(e) => change({ to: e.target.value })}
              />
            </Field>
          </div>
        )}
        {error && (
          <p role="alert" className="text-rose-800">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="text-emerald-800">
            {message}
          </p>
        )}
        <div aria-busy={loading} className="grid min-w-0 gap-2">
          {page?.rows.map((d) => {
            const open = selected === d.id;
            const credit = d.kind === "CREDIT";
            const approved = d.state === "AUTHORIZED";
            const available = d.amountMinor - d.creditedMinor;
            const canCredit =
              approved &&
              !credit &&
              available > 0 &&
              permissions.includes("fiscal.credit") &&
              api.fiscalCredit;
            const canCopy =
              approved &&
              permissions.includes("fiscal.reprint") &&
              api.reprintFiscal;
            const canConsult =
              d.state === "PENDING" &&
              permissions.includes("fiscal.simulate") &&
              api.fiscalSimulation;
            const Icon = open ? CaretUp : CaretDown;
            return (
              <article
                key={d.id}
                className="min-w-0 overflow-hidden rounded-xl border border-slate-200"
              >
                <button
                  type="button"
                  className="flex w-full items-center gap-2 p-3 text-left hover:bg-slate-50"
                  aria-expanded={open}
                  disabled={loading}
                  onClick={() => select(open ? undefined : d.id)}
                >
                  <span className="flex-1">
                    <strong className="block">
                      {approved
                        ? (credit
                            ? "Nota de crédito "
                            : d.stage === "DEPOSIT"
                              ? "Factura de seña "
                              : d.depositSerial
                                ? "Factura de saldo "
                                : "Factura ") +
                          d.invoiceClass +
                          " · " +
                          number(d)
                        : (d.stage === "DEPOSIT"
                            ? "Solicitud de seña "
                            : "Solicitud de factura ") + d.invoiceClass}
                    </strong>
                    <span className="text-xs text-slate-600">
                      Pedido #{d.orderNumber} ·{" "}
                      {dateFormat.format(new Date(d.createdAt))}
                    </span>
                  </span>
                  <span className="text-right">
                    <strong className="block tabular-nums">
                      {credit ? "−" : ""}
                      {formatMoney(d.amountMinor)}
                    </strong>
                    <span
                      className={
                        approved
                          ? "text-xs text-emerald-800"
                          : "text-xs text-amber-900"
                      }
                    >
                      {status(d)}
                    </span>
                  </span>
                  <Icon size={16} aria-hidden />
                </button>
                {open && (
                  <fieldset
                    disabled={loading}
                    className="grid min-w-0 gap-2 border-t border-slate-200 bg-slate-50 p-3"
                  >
                    {d.depositSerial && (
                      <p>
                        Seña · Factura {d.invoiceClass}{" "}
                        {number(d, d.depositSerial)}
                      </p>
                    )}
                    {credit && (
                      <p>
                        {reasons[d.reason!]} · Factura {d.invoiceClass}{" "}
                        {number(d, d.originalSerial!)}
                      </p>
                    )}
                    {d.creditedMinor > 0 && (
                      <p>
                        Acreditado: {formatMoney(d.creditedMinor)} · Disponible:{" "}
                        {formatMoney(available)}
                      </p>
                    )}
                    {d.copies > 0 && <p>Copias impresas: {d.copies}</p>}
                    {editing && canCredit ? (
                      <CreditForm
                        invoice={d}
                        cancel={() => {
                          setEditing(false);
                          setError("");
                        }}
                        submit={(input) =>
                          void act(async () => {
                            const note = await api.fiscalCredit!(input);
                            return (
                              "Nota de crédito " +
                              number(note) +
                              " · " +
                              formatMoney(note.amountMinor)
                            );
                          })
                        }
                      />
                    ) : (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {canConsult && (
                          <Button
                            type="button"
                            onClick={() =>
                              void act(async () => {
                                await api.fiscalSimulation!({
                                  action: "CONSULT",
                                  id: d.id,
                                });
                                return "";
                              })
                            }
                          >
                            Consultar resultado
                          </Button>
                        )}
                        {canCopy && (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() =>
                              void act(async () =>
                                (await api.reprintFiscal!({ id: d.id })).printed
                                  ? "Copia enviada a la impresora."
                                  : "",
                              )
                            }
                          >
                            <Printer size={16} aria-hidden />
                            Reimprimir
                          </Button>
                        )}
                        {canCredit && (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setEditing(true)}
                          >
                            Nota de crédito
                          </Button>
                        )}
                        {!credit &&
                          !d.creditedMinor &&
                          !canConsult &&
                          !canCopy &&
                          !canCredit && (
                            <span className="mr-auto text-slate-600">
                              {approved
                                ? "Total: " + formatMoney(d.amountMinor)
                                : d.state === "MISMATCH"
                                  ? "Los datos no coinciden. Pedí una revisión."
                                  : d.state === "PENDING"
                                    ? "Falta confirmar el resultado."
                                    : "No se generó una factura."}
                            </span>
                          )}
                      </div>
                    )}
                  </fieldset>
                )}
              </article>
            );
          })}
          {!page?.rows.length && !error && (
            <p className="py-6 text-center text-slate-600">
              {loading ? "Buscando…" : "No hay comprobantes para mostrar."}
            </p>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {offset > 0 && (
            <Button
              type="button"
              variant="secondary"
              disabled={loading}
              onClick={() => change({ offset: offset - 20 })}
            >
              Anterior
            </Button>
          )}
          {page?.more && (
            <Button
              type="button"
              variant="secondary"
              disabled={loading}
              onClick={() => change({ offset: offset + 20 })}
            >
              Siguiente
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </fieldset>
    </Modal>
  );
}
