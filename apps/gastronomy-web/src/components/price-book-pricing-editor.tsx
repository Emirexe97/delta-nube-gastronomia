import type { PriceBookDto } from "@gastronomy/contracts";
import { calculateBookPrice } from "@gastronomy/domain";
import type { ReactNode } from "react";
import { Field, Input } from "@gastronomy/ui";
import { formatMoney, moneyInputValue, parsePriceInput } from "../lib";
import { OperationSection } from "./operation-dialog";
import "./product-pricing-cost.css";

type Props = {
  books: PriceBookDto[];
  basePrice: string;
  onBasePriceChange(value: string): void;
  overrides: Record<string, string>;
  onOverridesChange(value: Record<string, string>): void;
  /** Enables the product-catalog ficha presentation without changing other pricing surfaces. */
  variant?: "default" | "product-ficha";
  /** Optional cost reference/action shown only when editing an existing product. */
  quickCost?: ReactNode;
};

function safeCalculatedPrice(
  baseMinor: number,
  book: PriceBookDto,
): number | null {
  try {
    return calculateBookPrice(baseMinor, book.adjustmentBps, undefined, book.roundingIncrementMinor);
  } catch {
    return null;
  }
}

export function hasInvalidCalculatedBookPrice(
  basePrice: string,
  books: PriceBookDto[],
  overrides: Record<string, string>,
): boolean {
  const baseMinor = parsePriceInput(basePrice);
  if (baseMinor == null) return true;
  return books.some(
    (book) =>
      !book.isBase &&
      overrides[book.id] === undefined &&
      safeCalculatedPrice(baseMinor, book) == null,
  );
}

export function PriceBookPricingEditor({
  books,
  basePrice,
  onBasePriceChange,
  overrides,
  onOverridesChange,
  variant = "default",
  quickCost,
}: Props) {
  const parsedBase = parsePriceInput(basePrice);
  // Both presentations share the same override semantics. A valid fixed price
  // must not depend on a derived calculation (which could overflow).
  const derivedBooks = books.filter(book => !book.isBase).map(book => {
    const ownPrice = overrides[book.id] !== undefined;
    const calculated = ownPrice || parsedBase == null ? null : safeCalculatedPrice(parsedBase, book);
    const onToggle = (checked: boolean) => {
      const next = { ...overrides };
      if (checked) next[book.id] = calculated == null ? "" : moneyInputValue(calculated);
      else delete next[book.id];
      onOverridesChange(next);
    };
    const calculationHint = ownPrice ? "Precio propio fijo" :
      `Calculado: ${book.adjustmentBps >= 0 ? "+" : ""}${(book.adjustmentBps / 100).toLocaleString("es-AR")}% sobre Principal${book.roundingIncrementMinor && book.roundingIncrementMinor > 1 ? ` · Al múltiplo de ${formatMoney(book.roundingIncrementMinor)} más cercano` : ""}`;
    const displayPrice = calculated != null ? formatMoney(calculated)
      : !basePrice.trim() ? "—"
      : parsedBase == null ? "Ingresá un precio válido" : "Fuera de rango";
    return { book, ownPrice, onToggle, calculationHint, displayPrice };
  });

  if (variant === "product-ficha") {
    return (
      <div className="product-pricing-grid">
        <OperationSection title="Precio de venta">
          <Field label="Precio Principal">
            <div className="product-pricing-input">
              <span aria-hidden="true">$</span>
              <Input
                inputMode="decimal"
                value={basePrice}
                onChange={(event) => onBasePriceChange(event.target.value)}
                required
                className="min-w-0 w-full"
                aria-label="Precio Principal"
              />
              <span>ARS</span>
            </div>
          </Field>
          <p className="product-pricing-hint">
            {quickCost != null
              ? "Es la referencia para las listas que calculan su precio automáticamente."
              : "Es el precio de venta. El costo se gestiona desde la ficha del producto una vez creado."}
          </p>
        </OperationSection>
        {quickCost != null && <div className="product-pricing-quick-cost">{quickCost}</div>}
        {derivedBooks.length > 0 && (
          <div className="product-pricing-derived">
          <OperationSection title="Listas derivadas" aside={`${derivedBooks.length} ${derivedBooks.length === 1 ? "lista" : "listas"}`}>
            <div className="product-pricing-book-list">
              {derivedBooks.map(({ book, ownPrice, onToggle, calculationHint, displayPrice }) => {
                return (
                  <div key={book.id} role="group" aria-label={book.name} className="product-pricing-book">
                    <div className="product-pricing-book-top">
                      <strong title={book.name}>{book.name}</strong>
                      {!ownPrice && <b>{displayPrice}</b>}
                    </div>
                    <div className="product-pricing-book-bottom">
                      <span>{calculationHint}</span>
                      <label><input type="checkbox" checked={ownPrice} onChange={(event) => onToggle(event.target.checked)} /> Precio propio</label>
                    </div>
                    {ownPrice && <Input aria-label={`Precio fijo ${book.name}`} inputMode="decimal" value={overrides[book.id]} onChange={(event) => onOverridesChange({ ...overrides, [book.id]: event.target.value })} />}
                  </div>
                );
              })}
            </div>
          </OperationSection>
          </div>
        )}
        {books.length === 0 && <p role="alert" className="product-pricing-load-error">No se pudieron cargar las listas. Reintentá antes de guardar.</p>}
      </div>
    );
  }

  return (
    <div className="grid min-w-0 gap-3">
      <Field label="Precio Principal">
        <Input
          inputMode="decimal"
          value={basePrice}
          onChange={(event) => onBasePriceChange(event.target.value)}
          required
          className="min-w-0 w-full"
        />
      </Field>
      <div className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
        {derivedBooks.map(({ book, ownPrice, calculationHint, onToggle, displayPrice }) => {
            return (
              <div
                key={book.id}
                role="group"
                aria-label={book.name}
                className="grid min-w-0 gap-2 border-b border-slate-100 p-3 last:border-0 sm:grid-cols-[minmax(0,1fr)_auto_minmax(120px,200px)] sm:items-center"
              >
                <div className="min-w-0">
                  <strong className="block truncate text-sm" title={book.name}>
                    {book.name}
                  </strong>
                  <p className="text-xs text-slate-500">
                    {calculationHint}
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={ownPrice}
                    onChange={(event) => onToggle(event.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-brand-600"
                  />
                  Precio propio
                </label>
                {ownPrice ? (
                  <Input
                    aria-label={`Precio fijo ${book.name}`}
                    inputMode="decimal"
                    value={overrides[book.id]}
                    onChange={(event) =>
                      onOverridesChange({
                        ...overrides,
                        [book.id]: event.target.value,
                      })
                    }
                    className="min-w-0 w-full"
                  />
                ) : (
                  <span className="min-w-0 text-right text-sm font-semibold tabular-nums text-slate-700">
                    {displayPrice}
                  </span>
                )}
              </div>
            );
          })}
        {books.length === 0 ? (
          <p className="p-3 text-xs text-amber-800">
            No se pudieron cargar las listas. Reintentá antes de guardar.
          </p>
        ) : null}
      </div>
    </div>
  );
}
