import { useQuery } from "@tanstack/react-query";
import type { BootstrapDto, OwnerPaceInput } from "@gastronomy/contracts";
import { Line } from "./owner-ui";

export function OwnerPace({
  data,
  scope,
  now,
}: {
  data: BootstrapDto;
  scope: string;
  now: number;
}) {
  const allowed =
    Boolean(data.cashSession) &&
    (data.currentUser.permissions.includes("reports.view") ||
      data.currentUser.permissions.includes("*"));
  const input: OwnerPaceInput = { now: new Date(now).toISOString() };
  const pace = useQuery({
    queryKey: [
      "bootstrap",
      scope,
      data.currentUser.permissions,
      "owner-pace",
      data.cashSession?.id,
      Math.floor(now / 60_000),
    ],
    queryFn: () => window.gastronomy.getOwnerPace(input),
    enabled: allowed,
    networkMode: "always",
    retry: false,
    staleTime: 60_000,
  });
  if (!allowed) return null;
  const r = pace.data;
  if (r?.status === "no-open-session") return null;
  const time =
    r?.cutoffAt &&
    new Date(r.cutoffAt).toLocaleTimeString("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  const label = "Cómo viene este turno";
  if (!r)
    return (
      <Line
        label={label}
        value="—"
        detail={
          pace.isError
            ? "No se pudo consultar el ritmo de pedidos."
            : "Consultando pedidos…"
        }
      />
    );
  if (r.status !== "ready")
    return (
      <Line
        label={label}
        value={`${r.currentOrders} pedidos`}
        detail={`Todavía no hay tres jornadas con caja comparable (hay ${r.sampleSize}).`}
      />
    );
  const delta =
    r.percent == null ? "" : ` · ${r.percent > 0 ? "+" : ""}${r.percent}%`;
  return (
    <Line
      label={<span title={r.explanation}>{label}</span>}
      value={`${r.currentOrders} vs. ${r.comparisonOrders?.toLocaleString("es-AR", { maximumFractionDigits: 1 })} pedidos${delta}`}
      detail={`Hasta las ${time}, frente al promedio de ${r.sampleSize} turnos del mismo día de la semana y en la misma franja horaria.`}
    />
  );
}
