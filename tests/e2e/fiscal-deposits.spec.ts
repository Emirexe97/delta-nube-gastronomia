import { test, expect, type ElectronApplication } from "@playwright/test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { launchConfiguredPos } from "./pos-fixture";

test("Seña, saldo, IVA mixto y descuento desde el pedido", async ({}, info) => {
  test.setTimeout(210000);
  const base = await realpath(tmpdir());
  const profile = await mkdtemp(join(base, "gastronomy-fiscal-preview-"));
  let electron: ElectronApplication | undefined;
  try {
    const launch = () =>
      launchConfiguredPos({
        args: [
          "apps/desktop-shell",
          "--disable-background-networking",
          "--user-data-dir=" + profile,
        ],
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(
              (p): p is [string, string] =>
                typeof p[1] === "string" &&
                !/^(GASTRONOMY_|ARCA|AFIP|ELECTRON_RUN_AS_NODE|MP_|MERCADO_?PAGO)/i.test(
                  p[0],
                ),
            ),
          ),
          GASTRONOMY_E2E_BACKGROUND: "1",
          GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
          GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1",
        },
      });
    electron = await launch();
    await electron.evaluate(({ app }, profile) => {
      if (app.isPackaged || app.getPath("userData") !== profile)
        throw Error("Perfil de prueba incorrecto");
      app.on("web-contents-created", (_event, contents) => {
        contents.print = () => {
          throw Error("Impresión física bloqueada en QA");
        };
        contents.getPrintersAsync = async () => [];
      });
      globalThis.fetch = async () => {
        throw Error("Sin red en el ensayo fiscal");
      };
    }, profile);
    const page = await electron.firstWindow();
    const orderId = await page.evaluate(async () => {
      const api = window.gastronomy;
      await api.saveFiscalProfile!({
        enabled: true,
        taxpayerName: "Local de prueba",
        taxId: "30123456781",
        issuerTaxCondition: "RESPONSABLE_INSCRIPTO",
        pointOfSaleNumber: 7,
      });
      await api.saveFiscalVatRules!([
        {
          kind: "PRODUCT",
          id: "starter-muzza-grande",
          previous: null,
          code: "IVA_21",
        },
        {
          kind: "PRODUCT",
          id: "starter-napo-grande",
          previous: null,
          code: "IVA_10_5",
        },
      ]);
      await api.openCashSession({ openingAmountMinor: 0 });
      const { id: orderId } = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Anticipo QA",
        customerPhone: "0000000000",
      });
      await api.addOrderItem({ orderId, productId: "starter-muzza-grande" });
      await api.addOrderItem({ orderId, productId: "starter-napo-grande" });
      await api.applyOrderDiscount({
        orderId,
        mode: "PERCENTAGE",
        value: 10,
        reason: "Descuento QA",
        authorizerPin: "748259",
      });
      await api.confirmOrder({ orderId });
      await api.applyOrderDeposit({
        orderId,
        depositMinor: 500000,
        authorizerPin: "748259",
      });
      return orderId;
    });
    async function show(name = "Anticipo QA") {
      await page.reload();
      await page.getByRole("link", { name: "Pedidos", exact: true }).click();
      await page.getByRole("row").filter({ hasText: name }).click();
    }
    async function openReview(label: string) {
      await page.getByRole("button", { name: label, exact: true }).click();
      const dialog = page.getByRole("dialog", {
        name: new RegExp(label + " · Pedido"),
      });
      await dialog
        .getByLabel("Condición fiscal del receptor")
        .selectOption("CONSUMIDOR_FINAL");
      await dialog.getByRole("button", { name: "Ver sugerencia" }).click();
      return dialog;
    }
    await show();
    await expect(
      page.getByRole("button", { name: /Cobrar.*F8/ }).first(),
    ).toBeEnabled();
    const advance = await openReview("Revisar seña");
    await expect(advance.getByText(/Solo la seña/)).toBeVisible();
    await advance.getByRole("button", { name: "Simular envío" }).click();
    await expect(advance.getByText("Autorizado en simulación")).toBeVisible();
    await advance.getByRole("button", { name: "Cerrar revisión" }).click();
    await page.keyboard.press("Escape");
    const paid = await page.evaluate(async (orderId) => {
      const api = window.gastronomy;
      const order = await api.getOrder({ orderId });
      if (order.paidMinor || order.payments.length)
        throw Error("La seña no debe generar un pago adicional");
      return api.payOrder({
        orderId,
        payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }],
      });
    }, orderId);
    await show();
    const sale = await openReview("Revisar factura");
    await expect(sale.getByText(/Solo el saldo/)).toBeVisible();
    await expect(sale.getByText(/Descuentos aplicados/)).toBeVisible();
    await expect(sale.getByText("IVA total")).toBeVisible();
    await expect(sale.getByText("10,5%", { exact: true })).toBeHidden();
    await sale.screenshot({ path: info.outputPath("resumen.png") });
    await sale.getByText("Detalle por concepto").click();
    await expect(sale.getByRole("rowheader", { name: "21%" })).toBeVisible();
    await expect(sale.getByRole("rowheader", { name: "10,5%" })).toBeVisible();
    await expect(
      sale.getByRole("button", { name: "Simular envío" }),
    ).toBeEnabled();
    await sale.screenshot({ path: info.outputPath("saldo.png") });
    await sale.getByRole("button", { name: "Simular envío" }).click();
    await expect(sale.getByText("Autorizado en simulación")).toBeVisible();
    const check = await page.evaluate(async (orderId) => {
      const api = window.gastronomy,
        order = await api.getOrder({ orderId });
      const { rows } = await api.fiscalHistory!({ filter: "APPROVED" });
      return {
        stages: rows.map((r) => r.stage).sort(),
        total: rows.reduce((s, r) => s + r.amountMinor, 0),
        paid: order.paidMinor,
        count: order.payments.length,
        prints: order.printCount,
        version: order.version,
        cash: (await api.bootstrap()).cashSession?.expectedAmountMinor,
      };
    }, orderId);
    expect(check).toEqual({
      stages: ["DEPOSIT", "SALE"],
      total: paid.totalMinor + 500000,
      paid: paid.totalMinor,
      count: 1,
      prints: paid.printCount,
      version: paid.version,
      cash: paid.totalMinor,
    });
    await sale.getByRole("button", { name: "Cerrar revisión" }).click();
    await page.keyboard.press("Escape");
    await page.evaluate(async () => {
      const api = window.gastronomy;
      const { id: orderId } = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Total QA",
        customerPhone: "0000000000",
      });
      await api.addOrderItem({ orderId, productId: "starter-muzza-grande" });
      const confirmed = await api.confirmOrder({ orderId });
      await api.applyOrderDeposit({
        orderId,
        depositMinor: confirmed.totalMinor,
        authorizerPin: "748259",
      });
    });
    await show("Total QA");
    const full = await openReview("Revisar factura");
    await expect(
      full.getByRole("button", { name: "Simular envío" }),
    ).toHaveCount(0);
    await full
      .getByRole("button", { name: "Incluir seña sin facturar" })
      .click();
    await expect(full.getByText(/Incluye la seña/)).toBeVisible();
    await expect(
      full.getByRole("button", { name: "Simular envío" }),
    ).toBeEnabled();
  } finally {
    try {
      await electron?.close();
    } finally {
      if (
        dirname(profile) !== base ||
        !/^gastronomy-fiscal-preview-[a-zA-Z0-9]{6}$/.test(basename(profile)) ||
        (await realpath(profile)) !== profile
      )
        throw Error("Perfil no válido");
      await rm(profile, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 250,
      });
    }
  }
});
