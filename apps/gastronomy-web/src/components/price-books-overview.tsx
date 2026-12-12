import { useState } from "react";
import {
  BookOpen,
  CaretDown,
  ForkKnife,
  Info,
  LockSimple,
  PencilSimple,
  Plus,
  ShoppingBag,
  Stack,
  Truck,
} from "@phosphor-icons/react";
import type {
  AssignPriceBooksInput,
  PriceBookDto,
  PriceBookRoundingIncrementMinor,
  PriceBooksDto,
} from "@gastronomy/contracts";
import "./price-books-overview.css";
import { SortHeader, useTableSort } from "./table-sort";

export const priceBookChannels = [
  { code: "SALON", label: "Salón", Icon: ForkKnife },
  { code: "TAKEAWAY", label: "Retiro", Icon: ShoppingBag },
  { code: "DELIVERY", label: "Delivery", Icon: Truck },
] as const;
type Authorization = Pick<AssignPriceBooksInput, "reason" | "authorizerPin">;

const percent = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
function variation(bps: number) {
  return (
    (bps < 0 ? "−" : bps > 0 ? "+" : "") +
    percent.format(Math.abs(bps) / 100) +
    "%"
  );
}
const roundingLabel: Record<PriceBookRoundingIncrementMinor, string> = {
  1: "Sin redondeo",
  1000: "A decenas",
  10000: "A centenas",
  100000: "A miles",
};

function AssignmentAuthorization({
  busy,
  onSave,
  onDiscard,
}: {
  busy: boolean;
  onSave: (args: Authorization) => void;
  onDiscard: () => void;
}) {
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const ready = !busy && !!reason.trim() && /^\d{4,8}$/.test(pin);
  return (
    <form
      className="pb-auth"
      aria-label="Autorizar cambio de lista por canal"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        onSave({ reason: reason.trim(), authorizerPin: pin });
        setPin("");
      }}
    >
      <p className="pb-kicker">Cambio sin guardar</p>
      <label>
        <span className="pb-label">Motivo de asignación</span>
        <textarea
          className="pb-reason"
          rows={2}
          required
          disabled={busy}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Por qué cambiás la lista"
        />
      </label>
      <label>
        <span className="pb-label">PIN para guardar la asignación</span>
        <input
          className="pb-pin"
          required
          disabled={busy}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
        />
      </label>
      <div className="pb-auth-actions">
        <button
          type="button"
          className="pb-secondary"
          disabled={busy}
          onClick={onDiscard}
        >
          Descartar cambios
        </button>
        <button type="submit" className="pb-primary" disabled={!ready}>
          {busy ? "Guardando…" : "Guardar asignación"}
        </button>
      </div>
    </form>
  );
}

type OverviewProps = {
  data: PriceBooksDto;
  assignments: PriceBooksDto["assignments"];
  dirty: boolean;
  canEdit: boolean;
  busy: boolean;
  onNew: () => void;
  onOpen: (book: PriceBookDto, editable: boolean) => void;
  onAssign: (channel: keyof PriceBooksDto["assignments"], id: string) => void;
  onSave: (args: Authorization) => void;
  onDiscard: () => void;
};
export function PriceBooksOverview({
  data,
  assignments,
  dirty,
  canEdit,
  busy,
  onNew,
  onOpen,
  onAssign,
  onSave,
  onDiscard,
}: OverviewProps) {
  const locked = busy || dirty;
  const sort = useTableSort();
  const sortedBooks = sort.rows(data.books, {
    name: (book) => book.name,
    variation: (book) => book.adjustmentBps,
    rounding: (book) => book.roundingIncrementMinor ?? 1,
    type: (book) => book.isBase ? "Lista base" : "Lista derivada",
  });
  return (
    <section className="pb-view" aria-label="Listas de precios">
      <header className="pb-top">
        <div>
          <p className="pb-kicker">Tarifas del local</p>
          <h3>Listas de precios</h3>
          <p className="pb-intro">
            {canEdit
              ? "Compará las reglas de precio y elegí qué lista usa cada canal."
              : "Consultá las reglas de precio y qué lista usa cada canal."}
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            className="pb-primary"
            disabled={locked}
            onClick={onNew}
          >
            <Plus aria-hidden="true" />
            Nueva lista
          </button>
        )}
      </header>
      <div className="pb-board">
        <section className="pb-card" aria-label="Listas disponibles">
          <header className="pb-cardhead">
            <div>
              <p className="pb-kicker">01 &nbsp;/&nbsp; Reglas de precio</p>
              <h4>Listas disponibles</h4>
              <p>La variación de cada lista se calcula sobre Principal.</p>
            </div>
            <span className="pb-count">
              {data.books.length} {data.books.length === 1 ? "lista" : "listas"}
            </span>
          </header>
          <div
            className="pb-table-wrap"
            role="region"
            aria-label="Comparación de listas"
            tabIndex={0}
          >
            <table aria-label="Reglas de las listas de precios">
              <thead>
                <tr>
                  <SortHeader sort={sort} column="name">Lista</SortHeader>
                  <SortHeader sort={sort} column="variation">Variación</SortHeader>
                  <SortHeader sort={sort} column="rounding">Redondeo</SortHeader>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {sortedBooks.map((book) => {
                  const Icon = book.isBase ? BookOpen : Stack;
                  return (
                    <tr
                      key={book.id}
                      className={book.isBase ? "pb-base" : undefined}
                    >
                      <td data-label="Lista">
                        <div className="pb-rule">
                          <span className="pb-iconbox">
                            <Icon aria-hidden="true" />
                          </span>
                          <div>
                            <strong className="pb-book">{book.name}</strong>
                            <small className="pb-kind">
                              {book.isBase ? "Lista base" : "Lista derivada"}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td data-label="Variación">
                        {book.isBase ? (
                          <span className="pb-ref">Referencia</span>
                        ) : (
                          <span className="pb-var">
                            {variation(book.adjustmentBps)}
                          </span>
                        )}
                      </td>
                      <td data-label="Redondeo">
                        {book.isBase ? (
                          <>
                            <span aria-hidden="true">—</span>
                            <span className="sr-only">No corresponde</span>
                          </>
                        ) : (
                          roundingLabel[book.roundingIncrementMinor ?? 1]
                        )}
                      </td>
                      <td data-label="Acciones">
                        <div className="pb-actions">
                          <button
                            type="button"
                            className="pb-see"
                            disabled={locked}
                            onClick={() => onOpen(book, false)}
                          >
                            Ver precios
                          </button>
                          {canEdit && !book.isBase && (
                            <button
                              type="button"
                              className="pb-edit"
                              disabled={locked}
                              onClick={() => onOpen(book, true)}
                            >
                              <PencilSimple aria-hidden="true" />
                              Editar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <footer className="pb-foot">
            <Info aria-hidden="true" />
            <span>
              Las listas derivadas también admiten precios propios por producto.
            </span>
          </footer>
        </section>
        <section className="pb-card" aria-label="Listas por canal">
          <header className="pb-cardhead">
            <div>
              <p className="pb-kicker">02 &nbsp;/&nbsp; Canales de venta</p>
              <h4>Lista por canal</h4>
              <p>Varios canales pueden usar la misma lista.</p>
            </div>
          </header>
          <div className="pb-chanlist">
            {priceBookChannels.map(({ code, label, Icon }) => (
              <div className="pb-channel" key={code}>
                <span className="pb-symbol">
                  <Icon aria-hidden="true" />
                </span>
                <label className="pb-chbody">
                  <span className="pb-label">{label}</span>
                  <span className="pb-select-wrap">
                    <select
                      aria-label={label}
                      disabled={!canEdit || busy}
                      value={assignments[code]}
                      onChange={(e) => onAssign(code, e.target.value)}
                    >
                      {data.books.map((book) => (
                        <option key={book.id} value={book.id}>
                          {book.name}
                        </option>
                      ))}
                    </select>
                    <CaretDown aria-hidden="true" />
                  </span>
                </label>
              </div>
            ))}
          </div>
          {canEdit && (
            <footer className="pb-foot">
              <LockSimple aria-hidden="true" />
              <span>
                Para guardar una nueva asignación se requiere motivo y PIN.
              </span>
            </footer>
          )}
          {canEdit && dirty && (
            <AssignmentAuthorization
              key={JSON.stringify(assignments)}
              busy={busy}
              onSave={onSave}
              onDiscard={onDiscard}
            />
          )}
        </section>
      </div>
    </section>
  );
}
