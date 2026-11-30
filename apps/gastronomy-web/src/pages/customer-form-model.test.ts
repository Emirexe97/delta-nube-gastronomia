import { describe, expect, it } from "vitest";
import {
  formatCustomerDeliveryFee,
  parseCustomerDeliveryFee,
  readAddressFields,
  type EditableAddress,
} from "./customer-form-model";

describe("tarifas de direcciones", () => {
  it("admite envío sin cargo, miles locales y centavos sin confundir 19.25 con 1.925 pesos", () => {
    expect(parseCustomerDeliveryFee("")).toBe(0);
    expect(parseCustomerDeliveryFee("0")).toBe(0);
    expect(parseCustomerDeliveryFee("1.800")).toBe(180000);
    expect(parseCustomerDeliveryFee("1.800,50")).toBe(180050);
    expect(parseCustomerDeliveryFee("19.25")).toBe(1925);
    for (const value of ["-5", "NaN", "18,007", "1.80.0"]) {
      expect(parseCustomerDeliveryFee(value)).toBeNull();
    }
    expect(formatCustomerDeliveryFee(180050)).toBe("1.800,50");
    for (const cents of [0, 1, 1925, 180000, 180050, Number.MAX_SAFE_INTEGER]) {
      expect(parseCustomerDeliveryFee(formatCustomerDeliveryFee(cents))).toBe(
        cents,
      );
    }
  });
});

describe("domicilios en el orden del formulario", () => {
  it("lee el último valor del control sin intercambiar los IDs al cambiar la principal", () => {
    const rows: EditableAddress[] = [
      {
        id: "b",
        key: "b",
        label: "Trabajo",
        address: "Calle B",
        notes: "Puerta 2",
        deliveryFee: "1.800",
      },
      {
        id: "a",
        key: "a",
        label: "Casa",
        address: "Calle A",
        notes: "Portón",
        deliveryFee: "0",
      },
    ];
    const form = new FormData();
    form.set("addressFee-0", "1.850,75");
    form.set("addressNotes-0", "Puerta 3");
    const result = readAddressFields(rows, form);
    expect(result).toEqual([
      { ...rows[0], deliveryFee: "1.850,75", notes: "Puerta 3" },
      rows[1],
    ]);
    expect(rows[0]?.deliveryFee).toBe("1.800");
  });
});
