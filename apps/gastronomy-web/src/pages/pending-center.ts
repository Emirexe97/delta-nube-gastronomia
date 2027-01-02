import type { BootstrapDto, UserDto, WebInboxSnapshot } from "@gastronomy/contracts";
import { isOrderPrintActive, type OrderPrintState } from "../order-print";
import { channelLabel, intakeChannel, isIntakeDraft, isIntakeOverdue } from "./draft-intake";

export type CenterInput = Pick<
  BootstrapDto,
  "currentUser" | "orders" | "cashSession" | "printJobs"
>;
export type PendingCategory = "WEB" | "DRAFT" | "PRINT";
export type PendingTask = {
  id: string;
  at: string;
  title: string;
  detail: string;
  owner: string;
  action: string;
} & ({ category: "WEB" } | { category: "DRAFT" } | { category: "PRINT"; orderId: string });

export function handlesWebAndDrafts(user: UserDto) {
  return (
    ["ADMIN", "MANAGER", "CASHIER"].includes(user.roleCode) &&
    user.permissions.includes("orders.edit")
  );
}

/** A read-only projection, never a second queue or a source of sales totals. */
export function pendingCenter(
  data: CenterInput,
  now: number,
  printing: Record<string, OrderPrintState>,
  inbox: WebInboxSnapshot | null | undefined,
) {
  const { currentUser: user, cashSession: shift } = data;
  const desk = handlesWebAndDrafts(user);
  const waiter = user.roleCode === "WAITER";
  const canReviewPrint =
    user.roleCode !== "DELIVERY_DRIVER" && user.permissions.includes("orders.reprint");
  if (!desk && !canReviewPrint) return null;

  const tasks: PendingTask[] = [];
  const counts = { WEB: desk ? (inbox?.pendingCount ?? 0) : 0, PRINT: 0, DRAFT: 0 };
  const open = shift?.status === "OPEN";
  if (desk) {
    for (const row of inbox?.pending ?? []) {
      tasks.push({
        category: "WEB",
        id: row.id,
        at: row.createdAt,
        title: "Solicitud " + row.reference,
        detail: !open
          ? "Caja cerrada · podés revisar"
          : !user.permissions.includes("orders.create")
            ? "Solo revisión"
            : "Sin confirmar",
        owner: "Caja",
        action: "Revisar solicitud",
      });
    }
    if (open)
      for (const order of data.orders) {
        if (
          !isIntakeDraft(order) ||
          order.paidMinor ||
          order.operationalStatus !== "PENDING" ||
          order.cashSessionCreatedId !== shift.id ||
          !isIntakeOverdue(order, now)
        )
          continue;
        const intake = order.intake;
        const mobile = intake?.owner === "MOBILE";
        const free = intake?.owner === "FREE";
        const late = order.promisedAt && Date.parse(order.promisedAt) < now;
        const reason = late
          ? "Hora prometida vencida"
          : intake?.state === "WAITING"
            ? "En espera"
            : "Carga demorada";
        tasks.push({
          category: "DRAFT",
          id: order.id,
          at: order.createdAt,
          title: (order.type === "DELIVERY" ? "Envío #" : "Retiro #") + order.number,
          detail: channelLabel(intakeChannel(order)) + " · " + reason,
          owner: free
            ? "Disponible"
            : mobile
              ? (intake.ownerName || "Cajero") + " · móvil"
              : intake?.ownerName || "Caja",
          action: free ? "Tomar borrador" : mobile ? "Revisar toma" : "Retomar pedido",
        });
        counts.DRAFT++;
      }
  }
  if (canReviewPrint && open && data.printJobs.length) {
    const orders = new Map(data.orders.map((order) => [order.id, order]));
    const seen = new Set<string>();
    // The repository and print cache are newest-first, as in OrderEditor.pendingFor.
    for (const job of data.printJobs) {
      if (job.status === "PRINTED") continue;
      const order = orders.get(job.orderId);
      if (
        !order ||
        order.lifecycleStatus !== "CONFIRMED" ||
        order.operationalStatus === "CANCELLED"
      )
        continue;
      if (waiter && (order.type !== "DINE_IN" || order.waiterUserId !== user.id)) continue;
      if (
        order.cashSessionCreatedId !== shift.id &&
        Date.parse(job.createdAt) < Date.parse(shift.openedAt)
      )
        continue;
      const key = job.orderId + ":" + job.kind;
      if (seen.has(key)) continue;
      seen.add(key);
      const current = printing[job.orderId];
      if (
        job.status === "RECOVERING" ||
        isOrderPrintActive(current) ||
        (current?.resultJobId === job.id && current.status === "PRINTED")
      )
        continue;
      const document = job.kind === "KITCHEN_ORDER" ? "Comanda" : "Cuenta";
      const context = order.tableNumber != null ? "Mesa " + order.tableNumber + " · " : "";
      tasks.push({
        category: "PRINT",
        id: job.id,
        orderId: order.id,
        at: job.createdAt,
        title: document + " #" + order.number,
        detail: context + (job.status === "QUEUED" ? "Verificar si salió" : "Falló la impresión"),
        owner:
          order.type === "DINE_IN"
            ? order.waiterName || (waiter ? user.fullName : "Salón")
            : "Caja",
        action: "Revisar impresión",
      });
      counts.PRINT++;
    }
  }
  const time = (value: string) =>
    Number.isFinite(Date.parse(value)) ? Date.parse(value) : Infinity;
  tasks.sort((a, b) => time(a.at) - time(b.at) || a.id.localeCompare(b.id));
  return { tasks, counts, desk, total: counts.WEB + counts.PRINT + counts.DRAFT };
}
