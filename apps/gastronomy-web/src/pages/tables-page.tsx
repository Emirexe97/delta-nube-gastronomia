import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useOperationTarget } from "../components/operation-desk";
import type {
  BootstrapDto,
  OrderDto,
  ProductDto,
  RestaurantTableDto,
} from "@gastronomy/contracts";

const EMPTY_ACTIVE_PRODUCTS: ProductDto[] = [];
import {
  CheckCircle,
  Clock,
  ClockCounterClockwise,
  Eye,
  Info,
  Keyboard,
  LockKey,
  MagnifyingGlass,
  Plus,
  SquaresFour,
  UserCircle,
  Trash,
  X,
} from "@phosphor-icons/react";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  Select,
  useWorkspaceActive,
} from "@gastronomy/ui";
import { bootstrapKey, useApiMutation } from "../api";
import { OrderEditor } from "../components/order-editor";
import { DiningGuestsInput, parseDiningGuests } from "../components/dining-guests";
import { TableFloorPlan } from "../components/table-floor-plan";
import { OperationDialog, OperationFooter, OperationNote, OperationSection } from "../components/operation-dialog";
import { OperationReview } from "../components/operation-review";
import {
  availabilityFilters, emptyTablesMessage, isAwaitingCollection, matchesTableAvailability,
  SalonCollectionInfo, SalonStateBadge, type TableAvailability,
} from "../components/salon-collection";
import { SalonClassicTables } from "../components/salon-classic-tables";
import { navigateSalonTabs, SalonToolbar, type SalonView } from "../components/salon-toolbar";
import "./salon-workspace.css";
import "./salon-open-table.css";
import { DelayedWaiterInbox, DelayedWaiterCount, canReviewDelayedWaiters } from "../components/delayed-waiter-inbox";
import { useDebouncedValue } from "../hooks/use-debounced-value";
import { getTopVisibleDialog } from "../hooks/use-enter-navigation";
import {
  formatMoney,
  formatTime,
  humanError,
  parseMoneyInput,
} from "../lib";
import { filterClosedTableOrders } from "../closed-tables-history";
import { cacheEnsuredTable, cacheOpenedTableOrder } from "../table-opening-cache";
import { formatServiceAge, getServiceAge, sortByOldestService } from "../salon-service";
import { useLicenseStatus } from "../hooks/use-license-status";
import { SortHeader, useTableSort } from "../components/table-sort";

type OpenTableInput = { tableId: string; waiterUserId: string; diningGuests?: number | null };
const waiterRoleLabels = {
  WAITER: "Mozo",
  MANAGER: "Supervisor",
  ADMIN: "Administrador",
} as const;

/** Both card and keyboard entry wait for the same SQLite write and patch.
 * A late result, competing opener, or unavailable narrow read reconciles instead. */
function useOpenTableMutation(callbacks: {
  onSuccess?: (order: OrderDto) => void;
  onError?: (error: Error) => void;
} = {}) {
  const client = useQueryClient();
  const snapshots = useRef(new WeakMap<OpenTableInput, BootstrapDto>());
  return useApiMutation(
    (input: OpenTableInput) => window.gastronomy.createOrder({ type: "DINE_IN", ...input }),
    {
      ...callbacks,
      onMutate: input => {
        const before = client.getQueryData<BootstrapDto>(bootstrapKey);
        if (before) snapshots.current.set(input, before);
      },
      applyBootstrapResult: async (order, input) => {
        const before = snapshots.current.get(input);
        if (!before || before !== client.getQueryData(bootstrapKey)) return false;
        const table = before.tables.find(t => t.id === input.tableId);
        const detail = await window.gastronomy.getOrderPrintState({ orderId: order.id, includeConfirmation: true });
        return cacheOpenedTableOrder(client, order, table, detail, before);
      },
    },
  );
}

export function TablesPage({ data }: { data: BootstrapDto }) {
  const license = useLicenseStatus();
  const canStartSales = license.data?.canOperate === true;
  const workspaceActive = useWorkspaceActive();
  const pageRef = useRef<HTMLDivElement>(null);
  const lastScrollTopRef = useRef<number>(0);
  const [filter, setFilter] = useState<TableAvailability>(() => {
    try {
      const stored = localStorage.getItem("gastronomy.salon.availability");
      const savedFilter = availabilityFilters.find(value => value === stored);
      if (savedFilter) return savedFilter;
      return localStorage.getItem("gastronomy.salon.onlyOccupied") === "true" ? "OCCUPIED" : "ALL";
    } catch {
      return "ALL";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("gastronomy.salon.availability", filter);
    } catch {
      // A blocked/full store must not prevent working with tables.
    }
  }, [filter]);
  const [view, setView] = useState<SalonView>(() => {
    try {
      const stored = localStorage.getItem("gastronomy.salon.view");
      return stored === "PLAN" || stored === "LIST" ? stored : "CLASSIC";
    } catch {
      return "CLASSIC";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("gastronomy.salon.view", view);
    } catch {
      // A blocked/full store must not prevent working with tables.
    }
  }, [view]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [salonTab, setSalonTab] = useState<"TABLES" | "WAITERS">("TABLES");
  const [managing, setManaging] = useState(false);
  const [manageSearch, setManageSearch] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const viewFocus = useRef(false);
  useLayoutEffect(() => {
    if (!viewFocus.current) return;
    viewFocus.current = false;
    pageRef.current?.querySelector<HTMLButtonElement>(`#salon-view-${view}`)?.focus({ preventScroll: true });
  }, [view]);
  const [selectedOrderSnapshot, setSelectedOrderSnapshot] =
    useState<OrderDto | null>(null);
  useOperationTarget("/salon", task => {
    setSalonTab("TABLES");
    setSelectedOrderSnapshot(null);
    setSelectedOrderId(task.id);
  });
  const [openingTable, setOpeningTable] = useState<RestaurantTableDto | null>(
    null,
  );
  const openingRequestPending = useRef(false);
  const [waiterUserId, setWaiterUserId] = useState("");
  const [diningGuests, setDiningGuests] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [tableMessage, setTableMessage] = useState<string | null>(null);
  const [deletingTable, setDeletingTable] = useState<RestaurantTableDto | null>(
    null,
  );
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [removedEvent, setRemovedEvent] = useState<{
    tableId: string;
    revision: number;
  } | null>(null);
  const eligibleWaiters = data.users.filter(
    (user) =>
      user.active && ["WAITER", "MANAGER", "ADMIN"].includes(user.roleCode),
  );
  const canManageTables =
    data.currentUser.permissions.includes("tables.manage") ||
    data.currentUser.permissions.includes("*");
  const canReviewWaiters = canReviewDelayedWaiters(data);
  const activeSalonTab = salonTab === "WAITERS" && canReviewWaiters ? "WAITERS" : "TABLES";

  const getScrollContainer = (): HTMLElement | null => {
    let parent = pageRef.current?.parentElement;
    while (parent) {
      const { overflowY } = window.getComputedStyle(parent);
      if (overflowY === "auto" || overflowY === "scroll") return parent;
      parent = parent.parentElement;
    }
    return null;
  };

  useEffect(() => {
    if (!workspaceActive) return;
    const container = getScrollContainer();
    if (!container) return;
    const handleScroll = () => {
      if (!selectedOrderId) {
        lastScrollTopRef.current = container.scrollTop;
      }
    };
    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => container.removeEventListener("scroll", handleScroll);
  }, [selectedOrderId, workspaceActive]);

  useEffect(() => {
    if (workspaceActive && !selectedOrderId && lastScrollTopRef.current > 0) {
      const container = getScrollContainer();
      if (container) {
        const targetScroll = lastScrollTopRef.current;
        container.scrollTop = targetScroll;
        const raf = window.requestAnimationFrame(() => {
          container.scrollTop = targetScroll;
        });
        const timer = window.setTimeout(() => {
          container.scrollTop = targetScroll;
        }, 60);
        return () => {
          window.cancelAnimationFrame(raf);
          window.clearTimeout(timer);
        };
      }
    }
  }, [selectedOrderId, workspaceActive]);

  const createOrder = useOpenTableMutation({
    onSuccess: (order: OrderDto) => {
      openingRequestPending.current = false;
      setOpeningTable(null);
      setError(null);
      setSelectedOrderId(order.id);
    },
    onError: (value) => {
      openingRequestPending.current = false;
      setError(humanError(value));
    },
  });
  const deleteTable = useApiMutation(
    (input: { tableId: string }) => window.gastronomy.deleteTable(input),
    {
      onSuccess: (_result, variables) => {
        setTableMessage("Mesa eliminada.");
        setRemovedEvent({ tableId: variables.tableId, revision: Date.now() });
        if (deletingTable?.currentOrderId === selectedOrderId)
          setSelectedOrderId(null);
        setDeletingTable(null);
        setDeleteConfirmation("");
      },
      onError: (value) => setTableMessage(humanError(value)),
    },
  );
  const markServed = useApiMutation(
    (input: { orderId: string; expectedServiceRevision: number }) =>
      window.gastronomy.markOrderServed(input),
    { onError: (value) => setError(humanError(value)) },
  );
  const tables = data.tables
    .filter((table) => table.active)
    .sort((left, right) => left.number - right.number);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!workspaceActive) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [workspaceActive]);
  const dueCount = tables.filter(isAwaitingCollection).length;
  const freeCount = tables.filter(table => !table.currentOrderId).length;
  const occupiedCount = tables.length - freeCount - dueCount;
  const pendingOrderIds = new Set<string>();
  const pendingBalance = tables.reduce((sum, table) => {
    if (!table.currentOrderId || !isAwaitingCollection(table) || pendingOrderIds.has(table.currentOrderId)) return sum;
    pendingOrderIds.add(table.currentOrderId);
    return sum + Math.max(0, table.collection?.balanceMinor ?? 0);
  }, 0);
  const visibleTables = tables.filter(table => matchesTableAvailability(table, filter));

  const requestOpen = (table: RestaurantTableDto) => {
    setError(null);
    const preferred =
      eligibleWaiters.find((user) => user.roleCode === "WAITER") ??
      eligibleWaiters.find((user) => user.id === data.currentUser.id) ??
      eligibleWaiters[0];
    setWaiterUserId(preferred?.id ?? "");
    setDiningGuests("");
    setOpeningTable(table);
  };
  const liveOpeningTable = openingTable && tables.find(t => t.id === openingTable.id);
  const openingState = !liveOpeningTable ? "No disponible" : liveOpeningTable.currentOrderId ? "Ocupada" : "Libre";
  const openingSector = liveOpeningTable && data.tableSectors.find(s => s.id === liveOpeningTable.sectorId);
  const openingBlock = !data.cashSession ? "Abrí caja para iniciar una mesa."
    : !canStartSales ? "La licencia no permite iniciar nuevas mesas."
    : openingState !== "Libre" ? "Esta mesa ya no está libre."
    : !eligibleWaiters.length ? "No hay responsables activos para asignar." : null;
  const canConfirmOpening = !openingBlock && !createOrder.isPending && eligibleWaiters.some(u => u.id === waiterUserId);
  const confirmOpening = () => {
    if (!liveOpeningTable || !canConfirmOpening || openingRequestPending.current) return;
    const guests = parseDiningGuests(diningGuests);
    if (guests === undefined) {
      setError("Ingresá un número entero entre 1 y 999, o dejalo vacío.");
      return;
    }
    // Enter and click can both submit before React renders the pending state.
    openingRequestPending.current = true;
    setError(null);
    createOrder.mutate({ tableId: liveOpeningTable.id, waiterUserId, diningGuests: guests });
  };
  const cancelOpening = () => {
    if (openingRequestPending.current || createOrder.isPending) return;
    setOpeningTable(null);
    setError(null);
  };
  const activateTable = (table: RestaurantTableDto) => {
    const container = getScrollContainer();
    if (container) {
      lastScrollTopRef.current = container.scrollTop;
    }
    table.currentOrderId
      ? setSelectedOrderId(table.currentOrderId)
      : requestOpen(table);
  };
  const requestDeleteTable = (table: RestaurantTableDto) => {
    deleteTable.reset();
    setTableMessage(null);
    setDeletingTable(table);
    setDeleteConfirmation("");
  };

  const toolbar = <SalonToolbar view={view} setView={next => {
    if (next !== view) { viewFocus.current = true; setView(next); }
  }} filter={filter} setFilter={setFilter} count={tables.length} occupied={occupiedCount} due={dueCount}
    manage={canManageTables ? () => { setManageSearch(""); setManaging(true); } : undefined} />;
  const emptyMessage = emptyTablesMessage(filter);
  const managedTables = managing ? tables.filter(table =>
    `Mesa ${table.number} ${table.name ?? ""}`.toLocaleLowerCase().includes(manageSearch.trim().toLocaleLowerCase())) : [];

  return (
    <div ref={pageRef} className="salon-workspace panel-enter mx-auto max-w-[1500px]">
      <header className="salon-heading">
        <div>
          <p className="salon-kicker">Operación &nbsp;/&nbsp; Servicio de mesas</p>
          <h2>Salón</h2>
          <div className="salon-summary" role="region" aria-label="Resumen del salón">
            <span data-state="FREE"><b>{freeCount}</b> Libres</span>
            <span data-state="OCCUPIED"><b>{occupiedCount}</b> Ocupadas</span>
            <span data-state="DUE"><b>{dueCount}</b> Por cobrar</span>
            <span className="salon-summary-balance">Saldo pendiente <b>{formatMoney(pendingBalance)}</b></span>
          </div>
        </div>
        <div className="salon-tabs" role="tablist" aria-label="Salón">
          <button id="salon-tab-mesas" aria-controls="salon-panel-mesas" type="button" role="tab" aria-selected={activeSalonTab === "TABLES"} tabIndex={activeSalonTab === "TABLES" ? 0 : -1} onKeyDown={navigateSalonTabs} onClick={() => setSalonTab("TABLES")}><SquaresFour size={16}/>Mesas</button>
          {canReviewWaiters && <button id="salon-tab-mozos" aria-controls="salon-panel-mozos" type="button" role="tab" aria-selected={activeSalonTab === "WAITERS"} tabIndex={activeSalonTab === "WAITERS" ? 0 : -1} onKeyDown={navigateSalonTabs} onClick={() => setSalonTab("WAITERS")}><UserCircle size={16}/>Mozos <DelayedWaiterCount data={data} active={workspaceActive} /></button>}
        </div>
      </header>

      {activeSalonTab === "WAITERS" ? <div id="salon-panel-mozos" role="tabpanel" aria-labelledby="salon-tab-mozos"><DelayedWaiterInbox data={data} active={workspaceActive} /></div> : <div id="salon-panel-mesas" role="tabpanel" aria-labelledby="salon-tab-mesas">

      {error && !openingTable ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700"
        >
          {error}
        </div>
      ) : null}
      {!data.cashSession ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
          Abrí caja para iniciar mesas nuevas.
        </div>
      ) : null}

      <QuickEntry
        data={data}
        isParentDialogOpen={Boolean(openingTable || deletingTable || (managing && canManageTables))}
        onOpenFullOrder={(orderId, snapshot) => {
          setSelectedOrderSnapshot(snapshot ?? null);
          setSelectedOrderId(orderId);
        }}
        removedEvent={removedEvent}
        isEditorOpen={Boolean(selectedOrderId)}
      />

      {view !== "CLASSIC" && <div className="salon-standalone-toolbar">{toolbar}</div>}
      {view === "CLASSIC" ? (
        <SalonClassicTables tables={visibleTables} orders={data.orders} now={now} canOpenTables={Boolean(data.cashSession) && canStartSales}
          onOpenTable={activateTable} toolbar={toolbar} emptyMessage={emptyMessage} />
      ) : view === "PLAN" ? (
        <TableFloorPlan
          data={data}
          tables={tables}
          availability={filter}
          now={now}
          canManageTables={canManageTables}
          onActivateTable={activateTable}
          onRequestDeleteTable={requestDeleteTable}
        />
      ) : (
        <SalonServiceList
          tables={visibleTables}
          emptyMessage={emptyMessage}
          now={now}
          orders={data.orders}
          canEditOrders={data.currentUser.permissions.includes("orders.edit") || data.currentUser.permissions.includes("*")}
          canOpenTables={Boolean(data.cashSession) && canStartSales}
          pending={markServed.isPending}
          onOpenTable={activateTable}
          onMarkServed={(orderId, expectedServiceRevision) => markServed.mutate({ orderId, expectedServiceRevision })}
        />
      )}

      <div className="salon-history">
        <button className="salon-history-toggle" type="button" aria-expanded={historyOpen} aria-controls="salon-history-content"
          aria-label={historyOpen ? "Ocultar historial" : "Ver historial"} onClick={() => setHistoryOpen(!historyOpen)}>
          <span><ClockCounterClockwise size={17} /> Historial de mesas cerradas</span>
          <span>{historyOpen ? "Ocultar historial" : "Ver historial"} <span aria-hidden="true">{historyOpen ? "⌃" : "›"}</span></span>
        </button>
        <div id="salon-history-content" hidden={!historyOpen}>
          <ClosedTablesHistorySection orders={data.orders} cashSessionId={data.cashSession?.id} onSelectOrder={setSelectedOrderId} />
        </div>
      </div>

      <OperationDialog
        open={canManageTables && managing}
        onClose={() => setManaging(false)}
        title="Administrar mesas"
        description="Buscá la mesa que querés retirar del salón. El historial se conserva."
        area="Salón"
        crumb="Organización / Mesas"
        width={680}
      >
        <div className="grid gap-3">
          <OperationSection title="Buscar en el salón">
            <Field label="Buscar mesa">
              <Input
                autoFocus
                placeholder="Número o nombre de mesa"
                value={manageSearch}
                onChange={(event) => setManageSearch(event.target.value)}
              />
            </Field>
          </OperationSection>
          <OperationSection
            title="Mesas que coinciden"
            aside={`${managedTables.length} ${managedTables.length === 1 ? "resultado" : "resultados"}`}
          >
            <ul className="max-h-72 overflow-auto">
              {managedTables.map((table) => (
                <li
                  key={table.id}
                  className="flex items-center justify-between gap-2 border-b border-slate-100 py-2"
                >
                  <div>
                    <strong>Mesa {table.number}</strong>{" "}
                    <span className="text-xs text-slate-600">
                      {table.name ? `· ${table.name} ` : ""}·{" "}
                      {table.currentOrderId ? "Ocupada" : "Libre"}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label={`Eliminar mesa ${table.number}`}
                    onClick={() => {
                      setManaging(false);
                      requestDeleteTable(table);
                    }}
                  >
                    <Trash size={15} /> Eliminar
                  </Button>
                </li>
              ))}
            </ul>
            {!managedTables.length && <p role="status">No se encontraron mesas.</p>}
          </OperationSection>
          <OperationNote>
            Seleccionar «Eliminar» abre la confirmación de esa mesa. Retirarla del salón no
            borra su historial.
          </OperationNote>
          <OperationFooter>
            <Button type="button" variant="secondary" onClick={() => setManaging(false)}>
              Cerrar
            </Button>
          </OperationFooter>
        </div>
      </OperationDialog>

      <OperationDialog
        open={Boolean(openingTable)}
        onClose={cancelOpening}
        closeDisabled={createOrder.isPending}
        area="Salón"
        crumb="Apertura"
        width={620}
        title={`Abrir mesa ${openingTable?.number ?? ""}`}
        headingBadge={openingState}
      >
        <form
          className="op-form salon-open-table"
          data-free={openingState === "Libre"}
          aria-busy={createOrder.isPending}
          onSubmit={(event) => {
            event.preventDefault();
            confirmOpening();
          }}
        >
          <OperationSection
            title="Atención de la mesa"
            aside={openingSector && `Sector: ${openingSector.name}`}
          >
            <Field label="Mozo responsable" hint="Elegí quién estará a cargo de la mesa.">
              <Select
                autoFocus
                disabled={createOrder.isPending || Boolean(openingBlock)}
                value={waiterUserId}
                onChange={(event) => setWaiterUserId(event.target.value)}
                required
              >
                {eligibleWaiters.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.fullName} · {waiterRoleLabels[user.roleCode as keyof typeof waiterRoleLabels]}
                  </option>
                ))}
              </Select>
            </Field>
          </OperationSection>
          <OperationSection title="Comensales">
            <DiningGuestsInput value={diningGuests} onChange={setDiningGuests} disabled={createOrder.isPending || Boolean(openingBlock)} />
          </OperationSection>
          {(error || openingBlock) && !createOrder.isPending ? (
            <p
              role="alert"
              className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700"
            >
              {error || openingBlock}
            </p>
          ) : null}
          <OperationFooter>
            <p className="salon-open-hint"><Info size={16} aria-hidden="true" /> Al confirmar, se crea el pedido.</p>
            <Button
              type="button"
              variant="secondary"
              onClick={cancelOpening}
              disabled={createOrder.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={!canConfirmOpening}
            >
              {createOrder.isPending ? "Abriendo…" : "Abrir mesa"}
            </Button>
          </OperationFooter>
        </form>
      </OperationDialog>

      <span hidden data-desk-page="/salon" />
      <OrderEditor
        key={selectedOrderId ?? "closed"}
        deskPage="/salon"
        data={data}
        orderId={selectedOrderId}
        fallbackOrder={selectedOrderSnapshot}
        canEditDiningGuests={data.currentUser.permissions.includes("orders.edit") || data.currentUser.permissions.includes("*")}
        onClose={() => {
          setSelectedOrderId(null);
          setSelectedOrderSnapshot(null);
        }}
      />
      <OperationDialog
        open={Boolean(deletingTable)}
        onClose={() => { if (!deleteTable.isPending) { setDeletingTable(null); setDeleteConfirmation(""); } }}
        title={`Eliminar mesa ${deletingTable?.number ?? ""}`}
        description="Se conservará el historial. Esta acción sólo elimina la mesa del salón."
        area="Salón"
        crumb="Mesas / Eliminar mesa"
        headingBadge="Acción irreversible"
      >
        <form onSubmit={(event) => { event.preventDefault(); if (deletingTable && deleteConfirmation.trim() === String(deletingTable.number)) deleteTable.mutate({ tableId: deletingTable.id }); }} className="grid gap-4">
          <OperationReview id="plano-eliminar-mesa" facts={[{ label: "Mesa", value: deletingTable ? `Mesa ${deletingTable.number}` : "—" }, { label: "Sector", value: data.tableSectors.find((sector) => sector.id === deletingTable?.sectorId)?.name ?? "—" }]}>
            <p>Escribí <strong>{deletingTable?.number}</strong> para confirmar. Si tiene consumo, pagos o impresiones, la operación será bloqueada.</p>
            <Input autoFocus value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} placeholder={`Número de mesa ${deletingTable?.number ?? ""}`} aria-label="Confirmación número de mesa" />
            {tableMessage && deleteTable.isError ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{tableMessage}</p> : null}
          </OperationReview>
          <OperationFooter>
            <Button type="button" variant="secondary" onClick={() => { setDeletingTable(null); setDeleteConfirmation(""); }} disabled={deleteTable.isPending}>Cancelar</Button>
            <Button type="submit" disabled={deleteConfirmation.trim() !== String(deletingTable?.number ?? "") || deleteTable.isPending}>{deleteTable.isPending ? "Eliminando…" : "Eliminar mesa"}</Button>
          </OperationFooter>
        </form>
      </OperationDialog>
      </div>}
    </div>
  );
}

type ServiceTrackedOrder = OrderDto & {
  servicePendingSince?: string | null;
  servedAt?: string | null;
  serviceRevision?: number;
};

function SalonServiceList({
  tables,
  emptyMessage,
  now,
  orders,
  canEditOrders,
  canOpenTables,
  pending,
  onOpenTable,
  onMarkServed,
}: {
  tables: RestaurantTableDto[];
  emptyMessage: string;
  now: number;
  orders: OrderDto[];
  canEditOrders: boolean;
  canOpenTables: boolean;
  pending: boolean;
  onOpenTable(table: RestaurantTableDto): void;
  onMarkServed(orderId: string, expectedServiceRevision: number): void;
}) {
  const sort = useTableSort();

  const rows = useMemo(() => {
    const occupied = tables.flatMap((table) => {
      if (!table.currentOrderId) return [];
      const order = orders.find((candidate) => candidate.id === table.currentOrderId);
      return order ? [{ table, order: order as ServiceTrackedOrder }] : [];
    });
    const sorted = sortByOldestService(occupied.map(({ order }) => order));
    const byOrderId = new Map(occupied.map((row) => [row.order.id, row]));
    return [
      ...sorted.flatMap((order) => {
        const row = byOrderId.get(order.id);
        return row ? [row] : [];
      }),
      ...tables
        .filter((table) => !table.currentOrderId || !occupied.some(row => row.table.id === table.id))
        .sort((a, b) => a.number - b.number)
        .map((table) => ({ table, order: null as ServiceTrackedOrder | null })),
    ];
  }, [tables, orders]);
  const sortedRows = sort.rows(rows, {
    table: (row) => row.table.number,
    order: (row) => row.order?.number ?? null,
    products: (row) => row.order?.items?.map((item) => item.productNameSnapshot).join(", ") ?? null,
    service: ({ order }) => order?.servicePendingSince && !order.servedAt
      ? now - Date.parse(order.servicePendingSince) : null,
    total: (row) => row.order ? row.table.currentTotalMinor : null,
  });

  if (!rows.length) {
    return <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">{emptyMessage}</p>;
  }

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="max-h-[620px] overflow-auto">
        <table aria-label="Mesas en lista" className="dn-table salon-service-list-table">
          <thead>
            <tr>
              <SortHeader sort={sort} column="table">Mesa</SortHeader>
              <SortHeader sort={sort} column="order">Pedido / mozo</SortHeader>
              <SortHeader sort={sort} column="products">Productos</SortHeader>
              <SortHeader sort={sort} column="service">Tiempo de servicio</SortHeader>
              <SortHeader sort={sort} column="total" className="text-right">Total</SortHeader>
              <th className="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.map(({ table, order }) => {
              const occupied = Boolean(table.currentOrderId);
              const age = order ? getServiceAge(order, now) : "neutral";
              const hasItems = Boolean(order?.items?.length);
              const canMark = Boolean(
                order && order.type === "DINE_IN" && order.lifecycleStatus === "CONFIRMED" &&
                order.operationalStatus !== "DELIVERED" &&
                order.operationalStatus !== "CANCELLED" &&
                hasItems && order.servicePendingSince && !order.servedAt &&
                canEditOrders && order.serviceRevision != null && !pending,
              );
              const color = age === "late"
                ? "bg-rose-50 text-rose-800"
                : age === "pending"
                  ? "bg-amber-50 text-amber-800"
                  : "bg-slate-50 text-slate-700";
              return (
                <tr key={table.id} className={age === "late" ? "bg-rose-50/70" : age === "pending" ? "bg-amber-50/70" : undefined}>
                  <td className="font-extrabold">
                    <span>Mesa {table.number}</span>
                    {table.name ? <p className="text-xs font-medium text-slate-600">{table.name}</p> : null}
                    <div className="mt-1"><SalonStateBadge table={table} /></div>
                  </td>
                  <td>{order ? <><strong>#{order.number}</strong><p className="text-xs text-slate-600">{table.waiterName || "Sin mozo"} · <span className="whitespace-nowrap">{formatTime(order.createdAt)}</span></p></> : <span>—</span>}</td>
                  <td>{hasItems ? <div className="space-y-0.5 text-xs">{order!.items!.map((item) => <p key={item.id}>{item.quantity}× {item.productNameSnapshot}</p>)}</div> : <span className="text-xs italic text-slate-600">{occupied ? "Sin productos" : "—"}</span>}</td>
                  <td>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${color}`}>
                      {order?.servedAt ? <CheckCircle size={13} weight="fill" /> : <Clock size={13} />}
                      {order?.servedAt
                        ? "Servido"
                        : order?.servicePendingSince
                          ? `${age === "late" ? "Demorada" : age === "pending" ? "En espera" : "En curso"} · ${formatServiceAge(order, now)}`
                          : "Sin consumo"}
                    </span>
                  </td>
                  <td className="text-right">
                    <span className="whitespace-nowrap font-mono font-bold">{occupied ? formatMoney(table.currentTotalMinor) : "—"}</span>
                    <SalonCollectionInfo table={table} now={now} />
                  </td>
                  <td className="whitespace-nowrap text-right">
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="secondary" disabled={!occupied && !canOpenTables} aria-label={occupied ? `Abrir pedido de mesa ${table.number}` : `Abrir mesa ${table.number}`} onClick={() => onOpenTable(table)}>{occupied ? "Abrir pedido" : "Abrir mesa"}</Button>
                      {order ? <Button type="button" aria-label={`Marcar servido pedido ${order.number}`} disabled={!canMark} title={!canEditOrders ? "No tenés permiso para editar pedidos" : undefined} onClick={() => onMarkServed(order.id, order.serviceRevision!)}>{pending ? "Guardando…" : "Marcar servido"}</Button> : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

type QuickStep = "TABLE" | "WAITER" | "ITEM";

function QuickEntry({
  data,
  isParentDialogOpen,
  onOpenFullOrder,
  removedEvent,
  isEditorOpen,
}: {
  data: BootstrapDto;
  isParentDialogOpen?: boolean;
  onOpenFullOrder(orderId: string, snapshot?: OrderDto): void;
  removedEvent?: { tableId: string; revision: number } | null;
  isEditorOpen?: boolean;
}) {
  const license = useLicenseStatus();
  const canStartSales = license.data?.canOperate === true;
  const queryClient = useQueryClient();
  const workspaceActive = useWorkspaceActive();
  const workspaceActiveRef = useRef(workspaceActive);
  workspaceActiveRef.current = workspaceActive;
  const [step, setStep] = useState<QuickStep>("TABLE");
  const [tableNumber, setTableNumber] = useState("");
  const [table, setTable] = useState<RestaurantTableDto | null>(null);
  const [waiterNumber, setWaiterNumber] = useState("");
  const [waiterUserId, setWaiterUserId] = useState("");
  const [order, setOrder] = useState<OrderDto | null>(null);
  const [quantity, setQuantity] = useState("");
  const [productCode, setProductCode] = useState("");
  const [productName, setProductName] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [selectedProductId, setSelectedProductId] = useState<string | null>(
    null,
  );
  const [productListOpen, setProductListOpen] = useState(false);
  const [activeProductIndex, setActiveProductIndex] = useState(0);
  const [priceAuthorizationOpen, setPriceAuthorizationOpen] = useState(false);
  const [authorizerPin, setAuthorizerPin] = useState("");
  const [priceAuthorizationError, setPriceAuthorizationError] = useState<
    string | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const tableRef = useRef<HTMLInputElement>(null);
  const waiterRef = useRef<HTMLInputElement>(null);
  const waiterNameRef = useRef<HTMLSelectElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const productNameRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const productBlurTimerRef = useRef<number | null>(null);
  const focusFrameRef = useRef<number | null>(null);
  const restoringEditorFocusRef = useRef(false);
  const tableAdvanceRef = useRef(false);
  const waiterAdvanceRef = useRef(false);
  const preferredWaiterFocusRef = useRef<"number" | "name">("number");
  const previousEditorOpenRef = useRef(false);
  const openedByQuickEntryRef = useRef(false);

  const handleOpenFullOrder = (orderId: string) => {
    openedByQuickEntryRef.current = true;
    onOpenFullOrder(orderId, order ?? undefined);
  };

  const sortedActiveProducts = useMemo(
    () =>
      data.products
        .filter((product) => product.active)
        .sort((left, right) =>
          left.name.localeCompare(right.name, "es-AR", {
            sensitivity: "base",
          }),
        ),
    [data.products],
  );
  const activeProducts =
    step !== "ITEM" ? EMPTY_ACTIVE_PRODUCTS : sortedActiveProducts;
  const eligibleWaiters = useMemo(
    () =>
      data.users
        .filter(
          (user) =>
            user.active &&
            ["WAITER", "MANAGER", "ADMIN"].includes(user.roleCode),
        )
        .sort((left, right) =>
          left.fullName.localeCompare(right.fullName, "es-AR", {
            sensitivity: "base",
          }),
        ),
    [data.users],
  );
  const normalizeSearch = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLocaleLowerCase("es-AR");
  const searchableActiveProducts = useMemo(
    () =>
      sortedActiveProducts.map((product) => ({
        product,
        name: normalizeSearch(product.name),
        code: normalizeSearch(product.code ?? ""),
      })),
    [sortedActiveProducts],
  );
  const quickCodeOptions = useMemo(() => {
    if (step !== "ITEM" || sortedActiveProducts.length === 0) return [];
    // El lector aún puede ingresar una referencia exacta, pero no la ofrecemos como código comercial.
    const codeQuery = sortedActiveProducts.length > 100 ? normalizeSearch(productCode) : "";
    const limit = sortedActiveProducts.length > 100 ? 80 : 100;
    const options: Array<{ key: string; value: string; label: string }> = [];
    for (const entry of searchableActiveProducts) {
      if (options.length >= limit) break;
      if (
        codeQuery &&
        !entry.code.includes(codeQuery) &&
        !entry.name.includes(codeQuery)
      ) {
        continue;
      }
      const { product } = entry;
      if (product.code) {
        options.push({
          key: `${product.id}-code`,
          value: product.code,
          label: product.name,
        });
      }
    }
    return options;
  }, [step, sortedActiveProducts, searchableActiveProducts, productCode]);
  const debouncedProductName = useDebouncedValue(productName);
  const productSearchPending = productName !== debouncedProductName;
  const productSuggestions = useMemo(() => {
    if (productSearchPending) return [];
    const query = normalizeSearch(debouncedProductName);
    if (!query) return activeProducts.slice(0, 8);
    return activeProducts
      .map((product) => {
        const name = normalizeSearch(product.name);
        const code = normalizeSearch(product.code ?? "");
        const id = normalizeSearch(product.id);
        const rank =
          code === query || id === query
            ? 0
            : name === query
              ? 1
              : code.startsWith(query) || id.startsWith(query)
                ? 2
                : name.startsWith(query)
                  ? 3
                  : 4;
        return {
          product,
          matches: [name, code, id].some((value) => value.includes(query)),
          rank,
        };
      })
      .filter((entry) => entry.matches)
      .sort((left, right) => left.rank - right.rank)
      .map((entry) => entry.product)
      .slice(0, 8);
  }, [activeProducts, debouncedProductName, productSearchPending]);
  const selectedProduct = activeProducts.find(
    (product) => product.id === selectedProductId,
  );
  const salonPrice = selectedProduct?.prices.find(
    (price) => price.priceListCode === "SALON",
  )?.amountMinor;
  const enteredPriceMinor = parseMoneyInput(unitPrice);
  const priceWasChanged =
    salonPrice != null &&
    enteredPriceMinor != null &&
    enteredPriceMinor !== salonPrice;

  useEffect(() => {
    if (!order) return;
    const fresh = data.orders.find((candidate) => candidate.id === order.id);
    if (fresh) setOrder(fresh);
  }, [data.orders, order?.id]);

  const focus = (ref: React.RefObject<HTMLElement | null>, restoreFlow = false) => {
    if (!workspaceActiveRef.current) return;
    // A stale waiter effect must not cancel the return to table entry.
    if (restoringEditorFocusRef.current && !restoreFlow) return;
    if (focusFrameRef.current !== null) {
      window.cancelAnimationFrame(focusFrameRef.current);
    }
    const captured = document.activeElement;
    focusFrameRef.current = window.requestAnimationFrame(() => {
      focusFrameRef.current = null;
      if (!workspaceActiveRef.current) return;
      const topDialog = getTopVisibleDialog();
      if (restoreFlow && topDialog) {
        restoringEditorFocusRef.current = false;
        return;
      }
      const target = ref.current;
      if (
        target &&
        ((restoreFlow && !topDialog) ||
          document.activeElement === captured ||
          document.activeElement === document.body ||
          document.activeElement === target)
      ) {
        target.focus({ preventScroll: true });
      }
      if (restoreFlow) restoringEditorFocusRef.current = false;
    });
  };
  useEffect(() => {
    return () => {
      restoringEditorFocusRef.current = false;
      if (focusFrameRef.current !== null) {
        window.cancelAnimationFrame(focusFrameRef.current);
      }
    };
  }, []);
  const fail = (
    message: string,
    ref?: React.RefObject<HTMLInputElement | null>,
  ) => {
    setStatus(null);
    setError(message);
    if (ref) focus(ref);
  };
  const resetLine = () => {
    setQuantity("");
    setProductCode("");
    setProductName("");
    setUnitPrice("");
    setSelectedProductId(null);
    setProductListOpen(false);
    setActiveProductIndex(0);
    setPriceAuthorizationOpen(false);
    setAuthorizerPin("");
    setPriceAuthorizationError(null);
    focus(quantityRef);
  };
  const resetFlow = () => {
    setStep("TABLE");
    setTableNumber("");
    setWaiterNumber("");
    setWaiterUserId("");
    setTable(null);
    setOrder(null);
    setError(null);
    setStatus(null);
    resetLine();
    focus(tableRef, true);
  };
  useEffect(() => {
    if (isEditorOpen && restoringEditorFocusRef.current) {
      restoringEditorFocusRef.current = false;
      if (focusFrameRef.current !== null) {
        window.cancelAnimationFrame(focusFrameRef.current);
        focusFrameRef.current = null;
      }
    }
    if (previousEditorOpenRef.current && !isEditorOpen) {
      if (openedByQuickEntryRef.current) {
        openedByQuickEntryRef.current = false;
        restoringEditorFocusRef.current = true;
        resetFlow();
      }
    }
    previousEditorOpenRef.current = Boolean(isEditorOpen);
  }, [isEditorOpen]);
  useEffect(() => {
    if (removedEvent?.tableId === table?.id) resetFlow();
  }, [removedEvent]);

  useEffect(() => {
    if (
      workspaceActive &&
      !isParentDialogOpen &&
      !isEditorOpen &&
      !priceAuthorizationOpen
    ) {
      focus(tableRef, true);
    }
  }, [workspaceActive, isParentDialogOpen, isEditorOpen, priceAuthorizationOpen]);

  useEffect(() => {
    if (!table) return;
    const currentTable = data.tables.find(
      (candidate) => candidate.id === table.id && candidate.active,
    );
    if (!currentTable) {
      resetFlow();
      return;
    }
    setTable(currentTable);
    if (!currentTable.currentOrderId) {
      if (order) {
        setOrder(null);
        setStep("WAITER");
      }
      return;
    }
    const currentOrder = data.orders.find(
      (candidate) => candidate.id === currentTable.currentOrderId,
    );
    if (currentOrder) setOrder(currentOrder);
  }, [data.orders, data.tables]);

  const ensureSnapshot = useRef<BootstrapDto>();
  const ensureTable = useApiMutation((number: number) => window.gastronomy.ensureTable({ number }), {
    onMutate: () => { ensureSnapshot.current = queryClient.getQueryData(bootstrapKey); },
    applyBootstrapResult: (table) => {
      const before = ensureSnapshot.current;
      ensureSnapshot.current = undefined;
      return Boolean(before && cacheEnsuredTable(queryClient, table, before));
    },
    onSettled: () => { ensureSnapshot.current = undefined; },
  });
  const createOrder = useOpenTableMutation();
  const addItem = useApiMutation(
    (input: Parameters<typeof window.gastronomy.addOrderItem>[0]) =>
      window.gastronomy.addOrderItem(input),
  );

  const submitTable = async () => {
    if (!canStartSales || tableAdvanceRef.current || ensureTable.isPending) return;
    tableAdvanceRef.current = true;
    if (!data.cashSession) {
      fail("Abrí caja antes de iniciar una mesa.", tableRef);
      tableAdvanceRef.current = false;
      return;
    }
    const number = Number(tableNumber);
    if (!Number.isInteger(number) || number < 1 || number > 9999) {
      fail("Ingresá un número de mesa válido (entre 1 y 9999).", tableRef);
      tableAdvanceRef.current = false;
      return;
    }
    try {
      const existed = data.tables.some(
        (candidate) => candidate.number === number,
      );
      const resolved = await ensureTable.mutateAsync(number);
      setTable(resolved);
      setError(null);
      if (resolved.currentOrderId) {
        // mutateAsync has reconciled any conflict. Read the latest cache, not
        // the snapshot captured by the keypress before ensureTable finished.
        const currentOrder = queryClient.getQueryData<BootstrapDto>(bootstrapKey)?.orders.find(
          candidate => candidate.id === resolved.currentOrderId && candidate.tableId === resolved.id,
        );
        if (!currentOrder) {
          fail(
            "La mesa tiene un pedido abierto que no se pudo cargar.",
            tableRef,
          );
          tableAdvanceRef.current = false;
          return;
        }
        openedByQuickEntryRef.current = true;
        onOpenFullOrder(currentOrder.id, currentOrder);
        resetFlow();
        return;
      }
      setStatus(existed ? `Mesa ${number} lista` : `Mesa ${number} creada`);
      setStep("WAITER");
    } catch (value) {
      fail(humanError(value), tableRef);
    } finally {
      tableAdvanceRef.current = false;
    }
  };

  const submitWaiter = async () => {
    if (!table) return;
    if (waiterAdvanceRef.current || createOrder.isPending) return;
    const number = Number(waiterNumber);
    const waiter = eligibleWaiters.find(
      (user) =>
        user.id === waiterUserId && user.staffNumber === number && user.active,
    );
    if (!waiter) {
      fail(
        `No existe un mozo activo con el número ${waiterNumber || "ingresado"}.`,
        waiterRef,
      );
      return;
    }
    if (order) {
      if (order.waiterUserId !== waiter.id) {
        resetFlow();
        fail("Otro mozo abrió esta mesa. Volvé a ingresar el número para consultar su pedido.", tableRef);
        return;
      }
      openedByQuickEntryRef.current = true;
      onOpenFullOrder(order.id, order);
      resetFlow();
      return;
    }
    waiterAdvanceRef.current = true;
    try {
      const created = await createOrder.mutateAsync({
        tableId: table.id,
        waiterUserId: waiter.id,
      });
      openedByQuickEntryRef.current = true;
      onOpenFullOrder(created.id, created);
      resetFlow();
    } catch (value) {
      const occupied = queryClient.getQueryData<BootstrapDto>(bootstrapKey)?.tables
        .some(t => t.id === table.id && t.currentOrderId);
      if (occupied) resetFlow();
      fail(humanError(value), occupied ? tableRef : waiterRef);
    } finally {
      waiterAdvanceRef.current = false;
    }
  };

  const tableNumberIsValid = Boolean(
    data.cashSession &&
    /^\d+$/.test(tableNumber) &&
    Number(tableNumber) >= 1 &&
    Number(tableNumber) <= 9999,
  );
  const resolveTableForMouse = () => {
    if (step === "TABLE" && tableNumberIsValid) void submitTable();
  };

  const cancelWaiterGuidance = () => {
    // Editing the waiter supersedes guidance queued for the previous value.
    if (focusFrameRef.current !== null && !restoringEditorFocusRef.current) {
      window.cancelAnimationFrame(focusFrameRef.current);
      focusFrameRef.current = null;
    }
  };
  const changeWaiterNumber = (value: string) => {
    cancelWaiterGuidance();
    const digits = value.replace(/\D/g, "");
    const waiter = eligibleWaiters.find(
      (candidate) => candidate.staffNumber === Number(digits),
    );
    setWaiterNumber(digits);
    setWaiterUserId(waiter?.id ?? "");
    setError(null);
  };

  const changeWaiterName = (userId: string) => {
    cancelWaiterGuidance();
    const waiter = eligibleWaiters.find((candidate) => candidate.id === userId);
    setWaiterUserId(userId);
    setWaiterNumber(waiter ? String(waiter.staffNumber) : "");
    setError(null);
  };

  const matchCode = (value: string) => {
    const normalized = value.trim().toLocaleLowerCase("es-AR");
    if (!normalized) return undefined;
    return activeProducts.find(
      (product) =>
        product.code?.toLocaleLowerCase("es-AR") === normalized ||
        product.id.toLocaleLowerCase("es-AR") === normalized,
    );
  };
  const matchName = (value: string) => {
    const normalized = normalizeSearch(value);
    return activeProducts.find(
      (product) => normalizeSearch(product.name) === normalized,
    );
  };
  const editablePrice = (amountMinor: number) =>
    (amountMinor / 100).toLocaleString("es-AR", {
      useGrouping: false,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    });
  const priceForProduct = (product: BootstrapDto["products"][number]) =>
    product.prices.find((price) => price.priceListCode === "SALON")
      ?.amountMinor;
  const setProductPrice = (product: BootstrapDto["products"][number]) => {
    const price = priceForProduct(product);
    setUnitPrice(price == null ? "" : editablePrice(price));
  };
  const chooseProduct = (product: BootstrapDto["products"][number]) => {
    setSelectedProductId(product.id);
    setProductCode(product.code ?? "");
    setProductName(product.name);
    setProductPrice(product);
    setError(null);
  };
  const previewProduct = (product: BootstrapDto["products"][number]) => {
    setSelectedProductId(product.id);
    setProductCode(product.code ?? "");
    setProductPrice(product);
    setError(null);
  };
  const changeCode = (value: string) => {
    setProductCode(value);
    const product = matchCode(value);
    if (product) chooseProduct(product);
    else {
      setSelectedProductId(null);
      setProductName("");
      setUnitPrice("");
    }
  };
  const changeName = (value: string) => {
    setProductName(value);
    setActiveProductIndex(0);
    setProductListOpen(true);
    setSelectedProductId(null);
    setProductCode("");
    setUnitPrice("");
  };

  useEffect(() => {
    if (!productListOpen || productSearchPending) return;
    const product = productSuggestions[0];
    setActiveProductIndex(0);
    if (product && debouncedProductName.trim()) previewProduct(product);
  }, [
    debouncedProductName,
    productListOpen,
    productSearchPending,
    productSuggestions,
  ]);

  const performAdd = async (
    product: BootstrapDto["products"][number],
    parsedQuantity: number,
    manualPriceMinor?: number,
    pin?: string,
  ) => {
    if (!order) return;
    try {
      const updated = await addItem.mutateAsync({
        orderId: order.id,
        productId: product.id,
        quantity: parsedQuantity,
        ...(manualPriceMinor == null
          ? {}
          : {
              unitPriceMinorOverride: manualPriceMinor,
              authorizerPin: pin,
            }),
      });
      setOrder(updated);
      setError(null);
      setPriceAuthorizationError(null);
      setStatus(
        manualPriceMinor == null
          ? `${parsedQuantity} × ${product.name} agregado`
          : `${parsedQuantity} × ${product.name} agregado con precio autorizado`,
      );
      resetLine();
    } catch (value) {
      const message = humanError(value);
      if (manualPriceMinor != null) {
        setPriceAuthorizationError(message);
        return;
      }
      fail(message, codeRef);
    }
  };

  const submitItem = async () => {
    if (!order || busy) return;
    const parsedQuantity = Number(quantity);
    if (!Number.isInteger(parsedQuantity) || parsedQuantity <= 0) {
      fail("Ingresá una cantidad entera mayor que cero.", quantityRef);
      return;
    }
    const product =
      selectedProduct ?? matchCode(productCode) ?? matchName(productName);
    if (!product) {
      fail("No existe un producto con ese código o nombre.", codeRef);
      return;
    }
    const catalogPrice = priceForProduct(product);
    if (catalogPrice == null) {
      fail("El producto no tiene un precio de salón configurado.", priceRef);
      return;
    }
    const parsedPrice = parseMoneyInput(unitPrice);
    if (parsedPrice == null) {
      fail("Ingresá un precio válido.", priceRef);
      return;
    }
    if (parsedPrice !== catalogPrice) {
      setPriceAuthorizationError(null);
      setAuthorizerPin("");
      setPriceAuthorizationOpen(true);
      return;
    }
    await performAdd(product, parsedQuantity);
  };

  const cancelPriceOverride = () => {
    setPriceAuthorizationOpen(false);
    setAuthorizerPin("");
    setPriceAuthorizationError(null);
    if (salonPrice != null) setUnitPrice(editablePrice(salonPrice));
    focus(priceRef);
  };

  const confirmPriceOverride = async () => {
    const parsedQuantity = Number(quantity);
    const product =
      selectedProduct ?? matchCode(productCode) ?? matchName(productName);
    const parsedPrice = parseMoneyInput(unitPrice);
    if (
      !product ||
      !Number.isInteger(parsedQuantity) ||
      parsedQuantity <= 0 ||
      parsedPrice == null
    ) {
      setPriceAuthorizationError(
        "No se pudo conservar el producto, la cantidad o el precio. Volvé y revisalos.",
      );
      return;
    }
    if (!/^\d{4,8}$/.test(authorizerPin)) {
      setPriceAuthorizationError("Ingresá un PIN válido de 4 a 8 dígitos.");
      return;
    }
    await performAdd(product, parsedQuantity, parsedPrice, authorizerPin);
  };

  const itemCount =
    order?.items.reduce((total, item) => total + item.quantity, 0) ?? 0;
  const busy =
    ensureTable.isPending || createOrder.isPending || addItem.isPending;
  const waiterFieldsEnabled =
    !busy && (step === "WAITER" || (step === "TABLE" && tableNumberIsValid));
  // Keep the first interaction deliberately small: the waiter fields become
  // visible as soon as a table number is being entered, without changing the
  // keyboard flow or removing any accessible controls.
  const showWaiterFields = step !== "TABLE" || Boolean(tableNumber);
  useEffect(() => {
    if (step !== "WAITER" || busy || !table) return;
    // Async table readiness must not restart a step the user already entered.
    if (
      document.activeElement === waiterRef.current ||
      document.activeElement === waiterNameRef.current
    ) return;
    focus(
      preferredWaiterFocusRef.current === "name" ? waiterNameRef : waiterRef,
    );
    preferredWaiterFocusRef.current = "number";
  }, [busy, step, table?.id]);

  return (
    <>
      <Card className="salon-quick overflow-hidden border-brand-200 shadow-sm" data-compact={!showWaiterFields || undefined}>
        <div className="salon-quick-head flex flex-wrap items-center gap-2 border-b border-brand-100 bg-white px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
              <Keyboard size={17} weight="bold" />
            </div>
            <h3 className="whitespace-nowrap text-sm font-extrabold text-slate-900">
              Carga rápida por teclado
            </h3>
          </div>
          <span className="salon-quick-hint hidden text-xs font-medium text-slate-600 sm:inline">
            {step === "TABLE" ? "Ingresá el número y presioná Enter" : "Enter avanza · Shift+Enter retrocede"}
          </span>
          <div className="salon-quick-steps ml-auto flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide">
            {(["TABLE", "WAITER", "ITEM"] as const).map((value, index) => (
              <span
                key={value}
                className={`rounded-full border px-2 py-1 ${step === value ? "border-brand-700 bg-brand-700 text-white" : "border-slate-200 bg-slate-50 text-slate-500"}`}
              >
                {index + 1} ·{" "}
                {value === "TABLE"
                  ? "Mesa"
                  : value === "WAITER"
                    ? "Mozo"
                    : "Productos"}
              </span>
            ))}
          </div>
        </div>

        <div className="salon-quick-body p-3">
          <form
            data-navigation-autosave="true"
            onSubmit={(event) => {
              event.preventDefault();
              if (step === "TABLE") void submitTable();
              if (step === "WAITER") void submitWaiter();
            }}
            className={`grid max-w-5xl grid-cols-1 items-end gap-2 transition-[grid-template-columns] sm:grid-cols-12 ${step === "TABLE" && !tableNumber ? "sm:max-w-xl" : ""}`}
          >
            <Field label="Número de mesa" className={step === "TABLE" && !tableNumber ? "sm:col-span-8" : "sm:col-span-2"}>
              <Input
                id="salon-quick-table-number"
                className="h-9"
                ref={tableRef}
                autoFocus
                inputMode="numeric"
                value={tableNumber}
                disabled={busy}
                onChange={(event) => {
                  // Typing a new table supersedes the previous editor's return.
                  restoringEditorFocusRef.current = false;
                  cancelWaiterGuidance();
                  const next = event.target.value.replace(/\D/g, "");
                  if (next !== tableNumber) {
                    setTable(null);
                    setOrder(null);
                    setWaiterNumber("");
                    setWaiterUserId("");
                    setQuantity("");
                    setProductCode("");
                    setProductName("");
                    setUnitPrice("");
                    setSelectedProductId(null);
                    setProductListOpen(false);
                  }
                  setTableNumber(next);
                  if (step !== "TABLE") {
                    setStep("TABLE");
                  }
                  setError(null);
                  setStatus(null);
                }}
                onKeyDown={(event) => {
                  if (
                    (event.key === "Enter" || event.key === "Tab") &&
                    !event.shiftKey
                  ) {
                    event.preventDefault();
                    void submitTable();
                  } else if (event.key === "Enter" && event.shiftKey) {
                    event.preventDefault();
                  }
                }}
                placeholder={showWaiterFields ? "Ej.: 12" : "Número de mesa"}
              />
            </Field>
            <Field label="Número de mozo" className={`${showWaiterFields ? "" : "hidden"} sm:col-span-2`}>
              <Input
                className="h-9"
                ref={waiterRef}
                inputMode="numeric"
                value={waiterNumber}
                disabled={busy || (!waiterFieldsEnabled && !order)}
                readOnly={Boolean(order)}
                aria-readonly={order ? "true" : undefined}
                onChange={(event) => changeWaiterNumber(event.target.value)}
                onMouseDown={() => {
                  preferredWaiterFocusRef.current = "number";
                  resolveTableForMouse();
                }}
                onFocus={resolveTableForMouse}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    focus(waiterNameRef);
                  } else if (event.key === "Enter" && event.shiftKey) {
                    event.preventDefault();
                    setStep("TABLE");
                    focus(tableRef);
                  }
                }}
                placeholder="Ej.: 2"
              />
            </Field>
            <Field label="Nombre de mozo" className={`${showWaiterFields ? "" : "hidden"} sm:col-span-5`}>
              <Select
                className="h-9"
                ref={waiterNameRef}
                value={waiterUserId}
                disabled={busy || (!waiterFieldsEnabled && !order)}
                aria-readonly={order ? "true" : undefined}
                onMouseDown={() => {
                  preferredWaiterFocusRef.current = "name";
                  resolveTableForMouse();
                }}
                onFocus={resolveTableForMouse}
                onChange={(event) => {
                  if (!order) changeWaiterName(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (
                    (event.key === "Enter" || event.key === "Tab") &&
                    !event.shiftKey
                  ) {
                    event.preventDefault();
                    void submitWaiter();
                  } else if (event.key === "Enter" && event.shiftKey) {
                    event.preventDefault();
                    focus(waiterRef);
                  }
                }}
              >
                <option value="">Seleccioná un mozo</option>
                {eligibleWaiters.map((waiter) => (
                  <option key={waiter.id} value={waiter.id}>
                    {waiter.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            {step === "WAITER" ? (
              <Button
                type="button"
                variant="secondary"
                className="h-9 w-full sm:col-span-3"
                disabled={!waiterUserId || busy || !canStartSales}
                onClick={() => void submitWaiter()}
              >
                Abrir mesa
              </Button>
            ) : step === "ITEM" ? (
              <Button
                type="button"
                variant="ghost"
                className="h-9 w-full sm:col-span-3"
                onClick={resetFlow}
              >
                Nueva mesa
              </Button>
            ) : step === "TABLE" ? (
              <Button
                type="button"
                variant="secondary"
                className="salon-quick-next h-9 w-full sm:col-span-3"
                aria-label="Continuar"
                disabled={!tableNumberIsValid || busy}
                onClick={() => void submitTable()}
              >
                <span className="salon-quick-next-label">Continuar</span><span className="salon-quick-enter" aria-hidden="true">↵</span>
              </Button>
            ) : null}
          </form>

          {step === "ITEM" && order ? (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs">
                <span className="font-bold text-slate-700">
                  Mesa {table?.number ?? order.tableNumber} · Pedido #
                  {order.number} · {order.waiterName || "Mozo asignado"}
                </span>
                <div className="flex items-center gap-3">
                  <span className="whitespace-nowrap text-slate-600">
                    {itemCount} unidades ·{" "}
                    <strong className="text-brand-700">
                      {formatMoney(order.totalMinor)}
                    </strong>
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-8 px-2.5 text-xs whitespace-nowrap shrink-0"
                    onClick={() => handleOpenFullOrder(order.id)}
                  >
                    <Eye size={15} className="shrink-0" />
                    <span>Abrir pedido completo</span>
                  </Button>
                </div>
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitItem();
                }}
                className="grid grid-cols-1 items-end gap-2 sm:grid-cols-2 lg:grid-cols-12"
              >
                <Field label="Cantidad" className="sm:col-span-1 lg:col-span-1">
                  <Input
                    className="h-9 px-2"
                    ref={quantityRef}
                    autoFocus
                    inputMode="numeric"
                    value={quantity}
                    onChange={(event) => {
                      setQuantity(event.target.value.replace(/\D/g, ""));
                      setError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && event.shiftKey) {
                        event.preventDefault();
                        preferredWaiterFocusRef.current = "name";
                        setStep("WAITER");
                      } else if (event.key === "Enter") {
                        event.preventDefault();
                        focus(codeRef);
                      }
                    }}
                    placeholder="0"
                  />
                </Field>
                <Field
                  label="Código"
                  className="sm:col-span-1 lg:col-span-2"
                >
                  <Input
                    className="h-9"
                    ref={codeRef}
                    list="quick-product-codes"
                    value={productCode}
                    onChange={(event) => changeCode(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && event.shiftKey) {
                        event.preventDefault();
                        focus(quantityRef);
                      } else if (event.key === "Enter") {
                        event.preventDefault();
                        focus(productNameRef);
                      }
                    }}
                    placeholder="MUZG"
                    autoComplete="off"
                  />
                  <datalist id="quick-product-codes">
                    {quickCodeOptions.map((option) => (
                      <option key={option.key} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </datalist>
                </Field>
                <div className="grid gap-1.5 text-[12px] font-semibold text-slate-600 sm:col-span-2 lg:col-span-4">
                  <label htmlFor="quick-product-name">Producto</label>
                  <div className="relative">
                    <Input
                      id="quick-product-name"
                      className="h-9"
                      ref={productNameRef}
                      value={productName}
                      onChange={(event) => changeName(event.target.value)}
                      onFocus={() => {
                        if (productBlurTimerRef.current !== null) {
                          window.clearTimeout(productBlurTimerRef.current);
                          productBlurTimerRef.current = null;
                        }
                        setProductListOpen(true);
                        setActiveProductIndex(0);
                      }}
                      onBlur={() => {
                        productBlurTimerRef.current = window.setTimeout(() => {
                          setProductListOpen(false);
                          productBlurTimerRef.current = null;
                        }, 100);
                      }}
                      onKeyDown={(event) => {
                        if (
                          (event.key === "ArrowDown" ||
                            event.key === "ArrowUp") &&
                          productSuggestions.length
                        ) {
                          event.preventDefault();
                          const direction = event.key === "ArrowDown" ? 1 : -1;
                          const next =
                            (activeProductIndex +
                              direction +
                              productSuggestions.length) %
                            productSuggestions.length;
                          setProductListOpen(true);
                          setActiveProductIndex(next);
                          previewProduct(productSuggestions[next]!);
                          return;
                        }
                        if (event.key === "Enter" && event.shiftKey) {
                          event.preventDefault();
                          setProductListOpen(false);
                          focus(codeRef);
                          return;
                        }
                        if (
                          (event.key === "Enter" || event.key === "Tab") &&
                          productListOpen &&
                          productSuggestions.length
                        ) {
                          if (event.key === "Enter") event.preventDefault();
                          chooseProduct(
                            productSuggestions[activeProductIndex] ??
                              productSuggestions[0]!,
                          );
                          setProductListOpen(false);
                          if (event.key === "Enter") focus(priceRef);
                          return;
                        }
                        if (event.key === "Enter") {
                          event.preventDefault();
                          const product =
                            selectedProduct ?? matchName(productName);
                          if (product) chooseProduct(product);
                          setProductListOpen(false);
                          focus(priceRef);
                          return;
                        }
                        if (event.key === "Escape") {
                          event.preventDefault();
                          setProductListOpen(false);
                        }
                      }}
                      placeholder="Escribí para buscar"
                      autoComplete="off"
                      role="combobox"
                      aria-autocomplete="list"
                      aria-expanded={
                        productListOpen && productSuggestions.length > 0
                      }
                      aria-controls="quick-product-options"
                      aria-activedescendant={
                        productListOpen &&
                        productSuggestions[activeProductIndex]
                          ? `quick-product-${productSuggestions[activeProductIndex]!.id}`
                          : undefined
                      }
                    />
                    {productListOpen && productSuggestions.length ? (
                      <div
                        id="quick-product-options"
                        role="listbox"
                        aria-label="Productos disponibles"
                        className="absolute inset-x-0 top-[calc(100%+4px)] z-40 max-h-64 overflow-y-auto rounded-xl border border-brand-200 bg-white p-1.5 shadow-xl"
                      >
                        {productSuggestions.map((product, index) => {
                          const price = product.prices.find(
                            (candidate) => candidate.priceListCode === "SALON",
                          )?.amountMinor;
                          const active = index === activeProductIndex;
                          return (
                            <button
                              id={`quick-product-${product.id}`}
                              key={product.id}
                              type="button"
                              role="option"
                              aria-selected={active}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => {
                                chooseProduct(product);
                                setProductListOpen(false);
                                focus(priceRef);
                              }}
                              className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition ${active ? "bg-brand-50 text-brand-800" : "text-slate-700 hover:bg-slate-50"}`}
                            >
                              <span>
                                <strong className="block text-[13px]">
                                  {product.name}
                                </strong>
                                <span className="text-xs text-slate-600">
                                  {product.code && `${product.code} · `}
                                  {product.categoryName}
                                </span>
                              </span>
                              <strong className="whitespace-nowrap text-brand-700">
                                {price == null
                                  ? "Sin precio"
                                  : formatMoney(price)}
                              </strong>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                    {productListOpen && productSearchPending ? (
                      <div className="absolute inset-x-0 top-[calc(100%+4px)] z-40 rounded-xl border border-brand-200 bg-white px-3 py-2 text-xs font-semibold text-brand-700 shadow-lg">
                        Esperando para buscar…
                      </div>
                    ) : null}
                    {productListOpen &&
                    productName &&
                    !productSearchPending &&
                    !productSuggestions.length ? (
                      <div className="absolute inset-x-0 top-[calc(100%+4px)] z-40 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 shadow-lg">
                        No hay productos que coincidan.
                      </div>
                    ) : null}
                  </div>
                </div>
                <Field
                  label="Precio salón"
                  className="sm:col-span-1 lg:col-span-2"
                >
                  <Input
                    ref={priceRef}
                    inputMode="decimal"
                    disabled={!selectedProduct || busy || !canStartSales}
                    value={unitPrice}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => {
                      setUnitPrice(event.target.value);
                      setError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && event.shiftKey) {
                        event.preventDefault();
                        focus(productNameRef);
                      } else if (event.key === "Enter") {
                        event.preventDefault();
                        void submitItem();
                      }
                    }}
                    placeholder="$ 0"
                    title={
                      priceWasChanged
                        ? "Precio manual · requiere PIN"
                        : "Podés modificarlo"
                    }
                    className={
                      priceWasChanged
                        ? "h-9 border-amber-300 bg-amber-50 font-extrabold text-amber-800"
                        : "h-9 font-bold text-slate-700"
                    }
                  />
                </Field>
                <Button
                  type="submit"
                  className="h-9 w-full sm:col-span-1 lg:col-span-3"
                  disabled={
                    !canStartSales ||
                    !quantity ||
                    !selectedProduct ||
                    enteredPriceMinor == null ||
                    busy
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && event.shiftKey) {
                      event.preventDefault();
                      focus(priceRef);
                    }
                  }}
                >
                  {addItem.isPending ? "Agregando…" : "Agregar"}{" "}
                  <Plus size={16} />
                </Button>
              </form>
            </div>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="mt-3 inline-flex rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
            >
              {error}
            </p>
          ) : null}
          {status && !error ? (
            <p
              role="status"
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700"
            >
              <CheckCircle size={15} weight="fill" />
              {status}
            </p>
          ) : null}
        </div>
      </Card>
      <Modal
        open={priceAuthorizationOpen}
        onClose={cancelPriceOverride}
        title="Autorizar precio manual"
        description="El cambio se aplica solamente a este producto dentro de la mesa. El precio del catálogo no se modifica."
      >
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void confirmPriceOverride();
          }}
        >
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-500 text-white">
                <LockKey size={19} weight="bold" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold text-slate-900">
                  {selectedProduct?.name ?? "Producto"}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                      Precio de lista
                    </span>
                    <strong>
                      {salonPrice == null ? "—" : formatMoney(salonPrice)}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-xs font-bold uppercase tracking-wide text-amber-700">
                      Precio manual
                    </span>
                    <strong className="text-amber-800">
                      {enteredPriceMinor == null
                        ? "—"
                        : formatMoney(enteredPriceMinor)}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <Field
            label="PIN de autorización"
            hint="Debe pertenecer a un administrador o encargado autorizado."
          >
            <Input
              autoFocus
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={authorizerPin}
              onChange={(event) => {
                setAuthorizerPin(
                  event.target.value.replace(/\D/g, "").slice(0, 8),
                );
                setPriceAuthorizationError(null);
              }}
              placeholder="••••"
            />
          </Field>
          {priceAuthorizationError ? (
            <p
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs font-semibold text-rose-700"
            >
              {priceAuthorizationError}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={cancelPriceOverride}
              disabled={addItem.isPending}
            >
              Volver sin modificar el precio
            </Button>
            <Button
              type="submit"
              disabled={!/^\d{4,8}$/.test(authorizerPin) || addItem.isPending}
            >
              {addItem.isPending
                ? "Autorizando…"
                : "Confirmar precio y agregar"}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

function ClosedTablesHistorySection({
  orders,
  cashSessionId,
  onSelectOrder,
}: {
  orders: OrderDto[];
  cashSessionId?: string;
  onSelectOrder: (orderId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const sort = useTableSort();

  const allClosedOrders = useMemo(
    () => filterClosedTableOrders(orders, cashSessionId, ""),
    [orders, cashSessionId],
  );

  const filteredOrders = useMemo(
    () => filterClosedTableOrders(orders, cashSessionId, query),
    [orders, cashSessionId, query],
  );
  const sortedOrders = sort.rows(filteredOrders, {
    table: (order) => order.tableNumber ?? null,
    order: (order) => order.number,
    waiter: (order) => order.waiterName ?? "",
    products: (order) => order.items?.map((item) => item.productNameSnapshot).join(", ") ?? "",
    payment: (order) => order.payments?.filter((payment) => payment.status !== "REFUNDED").map((payment) => payment.methodName).join(", "),
    closure: (order) => new Date(order.updatedAt),
    total: (order) => order.totalMinor,
    status: (order) => order.operationalStatus === "CANCELLED" ? "Cancelada" : "Cobrada",
  });

  const totalBilledMinor = useMemo(
    () =>
      allClosedOrders
        .filter((order) => order.operationalStatus === "DELIVERED")
        .reduce((sum, order) => sum + (order.totalMinor ?? 0), 0),
    [allClosedOrders],
  );

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs text-slate-600">
            Mesas cobradas o canceladas en este turno
            {allClosedOrders.length > 0 ? (
              <>
                {" "}
                · Total cobrado:{" "}
                <strong className="whitespace-nowrap font-extrabold text-brand-700">
                  {formatMoney(totalBilledMinor)}
                </strong>
              </>
            ) : null}
          </p>
        </div>

        <div className="relative w-full sm:w-80 sm:flex-initial">
          <MagnifyingGlass
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por mozo, mesa o producto..."
            className="h-9 w-full pl-9 pr-8 text-xs"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              aria-label="Limpiar búsqueda"
            >
              <X size={14} />
            </button>
          ) : null}
        </div>
      </div>

      {filteredOrders.length ? (
        <div className="max-h-[460px] overflow-auto">
          <table className="dn-table min-w-[780px]">
            <thead>
              <tr>
                <SortHeader sort={sort} column="table" className="whitespace-nowrap">Mesa</SortHeader>
                <SortHeader sort={sort} column="order" className="whitespace-nowrap">Pedido</SortHeader>
                <SortHeader sort={sort} column="waiter" className="whitespace-nowrap">Mozo</SortHeader>
                <SortHeader sort={sort} column="products" className="min-w-[200px]">Productos vendidos</SortHeader>
                <SortHeader sort={sort} column="payment" className="whitespace-nowrap">Medio de pago</SortHeader>
                <SortHeader sort={sort} column="closure" className="whitespace-nowrap">Cierre</SortHeader>
                <SortHeader sort={sort} column="total" className="whitespace-nowrap text-right">Total</SortHeader>
                <SortHeader sort={sort} column="status" className="whitespace-nowrap">Estado</SortHeader>
                <th className="w-28 whitespace-nowrap text-right"></th>
              </tr>
            </thead>
            <tbody>
              {sortedOrders.map((order) => {
                const isCancelled = order.operationalStatus === "CANCELLED";
                const activePayments = order.payments?.filter(
                  (payment) => payment.status !== "REFUNDED",
                );
                const paymentMethodsText = activePayments?.length
                  ? Array.from(
                      new Set(
                        activePayments.map((payment) => payment.methodName),
                      ),
                    ).join(", ")
                  : isCancelled
                    ? "Cancelada"
                    : "—";

                return (
                  <tr
                    key={order.id}
                    tabIndex={0}
                    className="cursor-pointer"
                    onClick={() => onSelectOrder(order.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") onSelectOrder(order.id);
                    }}
                  >
                    <td className="whitespace-nowrap font-bold text-slate-900">
                      {order.tableNumber != null
                        ? `Mesa ${order.tableNumber}`
                        : "Salón"}
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="font-mono text-xs font-extrabold text-slate-950">
                        #{order.number}
                      </span>
                      <p className="text-xs text-slate-600">
                        {formatTime(order.createdAt)}
                      </p>
                    </td>
                    <td className="whitespace-nowrap font-semibold text-slate-700">
                      {order.waiterName || "Sin mozo"}
                    </td>
                    <td className="min-w-[200px] max-w-[320px]">
                      <div className="space-y-0.5 text-xs text-slate-700">
                        {order.items?.length ? (
                          order.items.map((item, idx) => {
                            const halves = item.halves?.length
                              ? ` (${item.halves.map((h) => h.nameSnapshot).join(" / ")})`
                              : "";
                            const mods = item.modifiers?.length
                              ? ` [+ ${item.modifiers.map((m) => m.nameSnapshot).join(", ")}]`
                              : "";
                            return (
                              <div
                                key={item.id || idx}
                                className="truncate"
                                title={`${item.quantity}× ${item.productNameSnapshot}${halves}${mods}`}
                              >
                                <span className="font-semibold text-slate-900">
                                  {item.quantity}×
                                </span>{" "}
                                {item.productNameSnapshot}
                                {halves ? (
                                  <span className="text-xs text-slate-600">
                                    {halves}
                                  </span>
                                ) : null}
                                {mods ? (
                                  <span className="text-xs text-slate-600">
                                    {mods}
                                  </span>
                                ) : null}
                              </div>
                            );
                          })
                        ) : (
                          <span className="text-xs italic text-slate-600">
                            Sin productos
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap text-slate-600">
                      {paymentMethodsText}
                    </td>
                    <td className="whitespace-nowrap font-medium text-slate-600">
                      {formatTime(order.updatedAt)}
                    </td>
                    <td className="whitespace-nowrap text-right font-mono text-xs font-extrabold text-slate-900">
                      {formatMoney(order.totalMinor)}
                    </td>
                    <td className="whitespace-nowrap">
                      <Badge tone={isCancelled ? "rose" : "green"}>
                        {isCancelled ? "Cancelada" : "Cobrada"}
                      </Badge>
                    </td>
                    <td className="w-28 whitespace-nowrap text-right">
                      <Button
                        type="button"
                        variant="secondary"
                        className="h-7 px-2.5 text-xs whitespace-nowrap shrink-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectOrder(order.id);
                        }}
                        aria-label={`Ver pedido #${order.number}`}
                      >
                        <Eye size={13} className="shrink-0" />
                        <span className="whitespace-nowrap">Ver pedido</span>
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid h-32 place-items-center text-xs text-slate-600">
          {!cashSessionId
            ? "No hay una caja abierta actualmente."
            : allClosedOrders.length === 0
              ? "No hay mesas cerradas en este turno aún."
              : `No se encontraron mesas cerradas para "${query}".`}
        </div>
      )}
    </Card>
  );
}
