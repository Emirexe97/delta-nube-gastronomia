import { SortHeader, useTableSort } from "../components/table-sort";
import { FiscalHistory } from "../components/fiscal-history";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DispatchOrderPreview,
  dispatchOrderStatus,
} from "../components/dispatch-order-preview";
import {
  dispatchIndex,
  dispatchResults,
  type DispatchFilter,
} from "./dispatch-queue";
import "./dispatch-workspace.css";
import { catalogWindow } from "./catalog-window";
import { useSearchParams } from "react-router-dom";
import type {
  BootstrapDto,
  CustomerDto,
  OrderDto,
  UpdateOrderIntakeInput,
} from "@gastronomy/contracts";
import {
  Clock,
  ClockCounterClockwise,
  SlidersHorizontal,
  MagnifyingGlass,
  Motorcycle,
  Plus,
  ShoppingBag,
} from "@phosphor-icons/react";
import { Button, HelpTip, useWorkspaceActive, confirmPosAction } from "@gastronomy/ui";
import { NewOrderModal } from "../components/order-details-form";
export { NewOrderModal } from "../components/order-details-form";
import { OrderEditor } from "../components/order-editor";
import { newEntry, useDesk, useOperationTarget, type Operation } from "../components/operation-desk";
import { usePreviewIntent } from "../hooks/use-preview-intent";
import { CashierDeskPanel } from "../components/cashier-desk-panel";
import { WebOrdersInbox } from "./web-orders-inbox";
import { useWebInbox } from "./use-web-inbox";
import { handlesWebAndDrafts, type PendingTask } from "./pending-center";
import { PendingCenterPanel } from "./pending-center-panel";
import { humanError, parseMoneyInput, formatMoney, formatTime, paymentStatusLabels, promisedTiming, typeLabels } from "../lib";
import { useLicenseStatus } from "../hooks/use-license-status";
import { useApiMutation } from "../api";
import { DraftIntakeTabs } from "./draft-intake-tabs";
import { isIntakeDraft, sortIntakeDrafts, type IntakeOrder, type IntakeFormSnapshot } from "./draft-intake";

export function OrdersPage({ data }: { data: BootstrapDto }) {
  const desk = useDesk();
  const license = useLicenseStatus();
  const canStartSales = license.data?.canOperate === true;
  const active = useWorkspaceActive();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<DispatchFilter>("ALL");
  const [extraFiltersOpen, setExtraFiltersOpen] = useState(false);
  const [historyChoice, setHistoryChoice] = useState<boolean | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const [query, setQuery] = useState("");
  const [ordersTab, setOrdersTab] = useState<"POS" | "WEB">("POS");
  const [pendingOpen, setPendingOpen] = useState(false);
  const [webTarget, setWebTarget] = useState<string | null>(null);
  const [printTarget, setPrintTarget] = useState<string | null>(null);
  const canReviewWeb = data.currentUser.permissions.includes("orders.edit");
  const inbox = useWebInbox(
    active,
    canReviewWeb ? data.currentUser.id : null,
    ordersTab === "WEB" ? "inbox" : pendingOpen && handlesWebAndDrafts(data.currentUser) ? "pending" : "count",
  );
  const openWeb = (id: string | null) => {
    setWebTarget(id);
    setOrdersTab("WEB");
  };
  const onOrdersTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
  ) => {
    const tabs = Array.from(
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]',
      ) ?? [],
    );
    const index = tabs.indexOf(event.currentTarget);
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % tabs.length
        : event.key === "ArrowLeft"
          ? (index - 1 + tabs.length) % tabs.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? tabs.length - 1
              : -1;
    if (next >= 0) {
      event.preventDefault();
      tabs[next]?.focus();
      tabs[next]?.click();
    }
  };
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const canSeeDocuments = data.fiscalHistoryAvailable && data.currentUser.permissions.includes("fiscal.history")
    && typeof window !== "undefined" && typeof window.gastronomy?.fiscalHistory === "function";
  const [restoreOrderId, setRestoreOrderId] = useState<string | null>(null);
  const [entry, setEntry] = useState<Operation | null>(null);
  const [showEntryDetails, setShowEntryDetails] = useState(false);
  const newType = entry?.newType;
  const firstDraft = useRef<{ id: string; key: string } | null>(null);
  function beginEntry(type: "TAKEAWAY" | "DELIVERY", customer?: CustomerDto) {
    setShowEntryDetails(false);
    setEntry({ ...newEntry(type), initialCustomer: customer });
  }
  useOperationTarget("/pedidos", task => {
    setOrdersTab("POS");
    setPrintTarget(null);
    setIntakeError("");
    if (task.newType) {
      setEntry(task);
      setShowEntryDetails(Boolean(task.form));
    } else {
      setEntry(null);
      setSelectedOrder(task.id);
    }
  });
  const [editingDraftOrderId, setEditingDraftOrderId] = useState<string | null>(
    null,
  );
  // The form may contain unfinished text (e.g. a partial fee or a time).
  // Keep that transient state by draft, never by the currently visible tab.
  const draftSnapshots = useRef(new Map<string, IntakeFormSnapshot>());
  const [intakeError, setIntakeError] = useState("");
  const intakeMutation = useApiMutation(
    (input: UpdateOrderIntakeInput) => window.gastronomy.updateOrderIntake(input),
    { onError: (error) => setIntakeError(humanError(error)) },
  );
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!active) return;
    const value = params.get("nuevo");
    const customerId = params.get("cliente");
    const viewId = params.get("ver");
    const focusSearch = params.get("buscar") === "1";
    const showWeb = params.get("bandeja") === "web";
    if (!value && !focusSearch && !customerId && !viewId && !showWeb) return;
    // Returning via a shortcut must resume the pending entry, not replace its data.
    const hasPendingEntry = Boolean(
      newType || editingDraftOrderId || selectedOrder,
    );
    const orderType =
      canStartSales && (value === "TAKEAWAY" || value === "DELIVERY") ? value : null;
    if (viewId && !hasPendingEntry) setSelectedOrder(viewId);
    else if (customerId && orderType && !hasPendingEntry)
      void window.gastronomy
        .getCustomerProfile({ customerId, page: 1, pageSize: 1 })
        .then((profile) => beginEntry(orderType, profile.customer))
        .catch(() => beginEntry(orderType));
    else if (orderType && !hasPendingEntry) beginEntry(orderType);
    else if (showWeb && canReviewWeb && !hasPendingEntry && !focusSearch) {
      setWebTarget(null);
      setOrdersTab("WEB");
    }
    if (focusSearch && !hasPendingEntry) {
      setOrdersTab("POS");
      window.requestAnimationFrame(() => searchRef.current?.focus());
    }
    const next = new URLSearchParams(params);
    next.delete("nuevo");
    next.delete("buscar");
    next.delete("cliente");
    next.delete("ver");
    next.delete("bandeja");
    setParams(next, { replace: true });
  }, [active, params, setParams, newType, editingDraftOrderId, selectedOrder, canStartSales, canReviewWeb]);
  const index = useMemo(() => dispatchIndex(data.orders), [data.orders]);
  const posBoardVisible = active && ordersTab === "POS";
  const shouldUpdateBoardClock = posBoardVisible;
  useEffect(() => {
    if (!shouldUpdateBoardClock) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [shouldUpdateBoardClock]);
  const { open, history, counts } = useMemo(
    () => dispatchResults(index, filter, query, now),
    [index, filter, query, now],
  );
  const preview = open.find((o) => o.id === previewId) ?? open[0];
  const editingDraftOrder = data.orders.find(
    (o) => o.id === editingDraftOrderId,
  );
  const intakeDrafts = useMemo(
    () => sortIntakeDrafts(data.orders) as IntakeOrder[],
    [data.orders],
  );
  const currentDraft = intakeDrafts.find(o => o.id === selectedOrder);
  const canCreate = Boolean(data.cashSession && canStartSales && !intakeMutation.isPending);
  const activeSnapshots = draftSnapshots.current;
  useEffect(() => {
    for (const id of activeSnapshots.keys()) {
      const draft = intakeDrafts.find(o => o.id === id);
      if (!draft || (draft.intake && draft.intake.owner !== "DESKTOP")) activeSnapshots.delete(id);
    }
  }, [intakeDrafts, activeSnapshots]);
  const saveDraftSnapshot = useCallback((snapshot: IntakeFormSnapshot) => {
    if (selectedOrder) draftSnapshots.current.set(selectedOrder, snapshot);
  }, [selectedOrder]);
  const transition = async (order: IntakeOrder, action: UpdateOrderIntakeInput["action"], state?: "WAITING" | "EDITING") => {
    const snapshot = (action === "RELEASE" || (action === "EDIT" && state === "WAITING")) && activeSnapshots.get(order.id);
    let fields: UpdateOrderIntakeInput["fields"];
    if (snapshot) {
      const delivery = snapshot.selectedType === "DELIVERY";
      const fee = delivery ? parseMoneyInput(snapshot.fee) : 0;
      const scheduled = snapshot.scheduleMode === "SCHEDULED";
      const date = scheduled ? new Date(snapshot.scheduledAt) : new Date(Date.now() + Number(snapshot.delay) * 60000);
      const validDate = Number.isFinite(date.getTime()) && date.getTime() > Date.now();
      if (action === "RELEASE" && (fee == null || (snapshot.timingChanged && !validDate)))
        throw new Error("Revisá costo y horario antes de traspasar el pedido.");
      fields = {
        type: snapshot.selectedType, customerId: snapshot.customerId,
        customerName: snapshot.name, customerPhone: snapshot.phone, notes: snapshot.notes,
        customerAddressId: delivery ? snapshot.customerAddressId : null,
        deliveryAddress: delivery ? snapshot.address : null,
        deliveryFeeMinor: fee ?? order.deliveryFeeMinor,
        driverUserId: delivery ? snapshot.driverUserId || null : null,
        scheduled: snapshot.timingChanged && validDate ? scheduled : order.scheduled,
        promisedAt: snapshot.timingChanged && validDate ? date.toISOString() : order.promisedAt,
      };
    }
    return intakeMutation.mutateAsync({
      orderId: order.id, revision: order.intake?.revision ?? 0, action, state,
      fields,
      channel: snapshot ? snapshot.channel : undefined,
    });
  };
  const switching = useRef(false);
  const changeDraft = async (operation: () => Promise<void>) => {
    if (switching.current || intakeMutation.isPending) return;
    switching.current = true;
    setIntakeError("");
    try { await operation(); }
    catch (error) { setIntakeError(humanError(error)); }
    finally { switching.current = false; }
  };
  const pauseCurrent = async () => {
    if (currentDraft && (currentDraft.intake?.owner ?? "DESKTOP") === "DESKTOP")
      await transition(currentDraft, "EDIT", "WAITING");
  };
  const openIntakeDraft = (id: string) => changeDraft(async () => {
    if (id === selectedOrder) return;
    const order = intakeDrafts.find(draft => draft.id === id);
    if (!order) return;
    const owner = order.intake?.owner ?? "DESKTOP";
    if (desk && owner === "DESKTOP") {
      desk.openOrder(id, false);
      return;
    }
    if (owner === "MOBILE" && !await confirmPosAction({
      title: "Tomar carga en esta caja",
      description: (order.intake?.ownerName || "Otra persona") + " está cargando este pedido desde el móvil. Si lo tomás, la edición en ese teléfono quedará bloqueada.",
      confirmLabel: "Tomar carga", cancelLabel: "Volver", context: "Pedidos · En carga",
    })) return;
    await pauseCurrent();
    if (owner !== "DESKTOP" || order.intake?.state === "WAITING")
      await transition(order, owner === "FREE" ? "CLAIM" : owner === "MOBILE" ? "TAKEOVER" : "EDIT", "EDITING");
    setSelectedOrder(id);
    setEntry(null);
  });
  const toggleIntake = (order: IntakeOrder) => {
    if (desk && order.intake?.state !== "WAITING") {
      desk.switchTo(null);
      return;
    }
    void changeDraft(async () => {
      const pause = order.intake?.state !== "WAITING";
      await transition(order, "EDIT", pause ? "WAITING" : "EDITING");
      if (pause) setSelectedOrder(null);
    });
  };
  const openPending = (task: PendingTask) => {
    if (task.category === "WEB") return openWeb(task.id);
    if (task.category === "DRAFT") return void openIntakeDraft(task.id);
    setPrintTarget(task.id);
    setSelectedOrder(task.orderId);
  };
  const releaseIntake = (order: IntakeOrder) => void changeDraft(async () => {
    if (!await confirmPosAction({
      title: "Traspasar pedido #" + order.number,
      description: "Quedará disponible para que otra persona lo tome desde caja o desde el celular.",
      confirmLabel: "Dejar disponible", cancelLabel: "Volver", context: "Pedidos · En carga",
    })) return;
    await transition(order, "RELEASE");
    activeSnapshots.delete(order.id);
    setSelectedOrder(null);
  });
  const restoreInHistory = Boolean(
    restoreOrderId && history.some((o) => o.id === restoreOrderId),
  );
  const historyOpen =
    restoreInHistory ||
    (historyChoice ??
      (history.length > 0 && (Boolean(query.trim()) || filter !== "ALL")));
  const restored = useCallback(() => setRestoreOrderId(null), []);
  const chooseFilter = (value: DispatchFilter) => {
    setFilter(value);
    setHistoryChoice(null);
  };
  const startNewDraft = (type: "TAKEAWAY" | "DELIVERY") => void changeDraft(async () => {
    if (!canCreate) return;
    if (desk && currentDraft) {
      desk.switchTo(newEntry(type));
      return;
    }
    await pauseCurrent();
    setSelectedOrder(null);
    beginEntry(type);
  });
  const extra = [
    ["TAKEAWAY", "Para retirar"],
    ["DELIVERY", "Envío"],
    ["PENDING", "Pendientes"],
    ["PAID", "Pagados"],
  ] as const;
  const extraLabel = extra.find(([value]) => value === filter)?.[1];
  return (
    <div className="panel-enter mx-auto max-w-[1500px]">
      <div
        className="dispatch-workspace"
        data-pos-board-visible={posBoardVisible || undefined}
      >
        <header className="dispatch-heading">
          <div>
            <h2>Retiros y envíos</h2>
            <p>
              {counts.open} {counts.open === 1 ? "pedido" : "pedidos"} en curso
              &nbsp;·&nbsp; {counts.takeaway} para retirar &nbsp;·&nbsp;{" "}
              {counts.delivery} {counts.delivery === 1 ? "envío" : "envíos"}
            </p>
          </div>
          <div className="dispatch-actions">
            {canSeeDocuments && <button type="button" onClick={() => setDocumentsOpen(true)}>Comprobantes</button>}
            <CashierDeskPanel data={data} />
            <button
              type="button"
              aria-label="F3 Para retirar"
              aria-keyshortcuts="F3"
              onClick={() => beginEntry("TAKEAWAY")}
              disabled={!data.cashSession || !canStartSales}
            >
              <ShoppingBag size={17} /> Para retirar <kbd>F3</kbd>
            </button>
            <button
              type="button"
              aria-label="F4 Envío: Nuevo envío"
              aria-keyshortcuts="F4"
              className="primary"
              onClick={() => beginEntry("DELIVERY")}
              disabled={!data.cashSession || !canStartSales}
            >
              <Motorcycle size={17} /> Nuevo envío <kbd>F4</kbd>
            </button>
          </div>
        </header>
        {!data.cashSession && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
            Abrí una caja antes de crear pedidos.
          </p>
        )}
        <div className="dispatch-bar">
          {ordersTab === "POS" ? (
            <label className="dispatch-search">
              <MagnifyingGlass size={17} aria-hidden="true" />
              <input
                ref={searchRef}
                aria-label="Buscar pedido, cliente, teléfono o dirección"
                placeholder="Pedido, cliente, teléfono o dirección"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setHistoryChoice(null);
                }}
              />
            </label>
          ) : (
            <strong>Recepción de pedidos web</strong>
          )}
          <div className="dispatch-tabs" role="tablist" aria-label="Pedidos">
            {(["POS", "WEB"] as const).map((tab) => (
              <button
                key={tab}
                role="tab"
                type="button"
                id={`orders-tab-${tab.toLowerCase()}`}
                aria-controls={`orders-panel-${tab.toLowerCase()}`}
                aria-selected={ordersTab === tab}
                tabIndex={ordersTab === tab ? 0 : -1}
                onKeyDown={onOrdersTabKeyDown}
                onClick={() => tab === "WEB" ? openWeb(null) : setOrdersTab(tab)}
              >
                {tab === "POS" ? (
                  "Pedidos del local"
                ) : (
                  <span className="dispatch-inbox" data-warning={inbox.status.warning}>
                    <span>
                      Pedidos web
                      {canReviewWeb && inbox.status.count !== null && (
                        <span
                          className="dispatch-inbox-count"
                          aria-label={`${inbox.status.count} pedidos web pendientes`}
                        >
                          {inbox.status.count}
                        </span>
                      )}
                    </span>
                    {canReviewWeb && (
                      <span className="dispatch-inbox-time">{inbox.status.label}</span>
                    )}
                  </span>
                )}
              </button>
            ))}
          </div>
          <span role="status" className="sr-only">
            {canReviewWeb && ordersTab === "POS" && inbox.status.warning &&
              `Pedidos web: ${inbox.status.label}. ${inbox.status.detail}`}
          </span>
        </div>
        {ordersTab === "POS" && (
          <div
            id="orders-panel-pos"
            role="tabpanel"
            aria-labelledby="orders-tab-pos"
          >
            {intakeError && !selectedOrder && <p role="alert" className="intake-duplicate-warning">{intakeError}</p>}
            <PendingCenterPanel
              key={data.currentUser.id}
              data={data}
              now={now}
              inbox={inbox}
              busy={intakeMutation.isPending}
              expanded={pendingOpen}
              onToggle={() => setPendingOpen(open => !open)}
              onOpen={openPending}
              onInbox={() => openWeb(null)}
            />
            <DraftIntakeTabs
              orders={intakeDrafts}
              selectedId={selectedOrder}
              now={now}
              canCreate={Boolean(data.cashSession) && canStartSales}
              onSelect={(id) => void openIntakeDraft(id)}
              onNew={startNewDraft}
              onWaitToggle={toggleIntake}
              onRelease={releaseIntake}
            />
            <div className="dispatch-grid">
              <section className="dispatch-board" aria-label="Cola de despacho">
                <header className="dispatch-board-head">
                  <div className="dispatch-headline">
                    <h3>Cola de despacho</h3>
                    <span className="dispatch-sort">
                      <Clock size={16} /> Por prioridad y horario
                      <HelpTip label="Cómo se ordena la cola">
                        Primero los listos, luego los que están en reparto, en preparación y pendientes.
                        Dentro de cada grupo se ordenan por hora prometida.
                        Los que no tienen horario van al final y no se marcan como atrasados.
                      </HelpTip>
                    </span>
                  </div>
                  <div className="dispatch-filters-row">
                    <div
                      className="dispatch-pills"
                      role="group"
                      aria-label="Filtros de despacho"
                    >
                      {(
                        [
                          ["ALL", "Todos", counts.match],
                          ["OVERDUE", "Atrasados", counts.overdue],
                          ["READY", "Listos", counts.ready],
                        ] as const
                      ).map(([value, label, count]) => (
                        <button
                          key={value}
                          type="button"
                          aria-label={label}
                          title={
                            value === "READY"
                              ? "Listos para retirar o en reparto"
                              : undefined
                          }
                          aria-pressed={filter === value}
                          onClick={() => chooseFilter(value)}
                        >
                          {label} · {count}
                        </button>
                      ))}
                    </div>
                    <button
                      className="dispatch-more"
                      type="button"
                      aria-label="Más filtros"
                      aria-expanded={extraFiltersOpen}
                      aria-controls="orders-extra-filters"
                      onClick={() => setExtraFiltersOpen(!extraFiltersOpen)}
                    >
                      <SlidersHorizontal size={16} /> Más filtros
                      {extraLabel && !extraFiltersOpen
                        ? ` · ${extraLabel}`
                        : ""}
                    </button>
                  </div>
                </header>
                <div id="orders-extra-filters" hidden={!extraFiltersOpen}>
                  <div
                    className="dispatch-extra-filters"
                    role="group"
                    aria-label="Más filtros de pedidos"
                  >
                    {extra.map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={filter === value}
                        onClick={() => chooseFilter(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {open.length ? (
                  <VirtualizedOrdersTable
                    orders={open}
                    previewId={preview?.id}
                    onPreview={setPreviewId}
                    onSelect={setSelectedOrder}
                    restoreOrderId={!restoreInHistory ? restoreOrderId : null}
                    onRestored={restored}
                    now={now}
                  />
                ) : (
                  <div className="dispatch-empty" role="status">
                    <strong>No hay pedidos para este filtro</strong>
                    <p>
                      {history.length
                        ? "Consultá los pedidos finalizados en el historial."
                        : "Probá con otra búsqueda o filtro."}
                    </p>
                    {!counts.open && !query && filter === "ALL" && (
                      <Button
                        variant="secondary"
                        onClick={() => beginEntry("TAKEAWAY")}
                        disabled={!data.cashSession || !canStartSales}
                      >
                        <Plus size={15} />
                        Nuevo pedido
                      </Button>
                    )}
                  </div>
                )}
              </section>
              <DispatchOrderPreview order={preview} onOpen={setSelectedOrder} />
            </div>
            <section
              className="dispatch-history"
              aria-label="Pedidos finalizados"
            >
              <button
                type="button"
                className="dispatch-history-toggle"
                aria-label={historyOpen ? "Ocultar historial" : "Ver historial"}
                aria-expanded={historyOpen}
                aria-controls="dispatch-history-content"
                onClick={() => setHistoryChoice(!historyOpen)}
              >
                <span>
                  <ClockCounterClockwise size={16} /> Pedidos finalizados
                  {history.length ? ` · ${history.length}` : ""}
                </span>
                <span>
                  {historyOpen ? "Ocultar historial" : "Ver historial"} &nbsp;›
                </span>
              </button>
              <div id="dispatch-history-content" hidden={!historyOpen}>
                {historyOpen &&
                  (history.length ? (
                    <VirtualizedOrdersTable
                      label="Historial de pedidos"
                      orders={history}
                      onSelect={setSelectedOrder}
                      restoreOrderId={restoreInHistory ? restoreOrderId : null}
                      onRestored={restored}
                      now={now}
                    />
                  ) : (
                    <p className="dispatch-empty">
                      No hay pedidos finalizados para este filtro.
                    </p>
                  ))}
              </div>
            </section>
          </div>
        )}
      </div>
      {ordersTab === "WEB" && (
        <div
          id="orders-panel-web"
          role="tabpanel"
          aria-labelledby="orders-tab-web"
        >
          {canReviewWeb ? (
            <WebOrdersInbox
              key={inbox.snapshot === null ? "unconfigured" : data.currentUser.id}
              data={data}
              inbox={inbox}
              initialEntryId={webTarget}
            />
          ) : (
            <p className="p-4">No tenés autorización para revisar pedidos web.</p>
          )}
        </div>
      )}
      {canSeeDocuments && documentsOpen && (
        <FiscalHistory key={data.currentUser.id} permissions={data.currentUser.permissions} onClose={() => setDocumentsOpen(false)} />
      )}
      <span hidden data-desk-page="/pedidos" />
      <NewOrderModal
        key={"details:" + (entry?.id ?? "new")}
        operationId={entry?.id}
        allowMinimize
        initialSnapshot={entry?.form}
        open={Boolean((newType && showEntryDetails) || editingDraftOrder)}
        type={editingDraftOrder?.type ?? newType ?? "TAKEAWAY"}
        data={data}
        editingOrder={editingDraftOrder ?? null}
        initialCustomer={entry?.initialCustomer ?? null}
        onClose={() => {
          setEntry(null);
          setEditingDraftOrderId(null);
        }}
        onSaved={(order, channel = "COUNTER", pause = false) => {
          setEntry(null);
          if (isIntakeDraft(order) && (pause || channel !== (order.intake?.channel ?? "COUNTER"))) {
            const intake = (order as IntakeOrder).intake;
            void intakeMutation.mutateAsync({
              orderId: order.id,
              revision: intake?.revision ?? 0,
              action: "EDIT",
              state: pause ? "WAITING" : "EDITING",
              channel,
            }).catch(error => setIntakeError(humanError(error)));
          }
          setEditingDraftOrderId(null);
          setSelectedOrder(pause ? null : order.id);
        }}
      />
      <OrderEditor
        data={data}
        deskPage="/pedidos"
        onSuspend={() => {
          setEntry(null);
          setSelectedOrder(null);
          setPrintTarget(null);
          setIntakeError("");
        }}
        orderId={selectedOrder ?? (!showEntryDetails ? entry?.id ?? null : null)}
        starting={entry && newType && !showEntryDetails ? {
          task: { ...entry, newType },
          onMode: type => setEntry({ ...entry, newType: type, label: type === "DELIVERY" ? "Nuevo envío" : "Nuevo retiro" }),
          onDetails: () => setShowEntryDetails(true),
          onCreated: (id, error) => {
            // Retain the mounted catalog, category and in-progress search on the first add.
            firstDraft.current = { id, key: entry.id };
            setEntry(null);
            setSelectedOrder(id);
            setIntakeError(error ?? "");
          },
        } : undefined}
        initialPrintJobId={printTarget}
        key={selectedOrder && firstDraft.current?.id === selectedOrder
          ? firstDraft.current.key : selectedOrder ?? entry?.id ?? "closed"}
        draftTabs={currentDraft ? intakeDrafts : []}
        intakeError={intakeError}
        draftNow={now}
        onSelectDraft={(id) => void openIntakeDraft(id)}
        onCreateDraft={startNewDraft}
        onWaitToggleDraft={toggleIntake}
        onPauseDraft={currentDraft && (currentDraft.intake?.owner ?? "DESKTOP") === "DESKTOP"
          ? () => transition(currentDraft, "EDIT", "WAITING") : undefined}
        onReleaseDraft={releaseIntake}
        canCreateDraft={canCreate}
        intakeReadOnly={!!currentDraft?.intake && currentDraft.intake.owner !== "DESKTOP"}
        draftSnapshot={selectedOrder ? activeSnapshots.get(selectedOrder) ?? null : null}
        onDraftSnapshot={currentDraft ? saveDraftSnapshot : undefined}
        onDraftDetailsSaved={(id) => activeSnapshots.delete(id)}
        onIntakeChannelChange={(channel) => {
          const draft = intakeDrafts.find((order) => order.id === selectedOrder);
          if (!draft) return;
          void intakeMutation.mutateAsync({
            orderId: draft.id,
            revision: draft.intake?.revision ?? 0,
            action: "EDIT",
            channel,
          }).catch(error => setIntakeError(humanError(error)));
        }}
        onClose={() => {
          const id = selectedOrder;
          setEntry(null);
          setPrintTarget(null);
          if (id) activeSnapshots.delete(id);
          setIntakeError("");
          setSelectedOrder(null);
          if (id) {
            if (history.some((order) => order.id === id))
              setHistoryChoice(true);
            setRestoreOrderId(id);
          }
        }}
        onEditDraft={(orderId) => {
          setSelectedOrder(null);
          setEditingDraftOrderId(orderId);
        }}
      />
    </div>
  );
}

function VirtualizedOrdersTable({
  orders: sourceOrders,
  label = "Lista de pedidos",
  previewId,
  onPreview,
  now,
  onSelect,
  restoreOrderId,
  onRestored,
}: {
  orders: OrderDto[];
  label?: string;
  previewId?: string;
  onPreview?: (id: string) => void;
  now: number;
  onSelect: (id: string) => void;
  restoreOrderId: string | null;
  onRestored: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const sort = useTableSort(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setScrollTop(0);
  });
  const orders = useMemo(() => sort.rows(sourceOrders, {
    number: (order) => order.number,
    type: (order) => typeLabels[order.type],
    status: (order) => dispatchOrderStatus(order).label,
    promised: (order) => order.promisedAt ? Date.parse(order.promisedAt) : null,
    total: (order) => order.totalMinor,
  }), [sourceOrders, sort.rows]);
  const [height, setHeight] = useState(560);
  const heights = useRef(new Map<string, number>());
  const [revision, setRevision] = useState(0);
  const pendingFrame = useRef(0);
  const measure = useCallback((id: string, h: number) => {
    if (h <= 0 || heights.current.get(id) === h) return;
    heights.current.set(id, h);
    if (!pendingFrame.current)
      pendingFrame.current = requestAnimationFrame(() => {
        pendingFrame.current = 0;
        setRevision((r) => r + 1);
      });
  }, []);
  useLayoutEffect(() => {
    const node = scrollRef.current!;
    const resize = () => {
      if (node.clientHeight) setHeight(node.clientHeight);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(node);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(pendingFrame.current);
      pendingFrame.current = 0;
    };
  }, []);
  const offsets = useMemo(() => {
    const offsets = [0];
    for (const order of orders)
      offsets.push(
        offsets[offsets.length - 1]! + (heights.current.get(order.id) ?? 64),
      );
    return offsets;
  }, [orders, revision]);
  const indices = useMemo(
    () => new Map(orders.map((o, i) => [o.id, i])),
    [orders],
  );
  const [focused, setFocused] = useState<string | null>(null);
  const ownsFocus = useRef(false);
  const [requested, setRequested] = useState<string | null>(null);
  const win = catalogWindow(offsets, scrollTop, height);
  const focusedIndex = focused == null ? undefined : indices.get(focused);
  const rendered = new Set(
    Array.from({ length: win.end - win.start }, (_, i) => i + win.start),
  );
  // Keep at most one active row and a keyboard destination mounted even when
  // incoming orders move them out of the visible window.
  if (ownsFocus.current && focusedIndex !== undefined)
    rendered.add(focusedIndex);
  const destination = requested ?? restoreOrderId;
  const destIndex = destination ? indices.get(destination) : undefined;
  if (destIndex !== undefined) rendered.add(destIndex);
  const tabId =
    focusedIndex !== undefined && rendered.has(focusedIndex)
      ? focused
      : orders[win.start]?.id;
  const previousIndices = useRef(indices);
  useLayoutEffect(() => {
    // A timing refresh alone must not scroll back to a previously focused row.
    const moved =
      focused !== null &&
      previousIndices.current.get(focused) !== indices.get(focused);
    previousIndices.current = indices;
    const node = scrollRef.current!;
    const active = document.activeElement;
    const id =
      destination ??
      (moved &&
      ownsFocus.current &&
      (active === document.body || node.contains(active))
        ? focused
        : null);
    if (!id) return;
    const row = Array.from(
      node.querySelectorAll<HTMLTableRowElement>("tr[data-order-id]"),
    ).find((r) => r.dataset.orderId === id);
    if (row) {
      row.focus({ preventScroll: true });
      const bounds = node.getBoundingClientRect(),
        box = row.getBoundingClientRect();
      const visibleTop =
        bounds.top +
        (row.closest("table")?.tHead?.getBoundingClientRect().height ?? 0);
      if (box.top < visibleTop) node.scrollTop += box.top - visibleTop;
      else if (box.bottom > bounds.bottom)
        node.scrollTop += box.bottom - bounds.bottom;
      setScrollTop(node.scrollTop);
    }
    if (requested) setRequested(null);
    if (restoreOrderId) onRestored();
  }, [indices, destination, focused, requested, restoreOrderId, onRestored]);
  const keyDown = (e: React.KeyboardEvent<HTMLTableRowElement>, id: string) => {
    const i = indices.get(id)!;
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? orders.length - 1
          : e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)
            ? i + 1
            : e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)
              ? i - 1
              : -1;
    if (next >= 0 && next < orders.length) {
      e.preventDefault();
      setRequested(orders[next]!.id);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(id);
    }
  };
  const spacer = (px: number) =>
    px > 0 ? (
      <tr aria-hidden="true">
        <td colSpan={5} style={{ height: px, padding: 0, border: 0 }} />
      </tr>
    ) : null;
  let last = 0;
  return (
    <div
      ref={scrollRef}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      onBlurCapture={(e) => {
        if (
          e.relatedTarget &&
          !e.currentTarget.contains(e.relatedTarget as Node)
        )
          ownsFocus.current = false;
      }}
      className="dispatch-table-scroll"
      role="region"
      aria-label={label}
    >
      <table className="dispatch-table" aria-rowcount={orders.length + 1}>
        <thead>
          <tr>
            <SortHeader sort={sort} column="number">Pedido / cliente</SortHeader>
            <SortHeader sort={sort} column="type">Modalidad</SortHeader>
            <SortHeader sort={sort} column="status">Estado</SortHeader>
            <SortHeader sort={sort} column="promised">Hora prometida</SortHeader>
            <SortHeader sort={sort} column="total" className="text-right">Total</SortHeader>
          </tr>
        </thead>
        <tbody>
          {[...rendered]
            .sort((a, b) => a - b)
            .map((i) => {
              const order = orders[i]!,
                gap = offsets[i]! - offsets[last]!;
              last = i + 1;
              return (
                <Fragment key={order.id}>
                  {spacer(gap)}
                  <VirtualOrderRow
                    order={order}
                    now={now}
                    previewed={previewId === order.id}
                    onPreview={onPreview}
                    rowIndex={i + 2}
                    focused={tabId === order.id}
                    onSelect={onSelect}
                    onKeyDown={keyDown}
                    onMeasure={measure}
                    onFocus={() => {
                      ownsFocus.current = true;
                      setFocused(order.id);
                      onPreview?.(order.id);
                    }}
                  />
                </Fragment>
              );
            })}
          {spacer(offsets[orders.length]! - offsets[last]!)}
        </tbody>
      </table>
    </div>
  );
}

function VirtualOrderRow({
  order,
  previewed,
  onPreview,
  now,
  rowIndex,
  focused,
  onSelect,
  onKeyDown,
  onMeasure,
  onFocus,
}: {
  order: OrderDto;
  previewed: boolean;
  onPreview?: (id: string) => void;
  now: number;
  rowIndex: number;
  focused: boolean;
  onSelect: (id: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTableRowElement>, id: string) => void;
  onMeasure: (id: string, height: number) => void;
  onFocus: () => void;
}) {
  const ref = useRef<HTMLTableRowElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    const record = () =>
      onMeasure(order.id, node.getBoundingClientRect().height);
    record();
    const ro = new ResizeObserver(record);
    ro.observe(node);
    return () => ro.disconnect();
  }, [order.id, onMeasure]);
  const timing = promisedTiming(order.promisedAt, now);
  const state = dispatchOrderStatus(order);
  const preview = usePreviewIntent();
  const terminal =
    order.operationalStatus === "DELIVERED" ||
    order.operationalStatus === "CANCELLED";
  return (
    <tr
      ref={ref}
      data-order-id={order.id}
      data-preview={previewed || undefined}
      aria-rowindex={rowIndex}
      tabIndex={focused ? 0 : -1}
      onFocus={() => { preview.cancel(); onFocus(); }}
      onPointerMove={() => {
        if (!previewed) preview.hover(() => onPreview?.(order.id));
      }}
      onPointerLeave={preview.cancel}
      onClick={() => onSelect(order.id)}
      onKeyDown={(e) => onKeyDown(e, order.id)}
    >
      <td>
        <span className="dispatch-number">#{order.number}</span>
        <p className="dispatch-customer">
          {order.customerNameSnapshot ||
            order.customerPhoneSnapshot ||
            "Sin nombre"}
        </p>
      </td>
      <td>
        <span className="dispatch-mode">
          {order.type === "DELIVERY" ? (
            <Motorcycle size={16} />
          ) : (
            <ShoppingBag size={16} />
          )}{" "}
          {typeLabels[order.type]}
        </span>
      </td>
      <td>
        <span className="dispatch-status" data-tone={state.tone}>
          {state.label}
        </span>
        {terminal && (
          <small className="dispatch-time-note">
            {paymentStatusLabels[order.paymentStatus]}
          </small>
        )}
      </td>
      <td>
        {order.promisedAt ? (
          <>
            <b>{formatTime(order.promisedAt)}</b>
            {!terminal && (
              <small
                className="dispatch-time-note"
                data-late={timing.tone === "rose" || undefined}
              >
                {timing.label}
              </small>
            )}
          </>
        ) : (
          "Sin horario"
        )}
        {order.scheduled && (
          <small className="dispatch-time-note">Programado</small>
        )}
      </td>
      <td className="dispatch-amount">{formatMoney(order.totalMinor)}</td>
    </tr>
  );
}
