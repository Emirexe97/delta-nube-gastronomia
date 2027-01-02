import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomerDto } from "@gastronomy/contracts";
import { prepareCatalogStart, type CatalogStart } from "./catalog-start";

const task: CatalogStart["task"] = { id: "new:1", page: "/pedidos", newType: "TAKEAWAY", label: "Retiro" };
const customer: CustomerDto = {
  id: "c", name: "Ana", phone: "112233", notes: null, preferences: null, tags: [],
  preferredPaymentMethodCode: null, active: true, mergedIntoCustomerId: null, updatedAt: "",
  addresses: [{ id: "a", address: "Calle 42", label: "Casa", deliveryFeeMinor: 1000, notes: null }],
};

describe("inicio en productos", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("no crea al explorar y usa un único ID real al cargar", async () => {
    const createOrder = vi.fn().mockResolvedValue({ id: "real" });
    vi.stubGlobal("window", { gastronomy: { createOrder } });
    const start = prepareCatalogStart({ ...task, initialCustomer: customer }, "caja", 25);
    expect(start.preview.customerId).toBe("c");
    expect(createOrder).not.toHaveBeenCalled();
    const write = vi.fn().mockResolvedValue({ id: "real" });
    await Promise.all([1, 2].map(quantity => start.add({ orderId: task.id, quantity }, write)));
    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({
      customerId: "c", type: "TAKEAWAY", cashSessionId: "caja", deliveryFeeMinor: 0, deliveryAddress: null,
    }));
    expect(write.mock.calls.map(([input]) => input)).toEqual([{ orderId: "real", quantity: 1 }, { orderId: "real", quantity: 2 }]);
    expect(start.draftId).toBe("real");
  });

  it("conserva dirección y tarifa de la ficha al iniciar un envío y reutiliza la solicitud tras un corte", async () => {
    const createOrder = vi.fn().mockRejectedValueOnce(new Error("corte")).mockResolvedValue({ id: "real" });
    vi.stubGlobal("window", { gastronomy: { createOrder } });
    const start = prepareCatalogStart({ ...task, initialCustomer: customer, newType: "DELIVERY" }, "caja", 45);
    const write = vi.fn().mockRejectedValueOnce(new Error("sin stock")).mockResolvedValue({ id: "real" });
    const input = { orderId: task.id, comboProductId: "combo", idempotencyKey: "add-key" };
    await expect(start.add(input, write)).rejects.toThrow("corte");
    expect(write).not.toHaveBeenCalled();
    await expect(start.add(input, write)).rejects.toThrow("sin stock");
    expect(start.draftId).toBe("real");
    await start.add(input, write);
    expect(createOrder).toHaveBeenCalledTimes(2);
    expect(createOrder.mock.calls[0]).toEqual(createOrder.mock.calls[1]);
    expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({
      type: "DELIVERY", customerAddressId: "a", deliveryAddress: "Calle 42", deliveryFeeMinor: 1000,
    }));
    expect(write).toHaveBeenCalledWith({ ...input, orderId: "real" });
  });

  it("no escribe si no hay caja o el primer ítem corresponde a otra operación", async () => {
    const write = vi.fn();
    await expect(prepareCatalogStart(task, "", 30).add({ orderId: task.id }, write)).rejects.toThrow();
    await expect(prepareCatalogStart(task, "caja", 30).add({ orderId: "otro" }, write)).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
  });
});
