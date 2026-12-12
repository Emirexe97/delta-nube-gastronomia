import type { PurchaseDto } from "@gastronomy/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { formatMoney } from "../lib";
import { Info, Line, Panel } from "./owner-ui";
import { deltaPercent } from "./owner-period";

export function costIncreases(history: PurchaseDto[]) {
  const recent = new Map<string, { name: string; prices: number[] }>();
  for (const purchase of history
    .filter((p) => !p.cancelledAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    // An invoice may contain the same product on multiple lines. Compare
    // distinct receipts, weighted by corrected quantities.
    const receipt = new Map<
      string,
      { name: string; total: number; units: number }
    >();
    for (const item of purchase.items) {
      const id = item.effectiveProductId ?? item.productId;
      if (recent.get(id)?.prices.length === 2) continue;
      const row = receipt.get(id) ?? {
        name: item.effectiveProductName ?? item.productName,
        total: 0,
        units: 0,
      };
      const units = item.effectiveQuantityMinor ?? item.quantityMinor;
      if (units <= 0) continue;
      row.total += units * (item.effectiveUnitCostMinor ?? item.unitCostMinor);
      row.units += units;
      receipt.set(id, row);
    }
    for (const [id, row] of receipt) {
      const saved = recent.get(id) ?? { name: row.name, prices: [] };
      saved.prices.push(Math.round(row.total / row.units));
      recent.set(id, saved);
    }
  }
  return Array.from(recent)
    .flatMap(
      ([
        id,
        {
          name,
          prices: [last, prior],
        },
      ]) =>
        last != null && prior != null && prior > 0 && last > prior
          ? [{ id, name, last, prior }]
          : [],
    )
    .sort((a, b) => b.last / b.prior - a.last / a.prior);
}

export function OwnerCosts({ scope }: { scope: string }) {
  const changes = useQuery({
    queryKey: ["bootstrap", "summary-purchases", scope],
    enabled: false,
    networkMode: "always",
    retry: false,
    queryFn: async () => costIncreases(await window.gastronomy.listPurchases()),
  });
  return (
    <Panel title="Aumentos de costo" kicker="Últimas dos compras por producto"
      help="Se compara el costo unitario corregido de las dos últimas compras válidas, aunque estén fuera del período de ventas.">
      <div className="owner-actions">
        <button
          type="button"
          onClick={() => void changes.refetch()}
          disabled={changes.isFetching}
        >
          {changes.isFetching
            ? "Comparando…"
            : changes.data
              ? "Actualizar comparación"
              : "Comparar costos"}
        </button>
        <Link to="/compras">Ver compras</Link>
      </div>
      {changes.isError ? (
        <Info>No se pudo consultar el historial de compras.</Info>
      ) : changes.data?.length === 0 ? (
        <Info>No se encontraron aumentos con dos compras comparables.</Info>
      ) : (
        changes.data
          ?.slice(0, 5)
          .map((row) => (
            <Line
              key={row.id}
              label={row.name}
              value={deltaPercent(row.last, row.prior)}
              detail={formatMoney(row.prior) + " → " + formatMoney(row.last)}
            />
          ))
      )}
    </Panel>
  );
}
