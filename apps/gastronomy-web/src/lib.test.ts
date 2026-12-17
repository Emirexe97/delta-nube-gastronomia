import { describe, expect, it } from "vitest";
import type { ProductDto } from "@gastronomy/contracts";
import {
  humanError,
  humanErrorMessage,
  salesRowsForShift,
  paymentText,
  salesByChannel,
  parseMoneyInput,
  parsePriceInput,
  moneyInputValue,
  localDateValue,
  parseStockInput,
  promisedTiming,
  rankProducts,
} from "./lib";

describe("mensajes para el operador", () => {
  it("quita el prefijo del escritorio sin ocultar la indicación ni cambiar el error original", () => {
    const error = new Error("Error invoking remote method 'cash:close': Error: Hay 2 pedidos abiertos.");
    expect(humanError(error)).toBe("Hay 2 pedidos abiertos.");
    expect(error.message).toContain("cash:close");
    expect(humanError(new Error("PIN incorrecto o usuario sin permiso."))).toBe("PIN incorrecto o usuario sin permiso.");
  });

  it.each([
    ["SqliteError: database is locked", "datos están en uso"],
    ["SQLITE_FULL: database or disk is full", "espacio suficiente"],
    ["La copia no superó integrity_check: fallo de recuperación", "Conservá los archivos"],
    ["Error: EACCES: open /Users/local/pos.db", "permisos"],
    ["TypeError: fetch failed", "conexión"],
    ["CUPS rechazó el trabajo (código 1): lp: unknown destination", "impresora"],
  ])("traduce fallos frecuentes: %s", (message, hint) => {
    expect(humanErrorMessage(message)).toContain(hint);
  });

  it.each([
    "Error invoking remote method 'read': SqliteError: no such table: users",
    "Cannot read properties of undefined (reading 'userId')",
    "Fallo en C:\\Users\\local\\caja.sqlite",
    "No se pudo leer /Users/local/pos.db",
    "Error: fallo\n    at main (index.js:20)",
    '[{"code":"invalid_type","path":["staffNumber"]}]',
    "INTERNAL_SERVER_ERROR",
    "",
  ])("usa el mensaje de la pantalla ante diagnósticos internos: %s", (message) => {
    expect(humanError(new Error(message), "No se pudo cargar el informe.")).toBe("No se pudo cargar el informe.");
  });
});

it("rechaza precios vacíos y conserva centavos con el formato local", () => {
  for (const text of ["", " ", "-1", "1,234", "12.34.56", "1e3", "99999999999999999"]) expect(parsePriceInput(text)).toBeNull();
  expect(parsePriceInput("0")).toBe(0);
  expect(parsePriceInput("1.000,05")).toBe(100005);
  expect(parsePriceInput("10.50")).toBe(1050);
});

const paidOrder = (
  id: string,
  type: "DINE_IN" | "TAKEAWAY" | "DELIVERY",
  amount: number,
  method = "Efectivo",
) =>
  ({
    id,
    type,
    paidMinor: amount,
    cashSessionPaidId: "s1",
    lifecycleStatus: "CONFIRMED",
    operationalStatus: "DELIVERED",
    updatedAt: id,
    payments: [
      {
        methodName: method,
        methodCode: method === "Efectivo" ? "CASH" : "TRANSFER",
        amountMinor: amount,
        refundedMinor: 0,
        status: "ACTIVE",
      },
    ],
    number: 1,
  }) as any;

const product = (
  id: string,
  name: string,
  code: string | null,
  categoryName = "Pizzas",
): ProductDto => ({
  id,
  name,
  code,
  categoryId: categoryName,
  categoryName,
  sortOrder: 0,
  active: true,
  prices: [],
  stockMinor: null,
  stockTargetMinor: null,
  stockMinMinor: null,
  stockCriticalMinor: null,
  imageDataUrl: null,
});

describe("rankProducts", () => {
  const products = [
    product("1", "Pizza Especial", "P02"),
    product("2", "Pizza Muzzarella", "P01"),
    product("3", "Empanada Especial", "E01", "Empanadas"),
  ];

  it("prioriza código exacto, prefijo de código y prefijo de nombre", () => {
    expect(rankProducts(products, "P01").map((item) => item.id)).toEqual(["2"]);
    expect(rankProducts(products, "P").map((item) => item.id)).toEqual([
      "1",
      "2",
      "3",
    ]);
    expect(
      rankProducts(products, "pizza especial").map((item) => item.id),
    ).toEqual(["1"]);
  });

  it("busca sin tildes por nombre/categoría y respeta el filtro de categoría", () => {
    expect(rankProducts([product("1", "Jamón", null)], "jamon")[0]?.id).toBe(
      "1",
    );
    expect(
      rankProducts(products, "especial", "Empanadas").map((item) => item.id),
    ).toEqual(["3"]);
  });

  it("permite buscar pizzas por coincidencia parcial y palabras separadas sin búsqueda exacta", () => {
    const pizzaCatalog = [
      product("p1", "Pizza Muzzarella Clásica", "MUZ"),
      product("p2", "Pizza Jamón y Morrones", "JAM"),
      product("p3", "Pizza Fugazzeta Rellena con Panceta", "FUG"),
      product("p4", "Pizza Cuatro Quesos", "4QUE"),
      product("p5", "Pizza Calabresa Artesanal", "CAL"),
      product("p6", "Pizza Napolitana con Ajo", "NAP"),
    ];

    // Búsqueda por múltiples tokens sin orden estricto y sin tildes
    expect(rankProducts(pizzaCatalog, "jam morr").map((p) => p.id)).toEqual(["p2"]);
    expect(rankProducts(pizzaCatalog, "morron jamon").map((p) => p.id)).toEqual(["p2"]);

    // Búsqueda por fragmento de palabra ("calab", "fugaz", "muzza")
    expect(rankProducts(pizzaCatalog, "calab").map((p) => p.id)).toEqual(["p5"]);
    expect(rankProducts(pizzaCatalog, "fugaz").map((p) => p.id)).toEqual(["p3"]);
    expect(rankProducts(pizzaCatalog, "muzza").map((p) => p.id)).toEqual(["p1"]);

    // Búsqueda por código en mayúsculas o minúsculas
    expect(rankProducts(pizzaCatalog, "muz").map((p) => p.id)).toEqual(["p1"]);
    expect(rankProducts(pizzaCatalog, "4que").map((p) => p.id)).toEqual(["p4"]);

    // Búsqueda vacía devuelve todas las variedades disponibles
    expect(rankProducts(pizzaCatalog, "").length).toBe(6);

    // Consulta sin coincidencia devuelve vacío
    expect(rankProducts(pizzaCatalog, "anchoas")).toEqual([]);
  });
});

describe("promisedTiming", () => {
  const now = new Date("2026-08-31T15:00:00.000Z").valueOf();
  it("distingue próximo, inminente y atrasado", () => {
    expect(promisedTiming("2026-08-31T15:30:00.000Z", now)).toEqual({
      label: "Faltan 30 min",
      tone: "green",
    });
    expect(promisedTiming("2026-08-31T15:08:00.000Z", now).tone).toBe("amber");
    expect(promisedTiming("2026-08-31T14:55:00.000Z", now)).toEqual({
      label: "Atrasado 5 min",
      tone: "rose",
    });
  });
});

describe("parseStockInput", () => {
  it("convierte unidades y fracciones a milésimas", () => {
    expect(parseStockInput("10")).toBe(10_000);
    expect(parseStockInput("1,5")).toBe(1_500);
    expect(parseStockInput("0.125")).toBe(125);
  });

  it("rechaza texto, negativos e infinitos", () => {
    expect(parseStockInput("abc")).toBeNull();
    expect(parseStockInput("-1")).toBeNull();
    expect(parseStockInput("Infinity")).toBeNull();
    expect(parseStockInput("1,2345")).toBeNull();
  });
});

describe("parseMoneyInput", () => {
  it("rechaza importes que superan el entero seguro", () => {
    expect(parseMoneyInput("1500,25")).toBe(150_025);
    expect(parseMoneyInput("9999999999999999")).toBeNull();
  });
});

describe("moneyInputValue", () => {
  it("precarga los centavos usando el separador que interpreta el formulario", () => {
    for (const minor of [0, 1, 15005, 15050, 150500]) {
      expect(parseMoneyInput(moneyInputValue(minor))).toBe(minor);
    }
    expect(moneyInputValue(15050)).toBe("150,50");
    expect(moneyInputValue(15005)).toBe("150,05");
    expect(moneyInputValue(2000000)).toBe("20000");
    expect(moneyInputValue(2000000, true)).toBe("20000,00");
  });

  it("no redondea al formatear el límite seguro y rechaza importes inválidos", () => {
    expect(moneyInputValue(Number.MAX_SAFE_INTEGER)).toBe("90071992547409,91");
    expect(() => moneyInputValue(Infinity)).toThrow(RangeError);
    expect(() => moneyInputValue(1.5)).toThrow(RangeError);
  });
});

describe("localDateValue", () => {
  it("usa los componentes del día local y no el día UTC", () => {
    const date = new Date(2026, 9, 3, 21, 30);
    expect(localDateValue(date)).toBe("2026-10-03");
    expect(localDateValue(new Date(2026, 0, 2, 0, 5))).toBe("2026-01-02");
  });
});

describe("ventas cobradas por caja", () => {
  it("incluye los tres canales y excluye otra caja/cancelados", () => {
    const orders = [
      paidOrder("2026-01-01T00:03:00Z", "DINE_IN", 100),
      paidOrder("2026-01-01T00:02:00Z", "TAKEAWAY", 200, "Transferencia"),
      paidOrder("2026-01-01T00:01:00Z", "DELIVERY", 300),
      { ...paidOrder("old", "DINE_IN", 999), cashSessionPaidId: "old" },
    ];
    expect(
      salesRowsForShift(orders, orders.slice(0, 3).reverse().map((order) => ({
        orderId: order.id, amountMinor: order.paidMinor, methodNames: ["Efectivo"],
      }))).map(({order}) => order.type),
    ).toEqual(["DINE_IN", "TAKEAWAY", "DELIVERY"]);
    expect(
      salesByChannel(orders.filter((o) => o.cashSessionPaidId === "s1")),
    ).toEqual({ DINE_IN: 100, TAKEAWAY: 200, DELIVERY: 300 });
    expect(paymentText(orders[1])).toBe("Transferencia");
  });
});
