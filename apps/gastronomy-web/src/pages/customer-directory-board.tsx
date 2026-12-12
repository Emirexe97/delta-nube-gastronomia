import { Fragment, useState, type ReactNode } from "react";
import type { CustomerDto } from "@gastronomy/contracts";
import {
  AddressBook,
  Archive,
  CaretDown,
  Eye,
  MagnifyingGlass,
  MapPin,
  PencilSimple,
  Plus,
  Receipt,
  UsersThree,
} from "@phosphor-icons/react";
import { Button, Input } from "@gastronomy/ui";
import { formatMoney } from "../lib";
import { SortHeader, type TableSort } from "../components/table-sort";
import "./customer-directory-board.css";

type Row = {
  customer: CustomerDto;
  hasDebt: boolean;
  orders: number;
  pending: number;
  paidMinor: number;
  last: string | null;
};
type Props = {
  rows: Row[];
  total: number;
  status: "ACTIVE" | "ARCHIVED";
  chooseStatus: (s: "ACTIVE" | "ARCHIVED") => void;
  query: string;
  changeQuery: (q: string) => void;
  waiting: boolean;
  searching: boolean;
  loaded: boolean;
  error: string | null;
  retry: () => void;
  range: { from: number; to: number };
  pagesTop: ReactNode;
  pagesBottom: ReactNode;
  add: () => void;
  view: (c: CustomerDto) => void;
  edit: (c: CustomerDto) => void;
  addressLabel: (label: string, index: number) => string;
  sort: TableSort;
};
const stamp = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
function Metric({
  icon,
  label,
  value,
  note,
}: {
  icon: ReactNode;
  label: string;
  value: string | number;
  note: string;
}) {
  return (
    <div className="cl-figure">
      <i aria-hidden="true">{icon}</i>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{note}</small>
      </div>
    </div>
  );
}
const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  return [words[0]?.[0], words.length > 1 ? words[words.length - 1]?.[0] : ""]
    .join("")
    .toLocaleUpperCase("es-AR");
};

export function CustomerDirectoryBoard(props: Props) {
  const { rows, total, status, query, error, range } = props;
  const [expanded, setExpanded] = useState<string | null>(null);
  const busy = props.waiting || props.searching;
  const hasTotals = props.loaded && !busy && !error;
  const setQuery = (q: string) => {
    setExpanded(null);
    props.changeQuery(q);
  };
  const setStatus = (s: Props["status"]) => {
    setExpanded(null);
    props.chooseStatus(s);
  };
  const statusText = props.waiting
    ? "Esperando para buscar…"
    : query.trim()
      ? "Buscando clientes…"
      : "Cargando clientes…";
  return (
    <div className="cl-board">
      <header className="cl-head">
        <div>
          <p className="cl-kicker">Gestión &nbsp;/&nbsp; Directorio</p>
          <h2>Clientes</h2>
          <p>
            Consultá teléfonos, direcciones de entrega y cuentas corrientes.
          </p>
        </div>
        <Button onClick={props.add}>
          <Plus size={16} weight="bold" aria-hidden="true" /> Nuevo cliente
        </Button>
      </header>
      <section className="cl-summary" aria-label="Resumen de clientes">
        <Metric
          icon={<UsersThree size={23} />}
          label={
            query.trim()
              ? "Coincidencias"
              : status === "ACTIVE"
                ? "Clientes activos"
                : "Clientes archivados"
          }
          value={hasTotals ? total : "—"}
          note={
            query.trim()
              ? "En todas las páginas"
              : status === "ACTIVE"
                ? "En el directorio activo"
                : "En el archivo"
          }
        />
        <Metric
          icon={<MapPin size={22} />}
          label="Con dirección · página"
          value={
            hasTotals
              ? rows.filter((r) => r.customer.addresses.length > 0).length
              : "—"
          }
          note="Con un domicilio guardado"
        />
        <Metric
          icon={<Receipt size={22} />}
          label="Pedidos · página"
          value={hasTotals ? rows.reduce((s, r) => s + r.orders, 0) : "—"}
          note="De los clientes que ves abajo"
        />
      </section>
      <section
        className="cl-directory"
        aria-label="Directorio de clientes"
        aria-busy={busy}
      >
        <header className="cl-panel-head">
          <div>
            <p className="cl-kicker">Agenda de contactos</p>
            <h3>
              {status === "ARCHIVED"
                ? "Directorio de archivados"
                : "Directorio de clientes"}
            </h3>
          </div>
          <AddressBook size={25} aria-hidden="true" />
        </header>
        <div className="cl-toolbar">
          <div className="cl-search" role="search">
            <MagnifyingGlass size={17} aria-hidden="true" />
            <Input
              autoFocus
              aria-label="Buscar clientes"
              placeholder="Nombre, teléfono o dirección"
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
          </div>
          <div
            className="cl-status-switch"
            role="group"
            aria-label="Estado de clientes"
          >
            <button
              type="button"
              aria-pressed={status === "ACTIVE"}
              onClick={() => setStatus("ACTIVE")}
            >
              <UsersThree size={16} aria-hidden="true" />
              Activos
            </button>
            <button
              type="button"
              aria-pressed={status === "ARCHIVED"}
              onClick={() => setStatus("ARCHIVED")}
            >
              <Archive size={16} aria-hidden="true" />
              Archivados
            </button>
          </div>
        </div>
        {error && (
          <div role="alert" className="cl-alert">
            <span>No se pudieron cargar los clientes: {error}</span>
            <Button variant="secondary" onClick={props.retry}>
              Reintentar
            </Button>
          </div>
        )}
        {props.pagesTop}
        {busy && (
          <p className="cl-message" role="status" aria-live="polite">
            {statusText}
          </p>
        )}
        {hasTotals && rows.length > 0 && (
          <div className="cl-table-wrap">
            <table
              className="cl-table"
              aria-label="Contactos, entregas y cuenta corriente"
            >
              <thead>
                <tr>
                  <SortHeader scope="col" sort={props.sort} column="name">Cliente / teléfono</SortHeader>
                  <SortHeader scope="col" sort={props.sort} column="address">Dirección principal</SortHeader>
                  <SortHeader scope="col" sort={props.sort} column="activity">Actividad</SortHeader>
                  <SortHeader scope="col" className="cl-money" sort={props.sort} column="paid">
                    Pagos en pedidos{" "}
                    <small className="cl-col-note">
                      Incluye cuenta corriente
                    </small>
                  </SortHeader>
                  <SortHeader scope="col" sort={props.sort} column="debt">Cuenta corriente</SortHeader>
                  <th scope="col" className="cl-actions-heading">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(
                  ({
                    customer: c,
                    hasDebt,
                    orders,
                    pending,
                    paidMinor,
                    last,
                  }) => {
                    const primary = c.addresses[0],
                      other = c.addresses.length - 1,
                      more = other > 0 || !!c.notes || !!primary?.notes;
                    const open = expanded === c.id;
                    const id = "cl-extra-" + c.id;
                    return (
                      <Fragment key={c.id}>
                        <tr
                          className="cl-row"
                          data-debt={hasDebt}
                          data-expanded={open}
                        >
                          <td>
                            <div className="cl-name">
                              <span className="cl-avatar" aria-hidden="true">
                                {initials(c.name)}
                              </span>
                              <div>
                                <strong>{c.name}</strong>
                                <small>{c.phone || "Sin teléfono"}</small>
                                {!c.active && (
                                  <span className="cl-archived">
                                    {c.mergedIntoCustomerId
                                      ? "Fusionado"
                                      : "Archivado"}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            {primary ? (
                              <>
                                <span className="cl-address">
                                  {primary.address}
                                </span>
                                <small>
                                  Envío: {formatMoney(primary.deliveryFeeMinor)}
                                </small>
                              </>
                            ) : (
                              <span className="cl-missing">
                                Sin dirección guardada
                              </span>
                            )}
                            {more && (
                              <button
                                type="button"
                                className="cl-more"
                                aria-expanded={open}
                                aria-controls={id}
                                aria-label={`${open ? "Ocultar" : "Ver"} direcciones y notas de ${c.name}`}
                                onClick={() => setExpanded(open ? null : c.id)}
                              >
                                {other > 0
                                  ? `+${other} ${other === 1 ? "dirección" : "direcciones"}`
                                  : "Ver nota"}
                                {other > 0 && c.notes ? " · Nota" : ""}
                                <CaretDown size={12} aria-hidden="true" />
                              </button>
                            )}
                          </td>
                          <td>
                            <strong className="cl-order-count">
                              {orders} {orders === 1 ? "pedido" : "pedidos"}
                            </strong>
                            <small className={pending ? "cl-pending" : ""}>
                              {pending
                                ? `${pending} pendiente${pending === 1 ? "" : "s"}`
                                : "Sin pendientes"}
                            </small>
                            {last && (
                              <small>
                                Último: {stamp.format(new Date(last))}
                              </small>
                            )}
                          </td>
                          <td className="cl-money">
                            <strong>{formatMoney(paidMinor)}</strong>
                          </td>
                          <td>
                            {hasDebt ? (
                              <span className="cl-debt">
                                Debe {formatMoney(c.outstandingMinor!)}
                              </span>
                            ) : (
                              <span className="cl-clear">
                                {c.outstandingMinor == null
                                  ? "Sin informar"
                                  : "Sin deuda"}
                              </span>
                            )}
                          </td>
                          <td>
                            <div className="cl-row-actions">
                              <button
                                type="button"
                                aria-label={`Ver ficha de ${c.name}`}
                                onClick={() => props.view(c)}
                              >
                                <Eye size={15} aria-hidden="true" />
                                <span>Ver ficha</span>
                              </button>
                              <button
                                type="button"
                                aria-label={`Editar ${c.name}`}
                                title="Editar cliente"
                                onClick={() => props.edit(c)}
                              >
                                <PencilSimple size={16} aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        {more && (
                          <tr id={id} hidden={!open} className="cl-extra">
                            <td colSpan={6}>
                              {open && (
                                <div className="cl-extra-grid">
                                  {c.addresses.length > 0 && (
                                    <div>
                                      <b>Direcciones de entrega</b>
                                      {c.addresses.map((a, index) => (
                                        <p key={a.id}>
                                          <strong>
                                            {props.addressLabel(a.label, index)}
                                            :
                                          </strong>{" "}
                                          {a.address} · Envío:{" "}
                                          {formatMoney(a.deliveryFeeMinor)}
                                          {a.notes && <> · {a.notes}</>}
                                        </p>
                                      ))}
                                    </div>
                                  )}
                                  {c.notes && (
                                    <div>
                                      <b>Nota del cliente</b>
                                      <p>{c.notes}</p>
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  },
                )}
              </tbody>
            </table>
          </div>
        )}
        {hasTotals && !rows.length && (
          <div className="cl-empty">
            <AddressBook size={31} aria-hidden="true" />
            <strong>
              {query.trim()
                ? "No encontramos ese cliente"
                : status === "ARCHIVED"
                  ? "No hay clientes archivados"
                  : "Todavía no hay clientes cargados"}
            </strong>
            <p>
              {query.trim()
                ? "Probá otro nombre, teléfono o dirección."
                : status === "ARCHIVED"
                  ? "Las fichas que archives aparecerán acá."
                  : "Agregá una ficha para guardar su teléfono y sus direcciones."}
            </p>
            {(status === "ACTIVE" || query.trim()) && (
              <Button variant="secondary" onClick={props.add}>
                <Plus size={15} />
                {query.trim() ? "Crearlo ahora" : "Nuevo cliente"}
              </Button>
            )}
          </div>
        )}
        {hasTotals && (
          <footer className="cl-foot">
            <span>
              {query.trim()
                ? `Resultados para “${query.trim()}”`
                : status === "ARCHIVED"
                  ? "Clientes archivados"
                  : "Directorio completo"}
            </span>
            <strong>
              {total ? `${range.from}–${range.to} de ${total}` : "0 clientes"}
            </strong>
          </footer>
        )}
        {props.pagesBottom}
      </section>
    </div>
  );
}
