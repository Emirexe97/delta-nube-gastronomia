import type { ReactNode } from "react";
import type { DetailedReportDto } from "@gastronomy/contracts";
import {
  ChartLineUp,
  ForkKnife,
  Motorcycle,
  ShoppingBag,
} from "@phosphor-icons/react";
import { formatMoney, typeLabels } from "../lib";
import { SortHeader, useTableSort } from "../components/table-sort";
import "./reports-overview.css";

export interface ReportsOverviewProps {
  report: DetailedReportDto;
  /** Caller-owned cash report section rendered below the overview. */
  cashTable: ReactNode;
}

const quantity = (value: number) =>
  new Intl.NumberFormat("es-AR", { maximumFractionDigits: 20 }).format(value);
const channelIcons = {
  DINE_IN: ForkKnife,
  TAKEAWAY: ShoppingBag,
  DELIVERY: Motorcycle,
} as const;

export function ReportsOverview({ report, cashTable }: ReportsOverviewProps) {
  const productSort = useTableSort();
  const channels = [...report.byType].sort(
    (a, b) => b.amountMinor - a.amountMinor,
  );
  const validChannelShare =
    report.salesTotalMinor > 0 && channels.every((row) => row.amountMinor >= 0);
  const products = report.byProduct.slice(0, 5).map((row, index) => ({ ...row, rank: index + 1 }));
  const sortedProducts = productSort.rows(products, { name: row => row.name, quantity: row => row.quantity, amountMinor: row => row.amountMinor });
  const paymentTotal = report.byPaymentMethod.reduce(
    (sum, row) => sum + row.amountMinor,
    0,
  );
  const validPaymentShare =
    paymentTotal > 0 &&
    report.byPaymentMethod.every((row) => row.amountMinor >= 0);

  return (
    <div className="reports-overview">
      <div className="reports-overview__top">
        <section
          className="reports-overview__sales"
          aria-labelledby="reports-sales-title"
        >
          <div className="reports-overview__sales-hero">
            <div>
              <p className="reports-overview__eyebrow">Actividad comercial</p>
              <h2 id="reports-sales-title">Ventas netas del período</h2>
              <p className="reports-overview__total">
                {formatMoney(report.salesTotalMinor)}
              </p>
              <p className="reports-overview__caption">
                Total de los canales · importes de envío incluidos
              </p>
            </div>
            <span className="reports-overview__hero-icon" aria-hidden="true">
              <ChartLineUp size={22} />
            </span>
          </div>

          <div
            className="reports-overview__metrics"
            aria-label="Indicadores de ventas"
          >
            <div>
              <span>Pedidos</span>
              <strong>{quantity(report.orderCount)}</strong>
              <small>En el período</small>
            </div>
            <div>
              <span>Ticket promedio</span>
              <strong>{formatMoney(report.averageTicketMinor)}</strong>
              <small>Por pedido</small>
            </div>
            <div>
              <span>Importes de envío</span>
              <strong>{formatMoney(report.delivery.feesMinor)}</strong>
              <small>{quantity(report.delivery.orderCount)} {report.delivery.orderCount === 1 ? "entrega" : "entregas"}</small>
            </div>
          </div>

          <section
            className="reports-overview__channels"
            aria-labelledby="reports-channels-title"
          >
            <div className="reports-overview__section-heading">
              <h3 id="reports-channels-title">Ventas por canal</h3>
              <span>Participación en la venta neta</span>
            </div>
            {channels.length ? (
              <ul className="reports-overview__channel-list">
                {channels.map((row) => {
                  const share = validChannelShare
                    ? (row.amountMinor / report.salesTotalMinor) * 100
                    : null;
                  const ChannelIcon =
                    channelIcons[row.type as keyof typeof channelIcons];
                  return (
                    <li key={row.type}>
                      <span className="reports-overview__channel-name">
                        {ChannelIcon ? (
                          <ChannelIcon size={14} aria-hidden="true" />
                        ) : null}
                        {typeLabels[row.type] ?? row.type}
                      </span>
                      <span
                        className="reports-overview__bar-track"
                        aria-hidden="true"
                      >
                        {share == null ? null : (
                          <span
                            className="reports-overview__bar-fill"
                            style={{ width: `${Math.max(0, share)}%` }}
                          />
                        )}
                      </span>
                      <span className="reports-overview__share">
                        {share == null
                          ? "—"
                          : `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 }).format(share)}%`}
                      </span>
                      <strong className="reports-overview__channel-amount">
                        {formatMoney(row.amountMinor)}
                      </strong>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="reports-overview__empty">
                No hay ventas por canal en este período.
              </p>
            )}
            {channels.length > 0 && !validChannelShare ? (
              <p className="reports-overview__basis-note">
                Sin base porcentual
              </p>
            ) : null}
          </section>
        </section>

        <div className="reports-overview__side">
          <section
            className="reports-overview__card reports-overview__products"
            aria-labelledby="reports-products-title"
          >
            <div className="reports-overview__card-heading">
              <div>
                <p className="reports-overview__eyebrow">Productos</p>
                <h2 id="reports-products-title">Productos más vendidos</h2>
              </div>
              <span>Por cantidad</span>
            </div>
            {products.length ? (
              <div className="reports-overview__table-scroll">
                <table
                  aria-label="Productos más vendidos"
                  className="reports-overview__product-table"
                >
                  <thead>
                    <tr>
                      <SortHeader scope="col" sort={productSort} column="name">Producto</SortHeader>
                      <SortHeader scope="col" sort={productSort} column="quantity">Unidades</SortHeader>
                      <SortHeader scope="col" sort={productSort} column="amountMinor">Facturación</SortHeader>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedProducts.map((row) => (
                      <tr key={row.rank}>
                        <td>
                          <span className="reports-overview__rank">
                            {String(row.rank).padStart(2, "0")}
                          </span>
                          {row.name}
                        </td>
                        <td>{quantity(row.quantity)}</td>
                        <td>{formatMoney(row.amountMinor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="reports-overview__empty">
                No hay productos vendidos en este período.
              </p>
            )}
          </section>

          <section
            className="reports-overview__card reports-overview__payments"
            aria-labelledby="reports-payments-title"
          >
            <p className="reports-overview__eyebrow">Cobros</p>
            <h2 id="reports-payments-title">Medios de pago</h2>
            {report.byPaymentMethod.length ? (
              <>
                {validPaymentShare ? (
                  <div
                    className="reports-overview__payment-bar"
                    role="img"
                    aria-label={`Distribución de ${report.byPaymentMethod.length} medios de pago`}
                  >
                    {report.byPaymentMethod.map((row) => (
                      <span
                        key={row.code}
                        style={{
                          width: `${(row.amountMinor / paymentTotal) * 100}%`,
                        }}
                        title={`${row.name}: ${formatMoney(row.amountMinor)}`}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="reports-overview__basis-note">
                    Sin base porcentual
                  </p>
                )}
                <ul className="reports-overview__payment-list">
                  {report.byPaymentMethod.map((row) => (
                    <li key={row.code}>
                      <span className="reports-overview__payment-name">
                        <i aria-hidden="true" />
                        {row.name}
                      </span>
                      <strong>{formatMoney(row.amountMinor)}</strong>
                    </li>
                  ))}
                </ul>
                {paymentTotal !== report.salesTotalMinor && (
                  <p className="reports-overview__payment-total">
                    Total registrado{" "}
                    <strong>{formatMoney(paymentTotal)}</strong>
                  </p>
                )}
              </>
            ) : (
              <p className="reports-overview__empty">
                No hay cobros registrados en este período.
              </p>
            )}
          </section>
        </div>
      </div>
      {cashTable}
    </div>
  );
}
