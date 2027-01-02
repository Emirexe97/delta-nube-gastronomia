import { useState, type ReactNode } from "react";
import type {
  BootstrapDto,
  OrderDto,
  RestaurantTableDto,
} from "@gastronomy/contracts";
import {
  ArrowUpRight,
  CreditCard,
  SquaresFour,
  UserCircle,
} from "@phosphor-icons/react";
import {
  formatElapsed,
  formatMoney,
  paymentStatusLabels,
  statusLabels,
} from "../lib";
import { bootstrapKey } from "../api";
import { useWorkspaceActive } from "@gastronomy/ui";
import { useQuery } from "@tanstack/react-query";
import { FocusedOrderActions } from "./operation-desk";
import { usePreviewIntent } from "../hooks/use-preview-intent";
import "./salon-classic-tables.css";
import { SalonCollectionInfo, SalonStateBadge, salonTableState, salonTableDescription } from "./salon-collection";

export interface SalonClassicTablesProps {
  tables: BootstrapDto["tables"];
  orders: BootstrapDto["orders"];
  canOpenTables: boolean;
  now: number;
  onOpenTable: (table: BootstrapDto["tables"][number]) => void;
  toolbar?: ReactNode;
  emptyMessage?: string;
}

function tableAriaLabel(table: RestaurantTableDto) {
  return table.currentOrderId
    ? `Abrir pedido de mesa ${table.number}`
    : `Abrir mesa ${table.number}`;
}

function orderForTable(table: RestaurantTableDto, orders: OrderDto[]) {
  if (!table.currentOrderId) return undefined;
  return orders.find((order) => order.id === table.currentOrderId);
}

export function SalonClassicTables({
  tables,
  orders,
  canOpenTables,
  now,
  onOpenTable,
  toolbar,
  emptyMessage = "No hay mesas para mostrar.",
}: SalonClassicTablesProps) {
  const workspaceActive = useWorkspaceActive();
  const [focusedTableId, setFocusedTableId] = useState<string | null>(null);
  const preview = usePreviewIntent();

  // The first occupied table is the logical fallback; pointer/keyboard focus only overrides it.
  const focusedTable =
    tables.find((table) => table.id === focusedTableId) ??
    tables.find((table) => table.currentOrderId) ??
    tables[0];
  const bootstrapOrder = focusedTable
    ? orderForTable(focusedTable, orders)
    : undefined;
  const orderId = focusedTable?.currentOrderId;
  const detailQuery = useQuery({
    queryKey: [...bootstrapKey, "salon-preview", orderId],
    queryFn: () => window.gastronomy.getOrder({ orderId: orderId! }),
    enabled: workspaceActive && Boolean(orderId) && !bootstrapOrder,
  });
  const focusedOrder =
    bootstrapOrder ??
    (detailQuery.data?.id === orderId ? detailQuery.data : undefined);
  const focusedOccupied = Boolean(focusedTable?.currentOrderId);

  return (
    <div className="salon-classic-layout">
      <section
        className="salon-classic-grid-column"
        aria-label="Mesas del salón"
      >
        {toolbar ? (
          <div className="salon-classic-toolbar">{toolbar}</div>
        ) : null}
        <div className="salon-classic-table-grid">
          {tables.map((table) => {
            const isOccupied = Boolean(table.currentOrderId);
            const isFocused = table.id === focusedTable?.id;
            return (
              <article
                key={table.id}
                data-state={salonTableState(table)}
                className={`salon-classic-card${isOccupied ? " is-occupied" : ""}${isFocused ? " is-focused" : ""}`}
                onPointerMove={() => { if (!isFocused) preview.hover(() => setFocusedTableId(table.id)); }}
                onPointerLeave={preview.cancel}
                onFocus={() => { preview.cancel(); setFocusedTableId(table.id); }}
              >
                <button
                  type="button"
                  className="salon-classic-card-action"
                  aria-label={tableAriaLabel(table)}
                  aria-description={salonTableDescription(table, now)}
                  disabled={!isOccupied && !canOpenTables}
                  onClick={() => onOpenTable(table)}
                >
                  <span className="salon-classic-card-heading">
                    <span className="salon-classic-eyebrow">Mesa</span>
                    <SalonStateBadge table={table} />
                  </span>
                  <strong className="salon-classic-number">
                    {String(table.number).padStart(2, "0")}
                  </strong>
                  {table.name && (
                    <span className="salon-classic-alias" title={table.name}>
                      {table.name}
                    </span>
                  )}
                  {isOccupied ? (
                    <span className="salon-classic-card-meta">
                      <span>
                        {table.waiterName || "Sin mozo"} ·{" "}
                        {formatElapsed(table.openedAt)}
                      </span>
                      {!table.collection && <b>{formatMoney(table.currentTotalMinor)}</b>}
                    </span>
                  ) : (
                    <span className="salon-classic-open-label">
                      Abrir mesa <ArrowUpRight size={13} aria-hidden="true" />
                    </span>
                  )}
                  <SalonCollectionInfo table={table} now={now} />
                </button>
              </article>
            );
          })}
        </div>
        {!tables.length ? (
          <p className="salon-classic-empty" role="status">
            {emptyMessage}
          </p>
        ) : null}
        <p className="salon-classic-hint">
          <SquaresFour size={15} aria-hidden="true" /> Abrí el pedido desde la
          mesa. Para una mesa libre, elegí el mozo.
        </p>
      </section>

      <aside
        data-state={focusedTable ? salonTableState(focusedTable) : "FREE"}
        className={`salon-classic-focus-panel${focusedOccupied ? " is-occupied" : ""}`}
        aria-label="Mesa en foco"
        role="region"
      >
        {focusedTable ? (
          <>
            <header className="salon-classic-focus-header">
              <span className="salon-classic-eyebrow">Mesa en foco</span>
              <div className="salon-classic-focus-title-row">
                <h2>Mesa {String(focusedTable.number).padStart(2, "0")}</h2>
                <SalonStateBadge table={focusedTable} />
              </div>
              <p>
                {focusedOrder ? (
                  <>
                    Pedido #{focusedOrder.number} ·{" "}
                    {statusLabels[focusedOrder.operationalStatus]}
                  </>
                ) : focusedOccupied ? (
                  "Pedido abierto"
                ) : (
                  "Sin pedido abierto"
                )}
              </p>
            </header>
            <footer className="salon-classic-focus-footer">
              <div>
                <span>Total de la mesa</span>
                <strong>
                  {focusedOccupied
                    ? formatMoney(
                        focusedOrder?.totalMinor ??
                          focusedTable.currentTotalMinor,
                      )
                    : "—"}
                </strong>
              </div>
              <SalonCollectionInfo table={focusedTable} now={now} />
              <button
                type="button"
                aria-label={`${focusedOccupied ? "Abrir pedido" : "Abrir mesa"} desde el detalle de la mesa ${focusedTable.number}`}
                disabled={!focusedOccupied && !canOpenTables}
                onClick={() => onOpenTable(focusedTable)}
              >
                {focusedOccupied ? (
                  <>
                    Abrir pedido <ArrowUpRight size={16} aria-hidden="true" />
                  </>
                ) : (
                  <>
                    Abrir mesa <ArrowUpRight size={16} aria-hidden="true" />
                  </>
                )}
              </button>
              {bootstrapOrder && <FocusedOrderActions order={bootstrapOrder} />}
            </footer>
            <div className="salon-classic-focus-details">
              <div>
                <span>
                  <UserCircle size={15} aria-hidden="true" /> Mozo
                </span>
                <strong>
                  {focusedOrder?.waiterName ||
                    focusedTable.waiterName ||
                    "Sin mozo"}
                </strong>
              </div>
              <div>
                <span>
                  <CreditCard size={15} aria-hidden="true" /> Pago
                </span>
                <strong>
                  {focusedOrder
                    ? paymentStatusLabels[focusedOrder.paymentStatus]
                    : "—"}
                </strong>
              </div>
            </div>
            {focusedOrder ? (
              <div className="salon-classic-consumption">
                <h3>Consumo actual</h3>
                {focusedOrder.items.length ? (
                  focusedOrder.items.map((item) => (
                    <div className="salon-classic-line" key={item.id}>
                      <span>
                        {item.quantity}× &nbsp;{item.productNameSnapshot}
                      </span>
                      <strong>{formatMoney(item.lineTotalMinor)}</strong>
                    </div>
                  ))
                ) : (
                  <p className="salon-classic-muted">Sin productos cargados.</p>
                )}
                {focusedOrder.notes ? (
                  <p className="salon-classic-notes">
                    <strong>Notas</strong>
                    {focusedOrder.notes}
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="salon-classic-consumption">
                <h3>Consumo actual</h3>
                <p className="salon-classic-muted">
                  {!focusedOccupied
                    ? "No hay un pedido abierto."
                    : detailQuery.isError
                      ? "No se pudo consultar el detalle. Abrí el pedido para revisarlo."
                      : "Cargando el consumo…"}
                </p>
              </div>
            )}
          </>
        ) : (
          <p className="salon-classic-muted">No hay mesas para mostrar.</p>
        )}
      </aside>
    </div>
  );
}
