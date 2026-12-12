import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { BootstrapDto, DetailedReportDto } from "@gastronomy/contracts";
import { countPendingCashOrders, formatMoney, typeLabels } from "../lib";
import { answerPosQuestion } from "../pos-assistant";
import { ownerReaders } from "../pos-assistant-owner";
import { availablePins, pinLimit, useOwnerPins } from "../owner-pins";
import { getStockAlerts } from "./owner-products";
import { rankProductSales } from "../product-ranking";
import { rangeLabel, reportsLink } from "./owner-period";
import { buildShiftSummary } from "./shift-summary";
import { OwnerPace } from "./owner-pace";
import { Info, Line, Panel } from "./owner-ui";

type OverviewProps = {
  data: BootstrapDto;
  now: number;
  scope: string;
  report?: DetailedReportDto;
  week?: DetailedReportDto;
};

function Favorite({
  data,
  report,
  week,
  id,
  refreshMinute,
}: Pick<OverviewProps, "data" | "report" | "week"> & {
  id: string;
  refreshMinute?: number;
}) {
  const [text, setText] = useState("");
  useEffect(() => {
    let active = true;
    setText("");
    void answerPosQuestion(id, {
      ...ownerReaders,
      data,
      getDetailedReport: async (filters) => {
        const result = id === "sales-products" ? week : report;
        if (
          !result ||
          result.filters.dateFrom !== filters.dateFrom ||
          result.filters.dateTo !== filters.dateTo
        )
          throw new Error("Informe pendiente");
        return result;
      },
      getCashSessionReport: (filters) =>
        window.gastronomy.getCashSessionReport(filters),
    })
      .then((answer) => {
        if (active) setText(answer.answer);
      })
      .catch(() => {
        if (active) setText("Sin informe disponible.");
      });
    return () => {
      active = false;
    };
  }, [data, report, week, id, refreshMinute]);
  return <p>{text || "Consultando…"}</p>;
}

export function OwnerOverview({
  data,
  scope,
  now,
  report,
  week,
}: OverviewProps) {
  const permissions = data.currentUser.permissions;
  const pins = useOwnerPins(scope, permissions);
  const available = availablePins(permissions);
  const selected = pins.ids.flatMap((id) =>
    available.filter((q) => q.id === id),
  );
  const { dispatch, tables } = buildShiftSummary(data.orders, now);
  const pending = countPendingCashOrders(data.orders, data.cashSession?.id);
  const late = dispatch.filter((item) => item.lateMinutes !== null);
  const ready = dispatch.filter((item) => item.ready);
  const critical = week ? getStockAlerts(data, week.byProduct) : [];
  const products = week ? rankProductSales(week.byProduct, 3) : [];
  const mainChannel = report?.byType.reduce<
    (typeof report.byType)[number] | undefined
  >(
    (best, row) => (!best || row.amountMinor > best.amountMinor ? row : best),
    undefined,
  );
  const differences = report?.cash.sessions.filter(
    (row) => row.status === "CLOSED" && row.differenceMinor,
  );
  return (
    <div className="owner-grid">
      <Panel title="Para revisar" kicker="En este momento">
        <OwnerPace data={data} scope={scope} now={now} />
        {mainChannel && report && report.salesTotalMinor > 0 && (
          <p className="owner-insight">
            <b>{typeLabels[mainChannel.type]}</b> concentra el{" "}
            {Math.round(
              (mainChannel.amountMinor * 100) / report.salesTotalMinor,
            )}
            % de las ventas del día.{" "}
            <Link to="/resumen?vista=ventas">Ver ventas →</Link>
          </p>
        )}
        {data.cashSession ? (
          <>
            <Line
              label="Pedidos abiertos"
              value={pending}
              detail={
                pending
                  ? "Resolvelos antes del cierre."
                  : "Sin pedidos pendientes para cerrar."
              }
            />
            {late.length > 0 && (
              <Line
                label={<Link to="/pedidos">Retiros y envíos atrasados</Link>}
                value={late.length}
                detail={"Mayor demora: " + late[0]!.lateMinutes + " min"}
              />
            )}
            {ready.length > 0 && (
              <Line label="Listos para entregar" value={ready.length} />
            )}
            {tables.length > 0 && data.settings.modules.diningRoom && (
              <Line
                label={<Link to="/salon">Mesas con saldo</Link>}
                value={formatMoney(
                  tables.reduce((s, row) => s + row.balanceMinor, 0),
                )}
                detail={tables.length + " por cobrar"}
              />
            )}
          </>
        ) : (
          <Line label="Estado de caja" value="Cerrada" />
        )}
        {!!differences?.length && (
          <Line
            label={
              <Link to="/resumen?vista=dinero">Cierres con diferencia</Link>
            }
            value={differences.length}
          />
        )}
        {!!critical.length && (
          <Line
            label={
              <Link to="/resumen?vista=productos">Productos para reponer</Link>
            }
            value={critical.length}
            detail={critical
              .slice(0, 3)
              .map(
                (row) =>
                  row.product.name +
                  (row.popular ? " (entre los más vendidos)" : ""),
              )
              .join(" · ")}
          />
        )}
        <div className="owner-actions">
          <Link to="/resumen">Ver turno</Link>
          <Link to="/caja">Ir a Caja</Link>
        </div>
      </Panel>
      {week && (
        <Panel
          title="Productos más vendidos"
          kicker="Últimos 7 días · unidades"
        >
          {products.length ? (
            <ol className="owner-ranking">
              {products.map((product, index) => (
                <li key={product.name}>
                  <div>
                    <span>{index + 1}</span>
                    <b>{product.name}</b>
                    <strong>
                      {product.quantity.toLocaleString("es-AR")} u.
                    </strong>
                  </div>
                  <div className="owner-track" aria-hidden="true">
                    <i
                      style={{
                        width:
                          (product.quantity / products[0]!.quantity) * 100 +
                          "%",
                      }}
                    />
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <Info>No hubo ventas de productos en estos siete días.</Info>
          )}
          <Info>{rangeLabel(week.filters)}</Info>
          <div className="owner-actions">
            <Link to="/resumen?vista=productos">Ver ranking</Link>
            <Link to={reportsLink(week.filters)}>Ver en Informes</Link>
          </div>
        </Panel>
      )}
      <div className="owner-full">
        <Panel title="Mis consultas" kicker="Favoritos">
          {selected.length > 0 && (
            <div className="owner-pins">
              {selected.map((item) => (
                <article key={item.id}>
                  <h4>{item.question}</h4>
                  <Favorite
                    data={data}
                    report={report}
                    week={week}
                    id={item.id}
                    refreshMinute={
                      item.id === "owner-pace"
                        ? Math.floor(now / 60000)
                        : undefined
                    }
                  />
                  <button
                    type="button"
                    onClick={() => pins.toggle(item.id)}
                    aria-label={"Quitar de Resumen: " + item.question}
                  >
                    Quitar
                  </button>
                </article>
              ))}
            </div>
          )}
          <details className="owner-config">
            <summary>
              {selected.length
                ? "Editar favoritos"
                : "Elegir consultas frecuentes"}{" "}
              · {selected.length}/{pinLimit}
            </summary>
            <Info>
              También podés fijar respuestas desde Preguntale al POS. Se
              actualizan sin usar IA.
            </Info>
            {available.map((q) => (
              <label key={q.id}>
                <input
                  type="checkbox"
                  checked={pins.ids.includes(q.id)}
                  onChange={() => pins.toggle(q.id)}
                  disabled={
                    pins.ids.length === pinLimit && !pins.ids.includes(q.id)
                  }
                />
                {q.question}
              </label>
            ))}
          </details>
          {pins.error && <p role="alert">{pins.error}</p>}
        </Panel>
      </div>
    </div>
  );
}
