import type {
  OrderDto,
  UpdateDraftOrderInput,
  RepeatOrderInput,
} from "@gastronomy/contracts";
import { randomUUID } from "node:crypto";
import { kitchenItems } from "@gastronomy/domain";
import type { SqliteGastronomyRepository } from "./sqlite-repository";
import { populateRepeatedOrder } from "./repeat-order";

type Payload = Record<string, unknown>;
const terminalId = "cashier-mobile";
const forbidden = new Set([
  "pin",
  "authorizerpin",
  "payment",
  "payments",
  "driver",
  "driveruserid",
  "tableid",
  "waiteruserid",
  "unitpriceminoroverride",
  "price",
  "priceminor",
  "scope",
  "printdriver",
]);

function object(value: unknown, name = "payload"): Payload {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${name} debe ser un objeto.`);
  return value as Payload;
}
function strict(p: Payload, allowed: readonly string[]) {
  const allow = new Set(allowed);
  for (const key of Object.keys(p)) {
    if (forbidden.has(key.toLowerCase().replace(/[_-]/g, "")))
      throw new Error(`Campo no permitido: ${key}.`);
    if (!allow.has(key)) throw new Error(`Campo desconocido: ${key}.`);
  }
}
function id(value: unknown, name: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 200)
    throw new Error(`${name} no es válido.`);
  return value.trim();
}
function text(
  value: unknown,
  name: string,
  max = 500,
): string | null | undefined {
  if (value === undefined || value === null) return value;
  if (typeof value !== "string" || value.length > max)
    throw new Error(`${name} no es válido.`);
  return value;
}
function quantity(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) > 99)
    throw new Error("La cantidad debe ser un entero entre 1 y 99.");
  return Number(value);
}
function request() {
  return { idempotencyKey: randomUUID(), terminalId };
}

export function readCashierTablePrint(input: Payload) {
  const { tableId, ...fields } = input;
  strict(fields, ["action", "requestId", "expectedOrderId", "expectedVersion", "kind"]);
  const { kind, expectedVersion } = fields;
  if (kind !== "KITCHEN_ORDER" && kind !== "CUSTOMER_BILL")
    throw new Error("El documento de la mesa no es válido.");
  if (!Number.isSafeInteger(expectedVersion))
    throw new Error("Actualizá la mesa antes de imprimir.");
  return {
    tableId: id(tableId, "mesa"), orderId: id(fields.expectedOrderId, "pedido"),
    version: expectedVersion, kind,
  } as const;
}

// Dining assignments belong only to an atomic table round. In particular,
// CREATE, DETAILS and individual lines cannot change a table or its waiter.
export function readCashierTableBatch(input: Payload) {
  const { tableId, waiterUserId, ...batch } = input;
  strict(batch, [
    "action", "requestId", "expectedOrderId", "expectedVersion", "lines", "print",
  ]);
  const orderId = batch.expectedOrderId === null ? null : id(batch.expectedOrderId, "pedido");
  if (orderId === null ? batch.expectedVersion !== null : !Number.isSafeInteger(batch.expectedVersion))
    throw new Error("Actualizá la mesa antes de enviar.");
  if (typeof batch.print !== "boolean" || !Array.isArray(batch.lines) ||
      !batch.lines.length || batch.lines.length > 80)
    throw new Error("Revisá la tanda de la mesa. Debe tener entre 1 y 80 productos.");
  const lines = batch.lines.map(raw => {
    const line = object(raw, "producto");
    strict(line, ["productId", "quantity", "secondProductId", "selections", "modifierIds", "notes"]);
    return { ...line, productId: id(line.productId, "producto") };
  });
  return {
    tableId: id(tableId, "mesa"), waiterUserId: id(waiterUserId, "mozo"),
    orderId, version: batch.expectedVersion, lines, print: batch.print,
  };
}
function deliveryType(value: unknown): "TAKEAWAY" | "DELIVERY" {
  if (value !== "TAKEAWAY" && value !== "DELIVERY")
    throw new Error("El tipo de pedido no está permitido.");
  return value;
}
function detailsInput(
  p: Payload,
  orderId: string,
  before: OrderDto,
): UpdateDraftOrderInput {
  const allowed = [
    "orderId",
    "type",
    "customerName",
    "customerPhone",
    "customerId",
    "customerAddressId",
    "deliveryAddress",
    "deliveryFeeMinor",
    "promisedAt",
    "scheduled",
    "notes",
  ];
  strict(p, [
    ...allowed,
    "action",
    "requestId",
    "revision",
    "channel",
    "state",
  ]);
  const out: UpdateDraftOrderInput = {
    orderId,
    ...request(),
    type:
      p.type === undefined ? deliveryType(before.type) : deliveryType(p.type),
    customerId: before.customerId,
    customerName: before.customerNameSnapshot,
    customerPhone: before.customerPhoneSnapshot,
    deliveryAddress: before.deliveryAddressSnapshot,
    deliveryFeeMinor: before.deliveryFeeMinor,
    promisedAt: before.promisedAt,
    scheduled: before.scheduled,
    notes: before.notes,
    driverUserId: before.driverUserId,
  };
  for (const key of [
    "customerName",
    "customerPhone",
    "customerId",
    "customerAddressId",
    "deliveryAddress",
    "deliveryFeeMinor",
    "promisedAt",
    "scheduled",
    "notes",
  ] as const) {
    if (!(key in p)) continue;
    const value = p[key];
    if (key === "deliveryFeeMinor") {
      if (!Number.isSafeInteger(value) || Number(value) < 0)
        throw new Error("El costo de envío no es válido.");
      out[key] = Number(value);
    } else if (key === "scheduled") {
      if (typeof value !== "boolean")
        throw new Error("scheduled debe ser booleano.");
      out[key] = value;
    } else if (key === "promisedAt") {
      if (
        value !== null &&
        (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
      )
        throw new Error("promisedAt debe ser una fecha ISO válida.");
      out[key] = value as string | null;
    } else if (key === "customerId" || key === "customerAddressId")
      out[key] = value === null ? null : id(value, key);
    else out[key] = text(value, key, key === "notes" ? 2000 : 250) as never;
  }
  return out;
}

/** Strict, price-safe adapter for cashier-mobile order actions. The caller owns the outer command transaction. */
export function executeCashierCommand(
  repo: SqliteGastronomyRepository,
  input: Payload,
): { order?: OrderDto; printJobId?: string } {
  const p = object(input);
  switch (p.action) {
    case "CREATE": {
      strict(p, [
        "action",
        "type",
        "requestId",
        "revision",
        "channel",
        "state",
      ]);
      const order = repo.createOrder({
        ...request(),
        type: deliveryType(p.type),
      });
      return { order };
    }
    case "REPEAT": {
      strict(p, [
        "action",
        "sourceOrderId",
        "customerId",
        "type",
        "customerAddressId",
        "requestId",
        "revision",
        "channel",
        "state",
      ]);
      const sourceOrderId = id(p.sourceOrderId, "sourceOrderId");
      const customerId = id(p.customerId, "customerId");
      const source = repo.getOrder(sourceOrderId);
      if (
        source.lifecycleStatus !== "CONFIRMED" ||
        (source.type !== "DELIVERY" && source.type !== "TAKEAWAY") ||
        source.customerId !== customerId
      )
        throw new Error(
          "Sólo se pueden repetir pedidos confirmados para llevar o delivery del cliente seleccionado.",
        );
      const order = populateRepeatedOrder(repo, {
        ...request(),
        sourceOrderId,
        customerId,
        type: deliveryType(p.type),
        ...(p.customerAddressId === undefined
          ? {}
          : {
              customerAddressId:
                p.customerAddressId === null
                  ? null
                  : id(p.customerAddressId, "customerAddressId"),
            }),
      } as RepeatOrderInput);
      return { order };
    }
    case "DETAILS": {
      const orderId = id(p.orderId, "orderId");
      const before = repo.getOrder(orderId);
      const detail: Payload = { ...p, type: p.type ?? before.type };
      const requestedCustomerId =
        p.customerId === undefined
          ? before.customerId
          : p.customerId === null
            ? null
            : id(p.customerId, "customerId");
      if (before.customerId && requestedCustomerId === null)
        throw new Error(
          "No se puede desvincular un cliente asociado desde este flujo.",
        );
      if (requestedCustomerId) {
        const selected = repo.getCustomerProfile({
          customerId: requestedCustomerId,
          page: 1,
          pageSize: 1,
        }).customer;
        if (before.customerId === requestedCustomerId) {
          // A POS operator may have saved a different contact just for this
          // delivery. Accept that existing pair or the directory entry, never
          // an arbitrary replacement or a mix of the two.
          const name =
            p.customerName === undefined
              ? before.customerNameSnapshot
              : p.customerName;
          const phone =
            p.customerPhone === undefined
              ? before.customerPhoneSnapshot
              : p.customerPhone;
          const sameOrder =
            name === before.customerNameSnapshot &&
            phone === before.customerPhoneSnapshot;
          const sameDirectory =
            name === selected.name && phone === selected.phone;
          if (!sameOrder && !sameDirectory)
            throw new Error(
              "Los datos del cliente vinculado no coinciden con su ficha.",
            );
          detail.customerName = name;
          detail.customerPhone = phone;
        } else {
          if (
            (p.customerName !== undefined &&
              p.customerName !== selected.name) ||
            (p.customerPhone !== undefined &&
              p.customerPhone !== selected.phone)
          )
            throw new Error(
              "Los datos deben coincidir con el cliente seleccionado.",
            );
          detail.customerName = selected.name;
          detail.customerPhone = selected.phone;
          detail.customerAddressId = p.customerAddressId ?? null;
          detail.deliveryAddress = p.deliveryAddress ?? "";
          detail.deliveryFeeMinor = p.deliveryFeeMinor ?? 0;
        }
        detail.customerId = requestedCustomerId;
      } else {
        detail.customerId = null;
      }
      if (p.customerAddressId !== undefined && p.customerAddressId !== null) {
        if (!requestedCustomerId)
          throw new Error(
            "La dirección guardada requiere un cliente seleccionado.",
          );
        const address = repo
          .getCustomerProfile({
            customerId: requestedCustomerId,
            page: 1,
            pageSize: 1,
          })
          .customer.addresses.find(
            (a) => a.id === id(p.customerAddressId, "customerAddressId"),
          );
        if (!address)
          throw new Error("La dirección seleccionada no pertenece al cliente.");
        if (p.deliveryFeeMinor === undefined)
          detail.deliveryFeeMinor = address.deliveryFeeMinor;
      }
      return {
        order: repo.updateDraftOrder(
          detailsInput(detail, orderId, before),
          true,
        ),
      };
    }
    case "ADD": {
      strict(p, [
        "action",
        "orderId",
        "productId",
        "quantity",
        "secondProductId",
        "selections",
        "modifierIds",
        "notes",
        "requestId",
        "revision",
        "channel",
      ]);
      const orderId = id(p.orderId, "orderId");
      const productId = id(p.productId, "productId");
      if (p.selections !== undefined && p.secondProductId !== undefined)
        throw new Error(
          "Una línea no puede ser combo y mitad y mitad a la vez.",
        );
      const qty = quantity(p.quantity);
      const notes = text(p.notes, "notes", 1000);
      const previousItems = new Map(
        repo.getOrder(orderId).items.map((item) => [item.id, item.quantity]),
      );
      let order: OrderDto;
      if (p.selections !== undefined) {
        if (!Array.isArray(p.selections) || p.selections.length > 30)
          throw new Error("Las selecciones del combo no son válidas.");
        const selections = p.selections.map((raw) => {
          const s = object(raw, "selection");
          strict(s, ["slotId", "productId", "modifierIds"]);
          if (
            s.modifierIds !== undefined &&
            (!Array.isArray(s.modifierIds) ||
              s.modifierIds.length > 50 ||
              s.modifierIds.some((x) => typeof x !== "string"))
          )
            throw new Error("Los adicionales del combo no son válidos.");
          return {
            slotId: id(s.slotId, "slotId"),
            productId: id(s.productId, "productId"),
            ...(s.modifierIds
              ? { modifierIds: s.modifierIds.map((x) => id(x, "modifierId")) }
              : {}),
          };
        });
        order = repo.addComboItem({
          ...request(),
          orderId,
          comboProductId: productId,
          selections,
          ...(qty === undefined ? {} : { quantity: qty }),
          ...(notes === undefined ? {} : { notes }),
        });
      } else if (p.secondProductId !== undefined) {
        order = repo.addHalfAndHalfItem({
          orderId,
          firstProductId: productId,
          secondProductId: id(p.secondProductId, "secondProductId"),
          ...(qty === undefined ? {} : { quantity: qty }),
          ...(notes === undefined ? {} : { notes }),
        });
      } else {
        order = repo.addOrderItem(
          { ...request(), orderId, productId, quantity: qty, notes },
          Array.isArray(p.modifierIds) && p.modifierIds.length > 0,
        );
      }
      const mods = p.modifierIds;
      if (mods !== undefined && !(Array.isArray(mods) && mods.length === 0)) {
        if (
          !Array.isArray(mods) ||
          mods.length > 50 ||
          mods.some((x) => typeof x !== "string") ||
          new Set(mods).size !== mods.length
        )
          throw new Error("Los adicionales no son válidos.");
        const line =
          order.items.find((item) => !previousItems.has(item.id)) ??
          order.items.find(
            (item) => previousItems.get(item.id) !== item.quantity,
          );
        if (
          !line ||
          (line.productId === null && line.halves.length !== 2) ||
          p.selections !== undefined
        )
          throw new Error("No se pueden aplicar adicionales a esta línea.");
        for (const modifierId of mods)
          order = repo.addOrderItemModifier({
            orderId,
            itemId: line.id,
            modifierId: id(modifierId, "modifierId"),
            scope: "FULL_PIZZA",
          });
      }
      return { order };
    }
    case "REMOVE": {
      strict(p, [
        "action",
        "orderId",
        "itemId",
        "requestId",
        "revision",
        "channel",
      ]);
      return {
        order: repo.removeOrderItem(
          id(p.orderId, "orderId"),
          id(p.itemId, "itemId"),
        ),
      };
    }
    case "CONFIRM": {
      strict(p, [
        "action",
        "orderId",
        "print",
        "requestId",
        "revision",
        "channel",
      ]);
      if (p.print !== undefined && typeof p.print !== "boolean")
        throw new Error("print debe ser booleano.");
      const order = repo.confirmOrder({
        ...request(),
        orderId: id(p.orderId, "orderId"),
      });
      if (!p.print || !kitchenItems(order.items).length) return { order };
      const queued = repo.queuePrint(order.id, "KITCHEN_ORDER", "FULL");
      return { order, printJobId: queued.jobId };
    }
    case "DISCARD": {
      strict(p, ["action", "orderId", "requestId", "revision", "channel"]);
      repo.discardDraftOrder(id(p.orderId, "orderId"));
      return {};
    }
    default:
      throw new Error("La acción de cajero no está permitida.");
  }
}

export function searchCashierCustomers(
  repo: SqliteGastronomyRepository,
  phone: string,
) {
  if (typeof phone !== "string") throw new Error("El teléfono no es válido.");
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4)
    return {
      customers: [] as Array<{
        id: string;
        name: string;
        phone: string;
        addresses: Array<{
          id: string;
          address: string;
          deliveryFeeMinor: number;
        }>;
        orders: Array<{
          id: string;
          number: number;
          createdAt: string;
          totalMinor: number;
          type: string;
          summary: string;
        }>;
      }>,
    };
  const customers = repo
    .searchCustomersPage({
      query: digits,
      page: 1,
      pageSize: 50,
      status: "ACTIVE",
    })
    .items.filter((c) => c.phone.replace(/\D/g, "").includes(digits))
    .slice(0, 10);
  return {
    customers: customers.map((c) => {
      const profile = repo.getCustomerProfile({
        customerId: c.id,
        page: 1,
        pageSize: 50,
      });
      const orders = profile.history.items
        .filter(
          (o) =>
            (o.type === "DELIVERY" || o.type === "TAKEAWAY") &&
            o.lifecycleStatus === "CONFIRMED" &&
            o.operationalStatus !== "CANCELLED" &&
            o.items.length > 0,
        )
        .slice(0, 5)
        .map((o) => ({
          id: o.id,
          number: o.number,
          createdAt: o.createdAt,
          totalMinor: o.totalMinor,
          type: o.type,
          summary: o.items
            .map((i) => `${i.quantity}× ${i.productNameSnapshot}`)
            .join(", ")
            .slice(0, 300),
        }));
      return {
        id: c.id,
        name: c.name,
        phone: c.phone,
        addresses: c.addresses.slice(0, 10).map((a) => ({
          id: a.id,
          address: a.address,
          deliveryFeeMinor: a.deliveryFeeMinor,
        })),
        orders,
      };
    }),
  };
}
