import { useEffect, useRef, type ReactNode } from "react";
import type { PurchaseDto } from "@gastronomy/contracts";
import {
  CaretRight,
  FileText,
  MagnifyingGlass,
  XCircle,
  NotePencil,
  Package,
  Plus,
  Receipt,
  Wallet,
} from "@phosphor-icons/react";
import { Button } from "@gastronomy/ui";
import { formatMoney } from "../lib";
import {
  purchaseAmount,
  purchaseState,
  purchaseStatuses,
  type PurchaseStatusFilter,
} from "./purchase-history";
import "./purchase-workspace.css";

const stamp = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const dayStamp = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const qty = (n: number) =>
  (n / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 });
function Status({ doc, id }: { doc: PurchaseDto; id?: string }) {
  const state = purchaseState(doc);
  return (
    <span className="pur-status" id={id} data-status={state}>
      {state}
    </span>
  );
}
function Figure({
  icon,
  label,
  value,
  hint,
  accent = false,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint: string;
  accent?: boolean;
}) {
  return (
    <div className="pur-figure" data-accent={accent}>
      <span className="pur-icon" aria-hidden="true">
        {icon}
      </span>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
        <small>{hint}</small>
      </div>
    </div>
  );
}
type BoardProps = {
  docs: PurchaseDto[];
  count: number;
  matched: number;
  cancelled: number;
  search: string;
  statusFilter: PurchaseStatusFilter;
  changeSearch: (v: string) => void;
  changeStatus: (v: PurchaseStatusFilter) => void;
  historicCost: number;
  products: number;
  loading: boolean;
  error: string | null;
  linked: string | null;
  canCorrect: boolean;
  select: (id: string) => void;
  more: () => void;
  create: () => void;
  correctData: (p: PurchaseDto) => void;
  correctCost: (p: PurchaseDto) => void;
  correctQuantity: (p: PurchaseDto) => void;
  documentAction: (p: PurchaseDto, itemId?: string) => void;
};
export function PurchaseWorkspace(props: BoardProps) {
  const { docs, count, matched, loading, error, linked } = props;
  const filtered = Boolean(props.search.trim() || props.statusFilter);
  const searchInput = useRef<HTMLInputElement>(null);
  const clearFilters = () => {
    props.changeSearch("");
    props.changeStatus("");
    searchInput.current?.focus();
  };
  const selected = docs.find((p) => p.id === linked) ?? docs[0];
  const pending = loading || Boolean(error);
  const activeRow = useRef<HTMLButtonElement>(null);
  const focusedLink = useRef<string | null>(null);
  useEffect(() => {
    if (!linked) {
      focusedLink.current = null;
      return;
    }
    if (
      selected?.id === linked &&
      activeRow.current &&
      focusedLink.current !== linked
    ) {
      focusedLink.current = linked;
      activeRow.current.scrollIntoView({ block: "nearest" });
      activeRow.current.focus({ preventScroll: true });
    }
  }, [linked, selected?.id]);

  return (
    <>
      <header className="pur-head">
        <div>
          <p className="pur-kicker">Gestión &nbsp;/&nbsp; Inventario</p>
          <h2>Compras e ingresos</h2>
          <p className="pur-copy">
            Consultá los ingresos de mercadería, sus comprobantes y los costos
            de cada proveedor.
          </p>
        </div>
        <Button variant="secondary" onClick={props.create}>
          <Plus size={16} weight="bold" /> Registrar ingreso
        </Button>
      </header>
      <section className="pur-figures" aria-label="Resumen de compras">
        <Figure
          icon={<Receipt size={21} />}
          label="Ingresos en el historial"
          value={pending ? "—" : String(count)}
          hint="Todos los comprobantes"
        />
        <Figure
          accent
          icon={<Wallet size={21} />}
          label="Costo histórico de compras"
          value={pending ? "—" : formatMoney(props.historicCost)}
          hint="Incluye correcciones · Excluye anuladas"
        />
        <Figure
          icon={<XCircle size={21} />}
          label="Ingresos anulados"
          value={pending ? "—" : String(props.cancelled)}
          hint="No se suman al costo"
        />
        <Figure
          icon={<Package size={21} />}
          label="Productos en catálogo"
          value={String(props.products)}
          hint="Artículos del local"
        />
      </section>
      <div className="pur-layout">
        <section className="pur-list" aria-label="Historial de ingresos">
          <header className="pur-panel-head">
            <div>
              <p className="pur-kicker">Documentos</p>
              <h3>Historial de ingresos</h3>
            </div>
            <span role="status" className="pur-count">
              {pending ? "—" : matched + " de " + count}
            </span>
          </header>
          <div className="pur-filters">
            <label className="pur-find">
              <span>Buscar ingreso</span>
              <span>
                <MagnifyingGlass size={16} aria-hidden="true" />
                <input
                  ref={searchInput}
                  type="search"
                  placeholder="Proveedor o comprobante"
                  value={props.search}
                  onChange={(e) => props.changeSearch(e.target.value)}
                />
              </span>
            </label>
            <label>
              <span>Estado</span>
              <select
                value={props.statusFilter}
                onChange={(e) =>
                  props.changeStatus(e.target.value as PurchaseStatusFilter)
                }
              >
                <option value="">Todos los estados</option>
                {purchaseStatuses.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            {filtered && (
              <button
                className="pur-clear"
                type="button"
                onClick={clearFilters}
              >
                Limpiar filtros
              </button>
            )}
          </div>
          {loading ? (
            <p className="pur-empty">Cargando ingresos…</p>
          ) : error ? (
            <p className="pur-empty" role="alert">
              {error}
            </p>
          ) : docs.length === 0 ? (
            <div className="pur-empty">
              <Package size={26} />
              <p>
                {filtered
                  ? "No hay ingresos para esos filtros."
                  : "Todavía no hay ingresos registrados."}
              </p>
              <small>
                {filtered
                  ? "Probá otro proveedor, comprobante o estado."
                  : "Los comprobantes de compra confirmados aparecerán listados aquí."}
              </small>
            </div>
          ) : (
            <>
              <div className="pur-row-labels" aria-hidden="true">
                <span>Proveedor / comprobante</span>
                <span>Estado</span>
                <span>Total</span>
                <span />
              </div>
              <ul className="pur-rows">
                {docs.map((doc) => (
                  <li key={doc.id}>
                    <button
                      type="button"
                      className="pur-row"
                      aria-label={`Ver ingreso de ${doc.supplierName} · ${doc.invoiceNumber ?? "Sin comprobante"}`}
                      aria-controls="pur-selected-document"
                      aria-describedby={`pur-status-${doc.id} pur-cost-${doc.id}`}
                      aria-pressed={selected?.id === doc.id}
                      ref={selected?.id === doc.id ? activeRow : undefined}
                      onClick={() => props.select(doc.id)}
                    >
                      <span className="pur-supplier">
                        <strong>{doc.supplierName}</strong>
                        <span>
                          <span>{doc.invoiceNumber ?? "Sin comprobante"}</span>{" "}
                          · {dayStamp.format(new Date(doc.createdAt))}
                        </span>
                      </span>
                      <Status doc={doc} id={`pur-status-${doc.id}`} />
                      <strong
                        className="pur-row-cost"
                        id={`pur-cost-${doc.id}`}
                        data-cancelled={Boolean(doc.cancelledAt)}
                      >
                        {formatMoney(purchaseAmount(doc))}
                      </strong>
                      <CaretRight size={15} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              {count > 0 && (
                <footer className="pur-list-foot">
                  <span>
                    Mostrando {docs.length} de {matched}{" "}
                    {matched === 1 ? "ingreso" : "ingresos"}
                  </span>
                  {docs.length < matched ? (
                    <Button variant="secondary" onClick={props.more}>
                      Mostrar más ingresos
                    </Button>
                  ) : (
                    <span>Más recientes primero</span>
                  )}
                </footer>
              )}
            </>
          )}
        </section>
        {!pending && selected ? (
          <section
            className="pur-detail"
            aria-label="Detalle del ingreso"
            id="pur-selected-document"
          >
            <header className="pur-panel-head">
              <div>
                <p className="pur-kicker">Detalle del ingreso</p>
                <h3>{selected.supplierName}</h3>
              </div>
              <Status doc={selected} />
            </header>
            <div className="pur-detail-content">
              <dl className="pur-meta">
                <div>
                  <dt>Comprobante</dt>
                  <dd>{selected.invoiceNumber ?? "Sin comprobante"}</dd>
                </div>
                <div>
                  <dt>Fecha de ingreso</dt>
                  <dd>{stamp.format(new Date(selected.createdAt))}</dd>
                </div>
                <div>
                  <dt>Registrado por</dt>
                  <dd>{selected.createdByUserName}</dd>
                </div>
              </dl>
              <div className="pur-lines-title">
                <span>Mercadería recibida</span>
                <small>
                  {selected.items.length}{" "}
                  {selected.items.length === 1 ? "renglón" : "renglones"}
                </small>
              </div>
              <ul className="pur-items">
                {selected.items.map((item) => (
                  <li key={item.id}>
                    <div className="pur-line-top">
                      <strong>
                        {item.effectiveProductName ?? item.productName}
                      </strong>
                      <b>
                        {formatMoney(
                          item.effectiveLineTotalMinor ?? item.lineTotalMinor,
                        )}
                      </b>
                    </div>
                    <div className="pur-line-sub">
                      <span>
                        {qty(item.effectiveQuantityMinor ?? item.quantityMinor)}{" "}
                        u. ×{" "}
                        {formatMoney(
                          item.effectiveUnitCostMinor ?? item.unitCostMinor,
                        )}
                      </span>
                      {props.canCorrect && !selected.cancelledAt && (
                        <button
                          type="button"
                          onClick={() =>
                            props.documentAction(selected, item.id)
                          }
                        >
                          Corregir producto
                        </button>
                      )}
                    </div>
                    {item.effectiveProductName && (
                      <small>Producto original: {item.productName}</small>
                    )}
                    {item.effectiveQuantityMinor !== undefined && (
                      <small>
                        Cantidad original: {qty(item.quantityMinor)}
                      </small>
                    )}
                    {item.effectiveUnitCostMinor !== undefined && (
                      <small>
                        Costo corregido:{" "}
                        {formatMoney(item.effectiveUnitCostMinor)} (original:{" "}
                        {formatMoney(item.unitCostMinor)})
                      </small>
                    )}
                  </li>
                ))}
              </ul>
              <div className="pur-doc-total">
                <span>Total del comprobante</span>
                <strong>{formatMoney(purchaseAmount(selected))}</strong>
              </div>
              {selected.effectiveTotalMinor !== undefined && (
                <p className="pur-reason">
                  Original: {formatMoney(selected.totalMinor)}
                </p>
              )}
              {selected.notes && (
                <p className="pur-note">
                  <NotePencil aria-hidden="true" size={16} />
                  <span>
                    <b>Nota:</b> {selected.notes}
                  </span>
                </p>
              )}
              {selected.cancelledAt && (
                <p className="pur-reason">
                  <b>Anulada · No se suma al costo histórico.</b>
                  {selected.cancellationReason && (
                    <> {selected.cancellationReason}</>
                  )}
                </p>
              )}
            </div>
            {props.canCorrect && !selected.cancelledAt && (
              <footer className="pur-tools">
                <span className="pur-tools-label">Acciones del ingreso</span>
                <div>
                  <Button
                    variant="secondary"
                    onClick={() => props.correctData(selected)}
                  >
                    Corregir datos
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => props.correctCost(selected)}
                  >
                    Corregir costo
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => props.correctQuantity(selected)}
                  >
                    Corregir cantidad
                  </Button>
                  <Button
                    variant="secondary"
                    data-destructive
                    onClick={() => props.documentAction(selected)}
                  >
                    Anular compra
                  </Button>
                </div>
              </footer>
            )}
          </section>
        ) : (
          <section
            id="pur-selected-document"
            aria-label="Detalle del ingreso"
            className="pur-placeholder"
          >
            <FileText size={27} />
            <h3>Detalle del ingreso</h3>
            <p>
              {pending
                ? "El detalle estará disponible al cargar el historial."
                : filtered
                  ? "El detalle se muestra cuando hay un ingreso en la lista."
                  : "Al registrar un ingreso, vas a poder consultar su detalle acá."}
            </p>
          </section>
        )}
      </div>
    </>
  );
}
