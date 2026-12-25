import { test, expect } from "@playwright/test";
import type {
  AppSettingsDto,
  CashSessionReportDto,
} from "@gastronomy/contracts";
import { cashSessionReportHtml } from "../../apps/desktop-shell/src/cash-session-ticket";

const settings = {
  businessName: "La cocina <central> & socios",
  printing: {
    terminalLabel: 'Caja "principal"',
    bill: { paperWidth: "80mm", feedLinesBeforeCut: 1 },
  },
} as AppSettingsDto;
function report(): CashSessionReportDto {
  return {
    session: {
      id: "test",
      number: 12,
      businessDate: "2026-10-12",
      openedAt: "2026-10-12T22:00:00-03:00",
      closedAt: "2026-10-13T01:00:00-03:00",
      openedByUserId: "admin",
      openedByName: "Emir",
      status: "CLOSED",
      openingAmountMinor: 100_000,
      expectedAmountMinor: 600_000,
      countedAmountMinor: 590_000,
      closingFloatAmountMinor: 150_000,
      differenceMinor: -10_000,
      cashIncomeMinor: 500_000,
      movements: [],
    },
    detailAvailable: true,
    retentionCutoff: "2026-08-13",
    totals: {
      salesMinor: 700_000,
      orderCount: 3,
      averageTicketMinor: 233_333,
      discountsMinor: 2_000,
      refundsMinor: 1_000,
    },
    byProduct: [
      {
        productId: "p",
        name: "Producto <especial>",
        amountMinor: 100_000,
        quantity: 2,
      },
    ],
    byCategory: [],
    byTable: [],
    byWaiter: [],
    byType: [{ type: "TAKEAWAY", amountMinor: 700_000, orderCount: 3 }],
    byPaymentMethod: [
      { code: "TRANSFER", name: "Transferencia", amountMinor: 700_000 },
    ],
    orders: [],
    movements: [],
    filters: { cashSessionId: "test" },
  };
}

test("ordena movimientos, conteo físico, retiro y ventas; identifica a quien cerró", () => {
  const data = report();
  data.session.closedByName = "Martín <turno>";
  const html = cashSessionReportHtml(data, settings, {});
  const sequence = [
    "Movimientos en efectivo",
    "Efectivo esperado",
    "Contado en caja",
    "Faltante",
    "Cambio que queda",
    "Efectivo a retirar",
    "Ventas por medio de pago",
    "Total vendido",
  ];
  const indexes = sequence.map((title) => html.indexOf(`>${title}<`));
  expect(indexes.every((index) => index >= 0)).toBe(true);
  expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  for (const text of [
    "Cierre de caja #12",
    "Abrió: <strong>Emir</strong> · Cerró: <strong>Martín &lt;turno&gt;",
    "$ 6.000",
    "$ 5.900",
    "$ 4.400",
    "$ 1.500",
    "Faltante</span><strong>$ 100",
    "3 pedidos · Todos los medios de pago",
  ])
    expect(html.replaceAll("\u00a0", " ")).toContain(text);
  expect(html).toContain("12/10/26 · 22:00 a 13/10/26 01:00");
  expect(html).toContain("La cocina &lt;central&gt; &amp; socios");
  expect(html).toContain("Caja &quot;principal&quot;");
  expect(html).not.toContain("Por producto</h3>");
});

test("cuenta el saldo después de gastos, deja el cambio y no duplica ventas ni retiros", async ({
  page,
}) => {
  const data = report();
  Object.assign(data.session, {
    openingAmountMinor: 2_000_000,
    cashSalesMinor: 15_000_000,
    cashIncomeMinor: 0,
    cashExpenseMinor: 3_500_000,
    cashWithdrawalMinor: 1_000_000,
    countedAmountMinor: 12_500_000,
    expectedAmountMinor: 12_500_000,
    closingFloatAmountMinor: 1_500_000,
    differenceMinor: 0,
    closedByName: "Martín",
    openedAt: "2026-12-23T16:00:00-03:00",
    closedAt: "2026-12-23T23:30:00-03:00",
    businessDate: "2026-12-23",
  });
  data.session.movements = (
    [
      ["EXPENSE", "Verdulería", 2_400_000, "18:10", true],
      ["EXPENSE", "Hielo", 1_100_000, "19:45", true],
      ["WITHDRAWAL", "Retiro del dueño", 1_000_000, "20:30", true],
      ["EXPENSE", "Gasto bancario", 2_900_000, "21:00", false],
    ] as const
  ).map(([type, reason, amountMinor, time, affectsCash], index) => ({
    id: String(index),
    type,
    amountMinor,
    reason,
    affectsCash,
    orderId: null,
    userId: "admin",
    paymentMethodCode: affectsCash ? "CASH" : "TRANSFER",
    createdAt: `2026-12-23T${time}:00-03:00`,
  }));
  data.byPaymentMethod = [
    { code: "CASH", name: "Efectivo", amountMinor: 15_000_000 },
    { code: "TRANSFER", name: "Transferencias", amountMinor: 10_000_000 },
    { code: "CARD", name: "Tarjetas", amountMinor: 7_000_000 },
  ];
  data.totals.salesMinor = 32_000_000;
  data.totals.orderCount = 24;
  for (const paperWidth of ["58mm", "80mm"] as const) {
    const html = cashSessionReportHtml(data, settings, undefined, {
      ...settings.printing.bill,
      paperWidth,
    });
    await page.setContent(html);
    const body = page.locator("body");
    const plain = (await body.textContent())!.replaceAll("\u00a0", " ");
    for (const value of [
      "$ 150.000",
      "$ 125.000",
      "$ 10.000",
      "$ 15.000",
      "$ 110.000",
      "$ 320.000",
    ]) {
      expect(plain.split(value)).toHaveLength(2);
    }
    expect(plain).toContain("Gastos en efectivo (2)-$ 35.000");
    expect(plain).toContain("18:10 Verdulería$ 24.000");
    expect(plain).toContain("19:45 Hielo$ 11.000");
    expect(plain).toContain("20:30 Retiro del dueño-$ 10.000");
    expect(plain).toContain("Contado en caja$ 125.000");
    expect(plain).toContain("Efectivo a retirar$ 110.000");
    expect(plain).toContain("Ventas por otros medios");
    expect(plain).toContain("24 pedidos");
    expect(plain).not.toMatch(
      /Gasto bancario|Ticket promedio|Por producto|Efectivo esperado|Otros ingresos|Envíos y rendiciones|\$ 0\b/,
    );
    expect(
      await body.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.locator("html").screenshot({
      path: test.info().outputPath(`cierre-detallado-${paperWidth}.png`),
    });
  }
});

for (const paperWidth of ["58mm", "80mm"] as const) {
  test(`los márgenes de pantalla de ${paperWidth} no se duplican en impresión ni cambian el alto del contenido`, async ({ page }) => {
    const data = report();
    const html = cashSessionReportHtml(data, settings, { topProducts: true }, {
      ...settings.printing.bill, paperWidth,
    });
    const margin = paperWidth === "58mm" ? 2 : 1.5;
    await page.setContent(html);
    const measure = () => page.evaluate(() => {
      const page = getComputedStyle(document.documentElement);
      const content = document.body.getBoundingClientRect();
      return {
        padding: [page.paddingTop, page.paddingRight, page.paddingBottom, page.paddingLeft].map(parseFloat),
        width: content.width,
        height: content.height,
      };
    });
    const preview = await measure();
    for (const edge of preview.padding) expect(edge).toBeCloseTo(margin * 96 / 25.4, 1);
    await page.emulateMedia({ media: "print" });
    expect(await measure()).toEqual({ ...preview, padding: [0, 0, 0, 0] });
    expect(html).toContain(`@page{size:${paperWidth === "58mm" ? 58 : 72}mm auto;margin:${margin}mm}`);
  });
}

test("preserva ventas en efectivo distintas del cajón y ventas filtradas aunque coincidan", () => {
  const data = report();
  data.session.cashSalesMinor = 400_000;
  data.session.cashIncomeMinor = 100_000;
  data.byPaymentMethod = [
    { code: "CASH", name: "Efectivo", amountMinor: 700_000 },
  ];
  const html = cashSessionReportHtml(data, settings).replaceAll("\u00a0", " ");
  expect(html).toContain("Efectivo</span><strong>$ 7.000");
  expect(html).toContain("Cobros en caja</span><strong>+ $ 4.000");
  data.filters.orderType = "TAKEAWAY";
  data.byPaymentMethod[0]!.amountMinor = 400_000;
  data.totals.salesMinor = 400_000;
  const filtered = cashSessionReportHtml(data, settings).replaceAll(
    "\u00a0",
    " ",
  );
  expect(filtered).toContain("Efectivo</span><strong>$ 4.000");
  expect(filtered).toContain("Ventas filtradas</span><strong>$ 4.000");
  expect(filtered).toContain("El arqueo corresponde al turno completo.");
});

test("indicadores opcionales conservan pedidos por canal, promociones y devoluciones", () => {
  const data = report();
  const html = cashSessionReportHtml(data, settings, {
    salesIndicators: true,
  }).replaceAll("\u00a0", " ");
  expect(html).toContain("Ticket promedio</span><strong>$ 2.333,33");
  expect(html).toContain("Descuentos</span><strong>$ 20");
  expect(html).toContain("Devoluciones</span><strong>$ 10");
  expect(html).toContain("Para retirar ×3</span><strong>$ 7.000");
  expect(html).not.toContain("Por producto");
});

test("turno abierto no inventa cierre, conteo ni diferencia", () => {
  const data = report();
  Object.assign(data.session, {
    status: "OPEN",
    closedAt: null,
    countedAmountMinor: null,
    closingFloatAmountMinor: null,
    differenceMinor: null,
  });
  const html = cashSessionReportHtml(data, settings, {});
  expect(html).toContain("Informe provisorio");
  expect(html).toContain("TURNO EN CURSO");
  expect(html).toContain("Movimientos en efectivo");
  expect(html.replaceAll("\u00a0", " ")).toContain(
    "Efectivo esperado</span><strong>$ 6.000",
  );
  for (const text of [
    "Contado en caja",
    "Cambio que queda",
    "Efectivo a retirar",
    "Coincide con lo esperado",
    "Cierre de caja",
  ])
    expect(html).not.toContain(text);
});

test("cuadre y sobrante se expresan sin alterar importes", () => {
  for (const [differenceMinor, label] of [
    [0, "Coincide con lo esperado"],
    [10_000, "Sobrante"],
  ] as const) {
    const data = report();
    data.session.differenceMinor = differenceMinor;
    data.session.countedAmountMinor =
      data.session.expectedAmountMinor + differenceMinor;
    const html = cashSessionReportHtml(data, settings, {}).replaceAll(
      "\u00a0",
      " ",
    );
    expect(html).toContain(`class="result-status">${label}<`);
    expect(html.includes("Efectivo esperado")).toBe(differenceMinor !== 0);
    if (differenceMinor) expect(html).toContain("Sobrante</span><strong>$ 100");
  }
});

test("filtros se distinguen del arqueo completo y se escapan; detalle retenido no se inventa", () => {
  const data = report();
  data.filters.categoryName = '<script>alert("x")</script>';
  const html = cashSessionReportHtml(data, settings, { byProduct: true });
  expect(html).toContain("Ventas filtradas");
  expect(html).not.toContain(">Total vendido</span>");
  expect(html).toContain("El arqueo corresponde al turno completo.");
  expect(html).toContain("&lt;script&gt;");
  expect(html).not.toContain("<script>");
  expect(html).toContain("Producto &lt;especial&gt;");
  data.detailAvailable = false;
  const summary = cashSessionReportHtml(data, settings, { byProduct: true });
  expect(summary).toContain("resumen conservado");
  expect(summary).not.toContain("Por producto</h3>");
});

test("motivo de cierre usa movimiento de la sesión completa y se escapa", () => {
  const data = report();
  data.session.movements = [
    {
      id: "closing",
      type: "CLOSING",
      amountMinor: 590_000,
      affectsCash: false,
      paymentMethodCode: null,
      orderId: null,
      userId: "admin",
      reason: "Faltante <revisar>",
      createdAt: data.session.closedAt!,
    },
  ];
  data.movements = []; // A sales filter must not hide the closing reason.
  expect(cashSessionReportHtml(data, settings, {})).toContain(
    "Motivo del cierre:</strong> Faltante &lt;revisar&gt;",
  );
  data.detailAvailable = false;
  expect(cashSessionReportHtml(data, settings, {})).not.toContain(
    "Motivo del cierre:",
  );
});

test("detalle informativo lista egresos del turno completo con anulaciones", () => {
  const data = report();
  data.session.cashExpenseMinor = 12_345;
  data.session.expectedAmountMinor -= 24_690;
  data.session.movements = [
    {
      id: "expense",
      type: "EXPENSE",
      amountMinor: 12_345,
      affectsCash: true,
      paymentMethodCode: "CASH",
      orderId: null,
      userId: "admin",
      reason: '<compra> & "urgente"',
      createdAt: "2026-10-13T00:15:00-03:00",
      reversedById: "reversal",
    },
    {
      id: "reversal",
      type: "ADJUSTMENT",
      amountMinor: -12_345,
      affectsCash: true,
      paymentMethodCode: "CASH",
      orderId: null,
      userId: "admin",
      reason: "Reversión",
      createdAt: "2026-10-13T00:20:00-03:00",
      referenceId: "expense",
    },
    {
      id: "noncash",
      type: "EXPENSE",
      amountMinor: 99_000,
      affectsCash: false,
      paymentMethodCode: "TRANSFER",
      orderId: null,
      userId: "admin",
      reason: "No efectivo",
      createdAt: "2026-10-13T00:25:00-03:00",
    },
  ];
  // Los filtros de ventas vacíos no deben reemplazar ni borrar los movimientos del turno.
  data.movements = [];
  const html = cashSessionReportHtml(data, settings, {});
  expect(html).toContain("Gastos en efectivo (1)");
  expect(html).toContain("Ajuste · Reversión");
  expect(html).toContain("&lt;compra&gt; &amp; &quot;urgente&quot;");
  expect(html).toContain("13/10, 00:15");
  expect(html).not.toContain("13/10/2026, 00:15:00");
  expect(html).toContain("Anulado · Compensado en el arqueo");
  expect(html).toContain("Anulación");
  expect(html.replaceAll("\u00a0", " ")).toContain("$ 123,45");
  expect(html).not.toContain("No efectivo");
  expect(html).not.toContain("Sin egresos en efectivo registrados.");

  // Una sesión con movimientos=[] es autoritativa aunque el informe filtrado trajera datos.
  data.movements = data.session.movements;
  data.session.movements = [];
  const summary = cashSessionReportHtml(data, settings, {});
  expect(summary).toContain("Detalle de egresos no disponible.");
  expect(summary).not.toContain("&lt;compra&gt;");
});

test("un ajuste compensado conserva ambas horas y signos sin descontarlo dos veces", () => {
  const data = report();
  data.session.movements = [-12_345, 12_345].map((amountMinor, index) => ({
    id: String(index),
    type: "ADJUSTMENT",
    amountMinor,
    affectsCash: true,
    paymentMethodCode: "CASH",
    orderId: null,
    userId: "admin",
    reason: index ? "Corrección" : "Salida",
    createdAt: `2026-10-13T00:${index ? "25" : "15"}:00-03:00`,
  }));
  const html = cashSessionReportHtml(data, settings).replaceAll("\u00a0", " ");
  expect(html).toContain(
    "00:15</span> Ajuste · Salida</span><strong>-$ 123,45",
  );
  expect(html).toContain(
    "00:25</span> Ajuste · Corrección</span><strong>+ $ 123,45",
  );
  expect(html).toContain("Efectivo esperado</span><strong>$ 6.000");
});

test("un cierre sin conteo no imprime retiro ni inventa un faltante", () => {
  const data = report();
  data.session.countedAmountMinor = null;
  data.session.differenceMinor = null;
  const html = cashSessionReportHtml(data, settings);
  expect(html).toContain("Arqueo no disponible");
  expect(html).not.toMatch(
    /Contado en caja|Efectivo a retirar|Faltante|Coincide con lo esperado/,
  );
});

test("gastos compactos y delivery agrupado conservan importes, conceptos y anulaciones", async ({
  page,
}) => {
  const data = report();
  data.session.movements = Array.from({ length: 60 }, (_, index) => ({
    id: `delivery-${index}`,
    type: "EXPENSE" as const,
    amountMinor: 1_000,
    affectsCash: true,
    paymentMethodCode: null,
    orderId: `order-${index}`,
    userId: "admin",
    reason: `Rendición individual ${index}`,
    createdAt: "2026-10-13T00:15:00-03:00",
    ...(index === 0 ? { reversedById: "compensation" } : {}),
    ...(index === 1 ? { referenceId: "original-income" } : {}),
  }));
  data.session.movements.push(
    ...["Compra de harina", "Pago de envío sin vínculo"].map(
      (reason, index) => ({
        id: `expense-${index}`,
        type: "EXPENSE" as const,
        amountMinor: 2_000,
        affectsCash: true,
        paymentMethodCode: "CASH",
        orderId: null,
        userId: "admin",
        reason,
        createdAt: "2026-10-13T00:05:59-03:00",
      }),
    ),
  );
  data.session.cashExpenseMinor = 64_000;
  const before = structuredClone(data);
  const html = cashSessionReportHtml(data, settings, {});
  expect(data).toEqual(before);
  await page.setContent(html);
  const groups = page.locator(".outflow-group");
  await expect(groups).toHaveCount(2);
  await expect(groups.first().locator(".row").first()).toHaveText(
    /Gastos en efectivo \(2\)-\$\s*40/,
  );
  await expect(groups.first().locator(".outflow-item")).toHaveCount(2);
  await expect(
    groups.first().locator(".outflow-item .row").first(),
  ).toContainText("Compra de harina");
  await expect(groups.first().locator(".outflow-meta").first()).toHaveText(
    "13/10, 00:05",
  );
  const delivery = page.locator(".delivery-summary");
  await expect(delivery.locator(".row")).toHaveCount(1);
  await expect(delivery).toContainText("Envíos y rendiciones (60)");
  await expect(delivery.locator(".row strong")).toHaveText(/-\$\s*600/);
  await expect(delivery).toContainText("1 anulados · 1 anulaciones");
  await expect(delivery).toContainText(
    "Importe bruto; las compensaciones están incluidas en el arqueo.",
  );
  expect(html).not.toContain("Rendición individual");
  // No duplicated generic labels per expense, nor timestamps with seconds.
  expect(html).not.toContain(">Gasto</");
  expect(html).not.toContain("00:05:59");
  await expect(
    page.locator("body > section.sales-summary .total span"),
  ).toHaveText("Total vendido");
});

for (const paperWidth of ["58mm", "80mm"] as const) {
  test(`muchas rendiciones no alargan ni desbordan el ticket de ${paperWidth}`, async ({
    page,
  }) => {
    const data = report();
    const profile = {
      ...settings,
      printing: {
        ...settings.printing,
        bill: { ...settings.printing.bill, paperWidth },
      },
    };
    const heights: number[] = [];
    for (const count of [2, 100]) {
      data.session.movements = Array.from({ length: count }, (_, index) => ({
        id: `delivery-${index}`,
        type: "EXPENSE",
        amountMinor: 100,
        affectsCash: true,
        paymentMethodCode: null,
        orderId: `order-${index}`,
        userId: "admin",
        reason: "Detalle innecesariamente extenso ".repeat(10),
        createdAt: "2026-10-13T00:15:00-03:00",
      }));
      data.session.cashExpenseMinor = count * 100;
      await page.setContent(cashSessionReportHtml(data, profile, {}));
      await expect(page.locator(".delivery-summary .row")).toHaveCount(1);
      const bounds = await page.locator("body").evaluate((body) => ({
        client: body.clientWidth,
        scroll: body.scrollWidth,
        height: body.scrollHeight,
      }));
      expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1);
      heights.push(bounds.height);
    }
    expect(heights[1]! - heights[0]!).toBeLessThanOrEqual(20);
    await page.screenshot({
      path: test.info().outputPath(`compacto-${paperWidth}.png`),
      fullPage: true,
    });
  });
}

test("histórico sin detalle no revela motivos y los resúmenes no inventan filas", () => {
  const data = report();
  data.detailAvailable = false;
  data.session.cashExpenseMinor = 500;
  data.session.movements = [
    {
      id: "old",
      type: "EXPENSE",
      amountMinor: 500,
      affectsCash: true,
      paymentMethodCode: "CASH",
      orderId: null,
      userId: "admin",
      reason: "Secreto histórico",
      createdAt: data.session.closedAt!,
    },
  ];
  const html = cashSessionReportHtml(data, settings, {});
  expect(html).toContain("Detalle de egresos no disponible.");
  expect(html).not.toContain("Secreto histórico");
  expect(html).not.toContain("Sin egresos en efectivo registrados.");

  data.detailAvailable = true;
  data.session.movements = [];
  expect(cashSessionReportHtml(data, settings, {})).toContain(
    "Detalle de egresos no disponible.",
  );
});

test("conceptos largos no desbordan el ancho del ticket de 58 ni 80 mm", async ({
  page,
}) => {
  const data = report();
  data.session.cashRefundMinor = 123_456_789;
  data.session.movements = [
    {
      id: "long",
      type: "REFUND",
      amountMinor: 123_456_789,
      affectsCash: true,
      paymentMethodCode: "CASH",
      orderId: null,
      userId: "admin",
      reason:
        "Concepto extenso de una devolución ".repeat(24) +
        "SinEspacios".repeat(24),
      createdAt: data.session.closedAt!,
    },
  ];
  for (const paperWidth of ["58mm", "80mm"] as const) {
    const html = cashSessionReportHtml(
      data,
      {
        ...settings,
        printing: {
          ...settings.printing,
          bill: { ...settings.printing.bill, paperWidth },
        },
      },
      {},
    );
    await page.setContent(html);
    const width = await page.locator("body").evaluate((body) => ({
      client: body.clientWidth,
      scroll: body.scrollWidth,
    }));
    expect(width.scroll).toBeLessThanOrEqual(width.client + 1);
    const bounds = await page.locator(".outflow-item .row").evaluate((row) => {
      const [label, amount] = [...row.children].map((child) =>
        child.getBoundingClientRect(),
      );
      return { labelRight: label.right, amountLeft: amount.left };
    });
    expect(bounds.labelRight).toBeLessThanOrEqual(bounds.amountLeft);
    await page.screenshot({
      path: test.info().outputPath(`egresos-${paperWidth}.png`),
      fullPage: true,
    });
  }
});

test("más vendidos es opcional, ordena por cantidad y desempata por nombre sin mutar", async ({
  page,
}) => {
  const data = report();
  data.filters.categoryName = "Cocina";
  data.byProduct = [
    { productId: "z", name: "Zeta", quantity: 2.25, amountMinor: 999_999 },
    { productId: "o", name: "Omelette", quantity: 2.25, amountMinor: 200 },
    {
      productId: "zero",
      name: "Sin ventas",
      quantity: 0,
      amountMinor: 999_999,
    },
    {
      productId: "n",
      name: "Ñoquis <especial> & salsa",
      quantity: 2.25,
      amountMinor: 300,
    },
    { productId: "a", name: "Arroz", quantity: 1234.5, amountMinor: 100 },
    { productId: "negative", name: "Devuelto", quantity: -1, amountMinor: 100 },
  ];
  const before = structuredClone(data);
  expect(cashSessionReportHtml(data, settings)).not.toContain(
    "Más vendidos</h3>",
  );
  const html = cashSessionReportHtml(data, settings, { topProducts: true });
  expect(data).toEqual(before);
  expect(html).toContain("Ñoquis &lt;especial&gt; &amp; salsa");
  expect(html).not.toContain("Ñoquis <especial>");
  await page.setContent(html);
  await expect(
    page.getByRole("heading", { name: "Más vendidos", exact: true }),
  ).toHaveCount(1);
  const rows = page.locator(".top-products .row");
  await expect(rows).toHaveCount(3);
  await expect(rows.locator("span")).toHaveText([
    "1. Arroz",
    "2. Ñoquis <especial> & salsa",
    "3. Omelette",
  ]);
  await expect(rows.locator("strong")).toHaveText(["1.234,5", "2,25", "2,25"]);
  await expect(page.locator(".top-products")).not.toContainText("$");
  await expect(page.getByText("Ventas filtradas", { exact: true })).toHaveCount(
    1,
  );
  await expect(page.getByText("Por producto", { exact: true })).toHaveCount(0);

  await page.setContent(
    cashSessionReportHtml(data, settings, {
      topProducts: true,
      byProduct: true,
    }),
  );
  await expect(
    page.getByRole("heading", { name: "Por producto", exact: true }),
  ).toHaveCount(1);
  await expect(page.locator(".top-products .row")).toHaveCount(3);
  await page.setContent(
    cashSessionReportHtml(data, settings, { byProduct: true }),
  );
  await expect(page.locator(".top-products")).toHaveCount(0);
});

test("más vendidos no inventa filas sin detalle o cantidades positivas", async ({
  page,
}) => {
  const data = report();
  data.detailAvailable = false;
  await page.setContent(
    cashSessionReportHtml(data, settings, { topProducts: true }),
  );
  await expect(page.locator(".top-products")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Más vendidos", exact: true }),
  ).toHaveCount(0);

  data.detailAvailable = true;
  for (const quantities of [[], [0, -2]]) {
    data.byProduct = quantities.map((quantity, index) => ({
      productId: String(index),
      name: `Producto ${index}`,
      quantity,
      amountMinor: 100,
    }));
    await page.setContent(
      cashSessionReportHtml(data, settings, { topProducts: true }),
    );
    await expect(page.locator(".top-products")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Más vendidos", exact: true }),
    ).toHaveCount(0);
  }
});

for (const paperWidth of ["58mm", "80mm"] as const) {
  test(`más vendidos ajusta nombres largos a ${paperWidth} sin desbordar`, async ({
    page,
  }) => {
    const data = report();
    data.byProduct = [
      {
        productId: "long",
        name:
          "Hamburguesa especial con queso ".repeat(8) +
          "SinEspacios".repeat(16),
        quantity: 0.0000001,
        amountMinor: 999_999,
      },
    ];
    const profile = {
      ...settings,
      printing: {
        ...settings.printing,
        bill: { ...settings.printing.bill, paperWidth },
      },
    };
    await page.setContent(
      cashSessionReportHtml(data, profile, { topProducts: true }),
    );
    const row = page.locator(".top-products .row");
    await expect(row).toHaveCount(1);
    await expect(row.locator("strong")).toHaveText("< 0,01");
    const bounds = await row.evaluate((el) => {
      const [label, quantity] = [...el.children].map((child) =>
        child.getBoundingClientRect(),
      );
      const body = document.body;
      return {
        labelRight: label.right,
        quantityLeft: quantity.left,
        scroll: body.scrollWidth,
        client: body.clientWidth,
      };
    });
    expect(bounds.labelRight).toBeLessThanOrEqual(bounds.quantityLeft);
    expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1);
  });
}

const management = {
  topRevenue: true, restock: true, peakHours: true, tableAverage: true,
  cancellations: true, weeklyComparison: true,
};

function managementReport() {
  const data = report();
  data.byProduct = [
    { productId: "a", name: "Café", amountMinor: 80_000, quantity: 20 },
    { productId: "b", name: "Pizza <grande> & bebida", amountMinor: 350_000, quantity: 5 },
    { productId: "c", name: "Postre", amountMinor: 120_000, quantity: 4 },
    { productId: "d", name: "Menú", amountMinor: 150_000, quantity: 3 },
    { productId: "e", name: "Cortesía", amountMinor: 0, quantity: 4 },
  ];
  data.restockAlerts = [
    { productId: "a", name: "Café <extra>", stockMinor: 0, level: "OUT" },
    { productId: "d", name: "Menú", stockMinor: 1250, level: "CRITICAL" },
    { productId: "b", name: "Pizza", stockMinor: 3000, level: "LOW" },
  ];
  data.byTable = [
    { tableId: "1", name: "Mesa 1", orderCount: 2, amountMinor: 200_000 },
    { tableId: "2", name: "Mesa 2", orderCount: 1, amountMinor: 100_000 },
    { tableId: null, name: "Sin mesa", orderCount: 1, amountMinor: 400_000 },
  ];
  const order = {
    cashSessionCreatedId: "test", createdAt: "2026-10-13T02:35:00Z",
    lifecycleStatus: "CONFIRMED", operationalStatus: "DELIVERED", paidMinor: 100_000,
  };
  data.orders = [
    order, { ...order, createdAt: "2026-10-12T23:55:00-03:00" },
    { ...order, createdAt: "2026-10-13T03:00:00Z" },
    { ...order, createdAt: "2026-10-12T22:30:00-03:00", paidMinor: 400_000 },
    { ...order, operationalStatus: "CANCELLED" }, { ...order, paidMinor: 0 },
    { ...order, cashSessionCreatedId: "otra" }, { ...order, lifecycleStatus: "DRAFT" },
  ] as CashSessionReportDto["orders"];
  data.totals.orderCount = 4;
  data.cancellations = { count: 2, amountMinor: 31_500 };
  data.weeklyComparison = { sampleSize: 3, averageSalesMinor: 560_000 };
  return data;
}

test("los seis bloques de gestión son independientes y no alteran el arqueo", async ({ page }) => {
  const data = managementReport();
  const base = cashSessionReportHtml(data, settings);
  await page.setContent(base);
  await expect(page.locator(".metric")).toHaveCount(0);
  const cash = await page.locator(".closing-result").innerHTML();
  for (const [key, title] of Object.entries({
    topRevenue: "Mayor facturación", restock: "Reposición prioritaria",
    peakHours: "Horarios pico", tableAverage: "Consumo por mesa",
    cancellations: "Control de anulaciones", weeklyComparison: "Comparativa semanal",
  })) {
    await page.setContent(cashSessionReportHtml(data, settings, { [key]: true }));
    await expect(page.locator(".metric h3")).toHaveText([title]);
    await expect(page.locator(".top-products")).toHaveCount(0);
    expect(await page.locator(".closing-result").innerHTML()).toEqual(cash);
  }
  data.detailAvailable = false;
  await page.setContent(cashSessionReportHtml(data, settings, management));
  await expect(page.locator(".metric")).toHaveCount(0);
});

for (const paperWidth of ["58mm", "80mm"] as const) {
  test(`indicadores de gestión en ${paperWidth}: horas locales, promedios, importes y stock actual`, async ({ page }) => {
    const data = managementReport();
    const html = cashSessionReportHtml(data, settings, management, { ...settings.printing.bill, paperWidth });
    await page.setContent(html);
    await expect(page.locator(".metric")).toHaveCount(6);
    await expect(page.locator(".top-revenue .row span")).toHaveText([
      "1. Pizza <grande> & bebida", "2. Menú", "3. Postre",
    ]);
    await expect(page.locator(".top-revenue .row strong")).toHaveText(["$ 3.500", "$ 1.500", "$ 1.200"]);
    await expect(page.locator(".restock")).toContainText("Stock actual");
    await expect(page.locator(".restock .row strong")).toHaveText(["Agotado · 0", "Crítico · 1,25", "Bajo · 3"]);
    await expect(page.locator(".restock .row span").first()).toHaveText("Café <extra>");
    await expect(page.locator(".peak-hours .row span")).toHaveText(["23:00–00:00", "00:00–01:00", "22:00–23:00"]);
    await expect(page.locator(".peak-hours .row strong")).toHaveText(["2 pedidos", "1 pedido", "1 pedido"]);
    await expect(page.locator(".table-average strong")).toHaveText(["2", "$ 1.500"]);
    await expect(page.locator(".cancellations .row span")).toHaveText("2 pedidos");
    await expect(page.locator(".cancellations strong")).toHaveText("$ 315");
    await expect(page.locator(".weekly-comparison")).toContainText("3 turnos comparables");
    await expect(page.locator(".weekly-comparison strong")).toHaveText(["$ 5.600", /\+25\s*%/]);
    expect(html).not.toContain("Combinaciones frecuentes");
    const overflow = await page.locator(".metric .row").evaluateAll(rows =>
      rows.some(row => row.scrollWidth > row.clientWidth + 1 ||
        row.firstElementChild!.getBoundingClientRect().right > row.lastElementChild!.getBoundingClientRect().left));
    expect(overflow).toBe(false);
  });
}

test("omite métricas sin base y evita comparar una selección con ventas totales", async ({ page }) => {
  const data = report();
  data.cancellations = { count: 0, amountMinor: 0 };
  data.weeklyComparison = { sampleSize: 1, averageSalesMinor: 0 };
  data.byProduct[0]!.amountMinor = 0;
  await page.setContent(cashSessionReportHtml(data, settings, management));
  await expect(page.locator(".metric h3")).toHaveText(["Control de anulaciones", "Comparativa semanal"]);
  await expect(page.locator(".cancellations")).toContainText("Sin anulaciones");
  await expect(page.locator(".weekly-comparison")).toContainText("Sin base");
  await expect(page.locator(".weekly-comparison")).not.toContainText("%");
  data.filters.paymentMethodCode = "CASH";
  await page.setContent(cashSessionReportHtml(data, settings, management));
  await expect(page.locator(".metric")).toHaveCount(0);
});
