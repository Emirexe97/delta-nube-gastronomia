import { useMemo, useState } from "react";
import type {
  BootstrapDto,
  DetailedReportDto,
  FinanceReportDto,
} from "@gastronomy/contracts";
import { Link } from "react-router-dom";
import { formatMoney } from "../lib";
import { rankProductSales, type ProductRankingMode } from "../product-ranking";
import { Info, Line, Metric, Panel } from "./owner-ui";
import { OwnerCosts } from "./owner-costs";

type ProductSale = DetailedReportDto["byProduct"][number];
type ProductMargin = FinanceReportDto["productMargins"][number];

export type ProductPair = { first: string; second: string; orders: number };

export function getProductPairs(
  finance?: FinanceReportDto,
  limit = 5,
): ProductPair[] {
  if (!finance?.orderMoneyDetails?.length) return [];
  const pairs = new Map<string, ProductPair>();
  for (const order of finance.orderMoneyDetails) {
    const names = [
      ...new Set(
        (order.productSales ?? [])
          .filter((line) => line.salesMinor > 0)
          .map((line) => line.productName.trim())
          .filter(Boolean),
      ),
    ]
      .sort((a, b) => a.localeCompare(b, "es"))
      .slice(0, 20);
    for (let i = 0; i < names.length; i++)
      for (let j = i + 1; j < names.length; j++) {
        const first = names[i];
        const second = names[j];
        if (!first || !second) continue;
        const key = first + "\u0000" + second;
        const pair = pairs.get(key) ?? { first, second, orders: 0 };
        pair.orders++;
        pairs.set(key, pair);
      }
  }
  return [...pairs.values()]
    .sort(
      (a, b) =>
        b.orders - a.orders ||
        a.first.localeCompare(b.first, "es") ||
        a.second.localeCompare(b.second, "es"),
    )
    .slice(0, limit);
}

export function getStockAlerts(data: BootstrapDto, sales: ProductSale[]) {
  if (!data.settings.stockEnabled) return [];
  const controlled = new Set(
    data.categories.filter((c) => c.stockControlEnabled).map((c) => c.id),
  );
  const popularNames = new Set(
    rankProductSales(sales, 5).map((row) => row.name.toLocaleLowerCase("es")),
  );
  return data.products
    .flatMap((product) => {
      const left = product.stockMinor;
      if (
        !product.active ||
        !controlled.has(product.categoryId) ||
        left == null
      )
        return [];
      const status =
        left <= 0
          ? "Agotado"
          : left <= (product.stockCriticalMinor ?? 0)
            ? "Crítico"
            : left <= (product.stockMinMinor ?? 0)
              ? "En el mínimo o por debajo"
              : null;
      return status
        ? [
            {
              product,
              status,
              popular: popularNames.has(product.name.toLocaleLowerCase("es")),
            },
          ]
        : [];
    })
    .sort(
      (a, b) =>
        Number(b.popular) - Number(a.popular) ||
        a.product.stockMinor! - b.product.stockMinor!,
    );
}

export function menuMix(margins: ProductMargin[]) {
  const known = margins.filter(
    (m) =>
      m.productId &&
      m.unknownCostSalesMinor === 0 &&
      m.salesMinor > 0 &&
      m.quantity > 0,
  );
  if (!known.length) return [];
  const meanUnits =
    known.reduce((total, m) => total + m.quantity, 0) / known.length;
  const marginRate =
    known.reduce((total, m) => total + m.grossMarginMinor, 0) /
    known.reduce((total, m) => total + m.salesMinor, 0);
  return known.map((m) => {
    const high = m.grossMarginMinor / m.salesMinor >= marginRate;
    const segment =
      known.length < 2
        ? "Sin comparación"
        : m.quantity >= meanUnits
          ? high
            ? "Estrella"
            : "Popular"
          : high
            ? "Con potencial"
            : "Para revisar";
    return { ...m, segment };
  });
}

const quantity = (value: number | null) =>
  new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 }).format(
    value ?? 0,
  );
const stockQuantity = (minor: number | null) =>
  new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 }).format(
    (minor ?? 0) / 1000,
  );

export function OwnerProducts({
  data,
  report,
  finance,
  scope,
}: {
  data: BootstrapDto;
  report: DetailedReportDto;
  finance?: FinanceReportDto;
  scope: string;
}) {
  const [rankingMode, setRankingMode] =
    useState<ProductRankingMode>("quantity");
  const ranking = rankProductSales(report.byProduct, 8, rankingMode);
  const categories = [...report.byCategory]
    .sort((a, b) => b.quantity - a.quantity || b.amountMinor - a.amountMinor)
    .slice(0, 6);
  const stockAlerts = getStockAlerts(data, report.byProduct);
  const topSeller = rankProductSales(report.byProduct, 1)[0];
  const topRevenue = rankProductSales(report.byProduct, 1, "amount")[0];
  const pairs = useMemo(() => getProductPairs(finance), [finance]);
  const marginRows = useMemo(
    () => menuMix(finance?.productMargins ?? []),
    [finance],
  );
  return (
    <div className="owner-grid">
      <div className="owner-metrics owner-full">
        <Metric
          label="Más vendido por unidades"
          value={topSeller?.name ?? "Sin datos"}
          note={
            topSeller
              ? `${quantity(topSeller.quantity)} ${topSeller.quantity === 1 ? "unidad" : "unidades"} · ${formatMoney(topSeller.amountMinor)}`
              : "Sin ventas en el período"
          }
        />
        <Metric
          label={
            report.byProduct.length >= 50
              ? "Mayor importe del top 50"
              : "Mayor importe"
          }
          value={topRevenue?.name ?? "Sin datos"}
          note={
            topRevenue
              ? formatMoney(topRevenue.amountMinor)
              : "Sin ventas en el período"
          }
        />
        <Metric
          label="Para reponer"
          value={data.settings.stockEnabled ? stockAlerts.length : "—"}
          note={
            data.settings.stockEnabled
              ? "Agotados o en nivel bajo"
              : "Control de stock desactivado"
          }
        />
      </div>
      <Panel
        title="Productos más vendidos"
        kicker={
          rankingMode === "quantity"
            ? "Ranking por unidades"
            : "Ranking por importe"
        }
      >
        <div
          className="owner-actions"
          role="group"
          aria-label="Ordenar productos"
        >
          <button
            type="button"
            aria-pressed={rankingMode === "quantity"}
            onClick={() => setRankingMode("quantity")}
          >
            Por unidades
          </button>
          <button
            type="button"
            aria-pressed={rankingMode === "amount"}
            onClick={() => setRankingMode("amount")}
          >
            Por facturación
          </button>
        </div>
        {ranking.length ? (
          ranking.map((item, i) => (
            <Line
              key={item.name}
              label={`${i + 1}. ${item.name}`}
              value={
                rankingMode === "quantity"
                  ? `${quantity(item.quantity)} u.`
                  : formatMoney(item.amountMinor)
              }
              detail={
                rankingMode === "quantity"
                  ? `${formatMoney(item.amountMinor)} en ventas`
                  : `${quantity(item.quantity)} u.`
              }
            />
          ))
        ) : (
          <Info>No hay ventas de productos en el período seleccionado.</Info>
        )}
        {report.byProduct.length >= 50 && (
          <Info>
            El informe incluye los 50 productos con más unidades. El orden por
            importe se aplica solo a esos productos.
          </Info>
        )}
      </Panel>
      <Panel title="Categorías" kicker="Ventas del período">
        {categories.length ? (
          categories.map((item) => (
            <Line
              key={item.name}
              label={item.name}
              value={`${quantity(item.quantity)} u.`}
              detail={`${formatMoney(item.amountMinor)} · ${report.salesTotalMinor > 0 ? Math.round((item.amountMinor / report.salesTotalMinor) * 100) : 0}% de la venta total`}
            />
          ))
        ) : (
          <Info>Sin ventas por categoría para mostrar.</Info>
        )}
      </Panel>
      {data.settings.stockEnabled && (
        <Panel title="Para reponer" kicker="Stock actual">
          {stockAlerts.length ? (
            stockAlerts
              .slice(0, 8)
              .map(({ product, popular, status }) => (
                <Line
                  key={product.id}
                  label={product.name}
                  value={stockQuantity(product.stockMinor) + " u."}
                  detail={
                    status + (popular ? " · Entre los 5 más vendidos" : "")
                  }
                />
              ))
          ) : (
            <Info>
              No hay faltantes registrados entre los productos con stock
              controlado.
            </Info>
          )}
          <div className="owner-actions">
            <Link to="/catalogo">Ver productos</Link>
          </div>
        </Panel>
      )}
      {finance && (
        <Panel title="Margen y popularidad" kicker="Finanzas · margen bruto"
          help={marginRows.length > 1
            ? "Se comparan productos con costos completos. Estrella: alcanza el promedio de unidades y el margen porcentual conjunto. Popular: solo unidades. Con potencial: solo margen. Para revisar: ninguno."
            : undefined}>
          {marginRows.length ? (
            marginRows
              .slice(0, 8)
              .map((m) => (
                <Line
                  key={m.productId}
                  label={m.productName}
                  value={formatMoney(m.grossMarginMinor)}
                  detail={
                    m.segment +
                    " · " +
                    quantity(m.quantity) +
                    " u. · " +
                    Math.round((m.grossMarginMinor / m.salesMinor) * 100) +
                    "% de margen"
                  }
                />
              ))
          ) : (
            <Info>Sin ventas con costo conocido para calcular el margen.</Info>
          )}
          <div className="owner-actions">
            <Link to="/finanzas">Ver costos</Link>
          </div>
        </Panel>
      )}
      {(data.currentUser.permissions.includes("*") ||
        data.currentUser.permissions.includes("purchases.manage")) && (
        <OwnerCosts scope={scope} />
      )}
      {finance && (
        <Panel title="Se venden juntos" kicker="Oportunidades de combo">
          {pairs.length ? (
            pairs.map((pair) => (
              <Line
                key={JSON.stringify([pair.first, pair.second])}
                label={`${pair.first} + ${pair.second}`}
                value={`${pair.orders} ${pair.orders === 1 ? "pedido" : "pedidos"}`}
                detail="En el mismo pedido"
              />
            ))
          ) : (
            <Info>
              No hay detalle por producto y pedido suficiente para sugerir
              combinaciones.
            </Info>
          )}
        </Panel>
      )}
    </div>
  );
}
