import { Info } from "@phosphor-icons/react";
import type { DetailedReportDto } from "@gastronomy/contracts";
import { formatMoney } from "../lib";
import { SortHeader, useTableSort } from "../components/table-sort";

const day = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
});
const hour = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const stamp = (iso: string) => {
  const time = new Date(iso);
  return (
    <time dateTime={iso} title={time.toLocaleString("es-AR")}>
      {day.format(time)} · {hour.format(time)}
    </time>
  );
};
const title = "Diferencias de caja por turno";

export function ReportsCashTable({
  cash,
}: {
  cash: DetailedReportDto["cash"];
}) {
  const sort = useTableSort();
  const sortedSessions = sort.rows(cash.sessions, {
    number: (s) => s.number,
    openedAt: (s) => s.openedAt,
    closedAt: (s) => s.closedAt,
    status: (s) => s.status === "OPEN" ? "Abierta" : "Cerrada",
    expectedAmountMinor: (s) => s.expectedAmountMinor,
    countedAmountMinor: (s) => s.status === "OPEN" ? null : s.countedAmountMinor,
    differenceMinor: (s) => s.status === "OPEN" ? null : s.differenceMinor,
  });
  return (
    <section className="reports-cash dn-card" aria-label={title}>
      <header className="reports-cash__heading">
        <div>
          <p className="reports-kicker">Control de caja</p>
          <h3>{title}</h3>
        </div>
        <div className="reports-cash__difference">
          <span>Diferencia acumulada</span>
          <strong>
            {cash.sessions.some(
              (s) => s.differenceMinor != null && s.status !== "OPEN",
            )
              ? formatMoney(cash.differencesMinor)
              : cash.sessions.length
                ? "Sin cierres"
                : "—"}
          </strong>
        </div>
      </header>
      {cash.sessions.length ? (
        <div className="overflow-x-auto">
          <table aria-label={title}>
            <thead>
              <tr>
                <SortHeader sort={sort} column="number">Turno</SortHeader>
                <SortHeader sort={sort} column="openedAt">Apertura</SortHeader>
                <SortHeader sort={sort} column="closedAt">Cierre</SortHeader>
                <SortHeader sort={sort} column="status">Estado</SortHeader>
                <SortHeader sort={sort} column="expectedAmountMinor">Esperado</SortHeader>
                <SortHeader sort={sort} column="countedAmountMinor">Contado</SortHeader>
                <SortHeader sort={sort} column="differenceMinor">Diferencia</SortHeader>
              </tr>
            </thead>
            <tbody>
              {sortedSessions.map((s) => {
                const closed = s.status !== "OPEN";
                const difference = closed ? s.differenceMinor : null;
                return (
                  <tr key={s.id}>
                    <th scope="row">Caja #{s.number}</th>
                    <td>{stamp(s.openedAt)}</td>
                    <td>{s.closedAt ? stamp(s.closedAt) : "—"}</td>
                    <td>
                      <span className="reports-cash__badge" data-open={!closed}>
                        {closed ? "Cerrada" : "Abierta"}
                      </span>
                    </td>
                    <td>{formatMoney(s.expectedAmountMinor)}</td>
                    <td>
                      {closed && s.countedAmountMinor != null
                        ? formatMoney(s.countedAmountMinor)
                        : "—"}
                    </td>
                    <td>
                      {difference == null ? (
                        <span className="reports-cash__pending">Pendiente</span>
                      ) : (
                        <strong
                          className={
                            difference === 0
                              ? undefined
                              : "reports-cash__nonzero"
                          }
                        >
                          {formatMoney(difference)}
                        </strong>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="reports-empty">Sin datos para el rango</p>
      )}
      <p className="reports-cash__foot">
        <Info aria-hidden="true" size={15} />
        Solo los turnos cerrados tienen una diferencia confirmada.
      </p>
    </section>
  );
}
