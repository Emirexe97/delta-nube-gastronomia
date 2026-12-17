import { describe, expect, it } from "vitest";
import type {
  BootstrapDto,
  OrderDto,
  PrintJobDto,
  UserDto,
  WebInboxSnapshot,
} from "@gastronomy/contracts";
import { pendingCenter, type CenterInput } from "./pending-center";

const now = Date.parse("2026-12-16T18:00:00Z");
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const web: WebInboxSnapshot = {
  reception: { state: "CURRENT", lastCheckedAt: ago(0) },
  pendingCount: 1,
  pending: [{ id: "w", reference: "WEB-4242", createdAt: ago(20) }],
};
const order = (id: string, patch: Partial<OrderDto> = {}) =>
  ({
    id,
    number: Number(id),
    cashSessionCreatedId: "shift",
    type: "TAKEAWAY",
    createdAt: ago(10),
    lifecycleStatus: "DRAFT",
    paidMinor: 0,
    operationalStatus: "PENDING",
    ...patch,
  }) as OrderDto;
const job = (id: string, orderId: string, patch: Partial<PrintJobDto> = {}) =>
  ({
    id,
    orderId,
    createdAt: ago(2),
    kind: "KITCHEN_ORDER",
    status: "FAILED",
    ...patch,
  }) as PrintJobDto;
function fixture(
  roleCode: UserDto["roleCode"] = "CASHIER",
  permissions = ["orders.edit", "orders.reprint"],
): CenterInput {
  return {
    currentUser: { id: "me", permissions, roleCode } as UserDto,
    cashSession: { id: "shift", status: "OPEN", openedAt: ago(60) } as BootstrapDto["cashSession"],
    orders: [
      order("1"),
      order("2", {
        lifecycleStatus: "CONFIRMED",
        type: "DINE_IN",
        tableNumber: 6,
        waiterUserId: "me",
      }),
      order("3", {
        lifecycleStatus: "CONFIRMED",
        type: "DINE_IN",
        tableNumber: 8,
        waiterUserId: "other",
      }),
    ],
    printJobs: [job("p", "2"), job("x", "3", { createdAt: ago(4) })],
  };
}

describe("centro de pendientes del turno", () => {
  it.each(["ADMIN", "MANAGER", "CASHIER"] as const)(
    "ordena lo que puede resolver %s por antigüedad, sin cambiar pedidos",
    (role) => {
      const data = fixture(role);
      const before = JSON.stringify(data);
      const result = pendingCenter(data, now, {}, web)!;
      expect(result.tasks.map((t) => t.id)).toEqual(["w", "1", "x", "p"]);
      expect(result.counts).toEqual({ WEB: 1, DRAFT: 1, PRINT: 2 });
      expect(result.tasks[0]?.title).toContain("WEB-4242");
      expect(JSON.stringify(data)).toBe(before);
    },
  );
  it("limita al mozo a impresiones de sus mesas y no ofrece el centro al reparto", () => {
    expect(pendingCenter(fixture("WAITER"), now, {}, web)?.tasks.map((t) => t.id)).toEqual(["p"]);
    expect(pendingCenter(fixture("DELIVERY_DRIVER"), now, {}, web)).toBeNull();
    expect(pendingCenter(fixture("WAITER", ["orders.edit"]), now, {}, web)).toBeNull();
  });
  it("el rol no otorga permisos de edición o reimpresión por sí solo", () => {
    expect(pendingCenter(fixture("ADMIN", []), now, {}, web)).toBeNull();
    expect(
      pendingCenter(fixture("MANAGER", ["orders.edit"]), now, {}, web)?.tasks.map((t) => t.id),
    ).toEqual(["w", "1"]);
    expect(
      pendingCenter(fixture("CASHIER", ["orders.reprint"]), now, {}, web)?.tasks.map((t) => t.id),
    ).toEqual(["x", "p"]);
  });
  it("no convierte el contador en solicitudes ficticias ni las oculta si la web se corta", () => {
    const data = { ...fixture(), cashSession: null };
    const compact = pendingCenter(data, now, {}, { ...web, pending: undefined })!;
    expect(compact.tasks).toHaveLength(0);
    expect(compact.counts.WEB).toBe(1);
    const offline = pendingCenter(
      data,
      now,
      {},
      { ...web, reception: { state: "ERROR", lastCheckedAt: ago(4) } },
    )!;
    expect(offline.tasks.map((t) => t.id)).toEqual(["w"]);
    expect(offline.tasks[0]?.detail).toMatch(/caja/i);
  });
  it("respeta promesa vencida, 10 minutos, dueño móvil y límites de caja para los borradores", () => {
    const data = fixture();
    const mobile = {
      owner: "MOBILE",
      ownerName: "Ada",
      state: "EDITING",
      channel: "PHONE",
      revision: 4,
      updatedAt: ago(1),
    } as const;
    data.orders = [
      order("1", { createdAt: ago(9) }),
      order("2", { createdAt: ago(1), promisedAt: ago(0.1), intake: mobile }),
      order("3", { cashSessionCreatedId: "old" }),
      order("4", { paidMinor: 1 }),
      order("5", { operationalStatus: "CANCELLED" }),
      order("6", { type: "DINE_IN" }),
      order("7", { intake: { ...mobile, owner: "FREE" } }),
      order("8", { lifecycleStatus: "CONFIRMED" }),
    ];
    const result = pendingCenter(data, now, {}, null)!;
    expect(result.tasks.map((t) => t.id)).toEqual(["7", "2"]);
    expect(result.tasks[0]?.action).toMatch(/tomar/i);
    expect(result.tasks[1]?.owner).toContain("Ada");
    expect(result.tasks[1]?.action).toMatch(/revisar/i);
  });
  it("separa cuenta y comanda, omite trabajos en curso, resueltos, cancelados o fuera de turno", () => {
    const data = fixture();
    data.orders.push(
      order("4", { lifecycleStatus: "CONFIRMED", operationalStatus: "CANCELLED" }),
      order("5", { lifecycleStatus: "CONFIRMED", cashSessionCreatedId: "old" }),
    );
    data.printJobs = [
      job("new", "2"),
      job("prior", "2", { createdAt: ago(5) }),
      job("bill", "2", { kind: "CUSTOMER_BILL", status: "QUEUED", createdAt: ago(3) }),
      job("sent", "3", { status: "PRINTED" }),
      job("busy", "3", { status: "RECOVERING" }),
      job("missing", "404"),
      job("old", "5", { createdAt: ago(100) }),
      job("void", "4"),
    ];
    const result = pendingCenter(data, now, {}, null)!;
    expect(result.tasks.filter((t) => t.category === "PRINT").map((t) => t.id)).toEqual([
      "bill",
      "new",
    ]);
    expect(
      pendingCenter(
        data,
        now,
        { "2": { status: "PRINTING", kind: "KITCHEN_ORDER", orderId: "2", orderNumber: 2 } },
        null,
      )?.counts.PRINT,
    ).toBe(0);
  });
});
