import { test } from "node:test";
import assert from "node:assert/strict";
import type { FiscalCopyData } from "@gastronomy/contracts";
// @ts-expect-error Node runs these TypeScript tests directly.
import { fiscalCopyHtml } from "./fiscal-copy.ts";

const data: FiscalCopyData = {
  document: {
    id: "abc",
    kind: "INVOICE",
    state: "AUTHORIZED",
    orderNumber: 65,
    invoiceClass: "B",
    point: 7,
    serial: 29,
    amountMinor: 12525,
    creditedMinor: 0,
    createdAt: "2026-10-01T10:00:00Z",
    reason: null,
    originalId: null,
    originalSerial: null,
    copies: 0,
  },
  snapshot: {
    issuer: "<i>Prueba</i> & QA",
    items: [
      { name: "Pan <script>alert(1)</script>", quantity: 2, totalMinor: 12000 },
    ],
    discountMinor: 100,
    deliveryMinor: 625,
    vatMinor: 1000,
  },
};
test("copia de simulación con detalle escapado, importe y sin datos de autorización", () => {
  const html = fiscalCopyHtml(data);
  assert.match(html, /<body>.*COPIA · SIN VALOR FISCAL/s);
  assert.match(html, /00007-00000029/);
  assert.match(html, /125,25/);
  assert.match(html, /2 × Pan &lt;script&gt;/);
  assert.match(html, /&lt;i&gt;Prueba/);
  assert.match(html, /IVA incluido/);
  assert.match(html, /Descuento/);
  assert.doesNotMatch(html, /<script>|<i>|CAE|abc/);
});
test("la nota hace referencia al original y no repite sus productos ni su IVA", () => {
  const html = fiscalCopyHtml({
    ...data,
    document: {
      ...data.document,
      kind: "CREDIT",
      serial: 1,
      originalSerial: 29,
      originalId: "abc",
      amountMinor: 250,
      reason: "PRICE",
    },
  });
  assert.match(html, /Nota de crédito B/);
  assert.match(html, /00007-00000001/);
  assert.match(html, /Factura B 00007-00000029/);
  assert.match(html, /Ajuste de precio/);
  assert.match(html, /2,50/);
  assert.doesNotMatch(html, /Pan|IVA incluido|125,25/);
});
test("la copia anterior a v69 indica que sólo se guardó el resumen", () => {
  const html = fiscalCopyHtml({ ...data, snapshot: null });
  assert.match(html, /Resumen guardado sin detalle/);
  assert.match(html, /125,25/);
});

test("seña, saldo y total distinguen el pago previo sin repetir el detalle ni el descuento", () => {
  const deposit = {
    mode: "DEPOSIT" as const,
    amountMinor: 2500,
    saleMinor: 12525,
    balanceMinor: 10025,
  };
  const advance = fiscalCopyHtml({
    document: { ...data.document, stage: "DEPOSIT", amountMinor: 2500 },
    snapshot: { ...data.snapshot!, deposit },
  });
  assert.match(advance, /Seña del pedido/);
  assert.doesNotMatch(advance, /Pan|Descuento/);
  const balance = fiscalCopyHtml({
    document: { ...data.document, amountMinor: 10025 },
    snapshot: {
      ...data.snapshot!,
      deposit: { ...deposit, mode: "BALANCE", originalSerial: 8 },
      rates: [
        { rateBps: 2100, vatMinor: 520, netMinor: 2500 },
        { rateBps: 1050, vatMinor: 480, netMinor: 6525 },
      ],
    },
  });
  assert.match(balance, /Seña · Factura 00007-00000008/);
  assert.match(balance, /100,25/);
  assert.match(balance, /IVA 10,5%/);
  assert.match(balance, /IVA 21%/);
  const whole = fiscalCopyHtml({
    document: data.document,
    snapshot: { ...data.snapshot!, deposit: { ...deposit, mode: "INCLUDE" } },
  });
  assert.match(whole, /Seña incluida/);
  assert.match(whole, /125,25/);
});
