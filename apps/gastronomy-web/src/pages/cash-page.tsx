import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import type {
  BootstrapDto,
  CashMovementDto,
  CashMovementInput,
  CashMovementType,
  CashSessionDto,
  CloseCashSessionInput,
  ReverseCashMovementInput,
} from "@gastronomy/contracts";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CashRegister,
  Lock,
  PlusCircle,
  Receipt,
  WarningCircle,
  ArrowsLeftRight,
  ClockCounterClockwise,
} from "@phosphor-icons/react";
import {
  Badge,
  Button,
  Card,
  Field,
  HelpTip,
  Input,
  Modal,
  Select,
  Textarea,
} from "@gastronomy/ui";
import {
  OperationDialog,
  OperationFooter,
  OperationGrid,
  OperationMetric,
  OperationNote,
  OperationSection,
} from "../components/operation-dialog";
import { OperationReview } from "../components/operation-review";
import { useApiMutation } from "../api";
import { cashClosingTotals } from "@gastronomy/domain";
import {
  CashSessionHistory,
  CashSessionReportModal,
  ShiftAuditModal,
} from "../components/cash-session-report";
import {
  countPendingCashOrders,
  formatMoney,
  moneyInputValue,
  humanError,
  parseMoneyInput,
  salesRowsForShift,
  statusLabels,
  typeLabels,
} from "../lib";
import { CashShiftBoard, CashShiftHeader } from "./cash-shift-board";
import { cashMethodSummary } from "./cash-method-summary";
import { cashDrawerComposition, reversalCashEffect } from "./cash-drawer-composition";
import { useLicenseStatus } from "../hooks/use-license-status";
import { SortHeader, useTableSort } from "../components/table-sort";

const cashTabs = [
  { id: "current", view: "", label: "Turno actual", icon: CashRegister },
  { id: "sales", view: "ventas", label: "Ventas", icon: Receipt },
  { id: "movements", view: "movimientos", label: "Movimientos", icon: ArrowsLeftRight },
  { id: "history", view: "historial", label: "Historial", icon: ClockCounterClockwise },
] as const;

export function CashPage({ data }: { data: BootstrapDto }) {
  const salesSort = useTableSort(() => setSalesPage(1));
  const movementSort = useTableSort(() => setMovementsLimit(100));
  const license = useLicenseStatus();
  const canOperate = license.data?.canOperate === true;
  const canClose = canOperate || license.data?.state === "EXPIRED";
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [openModal, setOpenModal] = useState(false);
  const [movementOpen, setMovementOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [reportSessionId, setReportSessionId] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reverseMovement, setReverseMovement] = useState<CashMovementDto | null>(
    null,
  );
  const [params, setParams] = useSearchParams();
  const activeTab = cashTabs.find((tab) => tab.view === params.get("vista"))?.id ?? "current";
  const setActiveView = (view: typeof cashTabs[number]["view"]) => setParams((previous) => {
    const next = new URLSearchParams(previous);
    if (view) next.set("vista", view);
    else next.delete("vista");
    return next;
  }, { replace: true });
  const [salesPage, setSalesPage] = useState(1);
  const [movementsLimit, setMovementsLimit] = useState(100);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditSessionId, setAuditSessionId] = useState<string | null>(null);
  const session = data.cashSession;
  useEffect(() => {
    setMovementsLimit(100);
  }, [session?.id]);
  const manualMovements = useMemo(
    () => (session?.movements ?? []).filter((m) => m.type !== "SALE"),
    [session?.movements],
  );
  const paidOrders = useMemo(() => salesRowsForShift(data.orders, session?.salesByOrder), [data.orders, session?.salesByOrder]);
  const salesPages = Math.max(1, Math.ceil(paidOrders.length / 20));
  const visibleSalesPage = Math.min(salesPage, salesPages);
  const visibleSales = salesSort.rows(paidOrders, {
    number: ({ order }) => order.number,
    type: ({ order }) => typeLabels[order.type],
    tableNumber: ({ order }) => order.tableNumber ? `Mesa ${order.tableNumber}` : order.customerNameSnapshot,
    methodNames: ({ sale }) => sale.methodNames.join(" · "),
    operationalStatus: ({ order }) => order.type === "DINE_IN" && order.operationalStatus === "DELIVERED"
      ? "Mesa cerrada" : statusLabels[order.operationalStatus],
    amountMinor: ({ sale }) => sale.amountMinor,
  }).slice((visibleSalesPage - 1) * 20, visibleSalesPage * 20);
  const visibleMovements = movementSort.rows(manualMovements, {
    type: (row) => movementTypeLabel(row.type),
    paymentMethodName: (row) => row.paymentMethodName || row.paymentMethodCode || "Efectivo",
    reason: (row) => row.reason,
    createdAt: (row) => row.createdAt,
    amountMinor: (row) => row.type === "INCOME" || row.type === "ADJUSTMENT" ? row.amountMinor : -row.amountMinor,
  }).slice(0, movementsLimit);
  const channelTotals = useMemo(() => {
    const totals = { DINE_IN: 0, TAKEAWAY: 0, DELIVERY: 0 };
    for (const { order, sale } of paidOrders) {
      totals[order.type] += sale.amountMinor;
    }
    return totals;
  }, [paidOrders]);
  const methodItems = useMemo(() => {
    if (!session) return [];
    const sales = session.salesByPaymentMethod ?? [];
    return cashMethodSummary(sales, session.movements ?? [], data.paymentMethods);
  }, [session, data.paymentMethods]);
  const {
    pendingDeliveryLedger,
    pendingDriverOwesMinor,
    pendingBusinessOwesMinor,
  } = useMemo(() => {
    const pending: typeof data.deliveryLedger = [];
    let driverOwes = 0;
    let businessOwes = 0;
    for (const row of data.deliveryLedger) {
      if (
        row.cashSessionId === session?.id &&
        row.status === "PENDING" &&
        row.amountDueMinor > row.settledAmountMinor
      ) {
        pending.push(row);
        const remaining = row.amountDueMinor - row.settledAmountMinor;
        if (row.direction === "DRIVER_OWES_BUSINESS") {
          driverOwes += remaining;
        } else if (row.direction === "BUSINESS_OWES_DRIVER") {
          businessOwes += remaining;
        }
      }
    }
    return {
      pendingDeliveryLedger: pending,
      pendingDriverOwesMinor: driverOwes,
      pendingBusinessOwesMinor: businessOwes,
    };
  }, [data.deliveryLedger, session?.id]);
  const pendingOrderCount = useMemo(
    () => countPendingCashOrders(data.orders, session?.id),
    [data.orders, session?.id],
  );
  return (
    <div className="panel-enter cash-shift-workspace">
      {session ? (
        <CashShiftHeader
          session={session}
          onAudit={() => { setAuditSessionId(session.id); setAuditOpen(true); }}
          onMovement={canOperate ? () => setMovementOpen(true) : undefined}
        />
      ) : (
        <h2 className="text-lg font-extrabold">Caja y día comercial</h2>
      )}
      <div className="cash-shift-toolbar">
        <nav className="cash-shift-tabs" aria-label="Secciones de caja">
          {cashTabs.map((tab) => (
            <button key={tab.id} type="button" aria-current={activeTab === tab.id ? "page" : undefined} onClick={() => setActiveView(tab.view)}>
              <tab.icon size={16} aria-hidden="true" />{tab.label}
            </button>
          ))}
        </nav>
        {session && activeTab === "current" && (
          <section className="cash-shift-closing" aria-label="Conciliación y cierre">
            <button
              type="button"
              className="cash-shift-button cash-shift-close-button"
              disabled={!canClose}
              onClick={() => setCloseOpen(true)}
            >
              <Lock size={16} aria-hidden="true" />
              Conciliar y cerrar caja
            </button>
            <HelpTip label="Cómo se cierra el turno">
              Primero contás el efectivo y definís el cambio a dejar. Podés revisar las diferencias antes de confirmar el cierre.
            </HelpTip>
          </section>
        )}
      </div>
      <div className="space-y-4">
      {session ? (
        <>
          {activeTab === "current" && (
            <CashShiftBoard session={session} methods={methodItems} />
          )}
          {activeTab === "sales" ? (
          <>
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-bold">Ventas cobradas del turno</h2>
              <p className="text-xs text-slate-600">
                Total cobrado: {formatMoney(session.salesTotalMinor ?? 0)}
              </p>
            </div>
            <div className="grid gap-2 border-b border-slate-100 p-4 sm:grid-cols-3">
              {(Object.keys(typeLabels) as Array<keyof typeof typeLabels>).map(
                (type) => (
                  <div key={type} className="rounded-lg bg-slate-50 p-3">
                    <SmallLabel>{typeLabels[type]}</SmallLabel>
                    <strong className="mt-1 block">
                      {formatMoney(
                        session.salesByType?.[type] ?? channelTotals[type],
                      )}
                    </strong>
                  </div>
                ),
              )}
            </div>
            {paidOrders.length ? (
              <div className="max-h-[52vh] overflow-auto">
                <table className="dn-table min-w-[640px]">
                  <thead>
                    <tr>
                      <SortHeader sort={salesSort} column="number">Pedido</SortHeader>
                      <SortHeader sort={salesSort} column="type">Canal</SortHeader>
                      <SortHeader sort={salesSort} column="tableNumber">Mesa / cliente</SortHeader>
                      <SortHeader sort={salesSort} column="methodNames">Medios</SortHeader>
                      <SortHeader sort={salesSort} column="operationalStatus">Estado</SortHeader>
                      <SortHeader sort={salesSort} column="amountMinor" className="text-right whitespace-nowrap">Cobrado</SortHeader>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleSales.map(({ order, sale }) => (
                      <tr key={order.id}>
                        <td className="font-bold">#{order.number}</td>
                        <td>{typeLabels[order.type]}</td>
                        <td>
                          {order.tableNumber
                            ? `Mesa ${order.tableNumber}`
                            : order.customerNameSnapshot || "Sin cliente"}
                        </td>
                        <td>{sale.methodNames.join(" · ") || "Sin cobro neto"}</td>
                        <td>
                          <Badge tone="green">
                            {order.type === "DINE_IN" &&
                            order.operationalStatus === "DELIVERED"
                              ? "Mesa cerrada"
                              : statusLabels[order.operationalStatus]}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap text-right font-bold">
                          {formatMoney(sale.amountMinor)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="p-8 text-center text-sm text-slate-500">
                {session.salesByOrder ? "No hay ventas cobradas en esta caja." : "El detalle por turno no está disponible. Consultá el informe de caja."}
              </p>
            )}
            {salesPages > 1 && <div className="flex items-center justify-end gap-3 p-3 text-xs"><span>Página {visibleSalesPage} de {salesPages}</span><Button variant="secondary" disabled={visibleSalesPage===1} onClick={()=>setSalesPage(visibleSalesPage-1)}>Anterior</Button><Button variant="secondary" disabled={visibleSalesPage===salesPages} onClick={()=>setSalesPage(visibleSalesPage+1)}>Siguiente</Button></div>}
          </Card>
          </>
          ) : null}
          {activeTab === "movements" ? (
          <>
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3">
              <h2 className="text-sm font-bold">Movimientos de caja del turno</h2>
              <p className="text-xs text-slate-600">
                {manualMovements.length} movimientos
              </p>
            </div>
            {manualMovements.length ? (
              <>
              <div className="max-h-[52vh] overflow-auto">
                <table className="dn-table min-w-[640px]">
                  <thead>
                    <tr>
                      <SortHeader sort={movementSort} column="type">Tipo</SortHeader>
                      <SortHeader sort={movementSort} column="paymentMethodName">Medio</SortHeader>
                      <SortHeader sort={movementSort} column="reason">Motivo</SortHeader>
                      <SortHeader sort={movementSort} column="createdAt">Hora</SortHeader>
                      <SortHeader sort={movementSort} column="amountMinor" className="text-right whitespace-nowrap">Importe</SortHeader>
                      <th className="text-center">Estado / Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleMovements.map((movement) => {
                      const isReversal = Boolean(movement.referenceId);
                      const isReversed = Boolean(movement.reversedById);
                      const isIncome =
                        movement.type === "INCOME" ||
                        (movement.type === "ADJUSTMENT" && movement.amountMinor >= 0);
                      const canReverse = canOperate &&
                        !isReversal &&
                        !isReversed &&
                        ["INCOME", "EXPENSE", "WITHDRAWAL", "ADJUSTMENT"].includes(
                          movement.type,
                        );
                      return (
                        <tr
                          key={movement.id}
                          className={isReversed ? "opacity-50 line-through" : ""}
                        >
                          <td>
                            <Badge tone={movementTone(movement.type)}>
                              {movementTypeLabel(movement.type)}
                            </Badge>
                          </td>
                          <td className="font-medium">
                            {movement.paymentMethodName ||
                              movement.paymentMethodCode ||
                              "Efectivo"}
                          </td>
                          <td className="max-w-[260px] truncate text-slate-600">
                            {movement.reason}
                          </td>
                          <td className="whitespace-nowrap text-slate-600">
                            {new Date(movement.createdAt).toLocaleTimeString(
                              "es-AR",
                              { hour: "2-digit", minute: "2-digit" },
                            )}
                          </td>
                          <td
                            className={`whitespace-nowrap text-right font-bold ${
                              isIncome ? "text-emerald-700" : "text-rose-600"
                            }`}
                          >
                            {isIncome ? "+" : "-"}
                            {formatMoney(movement.amountMinor)}
                          </td>
                          <td className="whitespace-nowrap text-center">
                            {isReversed ? (
                              <Badge tone="slate">Anulado</Badge>
                            ) : isReversal ? (
                              <Badge tone="amber">Anulación</Badge>
                            ) : canReverse ? (
                              <Button
                                type="button"
                                variant="ghost"
                                className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                onClick={() => setReverseMovement(movement)}
                              >
                                Anular
                              </Button>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {manualMovements.length > movementsLimit ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3">
                  <span className="text-xs text-slate-600">
                    Mostrando {movementsLimit} de {manualMovements.length} movimientos
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setMovementsLimit((limit) => limit + 100)}
                  >
                    Mostrar más movimientos
                  </Button>
                </div>
              ) : null}
            </>
            ) : (
              <p className="p-8 text-center text-sm text-slate-500">
                No hay movimientos manuales en este turno.
              </p>
            )}
          </Card>
          {pendingDeliveryLedger.length ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <div>
                <p className="font-bold">
                  {pendingDeliveryLedger.length === 1
                    ? "Hay 1 rendición del turno sin conciliar"
                    : `Hay ${pendingDeliveryLedger.length} rendiciones del turno sin conciliar`}
                </p>
                <p className="mt-0.5 text-xs text-amber-800">
                  Ingresan {formatMoney(pendingDriverOwesMinor)} · salen{" "}
                  {formatMoney(pendingBusinessOwesMinor)}. Liquidá o usá cierre
                  forzado de este turno con motivo y PIN.
                </p>
              </div>
              <Badge tone="amber">Bloquea cierre normal</Badge>
            </div>
          ) : null}
          </>
          ) : null}
        </>
      ) : activeTab === "history" ? null : activeTab !== "current" ? (
        <Card className="p-5"><p className="text-sm">La caja está cerrada. Podés consultar las ventas y los movimientos de cada turno en el historial.</p><Button className="mt-3" variant="secondary" onClick={() => setActiveView("historial")}>Ir al historial</Button></Card>
      ) : (
        <Card className="grid min-h-[380px] place-items-center p-8 text-center">
          <div className="max-w-md">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-brand-50 text-brand-600">
              <CashRegister size={32} weight="duotone" />
            </div>
            <h3 className="mt-4 text-xl font-extrabold">
              La caja está cerrada
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              {canOperate
                ? "Abrila con el cambio inicial para habilitar mesas, pedidos y cobros. El día comercial quedará fijado."
                : "Podés consultar los turnos anteriores. Para abrir una nueva caja, revisá el estado de tu cuenta."}
            </p>
            <Button className="mt-5" disabled={!canOperate} onClick={() => setOpenModal(true)}>
              <PlusCircle size={18} /> Abrir caja
            </Button>
          </div>
        </Card>
      )}
      {activeTab === "history" && (
        <CashSessionHistory
          onReport={(id) => { setReportSessionId(id); setReportOpen(true); }}
          onAudit={(id) => { setAuditSessionId(id); setAuditOpen(true); }}
        />
      )}
      </div>
      <OpenCashModal open={openModal} onClose={() => setOpenModal(false)} />
      {movementOpen && (
        <MovementModal
          paymentMethods={data.paymentMethods}
          onClose={() => setMovementOpen(false)}
        />
      )}
      {session ? (
        <CloseCashModal
          open={closeOpen}
          session={session}
          methodItems={methodItems}
          pendingOrderCount={pendingOrderCount}
          pendingDeliveryCount={pendingDeliveryLedger.length}
          pendingDriverOwesMinor={pendingDriverOwesMinor}
          pendingBusinessOwesMinor={pendingBusinessOwesMinor}
          onGoTo={(path) => { setCloseOpen(false); navigate(path); }}
          onClose={() => setCloseOpen(false)}
          onReport={() => {
            setReportSessionId(session.id);
            setReportOpen(true);
          }}
          onClosed={(closed) => {
            void queryClient.invalidateQueries({
              queryKey: ["cash-session-history"],
            });
            setCloseOpen(false);
            setReportSessionId(closed.id);
            setReportOpen(true);
          }}
        />
      ) : null}
      <CashSessionReportModal
        open={reportOpen}
        sessionId={reportSessionId}
        onClose={() => setReportOpen(false)}
      />
      <ShiftAuditModal
        open={auditOpen}
        sessionId={auditSessionId ?? session?.id ?? null}
        onClose={() => setAuditOpen(false)}
      />
      <ReverseMovementModal
        movement={reverseMovement}
        onClose={() => setReverseMovement(null)}
      />
    </div>
  );
}

function OpenCashModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mutation = useApiMutation(
    (input: { openingAmountMinor: number; note?: string }) =>
      window.gastronomy.openCashSession(input),
    { onSuccess: onClose, onError: (value) => setError(humanError(value)) },
  );
  const close = () => {
    if (!mutation.isPending) onClose();
  };
  return (
    <OperationDialog
      open={open}
      onClose={close}
      closeDisabled={mutation.isPending}
      title="Abrir caja"
      area="Caja"
      crumb="Turno · Fondo inicial"
      width={680}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const value = parseMoneyInput(amount);
          if (value == null) return setError("Ingresá un importe válido.");
          mutation.mutate({
            openingAmountMinor: value,
            note: note || undefined,
          });
        }}
        className="op-form grid gap-4"
      >
        <OperationSection title="Apertura de turno">
          <OperationGrid>
            <Field label="Cambio / fondo inicial">
              <Input
                autoFocus
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                placeholder="50000"
                required
              />
            </Field>
            <Field label="Observación">
              <Textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Opcional"
              />
            </Field>
          </OperationGrid>
        </OperationSection>
        <OperationNote>
          El día comercial queda fijado al abrir la caja. La apertura habilita mesas,
          pedidos y cobros.
        </OperationNote>
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        <OperationFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={close}
            disabled={mutation.isPending}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            Abrir caja
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

function MovementModal({
  paymentMethods,
  onClose,
}: {
  paymentMethods: BootstrapDto["paymentMethods"];
  onClose(): void;
}) {
  const defaultMethodCode =
    paymentMethods.find((m) => m.code === "CASH" && m.active)?.code ??
    paymentMethods.find((m) => m.active)?.code ??
    "CASH";
  const [type, setType] = useState<CashMovementInput["type"]>("EXPENSE");
  const [paymentMethodCode, setPaymentMethodCode] = useState(defaultMethodCode);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [authorizerPin, setAuthorizerPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useApiMutation(
    (input: CashMovementInput) => window.gastronomy.registerCashMovement(input),
    { onSuccess: onClose, onError: (value) => setError(humanError(value)) },
  );
  const close = () => {
    if (!mutation.isPending) onClose();
  };
  const requiresAuthorization =
    type === "WITHDRAWAL" ||
    type === "EXPENSE" ||
    (type === "ADJUSTMENT" && amount.trim().startsWith("-"));
  const method = paymentMethods.find((item) => item.code === paymentMethodCode);
  const movementLabel = {
    INCOME: "Ingreso", EXPENSE: "Gasto", WITHDRAWAL: "Retiro", ADJUSTMENT: "Ajuste",
  }[type];
  return (
    <OperationDialog
      open
      onClose={close}
      closeDisabled={mutation.isPending}
      title="Movimiento de caja"
      area="Caja"
      crumb={`Turno · ${movementLabel} manual`}
      width={700}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (mutation.isPending) return;
          const parsed = parseMoneyInput(
            amount.startsWith("-") ? amount.slice(1) : amount,
          );
          const value =
            type === "ADJUSTMENT" && amount.trim().startsWith("-") && parsed != null
              ? -parsed
              : parsed;
          if (value == null) return setError("Importe inválido.");
          const needsAuthorization =
            type === "WITHDRAWAL" ||
            type === "EXPENSE" ||
            (type === "ADJUSTMENT" && value < 0);
          if (needsAuthorization && !/^\d{4,8}$/.test(authorizerPin))
            return setError("Ingresá un PIN de autorización válido.");
          mutation.mutate({
            type,
            paymentMethodCode,
            amountMinor: value,
            reason,
            ...(needsAuthorization ? { authorizerPin } : {}),
          });
        }}
        className="op-form grid gap-4"
      >
        <OperationSection title="Datos del movimiento">
          <OperationGrid>
            <Field label="Tipo">
              <Select
                value={type}
                onChange={(event) => {
                  setType(event.target.value as CashMovementInput["type"]);
                  setAuthorizerPin("");
                }}
              >
                <option value="INCOME">Ingreso</option>
                <option value="EXPENSE">Gasto</option>
                <option value="WITHDRAWAL">Retiro</option>
                <option value="ADJUSTMENT">Ajuste</option>
              </Select>
            </Field>
            <Field label="Medio">
              <Select
                value={paymentMethodCode}
                onChange={(event) => setPaymentMethodCode(event.target.value)}
              >
                {paymentMethods
                  .filter((m) => m.active && m.code !== "ACCOUNT")
                  .map((m) => (
                    <option key={m.code} value={m.code}>
                      {m.name}
                    </option>
                  ))}
              </Select>
            </Field>
          </OperationGrid>
          <OperationGrid>
            <Field label="Importe">
              <Input
                autoFocus
                inputMode="decimal"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                  if (type === "ADJUSTMENT" && !event.target.value.trim().startsWith("-"))
                    setAuthorizerPin("");
                }}
                placeholder={type === "ADJUSTMENT" ? "Positivo o negativo" : undefined}
              />
            </Field>
          </OperationGrid>
        </OperationSection>
        <OperationSection title="Detalle del movimiento">
          <Field label="Motivo">
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
            />
          </Field>
        </OperationSection>
        <OperationNote>
          {!method
            ? "Elegí un medio para ver su efecto en el efectivo esperado."
            : !method.affectsCash
              ? "Este medio no modifica el efectivo esperado de caja."
              : type === "ADJUSTMENT" && !amount.trim()
                ? "El signo del ajuste indica si el efectivo aumenta o disminuye."
                : requiresAuthorization
                  ? "El movimiento descuenta efectivo de caja."
                  : "El movimiento suma efectivo a la caja."}{" "}
          No se cuenta como venta.
        </OperationNote>
        {type === "WITHDRAWAL" ||
        type === "EXPENSE" ||
        (type === "ADJUSTMENT" && amount.trim().startsWith("-")) ? (
          <OperationSection title="Autorización">
            <OperationGrid columns={1}>
              <Field label="PIN de autorización">
                <Input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  value={authorizerPin}
                  onChange={(event) =>
                    setAuthorizerPin(event.target.value.replace(/\D/g, ""))
                  }
                  required
                />
              </Field>
            </OperationGrid>
          </OperationSection>
        ) : null}
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        <OperationFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={close}
            disabled={mutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            aria-live="polite"
            disabled={
              !reason.trim() ||
              mutation.isPending ||
              ((type === "WITHDRAWAL" ||
                type === "EXPENSE" ||
                (type === "ADJUSTMENT" && amount.trim().startsWith("-"))) &&
                !/^\d{4,8}$/.test(authorizerPin))
            }
          >
            {mutation.isPending ? (
              requiresAuthorization ? (
                "Verificando autorización…"
              ) : (
                "Registrando…"
              )
            ) : (
              <>{type === "INCOME" ? <ArrowUp /> : <ArrowDown />} Registrar</>
            )}
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

function CloseCashModal({
  open,
  session,
  methodItems,
  pendingOrderCount,
  pendingDeliveryCount,
  pendingDriverOwesMinor,
  pendingBusinessOwesMinor,
  onGoTo,
  onClose,
  onReport,
  onClosed,
}: {
  open: boolean;
  session: CashSessionDto;
  methodItems: ReturnType<typeof cashMethodSummary>;
  pendingOrderCount: number;
  pendingDeliveryCount: number;
  pendingDriverOwesMinor: number;
  pendingBusinessOwesMinor: number;
  onGoTo(path: "/salon" | "/pedidos"): void;
  onClose(): void;
  onReport(): void;
  onClosed(closed: CashSessionDto): void;
}) {
  const [counted, setCounted] = useState("");
  const [closingFloat, setClosingFloat] = useState("");
  const [force, setForce] = useState(false);
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const hasPendingOrders = pendingOrderCount > 0;
  const canForceForDeliveries = pendingDeliveryCount > 0 && !hasPendingOrders;
  useLayoutEffect(() => {
    if (!open) return;
    setCounted("");
    setClosingFloat(moneyInputValue(session.openingAmountMinor));
    setForce(false);
    setReason("");
    setPin("");
    setError(null);
    setReviewing(false);
  }, [open, session.id, session.openingAmountMinor]);
  useEffect(() => {
    if (canForceForDeliveries) return;
    setForce(false);
    setPin("");
  }, [canForceForDeliveries]);
  useEffect(() => {
    if (hasPendingOrders) setReviewing(false);
  }, [hasPendingOrders]);

  // An untouched count is pending, not a known zero. Keep this distinction
  // local to cash close so explicit "0" still participates in shortage checks.
  const countedMinor = counted.trim() === "" ? null : parseMoneyInput(counted);
  const closingFloatMinor =
    closingFloat.trim() === "" ? null : parseMoneyInput(closingFloat);
  const closingTotals = cashClosingTotals({
    ...session,
    countedAmountMinor: countedMinor,
    closingFloatAmountMinor: closingFloatMinor,
  });
  const differenceMinor =
    countedMinor == null ? null : countedMinor - session.expectedAmountMinor;
  const cashRemovedMinor =
    countedMinor == null || closingFloatMinor == null
      ? null
      : countedMinor - closingFloatMinor;
  const floatDifferenceMinor =
    closingFloatMinor == null
      ? null
      : closingFloatMinor - session.openingAmountMinor;
  const needsReason = differenceMinor != null && differenceMinor !== 0;
  const invalidFloat =
    countedMinor != null &&
    closingFloatMinor != null &&
    closingFloatMinor > countedMinor;
  const effectiveForce = force && canForceForDeliveries;
  const valid =
    countedMinor != null &&
    countedMinor >= 0 &&
    closingFloatMinor != null &&
    closingFloatMinor >= 0 &&
    !invalidFloat &&
    (!needsReason || Boolean(reason.trim())) &&
    !hasPendingOrders &&
    (!effectiveForce || (Boolean(reason.trim()) && pin.length >= 4));
  const mutation = useApiMutation(
    (input: CloseCashSessionInput) => window.gastronomy.closeCashSession(input),
    {
      onSuccess: (closed) => onClosed(closed),
      onError: (value) => setError(humanError(value)),
    },
  );
  const submit = () => {
    if (!valid || mutation.isPending || countedMinor == null || closingFloatMinor == null) return;
    mutation.mutate({
      countedAmountMinor: countedMinor,
      closingFloatAmountMinor: closingFloatMinor,
      force: effectiveForce,
      reason: reason.trim() || undefined,
      authorizerPin: effectiveForce ? pin : undefined,
    });
  };
  return (
    <OperationDialog
      open={open}
      onClose={onClose}
      closeDisabled={mutation.isPending}
      title={reviewing ? "Confirmar cierre definitivo" : "Conciliar y cerrar caja"}
      area="Caja"
      crumb={reviewing ? "Turno · Confirmación" : "Turno · Arqueo"}
      width={reviewing ? 740 : 820}
    >
      {reviewing ? (
        <div className="op-form grid gap-4">
          <OperationNote tone="warning">
            La diferencia corresponde al arqueo. La variación de cambio solo indica cuánto
            fondo se dejará respecto de la apertura.
          </OperationNote>
          <OperationSection title="Resumen del cierre">
            <OperationGrid columns={3}>
              <OperationMetric
                label="Esperado sin cambio"
                value={formatMoney(closingTotals.expectedAmountMinor)}
              />
              <OperationMetric
                label="Contado sin cambio"
                value={formatMoney(closingTotals.countedAmountMinor ?? 0)}
              />
              <OperationMetric
                label="Diferencia de arqueo"
                value={formatMoney(differenceMinor ?? 0)}
                tone={differenceMinor !== 0 ? "warning" : "neutral"}
              />
              <OperationMetric
                label="Cambio final"
                value={formatMoney(closingFloatMinor ?? 0)}
              />
              <OperationMetric
                label="Variación del cambio"
                value={formatMoney(floatDifferenceMinor ?? 0)}
              />
              <OperationMetric
                label="Efectivo a retirar"
                value={formatMoney(cashRemovedMinor ?? 0)}
                tone="positive"
              />
            </OperationGrid>
          </OperationSection>
          {reason.trim() ? (
            <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <strong>Observación: </strong>
              {reason.trim()}
            </p>
          ) : null}
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          <OperationFooter>
            <Button type="button" variant="secondary" onClick={() => setReviewing(false)}>
              <ArrowLeft /> Volver a revisar
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={mutation.isPending || hasPendingOrders}
              onClick={submit}
            >
              <Lock /> Confirmar cierre definitivo
            </Button>
          </OperationFooter>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) setReviewing(true);
          }}
          className="op-form grid gap-4"
        >
          {hasPendingOrders ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
              <p className="font-bold">No se puede cerrar la caja: hay {pendingOrderCount === 1 ? "1 pedido abierto" : `${pendingOrderCount} pedidos abiertos`}.</p>
              <p className="mt-1 text-xs leading-5">Cerrá o cancelá todos los pedidos abiertos, incluso los iniciados en turnos anteriores. El cierre forzado no permite saltear este bloqueo.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={() => onGoTo("/salon")}>Ir a Salón</Button>
                <Button type="button" variant="secondary" onClick={() => onGoTo("/pedidos")}>Ir a Pedidos</Button>
              </div>
            </div>
          ) : null}
          {pendingDeliveryCount ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-bold">
                {pendingDeliveryCount === 1
                  ? "Hay 1 rendición pendiente en este turno"
                  : `Hay ${pendingDeliveryCount} rendiciones pendientes en este turno`}
              </p>
              <p className="mt-1 text-xs leading-5">
                Repartidores deben {formatMoney(pendingDriverOwesMinor)} · el negocio debe{" "}
                {formatMoney(pendingBusinessOwesMinor)}. {hasPendingOrders ? "Las rendiciones podrán resolverse luego de cerrar los pedidos abiertos." : "El cierre normal será rechazado hasta conciliarlas; podés forzar sólo estas rendiciones con motivo y PIN."}
              </p>
            </div>
          ) : null}
          <OperationSection title="Composición del efectivo esperado">
            <CashBreakdown
              session={session}
              closingFloatMinor={closingFloatMinor ?? session.openingAmountMinor}
            />
          </OperationSection>
          <OperationSection title="Conteo y cambio para próxima apertura">
            <OperationGrid>
              <Field
                label="Total contado en caja"
                hint="Incluí el cambio final en este total; se mostrará separado en el informe."
                hintMode="inline"
              >
                <Input
                  autoFocus={!hasPendingOrders && pendingDeliveryCount === 0}
                  value={counted}
                  onChange={(event) => setCounted(event.target.value)}
                  inputMode="decimal"
                  placeholder="0,00"
                  required
                />
              </Field>
              <Field label="Cambio final para la próxima caja">
                <Input
                  value={closingFloat}
                  onChange={(event) => setClosingFloat(event.target.value)}
                  inputMode="decimal"
                  placeholder="0,00"
                  required
                />
              </Field>
              {differenceMinor != null ? (
                <Metric
                  label="Diferencia de arqueo"
                  value={differenceMinor}
                  danger={differenceMinor !== 0}
                />
              ) : null}
              {cashRemovedMinor != null ? (
                <Metric label="Efectivo a retirar" value={cashRemovedMinor} dark />
              ) : null}
              {floatDifferenceMinor != null ? (
                <p className="text-xs text-slate-500 sm:col-span-2">
                  Cambio: {formatMoney(session.openingAmountMinor)} →{" "}
                  <strong>{formatMoney(closingFloatMinor ?? 0)}</strong>. Variación:{" "}
                  <strong>{formatMoney(floatDifferenceMinor)}</strong>.
                </p>
              ) : null}
            </OperationGrid>
          </OperationSection>
          {invalidFloat ? (
            <ErrorMessage>
              El cambio final no puede superar el efectivo contado.
            </ErrorMessage>
          ) : null}
          {needsReason || effectiveForce ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={
                  needsReason ? "Motivo de la diferencia" : "Motivo del cierre forzado"
                }
              >
                <Textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Indicá el motivo"
                  required
                />
              </Field>
              {effectiveForce ? (
                <Field label="PIN de autorización">
                  <Input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={pin}
                    onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
                    placeholder="••••"
                    required
                  />
                </Field>
              ) : null}
            </div>
          ) : null}
          {methodItems.length ? (
            <OperationSection title="Medios de cobro y movimiento" aside="Informativo">
              <PaymentMethodSummary items={methodItems} />
            </OperationSection>
          ) : null}
          {canForceForDeliveries ? (
            <label className="flex items-start gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={force}
                onChange={(event) => {
                  setForce(event.target.checked);
                  setError(null);
                }}
                className="mt-0.5 accent-brand-600"
              />
              Forzar cierre con rendiciones pendientes (requiere motivo y autorización).
            </label>
          ) : !hasPendingOrders ? (
            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              No hay pedidos ni rendiciones pendientes. El cierre será normal; si hay
              diferencia de arqueo, su motivo no requiere cierre forzado.
            </p>
          ) : null}
          {!valid ? (
            <p className="text-xs text-slate-600" role="status">
              {countedMinor == null
                ? "Ingresá un total contado válido. "
                : countedMinor < 0
                  ? "El total contado no puede ser negativo. "
                  : ""}
              {closingFloatMinor == null
                ? "Ingresá un cambio final válido. "
                : closingFloatMinor < 0
                  ? "El cambio final no puede ser negativo. "
                  : ""}
              {invalidFloat ? "El cambio final supera el efectivo contado. " : ""}
              {needsReason && !reason.trim()
                ? "Indicá el motivo de la diferencia de arqueo. "
                : ""}
              {effectiveForce && !reason.trim()
                ? "Indicá el motivo del cierre forzado. "
                : ""}
              {effectiveForce && pin.length < 4
                ? "Ingresá el PIN de autorización (al menos 4 dígitos)."
                : ""}
            </p>
          ) : null}
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          <OperationFooter>
            <Button
              type="button"
              variant="secondary"
              className="mr-auto"
              onClick={onReport}
            >
              <Receipt /> Ver informe del turno antes de cerrar
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger" disabled={!valid}>
              <Receipt /> Revisar cierre
            </Button>
          </OperationFooter>
        </form>
      )}
    </OperationDialog>
  );
}

function CashBreakdown({ session, closingFloatMinor = session.closingFloatAmountMinor ?? session.openingAmountMinor }: { session: CashSessionDto; closingFloatMinor?: number }) {
  const rows = [
    ...cashDrawerComposition(session),
    { label: "Cambio apartado del efectivo", amountMinor: -closingFloatMinor },
  ];
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200">
      <div className="divide-y divide-slate-100 px-4">
        {rows.map(({ label, amountMinor }) => (
          <div key={label} className="flex justify-between py-2 text-xs">
            <span className="text-slate-600">{label}</span>
            <strong>{formatMoney(amountMinor || 0)}</strong>
          </div>
        ))}
        <div className="flex items-center justify-between py-3">
          <strong>Esperado sin cambio</strong>
          <strong className="text-xl">
            {formatMoney(session.expectedAmountMinor - closingFloatMinor)}
          </strong>
        </div>
        <p className="pb-3 text-xs leading-4 text-slate-600">Descontado el cambio a dejar</p>
      </div>
    </div>
  );
}

function PaymentMethodSummary({ items }: { items: ReturnType<typeof cashMethodSummary> }) {
  if (!items.length) return null;

  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {items.map((item) => {
          const hasManual = item.incomeMinor !== 0 || item.outMinor !== 0;
          return (
            <div
              key={item.code}
              className="flex flex-col justify-between rounded-lg bg-white p-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">{item.name}</span>
                <strong
                  className={
                    item.netMinor < 0
                      ? "text-rose-600"
                      : "text-slate-900"
                  }
                >
                  {formatMoney(item.netMinor)}
                </strong>
              </div>
              {hasManual ? (
                <div className="mt-1 flex flex-wrap gap-x-2 text-xs text-slate-600">
                  <span>Ventas: {formatMoney(item.salesMinor)}</span>
                  {item.incomeMinor > 0 ? (
                    <span className="text-emerald-700">
                      +Ingresos: {formatMoney(item.incomeMinor)}
                    </span>
                  ) : null}
                  {item.outMinor > 0 ? (
                    <span className="text-rose-600">
                      -Retiros/Gastos: {formatMoney(item.outMinor)}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function movementTypeLabel(type: CashMovementType): string {
  switch (type) {
    case "OPENING":
      return "Apertura";
    case "CLOSING":
      return "Cierre";
    case "SALE":
      return "Venta";
    case "SALE_VOID":
      return "Cobro deshecho";
    case "INCOME":
      return "Ingreso";
    case "EXPENSE":
      return "Gasto";
    case "WITHDRAWAL":
      return "Retiro";
    case "REFUND":
      return "Devolución";
    case "ADJUSTMENT":
      return "Ajuste";
  }
}

function movementTone(
  type: CashMovementType,
): "green" | "rose" | "amber" | "slate" {
  switch (type) {
    case "INCOME":
      return "green";
    case "EXPENSE":
    case "WITHDRAWAL":
      return "rose";
    case "ADJUSTMENT":
    case "SALE_VOID":
      return "amber";
    default:
      return "slate";
  }
}

function ReverseMovementModal({
  movement,
  onClose,
}: {
  movement: CashMovementDto | null;
  onClose(): void;
}) {
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (movement) {
      setReason("");
      setPin("");
      setError(null);
    }
  }, [movement]);

  const mutation = useApiMutation(
    (input: ReverseCashMovementInput) =>
      window.gastronomy.reverseCashMovement(input),
    {
      onSuccess: () => {
        onClose();
      },
      onError: (value) => setError(humanError(value)),
    },
  );

  if (!movement) return null;
  const cashEffect = reversalCashEffect(movement);

  return (
    <OperationDialog
      area="Caja"
      crumb="Movimiento original"
      open={Boolean(movement)}
      onClose={onClose}
      title="Anular movimiento de caja"
      headingBadge="Reversión"
      width={760}
      description={`Se generará un contra-movimiento para revertir el importe de ${formatMoney(movement.amountMinor)}.`}
    >
        <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!reason.trim()) return setError("Ingresá el motivo de anulación.");
          if (pin.length < 4) return setError("Ingresá el PIN de autorización.");
          mutation.mutate({
            movementId: movement.id,
            reason: reason.trim(),
            authorizerPin: pin,
          });
        }}
          className="grid gap-4"
        >
          <OperationReview id="caja-anular"
            facts={[
              { label: "Movimiento", value: movementTypeLabel(movement.type) },
              { label: "Cambio en el efectivo esperado", value: cashEffect == null ? "No cambia" : formatMoney(cashEffect) },
            ]}
            authorization={<>
        <Field label="Motivo de anulación">
          <Textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Explicá por qué se anula este movimiento"
            required
            autoFocus
          />
        </Field>
        <Field label="PIN de autorización">
          <Input
            type="password"
            inputMode="numeric"
            maxLength={8}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
            placeholder="••••"
            required
          />
        </Field>
            </>}
          >
        <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
          <p>
            <strong>Movimiento:</strong> {movementTypeLabel(movement.type)} de{" "}
            {formatMoney(movement.amountMinor)}
          </p>
          <p>
            <strong>Medio:</strong>{" "}
            {movement.paymentMethodName ||
              movement.paymentMethodCode ||
              "Efectivo"}
          </p>
          <p>
            <strong>Motivo original:</strong> {movement.reason}
          </p>
        </div>
          </OperationReview>
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          <OperationFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={!reason.trim() || pin.length < 4 || mutation.isPending}
            >
              Confirmar anulación
            </Button>
          </OperationFooter>
        </form>
    </OperationDialog>
  );
}

function Metric({
  label,
  value,
  danger,
  dark,
}: {
  label: string;
  value: number;
  danger?: boolean;
  dark?: boolean;
}) {
  return (
    <div
      className={
        dark
          ? "rounded-lg bg-slate-950 p-3 text-white"
          : "rounded-lg bg-slate-50 p-3"
      }
    >
      <SmallLabel dark={dark}>{label}</SmallLabel>
      <p
        className={`mt-1 text-lg font-extrabold ${danger ? "text-rose-600" : ""}`}
      >
        {value < 0 && dark ? "—" : formatMoney(value)}
      </p>
    </div>
  );
}

function SmallLabel({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <p className={`text-xs font-bold uppercase tracking-wide ${dark ? "text-slate-400" : "text-slate-600"}`}>
      {children}
    </p>
  );
}

function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-xs text-rose-700"
    >
      <WarningCircle className="mt-px shrink-0" size={16} /> {children}
    </p>
  );
}
