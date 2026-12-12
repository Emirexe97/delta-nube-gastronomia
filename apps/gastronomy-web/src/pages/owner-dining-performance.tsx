import { useQuery } from "@tanstack/react-query";
import { formatMoney } from "../lib";
import { Info, Metric, Panel } from "./owner-ui";

export function OwnerDiningPerformance({
  day,
  scope,
}: {
  day: string;
  scope: string;
}) {
  const result = useQuery({
    queryKey: ["bootstrap", "owner-dining-performance", scope, day],
    queryFn: () =>
      window.gastronomy.getDiningPerformance({ from: day, to: day }),
    networkMode: "always",
    retry: false,
  });
  const r = result.data;
  const known = r?.coverage.withKnownGuests ?? 0;
  return (
    <div className="owner-dining">
      <Panel
        title="Rendimiento del salón"
        kicker="Grupos que abrieron mesa en esta jornada"
        help="El consumo por persona se calcula con descuentos, antes de señas y solo para grupos con comensales registrados. La permanencia típica es la mediana del tiempo de ocupación de las mesas."
      >
        {result.isError ? (
          <p role="alert">
            No se pudo leer el rendimiento.{" "}
            <button type="button" onClick={() => void result.refetch()}>
              Reintentar
            </button>
          </p>
        ) : !r ? (
          <p role="status">Consultando servicios de salón…</p>
        ) : (
          <>
            <div className="owner-metrics">
              <Metric
                label="Comensales registrados"
                value={known ? r.registeredGuests : "—"}
              />
              <Metric
                label="Consumo por comensal"
                value={
                  r.spendPerGuestMinor == null
                    ? "—"
                    : formatMoney(Math.round(r.spendPerGuestMinor))
                }
              />
              <Metric
                label="Permanencia típica"
                value={
                  r.medianDurationMinutes == null
                    ? "—"
                    : r.medianDurationMinutes < 1
                      ? "Menos de 1 min"
                      : Math.round(r.medianDurationMinutes) + " min"
                }
              />
            </div>
            <Info>
              {r.completedServices
                ? `Comensales cargados en ${known} de ${r.completedServices} grupos finalizados.`
                : "Todavía no hay mesas cerradas con horario de apertura y cierre."}
              {r.activeServices > 0 && ` En curso: ${r.activeServices}.`}
              {r.legacyUnknownServices > 0 &&
                ` Sin seguimiento histórico: ${r.legacyUnknownServices}.`}
            </Info>
          </>
        )}
      </Panel>
    </div>
  );
}
