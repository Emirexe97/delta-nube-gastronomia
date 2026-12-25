import type { OrderDto, PayOrderInput, TableSplitReceipt, TableSplitRequest } from "@gastronomy/contracts";

export function hasActiveTableSplit(order: Pick<OrderDto, "payments">) {
  return order.payments.some(payment => payment.split && payment.refundableMinor > 0);
}

export function canAddTableRound(order: OrderDto): boolean {
  return order.type === "DINE_IN" && Boolean(order.tableId) && order.lifecycleStatus === "CONFIRMED" &&
    !["CANCELLED", "DELIVERED"].includes(order.operationalStatus) &&
    order.paidMinor > 0 && order.paidMinor < order.totalMinor && hasActiveTableSplit(order);
}

// Integer half-up rounding. Consecutive differences distribute any discount
// and deposit across the lines without inventing or losing a cent.
function prorate(total: number, units: number, count: number) {
  if (!count) return 0;
  return Number((BigInt(total) * BigInt(units) + BigInt(Math.floor(count / 2))) / BigInt(count));
}

export function tableSplitView(order: OrderDto) {
  const used = new Map<string, { quarters: number; amountMinor: number }>();
  for (const payment of order.payments) {
    if (!payment.split?.items || payment.refundableMinor <= 0) continue;
    for (const item of payment.split.items) {
      const previous = used.get(item.itemId) ?? { quarters: 0, amountMinor: 0 };
      previous.quarters += item.quarters;
      previous.amountMinor += item.amountMinor;
      used.set(item.itemId, previous);
    }
  }
  const subtotal = order.items.reduce((sum, item) => sum + item.lineTotalMinor, 0);
  let running = 0;
  const items = order.items.map(item => {
    const before = prorate(order.totalMinor, running, subtotal);
    running += item.lineTotalMinor;
    const paid = used.get(item.id);
    return {
      itemId: item.id, name: item.productNameSnapshot,
      totalMinor: prorate(order.totalMinor, running, subtotal) - before,
      totalQuarters: item.quantity * 4, paidQuarters: paid?.quarters ?? 0,
      paidItemsMinor: paid?.amountMinor ?? 0,
    };
  });
  // An extra round can change how a fixed discount/deposit is distributed.
  // Never reprice a collected portion or strand cents on a fully paid line.
  const remaining = items.map(item => item.totalQuarters === item.paidQuarters
    ? 0 : Math.max(0, item.totalMinor - item.paidItemsMinor));
  const weight = remaining.reduce((sum, value) => sum + value, 0);
  const unassigned = order.totalMinor - items.reduce((sum, item) => sum + item.paidItemsMinor, 0);
  if (weight !== unassigned) {
    let accumulated = 0;
    const fallback = items.reduce((sum, item) => sum + item.totalQuarters - item.paidQuarters, 0);
    items.forEach((item, index) => {
      const before = prorate(unassigned, accumulated, weight || fallback);
      accumulated += weight ? remaining[index]! : item.totalQuarters - item.paidQuarters;
      item.totalMinor = item.paidItemsMinor + prorate(unassigned, accumulated, weight || fallback) - before;
    });
  }
  return {
    version: order.version ?? 0, totalMinor: order.totalMinor, paidMinor: order.paidMinor,
    balanceMinor: Math.max(0, order.totalMinor - order.paidMinor), items,
    history: order.payments.map(payment => ({
      paymentId: payment.id, createdAt: payment.createdAt,
      operatorName: payment.operatorName ?? "Caja", methodName: payment.methodName,
      amountMinor: payment.amountMinor, refundedMinor: payment.refundedMinor,
      mode: payment.split?.mode ?? "FULL" as const,
      ...(payment.split?.parts ? { parts: payment.split.parts } : {}),
      ...(payment.split?.items ? { items: payment.split.items.map(({ name, quarters }) => ({ name, quarters })) } : {}),
      voidRequested: payment.split?.voidRequested === true && payment.refundableMinor > 0,
    })),
  };
}

/** Recalculate from the authoritative order inside the payment transaction. */
export function quoteTableSplit(order: OrderDto, split: TableSplitRequest) {
  if (order.type !== "DINE_IN" || !order.tableId || order.lifecycleStatus !== "CONFIRMED" ||
      ["CANCELLED", "DELIVERED"].includes(order.operationalStatus))
    throw new Error("Solo se puede dividir una mesa confirmada y abierta.");
  if (!split || !Number.isSafeInteger(split.expectedVersion) || split.expectedVersion !== (order.version ?? 0))
    throw new Error("La mesa cambió. Actualizá el pedido y revisá el saldo antes de cobrar.");
  const view = tableSplitView(order);
  if (!view.balanceMinor) throw new Error("La mesa ya está pagada.");
  const receipt: TableSplitReceipt = { mode: split.mode, balanceAfterMinor: 0 };
  let amountMinor = 0;
  if (split.mode === "AMOUNT") {
    amountMinor = split.amountMinor;
  } else if (split.mode === "EQUAL") {
    if (!Number.isSafeInteger(split.parts) || split.parts < 2 || split.parts > 99 || split.parts > view.balanceMinor)
      throw new Error("Elegí entre 2 y 99 partes de al menos un centavo.");
    receipt.parts = split.parts;
    amountMinor = Math.ceil(view.balanceMinor / split.parts);
  } else if (split.mode === "ITEMS") {
    if (!Array.isArray(split.items) || !split.items.length || split.items.length > view.items.length)
      throw new Error("Seleccioná los consumos que querés cobrar.");
    const available = new Map(view.items.map(line => [line.itemId, line]));
    receipt.items = split.items.map(selection => {
      const item = available.get(selection?.itemId);
      if (!item || !Number.isSafeInteger(selection.quarters) || selection.quarters <= 0 ||
          selection.quarters > item.totalQuarters - item.paidQuarters)
        throw new Error("Hay consumos repetidos, ya cobrados o con cantidad inválida.");
      available.delete(item.itemId);
      const amount = prorate(item.totalMinor - item.paidItemsMinor, selection.quarters, item.totalQuarters - item.paidQuarters);
      if (amount <= 0) throw new Error("La porción seleccionada no tiene saldo. Revisá la cantidad.");
      amountMinor += amount;
      return { itemId: item.itemId, name: item.name, quarters: selection.quarters, amountMinor: amount };
    });
  } else throw new Error("Modalidad de cobro de mesa inválida.");
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > view.balanceMinor)
    throw new Error("El importe debe ser positivo y no superar el saldo pendiente de la mesa.");
  receipt.balanceAfterMinor = view.balanceMinor - amountMinor;
  return { amountMinor, receipt };
}

export function validateTableSplitPayment(order: OrderDto, input: PayOrderInput) {
  const { amountMinor, receipt } = quoteTableSplit(order, input.split!);
  const payment = input.payments[0];
  if (input.payments.length !== 1 || !payment || ["ACCOUNT", "MP_QR"].includes(payment.methodCode) ||
      payment.amountMinor !== amountMinor || input.change || input.driverUserId || input.payDriverNow ||
      input.collectedByDriver || (payment.receivedMinor != null && payment.receivedMinor !== amountMinor))
    throw new Error("El cobro individual debe coincidir con la parte elegida y usar un solo medio, sin vuelto.");
  return receipt;
}
