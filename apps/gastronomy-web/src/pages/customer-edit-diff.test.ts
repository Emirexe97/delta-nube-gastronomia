import { describe, expect, it } from "vitest";
import {
  diffCustomerEdits,
  type CustomerEditSnapshot,
} from "./customer-edit-diff";
import type { EditableAddress } from "./customer-form-model";

const addr = (
  key: string,
  address: string,
  extra: Partial<EditableAddress> = {},
): EditableAddress => ({
  key,
  label: "Casa",
  address,
  notes: null,
  deliveryFee: "0",
  ...extra,
});
const snapshot = (
  extra: Partial<CustomerEditSnapshot> = {},
): CustomerEditSnapshot => ({
  name: "Ana",
  phone: "123",
  notes: "",
  preferences: "",
  tags: "",
  preferredPaymentMethodCode: "",
  addresses: [],
  ...extra,
});
const methods = [{ code: "cash", name: "Efectivo" }];

describe("diffCustomerEdits", () => {
  it("compara todos los campos de cliente y traduce el medio de pago", () => {
    const result = diffCustomerEdits(
      snapshot({
        name: "Ana M.",
        phone: "456",
        notes: "Nota\nsegunda",
        preferences: "sin sal",
        tags: "VIP",
        preferredPaymentMethodCode: "cash",
      }),
      snapshot({ preferredPaymentMethodCode: "other" }),
      methods,
    );
    expect(result.map(({ key }) => key)).toEqual([
      "name",
      "phone",
      "notes",
      "preferences",
      "tags",
      "preferredPaymentMethodCode",
    ]);
    expect(result[2]).toMatchObject({
      label: "Notas",
      draft: "Nota\nsegunda",
      saved: "—",
    });
    expect(result.at(-1)).toMatchObject({ draft: "Efectivo", saved: "other" });
  });

  it("ignora claves aleatorias y diferencias en opcionales vacíos", () => {
    expect(
      diffCustomerEdits(
        snapshot({ addresses: [addr("uno", "Calle", { notes: null })] }),
        snapshot({ addresses: [addr("dos", "Calle", { notes: "" })] }),
        methods,
      ),
    ).toEqual([]);
  });

  it("detecta reordenamiento y cambio de dirección principal sin ruido por campos", () => {
    const one = addr("a", "Uno", { label: "Casa" });
    const two = addr("b", "Dos", { label: "Trabajo" });
    expect(
      diffCustomerEdits(
        snapshot({ addresses: [two, one] }),
        snapshot({ addresses: [one, two] }),
        methods,
      ),
    ).toEqual([
      expect.objectContaining({
        key: "addresses.order",
        label: "Orden / dirección principal",
      }),
    ]);
  });

  it("conserva el reordenamiento cuando ambas direcciones tienen la misma etiqueta", () => {
    const casaUno = addr("one-a", "Av. Uno 123");
    const casaDos = addr("two-b", "Calle Dos 456");
    const result = diffCustomerEdits(
      snapshot({ addresses: [casaDos, casaUno] }),
      snapshot({ addresses: [casaUno, casaDos] }),
      methods,
    );
    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "addresses.order" }),
      ]),
    );
  });

  it("informa el reordenamiento y además los campos editados en esa operación", () => {
    const casaUno = addr("one-a", "Av. Uno 123");
    const casaDos = addr("two-b", "Calle Dos 456", {
      notes: "Portón negro",
      deliveryFee: "500",
    });
    const draftDos = addr("different-key", "Calle Dos 456", {
      notes: "Timbre 4",
      deliveryFee: "900",
    });
    const result = diffCustomerEdits(
      snapshot({ addresses: [draftDos, casaUno] }),
      snapshot({ addresses: [casaUno, casaDos] }),
      methods,
    );
    expect(result.map(({ key }) => key)).toEqual(
      expect.arrayContaining([
        "addresses.order",
        "addresses.1.notes",
        "addresses.1.deliveryFee",
      ]),
    );
    expect(
      result.find(({ key }) => key === "addresses.1.notes")?.label,
    ).toContain("Referencia");
  });

  it("compara textos editados en varias direcciones aunque carezcan de ids", () => {
    const result = diffCustomerEdits(
      snapshot({ addresses: [addr("x", "Nueva"), addr("y", "Extra")] }),
      snapshot({ addresses: [addr("z", "Vieja"), addr("w", "Extra")] }),
      methods,
    );
    expect(result.map(({ key }) => key)).toContain("addresses.1.address");
  });

  it("distingue altas y bajas de direcciones", () => {
    const saved = [addr("old", "Casa")];
    const draft = [addr("new", "Casa"), addr("new-3", "Veraneo")];
    const result = diffCustomerEdits(
      snapshot({ addresses: draft }),
      snapshot({ addresses: saved }),
      methods,
    );
    expect(result.map(({ key }) => key)).toContain("addresses.added");
    expect(
      diffCustomerEdits(
        snapshot({ addresses: saved }),
        snapshot({ addresses: draft }),
        methods,
      ).map(({ key }) => key),
    ).toContain("addresses.removed");
  });

  it("reconoce una dirección nueva al principio sin atribuirle cambios a las existentes", () => {
    const current = [
      addr("existing-a", "Av. Uno 123"),
      addr("existing-b", "Calle Dos 456", { label: "Trabajo" }),
    ];
    const result = diffCustomerEdits(
      snapshot({
        addresses: [addr("new-random-key", "Nueva 789"), ...current],
      }),
      snapshot({ addresses: current }),
      methods,
    );
    expect(result.map(({ key }) => key)).toEqual(["addresses.added"]);
    expect(result[0]?.draft).toContain("Nueva 789");
  });

  it("muestra los textos de alta y baja de dirección en forma legible, no serializados como JSON", () => {
    const before = [addr("old", "Calle Vieja 12", { notes: "Puerta azul" })];
    const after = [addr("new", "Calle Nueva 34", { notes: "Timbre 3" })];
    const added = diffCustomerEdits(
      snapshot({ addresses: after }),
      snapshot({ addresses: [] }),
      methods,
    ).find(({ key }) => key === "addresses.added");
    const removed = diffCustomerEdits(
      snapshot({ addresses: [] }),
      snapshot({ addresses: before }),
      methods,
    ).find(({ key }) => key === "addresses.removed");
    expect(added?.draft).toContain("Calle Nueva 34");
    expect(added?.draft).toContain("Timbre 3");
    expect(removed?.saved).toContain("Calle Vieja 12");
    expect(removed?.saved).toContain("Puerta azul");
    expect(added?.draft).not.toMatch(/^\s*\[/);
    expect(removed?.saved).not.toMatch(/^\s*\[/);
  });

  it("detecta referencia y tarifa incluyendo valores inválidos textuales", () => {
    const result = diffCustomerEdits(
      snapshot({
        addresses: [
          addr("new", "Calle", { notes: "Timbre 2", deliveryFee: "abc" }),
        ],
      }),
      snapshot({
        addresses: [
          addr("old", "Calle", { notes: null, deliveryFee: "1.500,00" }),
        ],
      }),
      methods,
    );
    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "addresses.1.notes",
          label: "Dirección 1 · Referencia",
          draft: "Timbre 2",
          saved: "—",
        }),
        expect.objectContaining({
          key: "addresses.1.deliveryFee",
          label: "Dirección 1 · Tarifa (ARS)",
          draft: "abc",
          saved: "1.500,00",
        }),
      ]),
    );
    expect(JSON.stringify(result)).not.toContain("NaN");
  });

  it("no crea cambios por metadatos externos ni repite valores idénticos", () => {
    expect(
      diffCustomerEdits(
        snapshot({ addresses: [addr("draft-key", "Calle")] }),
        snapshot({ addresses: [addr("saved-key", "Calle")] }),
        methods,
      ),
    ).toEqual([]);
  });

  it("distingue códigos distintos de medios de pago aunque compartan nombre visible", () => {
    const result = diffCustomerEdits(
      snapshot({ preferredPaymentMethodCode: "cash-1" }),
      snapshot({ preferredPaymentMethodCode: "cash-2" }),
      [
        { code: "cash-1", name: "Efectivo" },
        { code: "cash-2", name: "Efectivo" },
      ],
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.key).toBe("preferredPaymentMethodCode");
    expect(result[0]?.draft).not.toBe(result[0]?.saved);
    expect(result[0]?.draft).toContain("cash-1");
    expect(result[0]?.saved).toContain("cash-2");
  });

  it("hace visibles espacios ingresados y espacios finales en el diff", () => {
    const result = diffCustomerEdits(
      snapshot({ notes: "   ", preferences: "sin sal " }),
      snapshot(),
      methods,
    );
    expect(result.find(({ key }) => key === "notes")?.draft).toContain("␠");
    expect(result.find(({ key }) => key === "preferences")?.draft).toContain(
      "␠",
    );
    expect(result.find(({ key }) => key === "notes")?.draft).not.toBe("—");
  });
});
