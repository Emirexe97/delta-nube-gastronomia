import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useStore } from "zustand";
import { Printer, Wallet } from "@phosphor-icons/react";
import type { BootstrapDto, OrderDto, PrintJobDto } from "@gastronomy/contracts";
import { guardOrderAction } from "@gastronomy/domain";
import { Button } from "@gastronomy/ui";
import { OperationDialog, OperationFooter } from "./operation-dialog";
import { isOrderPrintActive, orderPrintCoordinator } from "../order-print";
import { refreshOrderPrintState } from "../order-print-cache";
import { humanError } from "../lib";
import { useLicenseStatus } from "../hooks/use-license-status";
import { isDemoMode } from "../demo/install-demo";
import "./quick-operations.css";

const has = (data: BootstrapDto, permission: string) =>
  data.currentUser.permissions.some(p => p === "*" || p === permission);

export function isCurrent(order: OrderDto) {
  return order.lifecycleStatus !== "DRAFT" && !["DELIVERED", "CANCELLED"].includes(order.operationalStatus);
}

export function PanelShortcuts({ data, order, onOpen }: {
  data: BootstrapDto;
  order: OrderDto;
  onOpen: (id: string, pay: boolean) => void;
}) {
  const shortcuts = useOrderShortcuts(data, onOpen);
  return <>
    {shortcuts.pendingLabel(order)}
    <div className="focus-order-actions">{shortcuts.buttons(order)}</div>
    {shortcuts.feedback}
    {shortcuts.dialog}
  </>;
}

type Confirmation = { order: OrderDto; job?: PrintJobDto; action: "REPRINT" | "RETRY" | "RECEIVED" };

type BillHistory = { pending?: PrintJobDto; printed?: boolean };

// One controller per surface, not per search result. All surfaces share the same
// native single-flight coordinator and durable queue, including retries.
export function useOrderShortcuts(
  data: BootstrapDto,
  onOpen: (id: string, pay: boolean) => void,
  onPrinted?: (message: string) => void,
) {
  const client = useQueryClient();
  const license = useLicenseStatus();
  const jobs = useStore(orderPrintCoordinator.store, state => state.jobs);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const [receiving, setReceiving] = useState(false);
  const receiveLock = useRef(false);
  const canCollect = has(data, "payments.collect");
  const canPrint = has(data, "orders.reprint");
  const canFinish = Boolean(data.cashSession) && (license.data?.canOperate === true || license.data?.state === "EXPIRED");
  const canPay = (order: OrderDto) => canCollect && canFinish && isCurrent(order) && guardOrderAction(order, "PAY").allowed;
  const mayPrint = (order: OrderDto) => canPrint && canFinish && isCurrent(order) && guardOrderAction(order, "PRINT_BILL").allowed;
  const bills = useMemo(() => {
    const index = new Map<string, BillHistory>();
    for (const job of data.printJobs) {
      if (job.kind !== "CUSTOMER_BILL" || job.paymentId) continue;
      const history = index.get(job.orderId) ?? {};
      if (job.status === "PRINTED") history.printed = true;
      if (["QUEUED", "RECOVERING", "FAILED"].includes(job.status)) history.pending ??= job;
      index.set(job.orderId, history);
    }
    return index;
  }, [data.printJobs]);

  // A completed native job must not dismiss a later search or a confirmation.
  const intent = useRef(0);
  const keepOpen = () => { intent.current++; };
  useLayoutEffect(() => keepOpen, []);

  function print(order: OrderDto, retryJobId?: string) {
    if (isOrderPrintActive(orderPrintCoordinator.store.getState().jobs[order.id])) return;
    const request = ++intent.current;
    setFeedback(null);
    void orderPrintCoordinator.run({
      orderId: order.id, orderNumber: order.number, kind: "CUSTOMER_BILL",
      ...(retryJobId ? { retryJobId } : {}),
    }, undefined, () => refreshOrderPrintState(client, order.id)).then(result => {
      const text = result.status === "SKIPPED" ? "Impresión cancelada." :
        isDemoMode ? "Cuenta simulada; no se envió a una impresora." : `Cuenta del pedido #${order.number} enviada a la impresora.`;
      setFeedback({ text });
      if (request === intent.current && result.status === "PRINTED" && !isDemoMode) onPrinted?.(text);
    }).catch(error => setFeedback({ text: humanError(error), error: true }));
  }

  function requestPrint(order: OrderDto, received = false) {
    const current = orderPrintCoordinator.store.getState().jobs[order.id];
    if (!mayPrint(order) || isOrderPrintActive(current)) return;
    keepOpen();
    const { pending, printed } = bills.get(order.id) ?? {};
    if (pending && pending.status !== "RECOVERING") {
      setConfirmation({ order, job: pending, action: received ? "RECEIVED" : "RETRY" });
    } else if (!pending && !received) {
      if (printed || (current?.kind === "CUSTOMER_BILL" && current.status === "PRINTED")) {
        setConfirmation({ order, action: "REPRINT" });
      } else print(order);
    }
  }

  async function confirmAction() {
    if (!confirmation || receiveLock.current) return;
    const { order, job, action } = confirmation;
    const latest = data.orders.find(o => o.id === order.id);
    const pending = bills.get(order.id)?.pending;
    if (!latest || !mayPrint(latest) || pending?.id !== job?.id || pending?.status === "RECOVERING" ||
        isOrderPrintActive(orderPrintCoordinator.store.getState().jobs[order.id])) {
      setConfirmation(null);
      setFeedback({ text: "La operación ya no está disponible. Revisá el pedido.", error: true });
      return;
    }
    if (action !== "RECEIVED") {
      setConfirmation(null);
      print(latest, job?.id);
      return;
    }
    if (!job || typeof window.gastronomy.confirmPrintReceived !== "function") return;
    receiveLock.current = true;
    setReceiving(true);
    try {
      await window.gastronomy.confirmPrintReceived({ jobId: job.id });
      orderPrintCoordinator.dismiss(order.id);
      await refreshOrderPrintState(client, order.id);
      setConfirmation(null);
      setFeedback({ text: "Salida confirmada sin enviar otra copia." });
    } catch (error) {
      setConfirmation(null);
      setFeedback({ text: humanError(error), error: true });
    } finally {
      receiveLock.current = false;
      setReceiving(false);
    }
  }

  const dialog = (
    <OperationDialog area="Pedidos" crumb="Impresión" title={confirmation?.action === "RECEIVED" ? "Confirmar salida del ticket" : "Confirmar reimpresión"} width={520}
      open={Boolean(confirmation)} onClose={() => setConfirmation(null)} closeDisabled={receiving}>
      <p><strong>Pedido #{confirmation?.order.number}</strong></p>
      <p>{confirmation?.action === "RECEIVED"
        ? "Confirmá sólo si verificaste que la cuenta salió completa. No se enviará otra copia."
        : confirmation?.action === "RETRY"
          ? "Verificá primero si la cuenta salió. Reintentá sólo si no salió para evitar una copia duplicada."
          : "Esta cuenta ya se imprimió. ¿Querés enviar otra copia?"}</p>
      <OperationFooter>
        <Button type="button" variant="secondary" disabled={receiving} onClick={() => setConfirmation(null)}>Cancelar</Button>
        <Button type="button" disabled={receiving} onClick={() => void confirmAction()}>
          {confirmation?.action === "RECEIVED" ? "Confirmar sin reenviar" : "Confirmar impresión"}
        </Button>
      </OperationFooter>
    </OperationDialog>
  );

  function buttons(order: OrderDto) {
    const { pending, printed } = bills.get(order.id) ?? {};
    const job = jobs[order.id];
    const busy = isOrderPrintActive(job);
    const reprint = printed || (job?.kind === "CUSTOMER_BILL" && job.status === "PRINTED");
    return <>
      {canPay(order) && <Button type="button" onClick={() => onOpen(order.id, true)}><Wallet size={16} /> Cobrar</Button>}
      {mayPrint(order) && !pending && <Button type="button" variant="secondary" disabled={busy}
        onClick={() => requestPrint(order)}><Printer size={16} /> {busy ? "Enviando…" : reprint ? "Reimprimir cuenta" : "Imprimir cuenta"}</Button>}
      {mayPrint(order) && pending && pending.status !== "RECOVERING" && <>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => requestPrint(order)}>Reintentar</Button>
        {typeof window.gastronomy?.confirmPrintReceived === "function" && <Button type="button" variant="secondary" disabled={busy}
          onClick={() => requestPrint(order, true)}>Ya salió</Button>}
      </>}
    </>;
  }

  function pendingLabel(order: OrderDto) {
    const pending = bills.get(order.id)?.pending;
    if (!pending || !mayPrint(order)) return null;
    return <small className="quick-ops-pending">Cuenta pendiente · {pending.status === "RECOVERING" ? "En recuperación" : pending.status === "QUEUED" ? "Salida sin confirmar" : "Falló"}</small>;
  }

  return { buttons, dialog, canPay, pendingLabel, keepOpen,
    feedback: feedback && <p className={feedback.error ? "quick-ops-error" : "quick-ops-feedback"} role={feedback.error ? "alert" : "status"}>{feedback.text}</p> };
}
