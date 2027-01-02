import type { SqliteGastronomyRepository } from "@gastronomy/database";
import type { MercadoPagoQr } from "./mercado-pago-qr";
import type { PrintJobDto, QrIntent } from "@gastronomy/contracts";
// @ts-ignore Node's native test runner needs the explicit TypeScript extension.
import { WaiterRequestError, type RelayRequest } from "./waiter-relay.ts";

const id = (v: unknown, min = 1): v is string =>
  typeof v === "string" &&
  v.length >= min &&
  v.length <= 128 &&
  /^[\w-]+$/.test(v);
const fail = (code: string, message: string): never => {
  throw new WaiterRequestError(code, message);
};

function readBatch(p: Record<string, unknown>) {
  if (
    !id(p.requestId, 16) ||
    !id(p.tableId) ||
    !(p.expectedOrderId === null || id(p.expectedOrderId)) ||
    (p.printMode != null && p.printMode !== "FULL" && p.printMode !== "ADDED" && p.printMode !== "NONE") ||
    !Array.isArray(p.lines) ||
    !p.lines.length ||
    p.lines.length > 80
  )
    throw new WaiterRequestError(
      "invalid_batch",
      "Revisá la mesa y los productos de la tanda.",
    );
  const lines = p.lines.map((raw: unknown) => {
    const row = raw as Record<string, unknown>;
    if (
      !row ||
      !id(row.lineId, 8) ||
      !id(row.productId) ||
      (row.secondProductId != null && !id(row.secondProductId)) ||
      !Number.isSafeInteger(row.quantity) ||
      Number(row.quantity) < 1 ||
      Number(row.quantity) > 99 ||
      (row.note != null &&
        (typeof row.note !== "string" || row.note.length > 300))
    ) {
      throw new WaiterRequestError(
        "invalid_batch",
        "Cantidad, producto u observación inválida.",
      );
    }
    return {
      lineId: row.lineId,
      productId: row.productId,
      ...(id(row.secondProductId) ? { secondProductId: row.secondProductId } : {}),
      quantity: Number(row.quantity),
      ...(typeof row.note === "string" ? { note: row.note } : {}),
    };
  });
  return {
    requestId: p.requestId,
    tableId: p.tableId,
    ...(id(p.expectedCashSessionId)
      ? { expectedCashSessionId: p.expectedCashSessionId }
      : {}),
    expectedOrderId: p.expectedOrderId,
    ...(p.printMode === "FULL" || p.printMode === "ADDED" || p.printMode === "NONE"
      ? { printMode: p.printMode as "FULL" | "ADDED" | "NONE" }
      : {}),
    // Preserve the phone's original timestamp verbatim across relay retries.
    // Missing/non-string values deliberately remain absent so the repository
    // applies its conservative pending-review fallback.
    ...(typeof p.submittedAt === "string"
      ? { submittedAt: p.submittedAt }
      : {}),
    lines,
  };
}

async function cashierQrRequest(
  repo: SqliteGastronomyRepository, token: string, p: Record<string, unknown>,
  qr: Pick<MercadoPagoQr, "start" | "check">,
) {
  const { action, orderId, intentId, expectedVersion, expectedBalanceMinor, test } = p;
  const invalid = () => fail("invalid_request", "Solicitud de cobro QR inválida.");
  if (!id(orderId)) return invalid();
  try {
    let intent: QrIntent;
    if (action === "START") {
      if (Object.keys(p).some(k => !["action", "orderId", "expectedVersion", "expectedBalanceMinor", "test"].includes(k)) ||
          !Number.isSafeInteger(expectedVersion) || !Number.isSafeInteger(expectedBalanceMinor) ||
          Number(expectedBalanceMinor) <= 0 || typeof test !== "boolean") return invalid();
      intent = await qr.start({
        orderId, version: Number(expectedVersion), amountMinor: Number(expectedBalanceMinor), test,
      }, repo.cashierQrLedger(token, orderId));
    } else {
      if ((action !== "CHECK" && action !== "CANCEL") || !id(intentId) ||
          Object.keys(p).some(k => !["action", "orderId", "intentId"].includes(k))) return invalid();
      intent = await qr.check({ orderId, intentId }, action === "CANCEL", repo.cashierQrLedger(token, orderId, intentId));
    }
    // Never return the provider order, account, token, references or settlement.
    const { id: localId, number, amountMinor, state, qrImage } = intent;
    return { id: localId, orderId, number, amountMinor, state, test: intent.test, qrImage };
  } catch (error) {
    if (error instanceof WaiterRequestError) throw error;
    if (error instanceof Error && "code" in error && error.code === "waiter_session_invalid")
      return fail("unauthorized", "Volvé a vincularte en caja.");
    return fail("rejected", "No se pudo verificar el QR. Consultá el mismo pedido en caja antes de volver a cobrar.");
  }
}

/** Narrow allowlist: the bridge never forwards arbitrary repository or cash-register methods. */
export function handleWaiterRequest(
  repo: SqliteGastronomyRepository,
  request: RelayRequest,
  dispatch: (jobId: string, kind: PrintJobDto["kind"]) => void,
  qr?: Pick<MercadoPagoQr, "start" | "check">,
) {
  const p = request.params;
  if (!p || typeof p !== "object" || Array.isArray(p))
    return fail("invalid_request", "Solicitud inválida.");
  try {
    if (request.kind === "pair" && request.method === "waiter.pair") {
      if (
        !id(p.challengeId, 32) ||
        typeof p.pin !== "string" ||
        !/^\d{4,8}$/.test(p.pin)
      )
        return fail("pair_failed", "El PIN o el código no son válidos.");
      const resume = typeof p.pairNonce === "string" && /^[a-fA-F0-9]{64}$/.test(p.pairNonce) &&
        id(request.requestId, 8)
        ? { pairNonce: p.pairNonce, requestId: request.requestId }
        : undefined;
      return repo.pairWaiterSession({ challengeId: p.challengeId, pin: p.pin }, resume);
    }
    if (request.kind !== "rpc" || !id(request.sessionId, 32))
      return fail("unauthorized", "Volvé a vincularte en caja.");
    const token = request.sessionId;
    switch (request.method) {
      case "cashier.qr":
        if (!qr) return fail("rejected", "El cobro QR no está disponible en caja.");
        return cashierQrRequest(repo, token, p, qr);
      case "cashier.getRefunds": {
        const offset = p.offset ?? 0;
        if (Object.keys(p).some(k => k !== "offset") || !Number.isSafeInteger(offset) || Number(offset) < 0)
          return fail("invalid_request", "Página de pagos inválida.");
        return repo.getCashierRefunds(token, Number(offset));
      }
      case "cashier.getTables":
        return repo.getCashierTables(token);
      case "cashier.getCheckout":
        if (!id(p.orderId)) return fail("invalid_request", "Pedido inválido.");
        return repo.getCashierCheckout(token, p.orderId);
      case "cashier.getState":
      case "cashier.getMenu": {
        const offset = p.offset ?? 0;
        if (!Number.isSafeInteger(offset) || Number(offset) < 0)
          return fail("invalid_request", "Página inválida.");
        return request.method === "cashier.getState"
          ? repo.getCashierState(token, Number(offset))
          : repo.getCashierMenu(token, Number(offset));
      }
      case "cashier.getCustomers":
        if (Object.keys(p).some(k => k !== "phone") || typeof p.phone !== "string" || p.phone.length > 64)
          return fail("invalid_request", "Búsqueda de cliente inválida.");
        return repo.getCashierCustomers(token, p.phone);
      case "cashier.command": {
        const result = repo.submitCashierCommand(token, p);
        if (result.created && result.printJobId) dispatch(result.printJobId, result.printKind ?? "KITCHEN_ORDER");
        if (p.action === "TABLE_PRINT" || p.action === "ORDER_PRINT" || p.action === "TABLE_BATCH" || p.action === "COLLECT" || p.action === "REFUND") return result;
        // Avoid another relay round trip for every item. Never convert a
        // committed sale into a failure if this optional read is unavailable.
        try {
          const order = repo.getCashierState(token, 0, result.orderId).orders[0];
          if (order && Buffer.byteLength(JSON.stringify(order)) <= 256 * 1024)
            return { ...result, order };
        } catch { /* A normal state refresh will reconcile the receipt. */ }
        return result;
      }
      case "waiter.heartbeat": {
        if (!Number.isSafeInteger(p.pendingCount) || Number(p.pendingCount) < 0 || Number(p.pendingCount) > 10000 ||
            (p.lastIssue !== undefined && (typeof p.lastIssue !== "string" || !["network", "box", "busy", "timeout", "session", "storage"].includes(p.lastIssue))) ||
            (p.lastIssueAt !== undefined && (typeof p.lastIssueAt !== "string" || p.lastIssueAt.length > 32 || !p.lastIssue)))
          return fail("invalid_request", "Informe de contacto inválido.");
        try {
          return repo.recordWaiterHeartbeat(token, {
            pendingCount: Number(p.pendingCount),
            ...(typeof p.lastIssue === "string" ? { lastIssue: p.lastIssue } : {}),
            ...(typeof p.lastIssueAt === "string" ? { lastIssueAt: p.lastIssueAt } : {}),
          });
        } catch (error) {
          if (error instanceof Error && "code" in error && error.code === "invalid_heartbeat")
            return fail("invalid_request", "Informe de contacto inválido.");
          throw error;
        }
      }
      case "waiter.getState":
        if (p.tablesOnly === true) return repo.getWaiterTableState(token);
        return repo.getWaiterSessionState(token, p.menuProtocol === 2);
      case "waiter.getMenuPage": {
        if (!Number.isSafeInteger(p.offset) || Number(p.offset) < 0 || typeof p.version !== "string" || !/^[a-f0-9]{64}$/.test(p.version))
          return fail("invalid_request", "Página de menú inválida.");
        return repo.getWaiterMenuPage(token, {offset: Number(p.offset), version: p.version});
      }
      case "waiter.getTable": {
        if (!id(p.tableId)) return fail("invalid_request", "Mesa inválida.");
        return repo.getWaiterTable(token, { tableId: p.tableId });
      }
      case "waiter.tablePayment": {
        if (!id(p.tableId) || !id(p.orderId) || !id(p.requestId, 16))
          return fail("invalid_request", "Solicitud de cobro inválida.");
        const result = repo.submitWaiterTablePayment(token, p);
        if (result.created && result.printJobId) dispatch(result.printJobId, "CUSTOMER_BILL");
        return result;
      }
      case "waiter.reprintTable": {
        if (!id(p.tableId) || !id(p.orderId) || !id(p.requestId, 16) ||
            (p.scope !== "FULL" && p.scope !== "ADDED"))
          return fail("invalid_request", "Solicitud de reimpresión inválida.");
        const result = repo.reprintWaiterTable(token, {
          tableId: p.tableId,
          orderId: p.orderId,
          requestId: p.requestId,
          scope: p.scope,
        });
        if (result.created && result.printJobId) dispatch(result.printJobId, "KITCHEN_ORDER");
        return result;
      }
      case "waiter.getBatch": {
        if (!id(p.requestId, 16))
          return fail("invalid_request", "Identificador de tanda inválido.");
        return (
          repo.getWaiterBatch(token, p.requestId) ?? {
            requestId: p.requestId,
            status: "NOT_FOUND",
          }
        );
      }
      case "waiter.revoke":
        repo.revokeWaiterSession(token);
        return { revoked: true };
      case "waiter.submitBatch": {
        const input = readBatch(p);
        const result = repo.submitWaiterBatch(token, input);
        if (result.created && result.printJobId) dispatch(result.printJobId, "KITCHEN_ORDER");
        if (result.created && result.orderId) {
          // The mutation already committed. A failed, changed or oversized
          // table read must never turn the receipt into a rejection.
          try {
            const table = repo.getWaiterTable(token, { tableId: input.tableId });
            if (table.orderId === result.orderId && table.tableId === input.tableId &&
                Buffer.byteLength(JSON.stringify(table)) <= 128 * 1024)
              return { ...result, table };
          } catch { /* Mobile falls back to its usual authorized table read. */ }
        }
        return result;
      }
      default:
        return fail("invalid_request", "Operación no disponible.");
    }
  } catch (e) {
    if (e instanceof WaiterRequestError) throw e;
    const msg = e instanceof Error ? e.message : "";
    if (request.kind === "pair" && msg === "PIN de mozo incorrecto.")
      return fail("invalid_pin", "El PIN del mozo es incorrecto.");
    if (
      request.kind === "pair" &&
      (msg.startsWith("El QR venció o fue bloqueado.") ||
        msg === "El QR pertenece a otro turno.")
    )
      return fail(
        "pairing_expired",
        "El QR venció o pertenece a otro turno. Solicitá uno nuevo en caja.",
      );
    if (request.kind === "pair")
      return fail(
        "pair_failed",
        "No se pudo vincular. Revisá tu PIN y solicitá otro QR en la caja.",
      );
    if (e instanceof Error && "code" in e && e.code === "waiter_session_invalid")
      return fail(
        "unauthorized",
        "La sesión venció, fue revocada o cambió el turno. Volvé a escanear en caja.",
      );
    if (request.method === "cashier.command" && p.action === "REFUND")
      return fail("rejected", p.authorizerPin === undefined
        ? "No hay una devolución confirmada. Revisá los pagos del pedido antes de volver a autorizar."
        : "No se pudo autorizar la devolución. Revisá el PIN, el saldo y el pedido en caja.");
    if (
      /mesa|producto|stock|pedido|tanda|impresora|impresión de este tipo en curso|cantidad|comanda|línea|combo|pizza|mitad|elegible|el turno cambió|cliente|dirección|teléfono|envío|adicional/i.test(
        msg,
      ) &&
      !/SQLITE|constraint|SELECT |INSERT |UPDATE |DELETE |file:|[A-Z]:\\/i.test(
        msg,
      )
    )
      return fail("rejected", msg.slice(0, 160));
    if (request.method === "waiter.tablePayment")
      return fail("rejected", "No se pudo registrar la operación. Revisá el saldo de la mesa en caja.");
    if (request.method === "cashier.command")
      return fail("rejected", "No se pudo guardar el pedido. Revisá los datos y volvé a intentar.");
    throw e;
  }
}
