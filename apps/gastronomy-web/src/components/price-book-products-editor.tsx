import { useDeferredValue, useMemo, useState } from "react";
import type {
  PriceBookDto,
  PriceBookRoundingIncrementMinor,
  ProductDto,
} from "@gastronomy/contracts";
import { calculateBookPrice } from "@gastronomy/domain";
import { Info, MagnifyingGlass } from "@phosphor-icons/react";
import { SortHeader, useTableSort } from "./table-sort";
import {
  formatMoney,
  moneyInputValue,
  normalizeSearch,
  parsePriceInput,
} from "../lib";

type Props = {
  products: ProductDto[];
  book: PriceBookDto;
  adjustmentBps: number | null;
  roundingIncrementMinor: PriceBookRoundingIncrementMinor;
  overrides: Record<string, string | null>;
  onOverridesChange(value: Record<string, string | null>): void;
  editable: boolean;
  busy?: boolean;
};

const basePrice = (product: ProductDto): number | null => {
  const amount =
    product.priceBook?.baseMinor ??
    product.prices.find((price) => price.priceListCode === "SALON")
      ?.amountMinor ??
    product.prices[0]?.amountMinor;
  return amount == null ? null : Number(amount);
};

export function PriceBookProductsEditor({
  products,
  book,
  adjustmentBps,
  roundingIncrementMinor,
  overrides,
  onOverridesChange,
  editable,
  busy = false,
}: Props) {
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [onlyOverrides, setOnlyOverrides] = useState(false);
  const [requestedPage, setPage] = useState(0);
  const sort = useTableSort(() => setPage(0));
  const pageSize = 8;
  const query = normalizeSearch(deferredSearch.trim());
  const searchableProducts = useMemo(
    () =>
      products.map((product) => ({
        product,
        searchText: normalizeSearch(
          `${product.name} ${product.code ?? ""} ${product.categoryName} ${product.active ? "activo" : "inactivo"} ${product.parentProductId ? "variante" : "producto"}`,
        ),
      })),
    [products],
  );
  const queryMatchedProducts = useMemo(() => {
    if (!query) return products;
    return searchableProducts
      .filter((item) => item.searchText.includes(query))
      .map((item) => item.product);
  }, [products, searchableProducts, query]);
  const { baseOverrideIds, productIds } = useMemo(() => {
    const baseIds = new Set<string>();
    const allIds = new Set<string>();
    for (const product of products) {
      allIds.add(product.id);
      if (product.priceBook?.overrides[book.id] !== undefined)
        baseIds.add(product.id);
    }
    return { baseOverrideIds: baseIds, productIds: allIds };
  }, [products, book.id]);
  const overrideCount = useMemo(() => {
    let count = baseOverrideIds.size;
    for (const [productId, pending] of Object.entries(overrides)) {
      if (pending === undefined || !productIds.has(productId)) continue;
      const hadBase = baseOverrideIds.has(productId);
      if (pending !== null && !hadBase) count += 1;
      else if (pending === null && hadBase) count -= 1;
    }
    return count;
  }, [baseOverrideIds, productIds, overrides]);
  const overrideFiltered = useMemo(() => {
    if (!onlyOverrides) return null;
    return queryMatchedProducts.filter((product) => {
      const pending = overrides[product.id];
      return pending !== undefined
        ? pending !== null
        : product.priceBook?.overrides[book.id] !== undefined;
    });
  }, [onlyOverrides, queryMatchedProducts, overrides, book.id]);
  const filtered = overrideFiltered ?? queryMatchedProducts;
  function productPrice(product: ProductDto) {
    const base = basePrice(product);
    const pending = overrides[product.id];
    const stored = product.priceBook?.overrides[book.id];
    const own = pending !== undefined ? pending !== null : stored !== undefined;
    let value: number | null = null;
    if (own) {
      value = pending !== undefined ? parsePriceInput(pending ?? "") : Number(stored);
    } else if (adjustmentBps !== null && base !== null && Number.isSafeInteger(base)) {
      try {
        value = calculateBookPrice(base, adjustmentBps, undefined, roundingIncrementMinor);
      } catch {
        value = null;
      }
    }
    return { base, pending, stored, own, value };
  }
  const sorted = sort.rows(filtered, {
    name: (product) => product.name,
    price: basePrice,
    ownPrice: (product) => productPrice(product).value,
    origin: (product) => productPrice(product).own ? "Precio propio" : "Calculado",
  });
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(requestedPage, pages - 1);
  const shown = sorted.slice(page * pageSize, (page + 1) * pageSize);
  const invalidCount = useMemo(
    () =>
      Object.values(overrides).filter(
        (value) => value !== null && parsePriceInput(value) == null,
      ).length,
    [overrides],
  );
  const title = book.name.trim() || (book.isBase ? "Principal" : "Esta lista");

  return (
    <section className="pe-card" aria-label="Precios por producto">
      <header className="pe-cardhead">
        <div>
          <p className="pe-kicker">02 / Detalle de la lista</p>
          <h4>Precios por producto</h4>
        </div>
        <span className="pe-tag">
          {filtered.length} {filtered.length === 1 ? "resultado" : "resultados"}
        </span>
      </header>
      <div className="pe-tools">
        <label className="pe-search">
          <MagnifyingGlass aria-hidden="true" />
          <input
            className="pe-ctrl"
            aria-label="Buscar producto en lista de precios"
            placeholder="Buscar nombre, código o categoría…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
          />
        </label>
        {!book.isBase && (
          <label className="pe-check">
            <input
              type="checkbox"
              checked={onlyOverrides}
              onChange={(event) => {
                setOnlyOverrides(event.target.checked);
                setPage(0);
              }}
            />
            Sólo precios propios ({overrideCount})
          </label>
        )}
      </div>
      {invalidCount > 0 ? (
        <p role="alert" className="pe-alert">
          Hay {invalidCount} precio{invalidCount === 1 ? "" : "s"} propio
          {invalidCount === 1 ? "" : "s"} inválido
          {invalidCount === 1 ? "" : "s"} en los cambios, incluso si no aparece
          en esta página. Corregilo o elegí Heredar.
        </p>
      ) : null}
      <div
        className="pe-scroll"
        role="region"
        aria-label="Tabla de precios por producto"
        tabIndex={0}
      >
        <table aria-label={`Precios de la lista ${title}`}>
          <thead>
            <tr>
              <SortHeader sort={sort} column="name">Producto</SortHeader>
              {!book.isBase && (
                <SortHeader sort={sort} column="price" className="pe-money">
                  Principal
                </SortHeader>
              )}
              <SortHeader sort={sort} column="ownPrice" className="pe-money">
                {title}
              </SortHeader>
              {!book.isBase && <SortHeader sort={sort} column="origin">Origen</SortHeader>}
              {editable && <th scope="col">Acción</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((product) => {
              const { base, pending, stored, own, value } = productPrice(product);
              const displayValue =
                value == null
                  ? adjustmentBps == null
                    ? "Corregí el porcentaje"
                    : "Fuera de rango"
                  : formatMoney(value);
              return (
                <tr
                  key={product.id}
                  aria-label={product.name}
                  className={own ? "pe-own-row" : undefined}
                >
                  <td>
                    <strong className="pe-item">{product.name}</strong>
                    <small className="pe-meta">
                      {product.categoryName}
                      {product.code ? ` · ${product.code}` : ""} ·{" "}
                      {product.active ? "Activo" : "Inactivo"}
                      {product.parentProductId ? " · Variante" : ""}
                    </small>
                  </td>
                  {!book.isBase && (
                    <td className="pe-money">
                      {base == null ? "Sin precio" : formatMoney(base)}
                    </td>
                  )}
                  <td className="pe-money">
                    {own && editable ? (
                      <span className="pe-fixed-price">
                        <span aria-hidden="true">$</span>
                        <input
                          disabled={busy}
                          aria-label={`Precio fijo ${product.name}`}
                          inputMode="decimal"
                          placeholder="0,00"
                          value={
                            pending !== undefined
                              ? (pending ?? "")
                              : moneyInputValue(Number(stored))
                          }
                          aria-invalid={value == null}
                          onChange={(event) =>
                            onOverridesChange({
                              ...overrides,
                              [product.id]: event.target.value,
                            })
                          }
                        />
                      </span>
                    ) : (
                      <strong className="pe-value">{displayValue}</strong>
                    )}
                  </td>
                  {!book.isBase && (
                    <td>
                      <span className={`pe-source ${own ? "pe-own" : ""}`}>
                        {own ? "Precio propio" : "Calculado"}
                      </span>
                    </td>
                  )}
                  {editable && (
                    <td>
                      <button
                        disabled={busy}
                        type="button"
                        className="pe-btn"
                        onClick={() =>
                          onOverridesChange({
                            ...overrides,
                            [product.id]: own
                              ? null
                              : value == null && base == null
                                ? ""
                                : moneyInputValue(value ?? base!),
                          })
                        }
                      >
                        {own ? "Heredar" : "Fijar precio"}
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 ? (
          <p className="pe-empty" role="status">
            No hay productos que coincidan.
          </p>
        ) : null}
      </div>
      <p className="pe-note">
        <Info aria-hidden="true" />
        <span>
          {book.isBase
            ? "Podés modificar el precio base desde la ficha del producto."
            : "El precio propio es fijo: no se le aplican el porcentaje ni el redondeo."}
        </span>
      </p>
      {filtered.length > pageSize ? (
        <div className="pe-pagination">
          <span className="pe-meta">
            {page * pageSize + 1}–
            {Math.min((page + 1) * pageSize, filtered.length)} de{" "}
            {filtered.length}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              className="pe-btn"
              disabled={busy || page === 0}
              onClick={() => setPage(page - 1)}
            >
              Anterior
            </button>
            <button
              type="button"
              className="pe-btn"
              disabled={busy || page + 1 >= pages}
              onClick={() => setPage(page + 1)}
            >
              Siguiente
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
