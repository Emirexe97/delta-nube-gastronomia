import type {
  OrderDto,
  OrderIntake,
  UpdateOrderIntakeInput,
} from "@gastronomy/contracts";
import type { SqliteGastronomyRepository } from "./sqlite-repository";

type Store = SqliteGastronomyRepository["db"];
type Row = Record<string, unknown>;
export type CashierSession = ReturnType<
  SqliteGastronomyRepository["requireCashierSession"]
>;

export function readIntake(row: Row): OrderIntake | undefined {
  if (!row.intake_owner) return undefined;
  return {
    owner: row.intake_owner as OrderIntake["owner"],
    ownerName: String(row.intake_name),
    channel: row.intake_channel as OrderIntake["channel"],
    state: row.intake_state as OrderIntake["state"],
    revision: Number(row.intake_revision),
    updatedAt: String(row.intake_updated),
  };
}

// Guard the existing POS mutations too, not just buttons in the intake board.
// TEMP triggers belong to this connection; no application functions are needed
// to read, validate or migrate a backup. The session never crosses the IPC.
export function guardOrderIntake(db: Store, session: () => string | null) {
  db.function("active_cashier_hash", session);
  for (const [table, field, verbs] of [
    ["orders", "id", ["UPDATE", "DELETE"]],
    ["order_items", "order_id", ["INSERT", "UPDATE", "DELETE"]],
    ["order_item_modifiers", "order_item_id", ["INSERT", "UPDATE", "DELETE"]],
  ] as const) {
    for (const verb of verbs) {
      const key = (verb === "INSERT" ? "NEW." : "OLD.") + field;
      const orderId =
        table === "order_item_modifiers"
          ? "(SELECT order_id FROM order_items WHERE id=" + key + ")"
          : key;
      db.exec(`CREATE TEMP TRIGGER guard_intake_${table}_${verb} BEFORE ${verb} ON main.${table}
        WHEN EXISTS (SELECT 1 FROM order_intakes i JOIN orders o ON o.id=i.order_id
          WHERE i.order_id=${orderId} AND o.lifecycle_status='DRAFT'
          AND (i.owner='FREE' OR (i.owner='MOBILE' AND i.session_hash IS NOT active_cashier_hash())))
        BEGIN SELECT RAISE(ABORT,'Tomá el pedido en la bandeja antes de modificarlo.'); END;`);
    }
  }
}

export function validateIntake(p: Record<string, unknown>) {
  if (
    (p.channel !== undefined &&
      !["PHONE", "COUNTER", "MOBILE", "WHATSAPP"].some(
        (c) => c === p.channel,
      )) ||
    (p.state !== undefined && p.state !== "EDITING" && p.state !== "WAITING")
  )
    throw new Error("Canal o estado del pedido inválido.");
}

export function writeIntake(
  db: Store,
  id: string,
  intake: OrderIntake,
  sessionHash: string | null,
) {
  db.prepare(
    `INSERT INTO order_intakes(order_id,channel,state,owner,owner_name,session_hash,revision,updated_at)
    VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(order_id) DO UPDATE SET channel=excluded.channel,state=excluded.state,
      owner=excluded.owner,owner_name=excluded.owner_name,session_hash=excluded.session_hash,
      revision=excluded.revision,updated_at=excluded.updated_at`,
  ).run(
    id,
    intake.channel,
    intake.state,
    intake.owner,
    intake.ownerName,
    sessionHash,
    intake.revision,
    intake.updatedAt,
  );
}

export function checkIntake(
  db: Store,
  order: OrderDto,
  shift: string,
  revision: unknown,
  action: unknown,
  session?: CashierSession,
) {
  if (
    order.type === "DINE_IN" ||
    order.lifecycleStatus !== "DRAFT" ||
    order.cashSessionCreatedId !== shift ||
    order.paidMinor ||
    order.operationalStatus !== "PENDING"
  )
    throw new Error("El pedido ya no es un borrador de este turno.");
  if (revision !== (order.intake?.revision ?? 0))
    throw new Error(
      "El pedido cambió. Actualizá la bandeja antes de continuar.",
    );
  const owner = order.intake?.owner ?? "DESKTOP";
  if (action === "CLAIM") {
    if (owner !== "FREE") throw new Error("El pedido ya está asignado.");
  } else if (action === "TAKEOVER") {
    if (session || owner !== "MOBILE")
      throw new Error("Sólo caja puede recuperar un pedido del celular.");
  } else if (
    session
      ? owner !== "MOBILE" ||
        !db
          .prepare(
            "SELECT 1 FROM order_intakes WHERE order_id=? AND session_hash=?",
          )
          .get(order.id, session.sessionId)
      : owner !== "DESKTOP"
  ) {
    throw new Error("Tomá el pedido en la bandeja antes de modificarlo.");
  }
}

export function updateDesktopIntake(
  repo: SqliteGastronomyRepository,
  input: UpdateOrderIntakeInput,
  shift: string,
  name: string,
) {
  const { db } = repo;
  if (
    !input ||
    !["EDIT", "RELEASE", "CLAIM", "TAKEOVER"].includes(input.action) ||
    typeof input.orderId !== "string" ||
    (input.fields && input.action !== "EDIT" && input.action !== "RELEASE")
  )
    throw new Error("Acción de pedido inválida.");
  validateIntake({ channel: input.channel, state: input.state });
  const order = repo.getOrder(input.orderId);
  checkIntake(db, order, shift, input.revision, input.action);
  const updatedAt = new Date().toISOString();
  if (input.fields) {
    const data = input.fields;
    if (
      (data.type !== "TAKEAWAY" && data.type !== "DELIVERY") ||
      (data.promisedAt != null && !Number.isFinite(Date.parse(data.promisedAt)))
    )
      throw new Error("Los datos del pedido no son válidos.");
    // Apply a partial form and its hand-off under the same revision check.
    // The operation cannot authorize payments, price overrides or directory changes.
    repo.updateDraftOrder(
      {
        orderId: order.id,
        type: data.type,
        customerId: data.customerId,
        customerAddressId: data.customerAddressId,
        customerName: data.customerName?.trim(),
        customerPhone: data.customerPhone?.trim(),
        deliveryAddress: data.deliveryAddress?.trim(),
        deliveryFeeMinor: data.deliveryFeeMinor ?? order.deliveryFeeMinor,
        driverUserId: data.driverUserId,
        notes: data.notes?.trim() ?? order.notes,
        promisedAt: data.promisedAt,
        scheduled: data.scheduled,
      },
      true,
    );
  }
  const release = input.action === "RELEASE";
  writeIntake(
    db,
    order.id,
    {
      owner: release ? "FREE" : "DESKTOP",
      ownerName: release ? "" : name,
      channel: input.channel ?? order.intake?.channel ?? "COUNTER",
      state: input.state ?? order.intake?.state ?? "EDITING",
      revision: input.revision + 1,
      updatedAt,
    },
    null,
  );
  return repo.getOrder(order.id);
}
