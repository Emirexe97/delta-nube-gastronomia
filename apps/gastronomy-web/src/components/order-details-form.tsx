import { useEffect, useRef, useState } from "react";
import type { BootstrapDto, CreateOrderInput, CustomerDto, OrderDto, OrderType, UpdateDraftOrderInput } from "@gastronomy/contracts";
import { ShoppingBag } from "@phosphor-icons/react";
import { Button, confirmPosAction, Field, Input, Select, Textarea, cn } from "@gastronomy/ui";
import { OperationDialog, OperationFooter } from "./operation-dialog";
import { OperationBar } from "./operation-desk";
import { bootstrapKey, useApiMutation } from "../api";
import { addTakeawayDraftToCache } from "../takeaway-draft-cache";
import { useQueryClient } from "@tanstack/react-query";
import { OrderCustomerSelector } from "./order-customer-selector";
import { formatMoney, humanError, parseMoneyInput, typeLabels } from "../lib";
import { useLicenseStatus } from "../hooks/use-license-status";
import type { IntakeChannel, IntakeFormSnapshot } from "../pages/draft-intake";
import "./order-details-form.css";
function toLocalDateTimeInput(date: Date) {
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

export function OrderModeButtons({ value, onChange, disabled }: {
  value: OrderType;
  onChange(type: "TAKEAWAY" | "DELIVERY"): void;
  disabled?: boolean;
}) {
  return <div className="order-details-segments" role="group" aria-label="Modalidad del pedido">
    {([["TAKEAWAY", "Retiro"], ["DELIVERY", "Envío"]] as const).map(([type, label]) => (
      <button key={type} type="button" disabled={disabled} aria-pressed={value === type}
        onClick={() => onChange(type)}>{label}</button>
    ))}
  </div>;
}

export interface OrderDetailsState {
  dirty: boolean;
  pending: boolean;
  preview?: { feeMinor: number; totalMinor: number };
}

export function NewOrderModal({
  open,
  type,
  data,
  editingOrder,
  initialCustomer,
  onClose,
  onSaved,
  inline = false,
  onFormStateChange,
  initialSnapshot,
  onDraftSnapshot,
  onIntakeChannelChange,
  operationId,
  allowMinimize,
}: {
  open: boolean;
  type: OrderType;
  data: BootstrapDto;
  editingOrder: OrderDto | null;
  initialCustomer: CustomerDto | null;
  onClose(): void;
  onSaved(order: OrderDto, channel?: IntakeChannel, pause?: boolean): void;
  inline?: boolean;
  onFormStateChange?(state: OrderDetailsState): void;
  initialSnapshot?: IntakeFormSnapshot | null;
  onDraftSnapshot?(snapshot: IntakeFormSnapshot): void;
  onIntakeChannelChange?(channel: IntakeChannel): void;
  operationId?: string;
  allowMinimize?: boolean;
}) {
  const [localId, setLocalId] = useState(() => "new:" + crypto.randomUUID());
  const [selectedType, setSelectedType] = useState<OrderType>(type);
  const [channel, setChannel] = useState<IntakeChannel>("COUNTER");
  const [reason, setReason] = useState("");
  const [authorizerPin, setAuthorizerPin] = useState("");
  const [reverseDeliverySettlement, setReverseDeliverySettlement] =
    useState(false);
  const [driverCashRemitted, setDriverCashRemitted] = useState(false);
  const [refundAmounts, setRefundAmounts] = useState<Record<string, string>>(
    {},
  );
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerAddressId, setCustomerAddressId] = useState<string | null>(
    null,
  );
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [driverUserId, setDriverUserId] = useState("");
  const [delay, setDelay] = useState("40");
  const [scheduleMode, setScheduleMode] = useState<"QUICK" | "SCHEDULED">(
    "QUICK",
  );
  const [timingChanged, setTimingChanged] = useState(false);
  const [scheduledAt, setScheduledAt] = useState("");
  const [fee, setFee] = useState("0");
  const initialForm = useRef<string | null>(null);
  const interactionBaseline = useRef<string | null>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [hydratedOrderId, setHydratedOrderId] = useState<string | null>(null);
  const initializedSession = useRef<string | null>(null);
  const submitLock = useRef(false);
  const pauseAfterCreate = useRef(false);
  const pendingRef = useRef(false);
  const submittedOrderId = useRef<string | null>(null);
  const hasChangesRef = useRef(false);
  const snapshotEdited = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const queryClient = useQueryClient();
  const license = useLicenseStatus();
  const createSnapshots = useRef(new WeakMap<object, BootstrapDto>());
  const currentOrderId = useRef(editingOrder?.id ?? null);
  currentOrderId.current = editingOrder?.id ?? null;
  const initialSnapshotRef = useRef(initialSnapshot);
  initialSnapshotRef.current = initialSnapshot;
  const drivers = data.users.filter(
    (user) => user.roleCode === "DELIVERY_DRIVER" && user.active,
  );
  const mutation = useApiMutation(
    (
      input: CreateOrderInput & {
        orderId?: string;
        reason?: string;
        authorizerPin?: string;
        refunds?: UpdateDraftOrderInput["refunds"];
        reverseDeliverySettlement?: boolean;
        driverCashRemitted?: boolean;
      },
    ) => {
      const { orderId, ...details } = input;
      return orderId
        ? window.gastronomy.updateDraftOrder({ ...details, orderId })
        : window.gastronomy.createOrder(details);
    },
    {
      onMutate: (input) => {
        const snapshot = queryClient.getQueryData<BootstrapDto>(bootstrapKey);
        if (!input.orderId && input.type === "TAKEAWAY" && snapshot) {
          const state = queryClient.getQueryState<BootstrapDto>(bootstrapKey);
          if (!state?.isInvalidated && state?.fetchStatus === "idle")
            createSnapshots.current.set(input, snapshot);
        }
      },
      applyBootstrapResult: (order, input) => {
        const snapshot = createSnapshots.current.get(input);
        createSnapshots.current.delete(input);
        return !input.orderId && input.type === "TAKEAWAY"
          ? addTakeawayDraftToCache(queryClient, snapshot, order)
          : false;
      },
      onSuccess: (order) => {
        initialForm.current = null;
        if (currentOrderId.current === submittedOrderId.current) onSaved(order, channel, pauseAfterCreate.current);
      },
      onError: (value) => {
        if (currentOrderId.current === submittedOrderId.current) setError(humanError(value));
      },
      onSettled: () => {
        pauseAfterCreate.current = false;
        submitLock.current = false;
        pendingRef.current = false;
      },
    },
  );

  useEffect(() => {
    const sessionKey = editingOrder?.id ?? (open ? "new" : null);
    if (open && sessionKey && initializedSession.current !== sessionKey) {
      initializedSession.current = sessionKey;
      snapshotEdited.current = false;
      interactionBaseline.current = null;
      setHydratedOrderId(sessionKey);
      const snapshot = initialSnapshotRef.current;
      setSelectedType(snapshot?.selectedType ?? editingOrder?.type ?? type);
      setChannel(snapshot?.channel ?? editingOrder?.intake?.channel ?? "COUNTER");
      const preferredAddress = initialCustomer?.addresses[0];
      setCustomerId(snapshot ? snapshot.customerId : editingOrder?.customerId ?? initialCustomer?.id ?? null);
      setCustomerAddressId(
        snapshot?.customerAddressId ?? (editingOrder ? null : (preferredAddress?.id ?? null)),
      );
      setName(snapshot?.name ?? editingOrder?.customerNameSnapshot ?? initialCustomer?.name ?? "");
      setPhone(snapshot?.phone ?? editingOrder?.customerPhoneSnapshot ?? initialCustomer?.phone ?? "");
      setAddress(snapshot?.address ?? (
        editingOrder?.deliveryAddressSnapshot ??
          preferredAddress?.address ??
          ""));
      setDriverUserId(snapshot?.driverUserId ?? editingOrder?.driverUserId ?? "");
      setNotes(snapshot?.notes ?? editingOrder?.notes ?? "");
      setError(null);
      setReason("");
      setAuthorizerPin("");
      setReverseDeliverySettlement(false);
      setDriverCashRemitted(false);
      setRefundAmounts({});
      const initialDelay = snapshot?.delay ?? (editingOrder?.promisedAt
        ? Math.max(
            1,
            Math.round(
              (new Date(editingOrder.promisedAt).valueOf() - Date.now()) /
                60_000,
            ),
          )
        : String(data.settings.quickDelayMinutes[2] ?? 40));
      setDelay(String(initialDelay));
      setScheduleMode(snapshot?.scheduleMode ?? (editingOrder?.scheduled ? "SCHEDULED" : "QUICK"));
      setTimingChanged(snapshot?.timingChanged ?? false);
      setScheduledAt(snapshot?.scheduledAt ?? (
        toLocalDateTimeInput(
          editingOrder?.promisedAt
            ? new Date(editingOrder.promisedAt)
            : new Date(Date.now() + 60 * 60_000),
        )));
      setFee(snapshot?.fee ?? (
        String(
          (editingOrder?.deliveryFeeMinor ??
            preferredAddress?.deliveryFeeMinor ??
            0) / 100,
        ).replace(".", ",")));
      initialForm.current = null;
    } else if (!open) {
      if (initializedSession.current === "new") setLocalId("new:" + crypto.randomUUID());
      initializedSession.current = null;
      setHydratedOrderId(null);
    }
  }, [editingOrder?.id, initialCustomer?.id, open, type]);

  useEffect(() => {
    if (!editingOrder && open && initializedSession.current === "new") {
      setSelectedType(type);
    }
  }, [editingOrder, open, type]);

  const isPaidEdit = Boolean(editingOrder && editingOrder.paidMinor > 0);
  const paidTypeChanged = Boolean(
    editingOrder && selectedType !== editingOrder.type,
  );
  const parsedFeeMinor = parseMoneyInput(fee);
  const feeValid = selectedType !== "DELIVERY" || parsedFeeMinor !== null;
  const newFeeMinor = selectedType === "DELIVERY" ? (parsedFeeMinor ?? 0) : 0;
  const previewTotalMinor = editingOrder
    ? Math.max(
        0,
        editingOrder.subtotalMinor -
          editingOrder.discountMinor -
          editingOrder.depositMinor +
          newFeeMinor,
      )
    : 0;
  const refundDueMinor = isPaidEdit
    ? Math.max(0, editingOrder!.paidMinor - previewTotalMinor)
    : 0;
  const refundLines = editingOrder
    ? editingOrder.payments.filter((payment) => payment.refundableMinor > 0)
    : [];
  useEffect(() => {
    if (!editingOrder || !isPaidEdit) return;
    setRefundAmounts((current) => {
      let remaining = refundDueMinor;
      const next: Record<string, string> = {};
      for (const payment of refundLines) {
        const requested =
          current[payment.id] == null
            ? 0
            : (parseMoneyInput(current[payment.id] ?? "0") ?? 0);
        const amount = Math.min(requested, payment.refundableMinor, remaining);
        next[payment.id] = String(amount / 100).replace(".", ",");
        remaining -= amount;
      }
      if (remaining > 0) {
        for (const payment of refundLines) {
          const already = parseMoneyInput(next[payment.id] ?? "0") ?? 0;
          const amount = Math.min(payment.refundableMinor - already, remaining);
          next[payment.id] = String((already + amount) / 100).replace(".", ",");
          remaining -= amount;
          if (!remaining) break;
        }
      }
      return next;
    });
  }, [editingOrder?.id, refundDueMinor, isPaidEdit]);
  const refunds = refundLines
    .map((payment) => ({
      paymentId: payment.id,
      amountMinor: parseMoneyInput(refundAmounts[payment.id] ?? "0") ?? 0,
    }))
    .filter((refund) => refund.amountMinor > 0);
  const refundsAllocatedMinor = refunds.reduce(
    (total, refund) => total + refund.amountMinor,
    0,
  );
  const refundsWithinLimits = refundLines.every(
    (payment) =>
      (parseMoneyInput(refundAmounts[payment.id] ?? "0") ?? 0) <=
      payment.refundableMinor,
  );
  const settledDeliveryLedger = Boolean(
    editingOrder &&
    data.deliveryLedger.some(
      (entry) =>
        entry.orderId === editingOrder.id && entry.status === "SETTLED",
    ),
  );
  const requiresSettlementReversal = settledDeliveryLedger;
  const requiresDriverCashRemittance = Boolean(
    editingOrder?.type === "DELIVERY" &&
    editingOrder.collectedByDriver &&
    selectedType === "TAKEAWAY",
  );

  const quickDelay = Number(delay);
  const quickDate = new Date(Date.now() + quickDelay * 60_000);
  const scheduledDate = new Date(scheduledAt);
  const scheduledValid =
    scheduleMode === "QUICK"
      ? Number.isFinite(quickDelay) &&
        Number.isInteger(quickDelay) &&
        quickDelay > 0 &&
        Number.isFinite(quickDate.valueOf())
      : Boolean(
          scheduledAt &&
          Number.isFinite(scheduledDate.valueOf()) &&
          scheduledDate.valueOf() > Date.now(),
        );
  const timingValid = Boolean(editingOrder && !timingChanged) || scheduledValid;
  const runMutation = (input: CreateOrderInput & {
    reason?: string; authorizerPin?: string; refunds?: UpdateDraftOrderInput["refunds"];
    reverseDeliverySettlement?: boolean; driverCashRemitted?: boolean;
  }) => {
    if (submitLock.current || mutation.isPending) return;
    submitLock.current = true;
    pendingRef.current = true;
    submittedOrderId.current = editingOrder?.id ?? null;
    onFormStateChange?.({ dirty: hasChangesRef.current, pending: true });
    mutation.mutate({ ...input, ...(editingOrder ? { orderId: editingOrder.id } : {}) });
  };
  const submit = () => {
    if (submitLock.current || mutation.isPending) return;
    if (!feeValid) {
      setError("Ingresá un costo de envío válido y no negativo.");
      return;
    }
    if (!timingValid) {
      setError(
        scheduleMode === "QUICK"
          ? "Ingresá una demora entera y positiva válida."
          : "Elegí una fecha y hora futuras válidas.",
      );
      return;
    }
    if (!name.trim() || !phone.trim()) {
      setError("Completá el nombre y el teléfono del cliente para continuar.");
      return;
    }
    if (selectedType === "DELIVERY" && !address.trim()) {
      setError("Ingresá la dirección del cliente para continuar.");
      return;
    }
    const promisedAt =
      editingOrder && !timingChanged
        ? editingOrder.promisedAt
        : scheduleMode === "SCHEDULED"
          ? scheduledDate.toISOString()
          : quickDate.toISOString();
    runMutation({
      type: selectedType,
      customerId,
      customerAddressId: selectedType === "DELIVERY" ? customerAddressId : null,
      customerName: name.trim(),
      customerPhone: phone.trim(),
      deliveryAddress:
        selectedType === "DELIVERY" ? address.trim() || null : null,
      deliveryFeeMinor: newFeeMinor,
      driverUserId: selectedType === "DELIVERY" ? driverUserId || null : null,
      promisedAt,
      scheduled: scheduleMode === "SCHEDULED",
      notes: notes || null,
      ...(isPaidEdit
        ? {
            reason: reason.trim(),
            authorizerPin,
            refunds,
            reverseDeliverySettlement,
            driverCashRemitted,
          }
        : {}),
    });
  };
  const customerValid = Boolean(
    name.trim() &&
    phone.trim() &&
    (selectedType !== "DELIVERY" || address.trim()),
  );
  const currentForm = JSON.stringify({
    channel,
    selectedType,
    customerId,
    customerAddressId,
    name,
    phone,
    address,
    driverUserId,
    delay,
    scheduleMode,
    timingChanged,
    scheduledAt,
    fee,
    notes,
    reason,
    authorizerPin,
    reverseDeliverySettlement,
    driverCashRemitted,
    refundAmounts,
  });
  // Take the baseline after defaults (including the initial time) are loaded.
  // Desk registration can render once between opening and hydration.
  if (open && hydratedOrderId === (editingOrder?.id ?? "new") && initialForm.current === null)
    initialForm.current = currentForm;
  const baseline = interactionBaseline.current ?? initialForm.current;
  const hasChanges = Boolean(baseline && baseline !== currentForm);
  hasChangesRef.current = hasChanges;
  useEffect(() => {
    // A switch of modality can reprice every line. Only preview a fee for the same price list.
    onFormStateChange?.({
      dirty: hasChanges,
      pending: mutation.isPending || pendingRef.current,
      preview: !paidTypeChanged && feeValid && selectedType === "DELIVERY"
        ? { feeMinor: newFeeMinor, totalMinor: previewTotalMinor } : undefined,
    });
  }, [hasChanges, mutation.isPending, onFormStateChange, paidTypeChanged, selectedType, feeValid, newFeeMinor, previewTotalMinor]);
  useEffect(() => {
    if (!open || !editingOrder || !onDraftSnapshot || hydratedOrderId !== editingOrder.id) return;
    // After typing and undoing, replace the previous snapshot with the restored fields.
    if (!hasChanges && !snapshotEdited.current) return;
    snapshotEdited.current = hasChanges;
    onDraftSnapshot({ channel, selectedType: selectedType === "DELIVERY" ? "DELIVERY" : "TAKEAWAY", customerId, customerAddressId, name, phone, address, driverUserId, delay, scheduleMode, timingChanged, scheduledAt, fee, notes });
  }, [open, editingOrder?.id, hydratedOrderId, hasChanges, onDraftSnapshot, channel, selectedType, customerId, customerAddressId, name, phone, address, driverUserId, delay, scheduleMode, timingChanged, scheduledAt, fee, notes]);
  useEffect(() => {
    if (!inline || !open) return;
    const frame = window.requestAnimationFrame(() => {
      formRef.current?.querySelector<HTMLInputElement>('input[role="combobox"], input:not([type="hidden"]):not([disabled])')?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [inline, open, editingOrder?.id]);
  const cancel = async () => {
    if (mutation.isPending || submitLock.current) return;
    if (hasChanges) {
      const confirmed = await confirmPosAction({
        title: "Descartar cambios del pedido",
        description: "Hay cambios sin guardar en los datos del pedido. Si cerrás, se perderán.",
        confirmLabel: "Descartar cambios",
        cancelLabel: "Seguir editando",
        destructive: true,
        context: "Pedidos · Datos",
      });
      if (!confirmed || mutation.isPending || submitLock.current) return;
    }
    onClose();
  };

  const form = (
      <form
        ref={formRef}
        onChangeCapture={() => {
          // Capture the pre-edit snapshot even when the inline panel opened
          // while the draft was still being hydrated.
          if (interactionBaseline.current === null) interactionBaseline.current = currentForm;
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (timingValid) submit();
        }}
        className="order-details-form grid gap-4"
      >
        <fieldset disabled={mutation.isPending} className="m-0 grid min-w-0 gap-4 border-0 p-0">
        <div className="order-details-options">
        <div className="order-details-choice">
          <span className="order-details-label" aria-hidden="true">Modalidad del pedido</span>
          <OrderModeButtons value={selectedType} onChange={setSelectedType} />
        </div>
        <div className="order-details-choice" role="group" aria-label="Canal de ingreso">
          <span className="order-details-label" aria-hidden="true">Canal de ingreso</span>
          <div className="order-details-segments">
            {([["COUNTER", "Mostrador"], ["PHONE", "Teléfono"], ["WHATSAPP", "WhatsApp"], ["MOBILE", "Móvil"]] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={channel === value} onClick={() => {
                setChannel(value);
                if (editingOrder) onIntakeChannelChange?.(value);
              }}>{label}</button>
            ))}
          </div>
        </div>
        </div>
        {!editingOrder ? (
          <div className="text-xs text-slate-600">
            Podés comenzar por los productos y completar el cliente antes de confirmar.
          </div>
        ) : null}
        <div className="order-details-customer">
        <OrderCustomerSelector
          open={open}
          type={selectedType}
          customerId={customerId}
          name={name}
          phone={phone}
          address={address}
          customerAddressId={customerAddressId}
          deliveryFee={fee}
          setName={setName}
          setPhone={setPhone}
          setAddress={setAddress}
          setCustomerId={setCustomerId}
          setCustomerAddressId={setCustomerAddressId}
          setDeliveryFee={setFee}
        />
        </div>
        {selectedType === "DELIVERY" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Costo de envío"
              hint={
                editingOrder && paidTypeChanged
                  ? "Al cambiar la modalidad, este importe se aplica al pedido."
                  : "Si elegís un domicilio registrado, este valor se recuerda para próximos envíos."
              }
            >
              <Input
                value={fee}
                onChange={(event) => setFee(event.target.value)}
                inputMode="decimal"
              />
              {!feeValid ? (
                <span
                  role="alert"
                  className="text-xs font-medium text-rose-700"
                >
                  Ingresá un costo válido (vacío equivale a 0).
                </span>
              ) : null}
            </Field>
            <Field label="Repartidor">
              <Select
                value={driverUserId}
                onChange={(event) => setDriverUserId(event.target.value)}
              >
                <option value="">Asignar después</option>
                {drivers.map((driver) => (
                  <option key={driver.id} value={driver.id}>
                    {driver.fullName}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : null}
        <Field label="Hora de entrega">
          <div className="mb-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setTimingChanged(true);
                setScheduleMode("QUICK");
              }}
              className={cn(
                "h-9 rounded-lg text-xs font-bold",
                scheduleMode === "QUICK"
                  ? "bg-brand-700 text-white"
                  : "bg-slate-100 text-slate-600",
              )}
            >
              Demora rápida
            </button>
            <button
              type="button"
              onClick={() => {
                setTimingChanged(true);
                setScheduleMode("SCHEDULED");
              }}
              className={cn(
                "h-9 rounded-lg text-xs font-bold",
                scheduleMode === "SCHEDULED"
                  ? "bg-brand-700 text-white"
                  : "bg-slate-100 text-slate-600",
              )}
            >
              Fecha y hora
            </button>
          </div>
          {scheduleMode === "QUICK" ? (
            <>
              <div className="flex flex-wrap gap-2">
                {data.settings.quickDelayMinutes.map((minutes) => (
                  <button
                    type="button"
                    key={minutes}
                    onClick={() => {
                      setTimingChanged(true);
                      setDelay(String(minutes));
                    }}
                    className={cn(
                      "h-9 rounded-lg px-3 text-xs font-bold",
                      Number(delay) === minutes
                        ? "bg-brand-700 text-white"
                        : "bg-slate-100 text-slate-600",
                    )}
                  >
                    {minutes} min
                  </button>
                ))}
                <Input
                  className="w-20"
                  value={delay}
                  onChange={(event) => {
                    setTimingChanged(true);
                    setDelay(event.target.value);
                  }}
                  inputMode="numeric"
                />
              </div>
              <p className="text-xs font-bold text-brand-700">
                Hora de entrega:{" "}
                {Number.isFinite(quickDate.valueOf())
                  ? quickDate.toLocaleTimeString("es-AR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "—"}
              </p>
              {!scheduledValid ? (
                <p role="alert" className="text-xs font-medium text-rose-700">
                  Ingresá una demora entera y positiva válida.
                </p>
              ) : null}
            </>
          ) : (
            <>
              <Input
                type="datetime-local"
                min={toLocalDateTimeInput(new Date())}
                value={scheduledAt}
                onChange={(event) => {
                  setTimingChanged(true);
                  setScheduledAt(event.target.value);
                }}
                required
              />
              <p
                className={cn(
                  "mt-1 text-xs font-bold",
                  scheduledValid ? "text-brand-700" : "text-rose-700",
                )}
              >
                {scheduledValid
                  ? "Se mostrará como pedido programado."
                  : "Elegí una fecha y hora futuras."}
              </p>
            </>
          )}
        </Field>
        <Field label="Observaciones">
          <Textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Detalles para cocina o entrega"
          />
        </Field>
        {isPaidEdit ? (
          <div className="grid gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-sm font-bold text-amber-950">
              Cambio de pedido ya cobrado
            </p>
            {!paidTypeChanged ? (
              <p className="text-xs text-amber-900">
                Un pedido cobrado no admite guardar cambios de datos dentro de
                la misma modalidad. Cambiá entre retiro y envío para continuar.
              </p>
            ) : null}
            <p className="text-xs text-amber-900">
              Total actualizado: {formatMoney(previewTotalMinor)} · Cobrado:{" "}
              {formatMoney(editingOrder!.paidMinor)}
              {refundDueMinor > 0
                ? ` · Devolver: ${formatMoney(refundDueMinor)}`
                : previewTotalMinor > editingOrder!.paidMinor
                  ? ` · Quedará pendiente: ${formatMoney(previewTotalMinor - editingOrder!.paidMinor)}`
                  : ""}
              . Los precios de los productos no se modifican.
            </p>
            {refundDueMinor > 0 ? (
              <>
                <p className="text-xs text-amber-900">
                  Indicá cómo se devuelve la diferencia usando los pagos
                  originales. Cuenta corriente reduce deuda; efectivo y otros
                  medios requieren devolución efectiva.
                </p>
                {editingOrder!.type === "DELIVERY" &&
                editingOrder!.collectedByDriver ? (
                  <p className="text-xs font-semibold text-amber-950">
                    Este efectivo lo cobró el repartidor: la devolución al
                    cliente debe coordinarse físicamente con él y no se registra
                    como egreso de caja del negocio.
                  </p>
                ) : null}
                {refundLines.map((payment) => (
                  <Field
                    key={payment.id}
                    label={`${payment.methodName} · máximo ${formatMoney(payment.refundableMinor)}`}
                  >
                    <Input
                      inputMode="decimal"
                      value={refundAmounts[payment.id] ?? "0"}
                      onChange={(event) =>
                        setRefundAmounts((current) => ({
                          ...current,
                          [payment.id]: event.target.value,
                        }))
                      }
                    />
                  </Field>
                ))}
                <p
                  className={cn(
                    "text-xs font-bold",
                    refundsAllocatedMinor === refundDueMinor
                      ? "text-emerald-800"
                      : "text-rose-700",
                  )}
                >
                  Distribuido: {formatMoney(refundsAllocatedMinor)} de{" "}
                  {formatMoney(refundDueMinor)}
                </p>
              </>
            ) : null}
            {requiresSettlementReversal ? (
              <label className="flex items-start gap-2 text-xs text-amber-950">
                <input
                  type="checkbox"
                  checked={reverseDeliverySettlement}
                  onChange={(event) =>
                    setReverseDeliverySettlement(event.target.checked)
                  }
                />
                <span>
                  Confirmo que se recuperó físicamente el dinero del repartidor
                  (o se le devolvió el importe que el negocio le adeudaba). La
                  reversión financiera quedará registrada; no se debe confirmar
                  antes de realizar este movimiento real.
                </span>
              </label>
            ) : null}
            {requiresDriverCashRemittance ? (
              <label className="flex items-start gap-2 text-xs text-amber-950">
                <input
                  type="checkbox"
                  checked={driverCashRemitted}
                  onChange={(event) =>
                    setDriverCashRemitted(event.target.checked)
                  }
                />
                <span>
                  Confirmo que el efectivo del cliente retenido por el
                  repartidor fue entregado físicamente al negocio. El sistema no
                  registrará un ingreso ficticio en caja.
                </span>
              </label>
            ) : null}
            <Field label="Motivo del cambio (obligatorio)">
              <Textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Ej.: el cliente cambió de retiro a envío"
              />
            </Field>
            <Field label="PIN de autorización (obligatorio)">
              <Input
                type="password"
                inputMode="numeric"
                value={authorizerPin}
                onChange={(event) =>
                  setAuthorizerPin(event.target.value.replace(/\D/g, ""))
                }
                maxLength={8}
              />
            </Field>
          </div>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700"
          >
            {error}
          </p>
        ) : null}
        {inline ? (
          <div className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50 py-3">
            {renderActions()}
          </div>
        ) : (
          <OperationFooter>{renderActions()}</OperationFooter>
        )}
        </fieldset>
      </form>
  );

  function renderActions() {
    const cannotStart = mutation.isPending || !data.cashSession ||
      license.data?.canOperate !== true || !scheduledValid || !feeValid;
    const startPartial = (pause: boolean) => {
      if (submitLock.current || cannotStart) return;
      pauseAfterCreate.current = pause;
      runMutation({
        type: selectedType,
        customerId,
        customerAddressId: selectedType === "DELIVERY" ? customerAddressId : null,
        customerName: name.trim() || null,
        customerPhone: phone.trim() || null,
        deliveryAddress: selectedType === "DELIVERY" ? address.trim() || null : null,
        deliveryFeeMinor: selectedType === "DELIVERY" ? newFeeMinor : 0,
        driverUserId: selectedType === "DELIVERY" ? driverUserId || null : null,
        promisedAt:
          scheduleMode === "SCHEDULED"
            ? scheduledDate.toISOString()
            : quickDate.toISOString(),
        scheduled: scheduleMode === "SCHEDULED",
        notes: notes || null,
      });
    };
    return (
      <>
        <Button
          type="button"
          variant="secondary"
          onClick={cancel}
          disabled={mutation.isPending}
        >
          {inline ? "Volver a productos" : "Cancelar"}
        </Button>
        <Button
          type="submit"
          disabled={
            mutation.isPending ||
            !data.cashSession ||
            (!editingOrder && license.data?.canOperate !== true) ||
            !feeValid ||
            !timingValid ||
            !customerValid ||
            (isPaidEdit && !paidTypeChanged) ||
            (isPaidEdit &&
              (!reason.trim() ||
                authorizerPin.length < 4 ||
                (requiresSettlementReversal && !reverseDeliverySettlement) ||
                (requiresDriverCashRemittance && !driverCashRemitted))) ||
            (refundDueMinor > 0 &&
              (refundsAllocatedMinor !== refundDueMinor ||
                !refundsWithinLimits))
          }
        >
          {mutation.isPending ? "Guardando…" : inline ? "Guardar datos" : editingOrder ? "Guardar y volver al pedido" : "Crear pedido"}
        </Button>
        {!editingOrder && <>
          <Button type="button" variant="secondary" disabled={cannotStart || !hasChanges} onClick={() => startPartial(false)}>
            <ShoppingBag size={16} /> Guardar y cargar productos
          </Button>
          <Button type="button" variant="secondary" disabled={cannotStart || !hasChanges} onClick={() => startPartial(true)}>
            Pausar pedido
          </Button>
        </>}
      </>
    );
  }

  if (inline) return open ? (
    <section role="region" aria-label="Datos del cliente y envío">
      {form}
    </section>
  ) : null;
  return (
    <OperationDialog
      open={open}
      onClose={cancel}
      closeDisabled={mutation.isPending}
      confirmClose={false}
      area="Pedidos"
      crumb="Datos"
      title={editingOrder
        ? `Editar datos · ${typeLabels[selectedType]}`
        : selectedType === "TAKEAWAY" ? "Nuevo pedido para retirar" : "Nuevo envío"}
      description={editingOrder ? `Pedido #${editingOrder.number} · los productos cargados se conservan${editingOrder.printedAt ? " · reimprimí la comanda para reflejar los cambios" : ""}` : "Datos del cliente y de la entrega"}
      width={760}
    >
      {allowMinimize && !editingOrder && <OperationBar entry={{
        disabled: mutation.isPending,
        leave: onClose,
        task: {
          id: operationId ?? localId, page: "/pedidos",
          newType: selectedType === "DELIVERY" ? "DELIVERY" : "TAKEAWAY",
          label: [selectedType === "DELIVERY" ? "Envío" : "Retiro", name || phone || "Nuevo"].join(" · "),
          form: { channel, selectedType: selectedType === "DELIVERY" ? "DELIVERY" : "TAKEAWAY", customerId,
            customerAddressId, name, phone, address, driverUserId, delay, scheduleMode, timingChanged, scheduledAt, fee, notes },
        },
      }} />}
      {form}
    </OperationDialog>
  );
}
