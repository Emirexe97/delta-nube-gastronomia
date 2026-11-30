import { useMemo, type ReactNode } from "react";
import { Scales, Stack, WarningCircle } from "@phosphor-icons/react";
import type { ProductDto } from "@gastronomy/contracts";

export function CatalogOverview({
  products,
  children,
}: {
  products: ProductDto[];
  children: ReactNode;
}) {
  // Summary totals describe the entire catalog, not the filtered or mounted rows.
  const { usedCategories, tracked, empty } = useMemo(() => {
    const categories = new Set<string>();
    let tracked = 0,
      empty = 0;
    for (const product of products) {
      categories.add(product.categoryId);
      if (product.stockMinor == null) continue;
      tracked++;
      if (product.stockMinor <= 0) empty++;
    }
    return { usedCategories: categories.size, tracked, empty };
  }, [products]);

  return (
    <section className="catalog-pulse" aria-label="Resumen de todo el catálogo">
      <div className="catalog-figure">
        <span className="catalog-figure-icon" aria-hidden="true">
          <Stack size={21} />
        </span>
        <div>
          <span>Artículos en catálogo</span>
          <strong>{products.length}</strong>
          <small>
            en {usedCategories}{" "}
            {usedCategories === 1 ? "categoría" : "categorías"}
          </small>
        </div>
      </div>
      <div className="catalog-figure">
        <span className="catalog-figure-icon" aria-hidden="true">
          <Scales size={21} />
        </span>
        <div>
          <span>Con stock controlado</span>
          <strong>{tracked}</strong>
          <small>de {products.length} en catálogo</small>
        </div>
      </div>
      <div className="catalog-figure" data-warning={empty > 0}>
        <span className="catalog-figure-icon" aria-hidden="true">
          <WarningCircle size={21} />
        </span>
        <div>
          <span>Sin existencias</span>
          <strong>{empty}</strong>
          <small>{empty === 1 ? "artículo" : "artículos"} para revisar</small>
        </div>
      </div>
      {children}
    </section>
  );
}
