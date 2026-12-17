import test from "node:test";
import assert from "node:assert/strict";
import type { OrderDto } from "@gastronomy/contracts";
import {
  previewVat,
  sharedPriceParts,
  vatPortion,
  type FiscalVatSnapshots,
} from "./fiscal-vat";

function sale(lines: [string | null, number][], discountMinor = 0) {
  const subtotalMinor = lines.reduce((n, l) => n + l[1], 0);
  const items = lines.map(([, amount], i) => ({
    id: String(i),
    productNameSnapshot: "Producto " + i,
    unitPriceMinorSnapshot: amount,
    quantity: 1,
    discountMinorSnapshot: 0,
    lineTotalMinor: amount,
    modifiers: [],
  }));
  const order = {
    items,
    subtotalMinor,
    totalMinor: subtotalMinor - discountMinor,
    discountMinor,
    depositMinor: 0,
    deliveryFeeMinor: 0,
  } as unknown as OrderDto;
  const snapshots: FiscalVatSnapshots = {
    items: new Map(lines.map(([code], i) => [String(i), code])),
    modifiers: new Map(),
    delivery: null,
  };
  return { order, snapshots };
}
function run(lines: [string | null, number][], discount = 0) {
  const { order, snapshots } = sale(lines, discount);
  const vat = previewVat(order, snapshots);
  assert.equal(vat.status, "CALCULATED");
  return vat;
}

test("separa gravado al 0%, exento y no gravado; no suma IVA al precio final", () => {
  const vat = run([
    ["IVA_0", 10000],
    ["IVA_2_5", 10250],
    ["IVA_5", 10500],
    ["IVA_10_5", 11050],
    ["IVA_21", 12100],
    ["IVA_27", 12700],
    ["EXEMPT", 1300],
    ["NON_TAXED", 700],
  ]);
  assert.deepEqual(
    vat.rates,
    [0, 250, 500, 1050, 2100, 2700].map((rateBps) => ({
      rateBps,
      netMinor: 10000,
      vatMinor: rateBps,
    })),
  );
  assert.equal(vat.netMinor, 60000);
  assert.equal(vat.vatMinor, 6600);
  assert.equal(vat.exemptMinor, 1300);
  assert.equal(vat.nonTaxedMinor, 700);
  assert.equal(vat.totalMinor, 68600);
});

test("conserva el descuento completo de una línea bonificada sin sumarla al gravado", () => {
  const { order, snapshots } = sale([
    ["IVA_21", 12100],
    ["IVA_21", 0],
  ]);
  Object.assign(order.items[1]!, {
    unitPriceMinorSnapshot: 500,
    discountMinorSnapshot: 500,
  });
  const vat = previewVat(order, snapshots);
  assert.equal(vat.status, "CALCULATED");
  assert.equal(
    vat.lines.reduce((n, l) => n + l.discountMinor, 0),
    500,
  );
  assert.equal(vat.lines[1]?.grossMinor, 0);
  assert.equal(vat.vatMinor, 2100);
});

test("ni el orden ni separar unidades cambia el impuesto de un grupo", () => {
  const single = run(
    [
      ["IVA_21", 100],
      ["IVA_10_5", 45],
    ],
    7,
  );
  const split = run(
    [
      ["IVA_10_5", 45],
      ...Array.from({ length: 100 }, (): [string, number] => ["IVA_21", 1]),
    ],
    7,
  );
  assert.deepEqual(single.rates, split.rates);
  assert.equal(single.totalMinor, 138);
  assert.equal(
    split.lines.reduce((s, l) => s + l.discountMinor, 0),
    7,
  );
});

test("descuentos por línea y luego por pedido, extras con precio por unidad y envío del comercio", () => {
  const { order, snapshots } = sale([["IVA_21", 27000]], 3000);
  Object.assign(order.items[0]!, {
    quantity: 2,
    unitPriceMinorSnapshot: 10000,
    discountMinorSnapshot: 3000,
    modifiers: [
      { id: "m", nameSnapshot: "Extra", unitPriceMinorSnapshot: 5000 },
    ],
  });
  snapshots.modifiers.set("m", "EXEMPT");
  snapshots.delivery = "IVA_10_5";
  Object.assign(order, {
    deliveryFeeMinor: 3000,
    deliveryFeeBelongsToDriver: false,
    totalMinor: 27000,
  });
  const vat = previewVat(order, snapshots);
  assert.equal(vat.status, "CALCULATED");
  assert.deepEqual(
    vat.lines.map((l) => [l.grossMinor, l.discountMinor]),
    [
      [16200, 3800],
      [8100, 1900],
      [2700, 300],
    ],
  );
  assert.equal(vat.discountMinor, 6000);
  assert.equal(vat.exemptMinor, 8100);
  assert.equal(vat.netMinor + vat.vatMinor + vat.exemptMinor, 27000);
});

test("prorrateo exacto aun si los productos intermedios no caben en un entero seguro", () => {
  for (const cap of [1, 3, 29, 113, 9876543210]) {
    for (let i = 0; i < 60; i++) {
      const discount = Math.floor(((cap * 3 - 1) * i) / 60);
      const vat = run(
        [
          ["IVA_21", cap],
          ["IVA_10_5", cap],
          ["EXEMPT", cap],
        ],
        discount,
      );
      assert.equal(
        vat.netMinor + vat.vatMinor + vat.exemptMinor,
        cap * 3 - discount,
      );
      assert.equal(
        vat.lines.reduce((n, l) => n + l.discountMinor, 0),
        discount,
      );
      assert.ok(
        vat.lines.every(
          (l) =>
            l.discountMinor >= 0 &&
            l.grossMinor >= 0 &&
            l.grossMinor + l.discountMinor === cap,
        ),
      );
    }
  }
});

test("falta de snapshot, tratamiento ambiguo o totales inválidos no generan un IVA parcial", () => {
  for (const code of [null, "MIXED", "IVA_99", "__proto__"]) {
    const { order, snapshots } = sale([
      ["IVA_21", 121],
      [code, 1],
    ]);
    const vat = previewVat(order, snapshots);
    assert.equal(vat.status, "INCOMPLETE");
    assert.ok(!("vatMinor" in vat));
  }
  const { order, snapshots } = sale([["IVA_21", 121]]);
  for (const patch of [
    { totalMinor: 120 },
    { depositMinor: 1 },
    { discountMinor: -1 },
    { deliveryFeeMinor: 50, totalMinor: 171 },
    { totalMinor: Infinity },
  ]) {
    assert.equal(
      previewVat({ ...order, ...patch }, snapshots).status,
      "INCOMPLETE",
    );
  }
  assert.equal(previewVat(order).status, "INCOMPLETE");
});

test("el reparto mixto conserva cantidades, extras y descuentos y rechaza bases sin evidencia", () => {
  const parts = sharedPriceParts(
    1001,
    [
      { name: "Pizza", code: "IVA_21", weight: 1000 },
      { name: "Dos bebidas", code: "IVA_10_5", weight: 2000 },
    ],
    [{ name: "Extra", code: "EXEMPT", amountMinor: 200 }],
  );
  assert.deepEqual(
    parts?.map((p) => p.amountMinor),
    [334, 667, 200],
  );
  assert.equal(
    sharedPriceParts(123, [{ name: "Desconocido", code: "IVA_21", weight: 0 }]),
    null,
  );
  assert.equal(
    sharedPriceParts(123, [{ name: "Desconocido", code: null, weight: 1 }]),
    null,
  );
  const { order, snapshots } = sale([["MIXED", 2202]], 101);
  Object.assign(order.items[0]!, {
    quantity: 2,
    unitPriceMinorSnapshot: 1201,
    discountMinorSnapshot: 200,
  });
  snapshots.parts = new Map([["0", parts!]]);
  const result = previewVat(order, snapshots);
  assert.equal(result.status, "CALCULATED");
  assert.equal(result.totalMinor, 2101);
  assert.equal(result.discountMinor, 301);
  assert.equal(
    result.lines.reduce((n, l) => n + l.discountMinor, 0),
    301,
  );
  assert.equal(
    result.lines.reduce((n, l) => n + l.grossMinor, 0),
    2101,
  );
  parts![0]!.amountMinor += 1;
  assert.equal(previewVat(order, snapshots).status, "INCOMPLETE");
});

test("cada posible seña en una venta mixta conserva centavos de IVA, neto, exento y descuentos", () => {
  const full = run(
    [
      ["IVA_21", 121],
      ["IVA_10_5", 111],
      ["IVA_0", 9],
      ["IVA_21", 63],
      ["NON_TAXED", 50],
      ["EXEMPT", 73],
    ],
    27,
  );
  for (let amount = 1; amount < full.totalMinor; amount++) {
    const d = vatPortion(full, amount, "DEPOSIT"),
      s = vatPortion(full, amount, "BALANCE");
    assert.equal(d.status, "CALCULATED");
    assert.equal(s.status, "CALCULATED");
    assert.equal(d.totalMinor, amount);
    for (const part of [d, s]) {
      assert.equal(
        part.totalMinor,
        part.netMinor + part.vatMinor + part.exemptMinor + part.nonTaxedMinor,
      );
      assert.equal(
        part.lines.reduce((n, l) => n + l.grossMinor, 0),
        part.totalMinor,
      );
      assert.ok(
        part.lines.every((l) => l.grossMinor >= 0 && l.discountMinor >= 0),
      );
    }
    for (const key of [
      "totalMinor",
      "vatMinor",
      "netMinor",
      "exemptMinor",
      "nonTaxedMinor",
      "discountMinor",
    ] as const)
      assert.equal(d[key] + s[key], full[key]);
    for (const rate of full.rates)
      for (const field of ["netMinor", "vatMinor"] as const) {
        const value = (p: typeof full) =>
          p.rates.find((r) => r.rateBps === rate.rateBps)?.[field] ?? 0;
        assert.equal(value(d) + value(s), rate[field]);
      }
    full.lines.forEach((l, i) =>
      assert.equal(
        d.lines[i]!.grossMinor + s.lines[i]!.grossMinor,
        l.grossMinor,
      ),
    );
  }
});
