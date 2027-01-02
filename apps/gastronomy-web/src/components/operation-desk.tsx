import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { MagnifyingGlass, Minus, Motorcycle, ShoppingBag, SquaresFour } from "@phosphor-icons/react";
import { isPosConfirmationPending, useWorkspaceActive } from "@gastronomy/ui";
import type { BootstrapDto, CustomerDto, OrderDto } from "@gastronomy/contracts";
import { isIntakeDraft, type IntakeFormSnapshot } from "../pages/draft-intake";
import { useApiMutation } from "../api";
import { formatMoney, humanError } from "../lib";
import { canAccessRoute } from "../route-permissions";
import { useLicenseStatus } from "../hooks/use-license-status";
import { QuickOperations } from "./quick-operations";
import { PanelShortcuts } from "./order-shortcuts";
import "./operation-desk.css";

// Only form fields, never a command, PIN, QR or receipt. The owner is one operator/shift.
export type PaymentDraft = {
  version?: number;
  total: number;
  paid: number;
  complete: boolean;
  values: Record<string, string>;
  references: Record<string, string>;
  method: string;
  mixed: boolean;
  automatic: boolean;
  change: string;
  customer: CustomerDto | null;
  customerQuery: string;
  customerName: string;
  customerPhone: string;
  driver: string;
  collected: boolean;
  payDriver: boolean;
  autoReturn?: boolean;
};

type PausedDraft = { id: string; revision: number; destination?: string };

export type Operation = {
  id: string;
  page: "/pedidos" | "/salon";
  label: string;
  newType?: "TAKEAWAY" | "DELIVERY";
  initialCustomer?: CustomerDto;
  form?: IntakeFormSnapshot;
  payment?: PaymentDraft;
  pay?: boolean;
  search?: string;
  categoryId?: string | null;
  intakeDraft?: boolean;
};
type Entry = {
  task: Operation;
  leave(): void;
  pause?(): Promise<OrderDto>;
  collect?(): void;
  disabled?: boolean;
};
type Desk = {
  data: BootstrapDto;
  openOrder(id: string, pay: boolean): void;
  parked: Operation[];
  target: Operation | null;
  clearTarget(): void;
  forget(id: string): void;
  bind(entry: Entry, node: HTMLElement): () => void;
  switchTo(task: Operation | "salon" | null): void;
  find(): void;
  canCreate: boolean;
  dining: boolean;
  cards: Operation[];
  waiting: boolean;
  returnOrder(paymentId: string): OrderDto | undefined;
  paymentDone(paymentId: string, resume: boolean): void;
  clearReturn(): void;
};
const Context = createContext<Desk | null>(null);
export const useDesk = () => useContext(Context);
export function FocusedOrderActions({ order }: { order: OrderDto }) {
  const desk = useDesk();
  return desk ? <PanelShortcuts key={order.id} order={order} data={desk.data} onOpen={desk.openOrder} /> : null;
}

export const orderLabel = (order: OrderDto) => order.tableNumber != null
  ? "Mesa " + order.tableNumber
  : "Pedido #" + order.number + (order.customerNameSnapshot ? " · " + order.customerNameSnapshot : "");

export function newEntry(type: "TAKEAWAY" | "DELIVERY"): Operation {
  return { id: "new:" + crypto.randomUUID(), page: "/pedidos", newType: type,
    label: type === "TAKEAWAY" ? "Nuevo retiro" : "Nuevo envío" };
}

export function useOperationTarget(page: Operation["page"], open: (task: Operation) => void) {
  const desk = useDesk();
  const active = useWorkspaceActive();
  useLayoutEffect(() => {
    if (!active || !desk?.target || desk.target.page !== page) return;
    open(desk.target);
    desk.clearTarget();
  }, [active, desk?.target, page]);
}

export function OperationDesk({ data, children, canLeave }: {
  data: BootstrapDto;
  children: ReactNode;
  canLeave(): boolean;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const license = useLicenseStatus();
  const [parked, setParked] = useState<Operation[]>([]);
  const [target, setTarget] = useState<Operation | null>(null);
  const [search, setSearch] = useState<{ paymentId?: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [interrupted, setInterrupted] = useState<PausedDraft | null>(null);
  const [paid, setPaid] = useState<{ paymentId: string; origin: PausedDraft } | null>(null);
  const changing = useRef(false);
  const [switching, setSwitching] = useState(false);
  const resume = useApiMutation((input: { orderId: string; revision: number }) =>
    window.gastronomy.updateOrderIntake({ ...input, action: "EDIT", state: "EDITING" }));
  const slots = useRef(new Map<string, { entry: Entry; node: HTMLElement }>());
  const [mounted, setMounted] = useState<Operation[]>([]);
  const permissions = data.currentUser.permissions;
  const allowed = canAccessRoute("/pedidos", permissions);
  const dining = data.settings.modules.diningRoom;
  const canCreate = !!data.cashSession && license.data?.canOperate === true &&
    (permissions.includes("*") || permissions.includes("orders.create"));
  // Derive the durable tabs from the current shift, not from a second copy of
  // customer data. A released/taken-over draft must stop being a shortcut.
  const ownDrafts = useMemo(() => new Map(data.orders.filter(o =>
    isIntakeDraft(o) && o.cashSessionCreatedId === data.cashSession?.id &&
    (o.intake?.owner ?? "DESKTOP") === "DESKTOP").map(o => [o.id, o])), [data.orders, data.cashSession?.id]);
  const cards = useMemo(() => {
    const tasks = new Map<string, Operation>();
    for (const op of [...parked, ...mounted]) {
      if ((!op.intakeDraft || ownDrafts.has(op.id)) && !tasks.has(op.id)) tasks.set(op.id, op);
    }
    for (const draft of ownDrafts.values()) {
      if (!tasks.has(draft.id)) tasks.set(draft.id, {
        page: "/pedidos", id: draft.id, label: orderLabel(draft), intakeDraft: true,
      });
    }
    return Array.from(tasks.values());
  }, [parked, mounted, ownDrafts]);
  const live = useRef(true);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const shift = useRef(data.cashSession?.id);
  useLayoutEffect(() => {
    if (shift.current === data.cashSession?.id) return;
    shift.current = data.cashSession?.id;
    setTarget(null);
    setParked([]);
    setSearch(null);
    setNotice("");
    setInterrupted(null);
    setPaid(null);
  }, [data.cashSession?.id]);
  useEffect(() => {
    setParked(all => all.some(t => t.intakeDraft && !ownDrafts.has(t.id))
      ? all.filter(t => !t.intakeDraft || ownDrafts.has(t.id)) : all);
  }, [ownDrafts]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  function forget(id: string) {
    setParked(all => all.some(x => x.id === id) ? all.filter(x => x.id !== id) : all);
  }
  function bind(entry: Entry, node: HTMLElement) {
    const { task } = entry;
    const slot = { entry, node };
    slots.current.set(task.page, slot);
    return () => {
      if (slots.current.get(task.page) === slot) slots.current.delete(task.page);
    };
  }
  // Mounted editors on the inactive Salón/Pedidos route are still real tasks.
  // Keep only their title and identity in the strip; don't mirror a form per keystroke.
  const mountedKey = useRef("[]");
  const sync = () => {
    if (!live.current) return;
    const next = Array.from(slots.current.values(), ({ entry }) => {
      const { id, page, label, payment, pay, newType, intakeDraft } = entry.task;
      return { id, page, label, pay: !!(payment || pay), newType, intakeDraft };
    });
    // Rebinding after each commit keeps handlers current. Compare BEFORE
    // enqueueing a state update: even a no-op updater can starve the pending
    // payment render when a panel opens checkout just after printing.
    const key = JSON.stringify(next);
    if (key === mountedKey.current) return;
    mountedKey.current = key;
    setMounted(next);
  };
  const updateCards = useRef(false);
  function scheduleSync() {
    if (updateCards.current) return;
    updateCards.current = true;
    queueMicrotask(() => { updateCards.current = false; sync(); });
  }
  async function switchTo(task: Operation | "salon" | null, settledId?: string) {
    if (!allowed || target || changing.current || isPosConfirmationPending()) return;
    const page = task === "salon" ? "/salon" : task?.page;
    if (page === "/salon" && !dining) return;
    const next = task === "salon" ? null : task;
    const current = slots.current.get(pathname);
    const other = page && page !== pathname ? slots.current.get(page) : undefined;
    if (next && current && current.entry.task.id === next.id) {
      if (next.pay) current.entry.collect?.();
      setSearch(null);
      return;
    }
    const resumeMounted = other && other.entry.task.id === next?.id;
    const leaving = [current, resumeMounted ? undefined : other].filter(s => !!s);
    if (!canLeave() || leaving.some(({ entry, node }) => {
      const root = node.closest("[data-preserved-workspace]");
      const max = entry.task.payment ? 2 : 1;
      return entry.disabled || !node.isConnected || (root && root.querySelectorAll('[role="dialog"]').length > max);
    })) {
      setNotice("Terminá la acción en curso o guardá los cambios antes de cambiar de tarea.");
      return;
    }
    if (page && page !== pathname && !other) {
      const hidden = document.querySelector('[data-desk-page="' + page + '"]')?.closest("[data-preserved-workspace]");
      if (hidden?.querySelector('[role="dialog"]')) {
        setNotice("Hay una ventana abierta en " + (page === "/salon" ? "Salón" : "Pedidos") + ". Revisala antes de continuar.");
        return;
      }
    }
    const draft = next && ownDrafts.get(next.id);
    if (next?.intakeDraft && !draft) {
      setNotice("El borrador ya no está disponible en esta caja.");
      return;
    }
    // Do not dismiss a partially filled form until the owner's revision was
    // accepted. Opening (or dismissing) Ctrl+K alone does not pause anything.
    changing.current = true;
    setSwitching(true);
    setNotice("");
    const session = shift.current;
    const stillHere = () => live.current && shift.current === session &&
      leaving.every(({ entry }) => slots.current.get(entry.task.page)?.entry.task.id === entry.task.id);
    try {
      let origin: PausedDraft | null = null;
      for (const slot of leaving) {
        if (!slot.entry.pause) continue;
        const paused = await slot.entry.pause();
        if (!stillHere()) return;
        if (slot === current && paused.intake?.state === "WAITING" && !draft && !next?.newType) {
          origin = { id: paused.id, revision: paused.intake.revision, destination: next?.id };
        }
      }
      if (draft?.intake?.state === "WAITING") {
        await resume.mutateAsync({ orderId: draft.id, revision: draft.intake.revision });
        if (!stillHere()) return;
      }
      setInterrupted(previous => origin ?? (!current && !draft && !next?.newType &&
        previous && !previous.destination ? { ...previous, destination: next?.id } : null));
      setSearch(null);
      for (const { entry } of leaving) {
        if (entry.task.id !== settledId)
          setParked(all => [...all.filter(t => t.id !== entry.task.id), entry.task]);
        entry.leave();
      }
      if (next && !resumeMounted) {
        setParked(all => [...all.filter(t => t.id !== next.id), next]);
        setTarget(next);
      }
      if (resumeMounted && next?.pay) other.entry.collect?.();
      if (page && page !== pathname) navigate(page);
      if (settledId && draft) {
        const receipt = data.orders.find(o => o.id === settledId);
        const subject = receipt?.tableNumber ? "Mesa " + receipt.tableNumber + " · " : "";
        const change = receipt?.changeAmountMinor ? " · Vuelto " + formatMoney(receipt.changeAmountMinor) : "";
        setNotice(subject + "Cobro confirmado" + change + " · Volviste al pedido #" + draft.number);
      }
    } catch (error) {
      setSearch(null);
      setNotice(settledId ? "Cobro confirmado. No se pudo retomar el pedido. Revisá la bandeja." : humanError(error));
    } finally {
      changing.current = false;
      setSwitching(false);
    }
  }
  function returnOrder(paymentId: string) {
    if (!interrupted || (interrupted.destination && interrupted.destination !== paymentId)) return;
    const draft = ownDrafts.get(interrupted.id);
    if (draft?.intake?.state === "WAITING" && draft.intake.revision === interrupted.revision) return draft;
  }
  // A paid receipt is final. Handle returning as a separate UI task only
  // after the payment form has closed; a failed resume must never retry pay.
  useEffect(() => {
    if (!paid) return;
    const current = slots.current.get(pathname)?.entry;
    if (current?.task.payment) return;
    setPaid(null);
    if (current && current.task.id !== paid.paymentId) return;
    const draft = ownDrafts.get(paid.origin.id);
    const task = cards.find(t => t.id === draft?.id);
    if (!task || draft?.intake?.state !== "WAITING" || draft.intake.revision !== paid.origin.revision) {
      setNotice("Cobro confirmado. El pedido cambió o ya no está disponible en esta caja.");
      return;
    }
    void switchTo(task, paid.paymentId);
  }, [paid, mounted, ownDrafts, pathname]);
  function openOrder(id: string, pay: boolean) {
    const order = data.orders.find(o => o.id === id);
    if (!order) return;
    const task = cards.find(t => t.id === id) ?? {
      id, label: orderLabel(order), page: order.type === "DINE_IN" && dining ? "/salon" : "/pedidos",
    };
    switchTo({ ...task, pay: pay || task.pay });
  }
  function findOrders() {
    const current = slots.current.get(pathname)?.entry;
    if (current?.disabled || target || changing.current) return;
    setSearch({ paymentId: current?.task.payment ? current.task.id : undefined });
  }
  function returnToPayment(message: string) {
    const task = slots.current.get(pathname)?.entry.task;
    if (!task?.payment || task.id !== search?.paymentId || isPosConfirmationPending()) return;
    setSearch(null);
    setNotice(message);
  }

  useEffect(() => {
    if (!allowed) return;
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.isComposing || isPosConfirmationPending()) return;
      const top = document.querySelector('[role="dialog"][data-top-dialog="true"]');
      if (search) {
        // Only the active search input owns F8, never an editor underneath it.
        if (event.key === "F8" && event.target instanceof HTMLInputElement &&
            event.target.closest(".quick-ops-search") && top?.contains(event.target)) return;
        if (/^F[234678]$/.test(event.key) || (event.ctrlKey && ["k", "tab"].includes(event.key.toLowerCase()))) {
          event.preventDefault(); event.stopImmediatePropagation();
        }
        return;
      }
      if (top && (!top.querySelector("[data-operation-bar]") || top.getAttribute("aria-busy") === "true")) return;
      const find = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
      const cycle = event.ctrlKey && event.key === "Tab" && cards.length > 0;
      const jump = !!top && ["F2", "F3", "F4"].includes(event.key);
      if (!find && !cycle && !jump) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (find) { findOrders(); return; }
      if (cycle) {
        const here = slots.current.get(pathname)?.entry.task.id;
        const choices = cards.filter(t => t.id !== here);
        const pick = event.shiftKey ? choices.at(-1) : choices[0];
        if (pick) switchTo(pick);
      } else if (event.key === "F2") switchTo("salon");
      else if (canCreate) switchTo(newEntry(event.key === "F3" ? "TAKEAWAY" : "DELIVERY"));
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });

  const desk: Desk = {
    parked, target, clearTarget: () => setTarget(null), forget, canCreate, dining, cards, waiting: switching || !!target,
    returnOrder, clearReturn: () => setInterrupted(null),
    paymentDone: (paymentId, back) => {
      if (back && interrupted && (!interrupted.destination || interrupted.destination === paymentId))
        setPaid({ paymentId, origin: interrupted });
      setInterrupted(null);
    },
    bind: (entry, node) => {
      const unbind = bind(entry, node);
      if (entry.task.newType) forget(entry.task.id);
      scheduleSync();
      return () => { unbind(); scheduleSync(); };
    },
    data, openOrder, switchTo, find: findOrders,
  };
  return <Context.Provider value={allowed ? desk : null}>
    {children}
    {parked.length > 0 && <span hidden data-navigation-dirty="true" data-parked-operation="" />}
    {search && allowed && <QuickOperations data={data} onOpen={openOrder} onClose={() => setSearch(null)}
      onPrinted={search.paymentId ? returnToPayment : undefined} />}
    {notice && <div role="alert" className="desk-notice">{notice}</div>}
  </Context.Provider>;
}

export function OperationBar({ entry, drafts, showCreate = true }: {
  entry?: Entry;
  showCreate?: boolean;
  drafts?: { tabs: ReactNode; orders: readonly Pick<OrderDto, "id">[] };
}) {
  const desk = useDesk();
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (desk && entry && ref.current) return desk.bind(entry, ref.current);
  });
  if (!desk) return null;
  const disabled = !!entry?.disabled || desk.waiting;
  const current = entry?.task;
  const inTabs = (id: string) => drafts?.orders.some(order => order.id === id);
  const others = desk.cards.filter(t => t.id !== current?.id && !inTabs(t.id));
  const tabContent = (task: Operation) => {
    const order = desk.data.orders.find(o => o.id === task.id);
    const draft = order?.lifecycleStatus === "DRAFT" && order.type !== "DINE_IN";
    const label = draft ? order.customerNameSnapshot?.trim() || order.customerPhoneSnapshot?.trim() || task.label : task.label;
    const status = task.payment || task.pay ? "Por cobrar" :
      order?.intake?.state === "WAITING" ? "En espera" :
      draft || task.newType ? "En carga" : order?.paymentStatus === "PAID" ? "Pagado" : "Pedido abierto";
    return <>
      <span className="desk-task-label">{label}</span>
      <span className="desk-task-meta"><small>{status}</small>{order && <strong>{formatMoney(order.totalMinor)}</strong>}</span>
    </>;
  };
  const currentHasPause = current?.intakeDraft && inTabs(current.id);
  return <nav ref={ref} data-operation-bar="" aria-label="Operaciones abiertas" className={"desk-bar" + (!entry ? " desk-bar-main" : "")}>
    {drafts?.tabs}
    <div className="desk-tasks">
      {current && !inTabs(current.id) && <span aria-current="page" className="desk-current" title={current.label}>{tabContent(current)}</span>}
      {others.map(t => <button key={t.id} type="button" disabled={disabled}
        data-payment={!!(t.payment || t.pay)}
        data-draft={t.intakeDraft || undefined}
        title={t.intakeDraft ? "Retomar pedido · " + t.label : t.label}
        onClick={() => desk.switchTo(t)}>
        {tabContent(t)}
      </button>)}
    </div>
    <button type="button" className="desk-find" onMouseDown={event => {
      if (current?.payment && event.button === 0) event.preventDefault();
    }} onClick={desk.find} disabled={disabled} title="Buscar mesa, pedido o cliente (Ctrl + K)">
      <MagnifyingGlass size={17} weight="bold" /> Buscar <kbd>Ctrl K</kbd>
    </button>
    {current && !currentHasPause && <button type="button" className="desk-minimize" disabled={disabled}
      aria-label={current.payment ? "Minimizar cobro" : "Minimizar pedido"}
      onClick={() => desk.switchTo(null)}><Minus size={16} weight="bold" /> Minimizar</button>}
    {desk.dining && <button type="button" title="Salón (F2)" disabled={disabled} onClick={() => desk.switchTo("salon")}><SquaresFour size={16} /> Salón</button>}
    {showCreate && desk.canCreate && <>
      <button type="button" title="Nuevo retiro (F3)" disabled={disabled} onClick={() => desk.switchTo(newEntry("TAKEAWAY"))}><ShoppingBag size={16} /> + Retiro</button>
      <button type="button" title="Nuevo envío (F4)" disabled={disabled} onClick={() => desk.switchTo(newEntry("DELIVERY"))}><Motorcycle size={16} /> + Envío</button>
    </>}
  </nav>;
}
