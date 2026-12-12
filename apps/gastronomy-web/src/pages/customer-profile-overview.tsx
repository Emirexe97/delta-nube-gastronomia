import type {
  CustomerDto,
  CustomerProfileDto,
  OrderDto,
} from "@gastronomy/contracts";
import { Phone, CaretLeft, CaretRight } from "@phosphor-icons/react";
import { Button } from "@gastronomy/ui";
import {
  formatMoney,
  formatTime,
  paymentStatusLabels,
  statusLabels,
  typeLabels,
} from "../lib";
import { SortHeader, type TableSort } from "../components/table-sort";

export function CustomerProfileHeading({
  customer,
  titleId,
}: {
  customer: CustomerDto;
  titleId: string;
}) {
  const names = customer.name.trim().split(/\s+/);
  const initials = (
    (names[0]?.[0] ?? "") + (names.length > 1 ? (names.at(-1)?.[0] ?? "") : "")
  ).toLocaleUpperCase("es-AR");
  return (
    <div className="cpf-identity">
      <span className="cpf-avatar" aria-hidden="true">
        {initials}
      </span>
      <div className="cpf-heading-text">
        <p className="cpf-eyebrow">Clientes &nbsp;/&nbsp; Ficha de cliente</p>
        <h2 id={titleId}>
          <span className="sr-only">Ficha · </span>
          <span>{customer.name}</span>
        </h2>
        <div className="cpf-contact">
          {customer.phone ? (
            <a href={`tel:${customer.phone}`}>
              <Phone size={16} aria-hidden="true" /> {customer.phone}
            </a>
          ) : (
            <span>Sin teléfono</span>
          )}
          {customer.tags.map((tag) => (
            <span key={tag} className="cpf-tag">
              {tag}
            </span>
          ))}
        </div>
      </div>
      <span className="cpf-chip" data-active={customer.active}>
        {customer.active
          ? "Ficha activa"
          : customer.mergedIntoCustomerId
            ? "Ficha fusionada"
            : "Archivado"}
      </span>
    </div>
  );
}

export function CustomerProfileSummary({
  metrics,
}: {
  metrics?: CustomerProfileDto["metrics"];
}) {
  const figures = [
    ["Pedidos", metrics?.orderCount],
    ["Ticket promedio", metrics && formatMoney(metrics.averageTicketMinor)],
    [
      "Frecuencia",
      metrics &&
        (metrics.frequencyDays == null
          ? "Sin patrón"
          : `Cada ${metrics.frequencyDays} días`),
    ],
    ["Total histórico", metrics && formatMoney(metrics.totalSpentMinor)],
  ] as const;
  return (
    <dl className="cpf-metrics" aria-label="Actividad del cliente">
      {figures.map(([label, value]) => (
        <div className="cpf-metric" key={label}>
          <dt>{label}</dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CustomerProfileHistory({
  history,
  page,
  loading,
  unavailable,
  onPageChange,
  canRepeat,
  onRepeat,
  sort,
}: {
  history?: CustomerProfileDto["history"];
  page: number;
  loading: boolean;
  unavailable: boolean;
  onPageChange: (page: number) => void;
  canRepeat: (order: OrderDto) => boolean;
  onRepeat: (order: OrderDto) => void;
  sort: TableSort;
}) {
  const current = history?.page === page ? history : undefined;
  return (
    <section
      className="cpf-box cpf-history"
      aria-labelledby="customer-full-history-title"
      aria-busy={loading}
    >
      <header className="cpf-band">
        <h3 id="customer-full-history-title">Historial de pedidos</h3>
        {history && (
          <span className="cpf-count">
            {history.total} {history.total === 1 ? "registro" : "registros"}
          </span>
        )}
      </header>
      {!current ? (
        <p className="cpf-message" role="status">
          {unavailable ? "Historial no disponible." : "Cargando historial…"}
        </p>
      ) : current.items.length ? (
        <div className="cpf-table-wrap">
          <table aria-label="Pedidos del cliente">
            <thead>
              <tr>
                <SortHeader scope="col" sort={sort} column="number">Pedido</SortHeader>
                <SortHeader scope="col" sort={sort} column="date">Fecha y hora</SortHeader>
                <SortHeader scope="col" sort={sort} column="channel">Canal</SortHeader>
                <SortHeader scope="col" sort={sort} column="status">Estado</SortHeader>
                <SortHeader scope="col" sort={sort} column="payment">Pago</SortHeader>
                <SortHeader scope="col" sort={sort} column="total">Total</SortHeader>
              </tr>
            </thead>
            <tbody>
              {current.items.map((order) => (
                <tr key={order.id}>
                  <td>
                    <b>#{order.number}</b>
                  </td>
                  <td>
                    {new Date(order.createdAt).toLocaleDateString("es-AR")} ·{" "}
                    {formatTime(order.createdAt)}
                  </td>
                  <td>{typeLabels[order.type]}</td>
                  <td>
                    {order.lifecycleStatus === "DRAFT"
                      ? "Borrador"
                      : statusLabels[order.operationalStatus]}
                  </td>
                  <td>{paymentStatusLabels[order.paymentStatus]}</td>
                  <td className="cpf-sum">
                    <b>{formatMoney(order.totalMinor)}</b>
                    {canRepeat(order) && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => onRepeat(order)}
                      >
                        Repetir
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="cpf-message">
          Todavía no hay pedidos vinculados a esta ficha.
        </p>
      )}
      {history && history.pageCount > 1 && (
        <nav className="cpf-pagination" aria-label="Paginación del historial">
          <Button
            type="button"
            variant="secondary"
            disabled={loading || page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            <CaretLeft size={15} /> Anterior
          </Button>
          <span aria-live="polite">
            Página {history.page} de {history.pageCount}
          </span>
          <Button
            type="button"
            variant="secondary"
            disabled={loading || page >= history.pageCount}
            onClick={() => onPageChange(page + 1)}
          >
            Siguiente <CaretRight size={15} />
          </Button>
        </nav>
      )}
    </section>
  );
}
