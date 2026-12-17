import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  BootstrapDto,
  OrderDto,
  ProductDto,
  WebOrderDraft,
} from "@gastronomy/contracts";
import { stockShortages, type StockShortage } from "@gastronomy/domain";
import { formatMoney } from "../lib";

type Props = {
  data: BootstrapDto;
  busy: boolean;
} & (
  | { mode: "local"; draft: OrderDto; onSearch(product: ProductDto): void }
  | {
      mode: "web";
      draft: WebOrderDraft;
      onChange(index: number, product: ProductDto): void;
    }
);

function shortages(
  data: BootstrapDto,
  draft: Props["draft"],
  paused?: string[],
) {
  if (!data.settings.stockEnabled) return [];
  // Keep all combo definitions when counting demand, including combos sold
  // from a separate category that has no stock control of its own.
  return stockShortages(draft, data.products, paused).filter(({ product }) =>
    data.categories.some(
      (category) =>
        category.id === product.categoryId &&
        category.active &&
        category.stockControlEnabled,
    ),
  );
}

export function StockAlternatives(props: Props) {
  const { data, draft, mode, busy } = props;
  const gaps = useMemo(
    () => shortages(data, draft),
    [data.settings.stockEnabled, data.categories, data.products, draft],
  );
  if (!gaps.length) return null;
  if (mode === "web") return <WebOptions {...props} gaps={gaps} />;
  return (
    <Options
      gaps={gaps}
      mode={mode}
      busy={busy}
      choose={(_, product) => props.onSearch(product)}
    />
  );
}

// Fetch pauses only if a pending web request actually has a shortage. Never
// advertise an unchecked option, including cached results from another visit.
function WebOptions(
  props: Extract<Props, { mode: "web" }> & { gaps: StockShortage[] },
) {
  const { data, draft, busy, onChange } = props;
  const pauses = useQuery({
    queryKey: ["web-stock-alternative-pauses"],
    queryFn: () => window.gastronomy.getWebSnoozes(),
    retry: false,
    refetchOnMount: "always",
  });
  const gaps = useMemo(
    () =>
      pauses.data?.length ? shortages(data, draft, pauses.data) : props.gaps,
    [
      props.gaps,
      pauses.data,
      draft,
      data.products,
      data.categories,
      data.settings.stockEnabled,
    ],
  );
  return (
    <Options
      gaps={gaps}
      mode="web"
      busy={busy}
      choose={onChange}
      unavailable={
        pauses.isFetching
          ? "Verificando opciones…"
          : !pauses.data || pauses.isError
            ? "No se pudieron comprobar las opciones web."
            : undefined
      }
    />
  );
}

function Options({
  gaps,
  mode,
  busy,
  choose,
  unavailable,
}: {
  gaps: StockShortage[];
  mode: Props["mode"];
  busy: boolean;
  choose(index: number, product: ProductDto): void;
  unavailable?: string;
}) {
  return (
    <section
      aria-label="Alternativas por falta de stock"
      className="mb-2 space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs leading-4 text-amber-950"
    >
      {gaps.map(({ product, index, options }) => (
        <div key={product.id}>
          <p role="status" className="font-bold">
            {product.stockMinor === 0 ? "Agotado" : "No alcanza el stock"} ·{" "}
            {product.name}
          </p>
          {unavailable || !options.length ? (
            <p>
              {unavailable ||
                "Sin otra opción con stock comprobado en esta categoría. Revisá la cantidad o quitá el producto."}
            </p>
          ) : (
            <div className="mt-1 flex flex-wrap gap-1">
              {options.map(({ product: option, unitPriceMinor }) => (
                <button
                  key={option.id}
                  type="button"
                  disabled={busy}
                  className="rounded-md border border-amber-300 bg-white px-2 py-1.5 text-left font-semibold hover:bg-amber-100 disabled:opacity-60"
                  onClick={() => choose(index, option)}
                >
                  {mode === "web" ? "Cambiar por" : "Buscar"} {option.name} ·{" "}
                  {formatMoney(unitPriceMinor)} / u.
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      {!unavailable && gaps.some((gap) => gap.options.length) && (
        <p>
          {mode === "web"
            ? "Consultá al cliente antes de cambiar. Solo se edita el borrador; revisá la nota y el total."
            : "Consultá al cliente. Buscar no cambia el pedido: si acepta, agregá la alternativa y quitá el faltante."}
        </p>
      )}
    </section>
  );
}
