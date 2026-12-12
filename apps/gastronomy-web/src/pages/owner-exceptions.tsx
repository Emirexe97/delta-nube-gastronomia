import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { BootstrapDto, OwnerExceptionsDto } from "@gastronomy/contracts";
import { Link } from "react-router-dom";
import { HelpTip } from "@gastronomy/ui";
import { formatMoney } from "../lib";
import { rangeFor, rangeLabel, reportsLink, type OwnerPeriod } from "./owner-period";
import { Line, Metric, Panel } from "./owner-ui";

export function OwnerExceptions({
  data,
  scope,
  today,
}: {
  data: BootstrapDto;
  scope: string;
  today: string;
}) {
  const enabled = data.currentUser.permissions.some(
    (p) => p === "*" || p === "reports.view",
  );
  const [period, setPeriod] = useState<OwnerPeriod>("day");
  const range = rangeFor(today, period);
  const query = useQuery<OwnerExceptionsDto>({
    queryKey: [
      "bootstrap",
      "owner-exceptions",
      scope,
      data.currentUser.permissions,
      range.dateFrom,
      range.dateTo,
    ],
    enabled,
    networkMode: "always",
    retry: false,
    staleTime: 0,
    queryFn: () => window.gastronomy.getOwnerExceptions(range),
  });
  if (!enabled) return null;
  if (query.isError)
    return (
      <div role="alert">
        No se pudo consultar el reporte completo.{" "}
        <button onClick={() => void query.refetch()}>Reintentar</button>
      </div>
    );
  if (!query.data)
    return (
      <p role="status">Consultando descuentos, devoluciones y anulaciones…</p>
    );
  const report = query.data;
  const groups = [
    ["Descuentos", "Descuentos aplicados", report.discounts],
    ["Devoluciones", "Devoluciones comerciales", report.refunds],
    ["Anulaciones", "Pedidos cancelados", report.voids],
  ] as const;
  return (
    <div className="owner-grid owner-exceptions">
      <div
        className="owner-actions owner-full"
        aria-label="Período del reporte"
      >
        {(["day", "week", "month"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={period === key}
            onClick={() => setPeriod(key)}
          >
            {key === "day"
              ? "Día"
              : key === "week"
                ? "7 días"
                : "Mes comercial"}
          </button>
        ))}
        <span className="inline-flex items-center gap-1">
          {rangeLabel(range)}
          <HelpTip label="Qué incluye el período de control">
            Los totales abarcan todo el período por día comercial. Solo se incluyen descuentos del pedido.
            Las devoluciones no incluyen vueltos ni cobros deshechos. Podés consultar esos cobros en Auditoría.
          </HelpTip>
        </span>
        <Link to={reportsLink(range)}>Abrir informes del mismo período</Link>
      </div>
      {groups.map(([label, title, group]) => (
        <Panel key={label} title={title}>
          <Metric label="Cantidad" value={group.count} />
          <Metric
            label="Monto"
            value={formatMoney(group.amountMinor)}
            note={
              label === "Anulaciones" && group.count > 0
                ? "El monto puede incluir pedidos sin cobrar."
                : undefined
            }
          />
          {group.items.slice(0, 5).map((item) => (
            <Line
              key={item.id}
              label={
                <Link to={"/pedidos?ver=" + encodeURIComponent(item.orderId)}>
                  Pedido #{item.orderNumber}
                </Link>
              }
              value={formatMoney(item.amountMinor)}
              detail={[item.businessDate.split("-").reverse().join("/"), item.reason, item.detail]
                .filter(Boolean)
                .join(" · ")}
            />
          ))}
          {group.items.length > 5 && (
            <details>
              <summary>
                Ver los otros {group.items.length - 5} registros del período
              </summary>
              {group.items.slice(5).map((item) => (
                <Line
                  key={item.id}
                  label={
                    <Link
                      to={"/pedidos?ver=" + encodeURIComponent(item.orderId)}
                    >
                      Pedido #{item.orderNumber}
                    </Link>
                  }
                  value={formatMoney(item.amountMinor)}
                  detail={[item.businessDate.split("-").reverse().join("/"), item.reason, item.detail]
                    .filter(Boolean)
                    .join(" · ")}
                />
              ))}
            </details>
          )}
        </Panel>
      ))}
    </div>
  );
}
