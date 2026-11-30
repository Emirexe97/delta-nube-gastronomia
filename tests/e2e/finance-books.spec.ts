import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

test("proveedores, acreditación y comisión concilian desde Finanzas", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-finance-books-"));
  const app = await launchConfiguredPos({
    args: ["apps/desktop-shell", "--user-data-dir=" + dir],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    const source = await page.evaluate(async () => {
      const api = window.gastronomy;
      const shift = await api.openCashSession({ openingAmountMinor: 0 });
      const product = (await api.bootstrap()).products.find(
        (p) => p.code === "MUZG",
      )!;
      await api.createPurchase({
        supplierName: "Molino del Sur",
        invoiceNumber: "A-001",
        items: [
          {
            productId: product.id,
            quantityMinor: 1000,
            unitCostMinor: 10000000,
          },
        ],
        authorizerPin: "748259",
      });
      const o = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Cliente de prueba",
        customerPhone: "1155550101",
      });
      await api.addOrderItem({ orderId: o.id, productId: product.id });
      const confirmed = await api.confirmOrder({ orderId: o.id });
      await api.payOrder({
        orderId: o.id,
        payments: [
          { methodCode: "TRANSFER", amountMinor: confirmed.totalMinor },
        ],
      });
      return {
        date: shift.businessDate,
        total: confirmed.totalMinor,
        stock: (await api.bootstrap()).products.find(
          (p) => p.id === product.id,
        )!.stockMinor,
        productId: product.id,
        result: (
          await api.getFinanceReport({
            from: shift.businessDate,
            to: shift.businessDate,
          })
        ).estimatedOperatingProfitMinor,
      };
    });
    await page.reload();
    await page.getByRole("link", { name: "Finanzas", exact: true }).click();
    const tab = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    const dialog = page.getByRole("dialog");
    const books = () => page.evaluate(date => window.gastronomy.getFinanceBooks({ from: date, to: date }), source.date);
    const fact = (id: string, label: string) => dialog.locator(`[data-operation-review="${id}"] .or-facts > div`)
      .filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
    const ars = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0, maximumFractionDigits: 2 });
    const pesos = (minor: number) => ars.format(minor / 100);
    async function confirm(reason: string) {
      await dialog.getByLabel("Concepto o motivo").fill(reason);
      await dialog.getByLabel("PIN de autorización financiera").fill("748259");
      await dialog.getByRole("button", { name: "Confirmar registro" }).click();
      await expect(dialog).toHaveCount(0);
    }
    async function cancel() {
      await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
    await tab("Tesorería y cobros");
    const initial = await books();
    await tab("Crear cuenta de fondos");
    const account = "fin-crear-cuenta";
    await dialog.getByLabel("Nombre de la cuenta").fill("Cuenta descartada");
    await dialog.getByRole("combobox", { name: /^Tipo de cuenta/ }).selectOption("wallet");
    await expect(fact(account, "Tipo de cuenta")).toHaveText("Billetera");
    await dialog.getByLabel("Saldo inicial").fill("");
    await expect(fact(account, "Saldo inicial")).toHaveText("No disponible");
    await cancel();
    expect((await books()).accounts).toEqual(initial.accounts);

    await tab("Crear cuenta de fondos");
    await expect(fact(account, "Tipo de cuenta")).toHaveText("Banco");
    await expect(fact(account, "Saldo inicial")).toHaveText(pesos(0));
    await dialog.getByLabel("Nombre de la cuenta").fill("Banco del local");
    await dialog.getByLabel("Saldo inicial").fill("100000");
    await expect(fact(account, "Saldo inicial")).toHaveText(pesos(10000000));
    await confirm("Saldo inicial según extracto");
    expect((await books()).accounts[0]).toMatchObject({name: "Banco del local", kind: "bank", balanceMinor: 10000000});
    await tab("Gastos y vencimientos");
    await tab("Vincular compra a proveedor");
    await dialog.getByLabel("Compra recibida").selectOption({ index: 1 });
    await confirm("Factura A-001 a treinta días");
    for (const amount of ["40000", "60000"]) {
      await tab("Pagar");
      await dialog.getByRole("combobox", { name: /^Cuenta de origen/ }).selectOption({ index: 1 });
      const input = dialog.getByLabel("Importe a pagar");
      const balance = dialog.locator(".or-facts > div").filter({ hasText: "Saldo si se confirma" }).locator("dd");
      await input.fill("");
      await expect(balance).toHaveText("No disponible");
      await input.fill("100001");
      await expect(balance).toHaveText("No disponible");
      await input.fill(amount);
      await expect(balance).toHaveText(amount === "40000" ? /60[.]000/ : /^\$\s*0(?:,00)?$/);
      await confirm("Pago parcial al molino");
    }
    await tab("Tesorería y cobros");
    const beforeBatch = await books();
    const bank = beforeBatch.accounts[0]!;
    expect(bank.balanceMinor).toBe(0);
    const batch = "fin-crear-lote";
    const credit = "fin-registrar-acreditacion";
    const commission = 30000, withheld = 5000;
    const expectedNet = source.total - commission - withheld;
    const actualNet = expectedNet - 125;
    const actualInput = (actualNet / 100).toFixed(2).replace(".", ",");
    async function prepareBatch() {
      await tab("Crear lote de acreditación");
      await expect(fact(batch, "Pagos seleccionados")).toHaveText("0");
      await expect(fact(batch, "Neto previsto")).toHaveText("No disponible");
      await dialog.getByLabel("Cuenta de acreditación").selectOption(bank.id);
      await dialog.getByRole("checkbox").check();
      await dialog.getByLabel("Comisiones del lote").fill("300");
      await dialog.getByLabel("Retenciones recuperables").fill("50");
    }
    await prepareBatch();
    await expect(fact(batch, "Cuenta de destino")).toHaveText(bank.name);
    await expect(fact(batch, "Pagos seleccionados")).toHaveText("1");
    await expect(fact(batch, "Bruto seleccionado")).toHaveText(pesos(source.total));
    await expect(fact(batch, "Comisiones")).toHaveText(pesos(commission));
    await expect(fact(batch, "Retenciones")).toHaveText(pesos(withheld));
    await expect(fact(batch, "Neto previsto")).toHaveText(pesos(expectedNet));
    await dialog.getByLabel("Buscar cobros digitales").fill("sin-coincidencias");
    await expect(dialog.getByText("Ningún cobro coincide con la búsqueda.")).toBeVisible();
    await expect(fact(batch, "Neto previsto")).toHaveText(pesos(expectedNet));
    await dialog.getByLabel("Buscar cobros digitales").fill("");
    await expect(dialog.getByRole("checkbox")).toBeChecked();
    await dialog.getByLabel("Comisiones del lote").fill(String(source.total / 100 + 1));
    await expect(fact(batch, "Neto previsto")).toHaveText("No disponible");
    await cancel();
    expect((await books()).settlements).toEqual(beforeBatch.settlements);

    await prepareBatch();
    await confirm("Lote del turno");
    const planned = await books();
    expect(planned.accounts[0]!.balanceMinor).toBe(bank.balanceMinor);
    expect(planned.settlements[0]).toMatchObject({
      accountId: bank.id, status: "expected", expectedNetMinor: expectedNet, grossMinor: source.total,
      commissionMinor: commission, withheldMinor: withheld, paymentIds: [beforeBatch.sources.posPayments[0]!.id],
    });
    await tab("Crear lote de acreditación");
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await expect(dialog.getByText("Sin cobros digitales disponibles para armar un lote.")).toBeVisible();
    await cancel();

    await tab("Acreditar");
    const extract = dialog.getByLabel("Importe acreditado según extracto");
    await expect(fact(credit, "Cuenta de destino")).toHaveText(bank.name);
    await expect(fact(credit, "Neto acreditado")).toHaveText(pesos(expectedNet));
    await expect(fact(credit, "Diferencia")).toHaveText(pesos(0));
    await extract.fill("");
    await expect(fact(credit, "Diferencia")).toHaveText("No disponible");
    await extract.fill(actualInput);
    await expect(fact(credit, "Diferencia")).toHaveText(pesos(-125));
    await cancel();
    const unchanged = await books();
    expect(unchanged.settlements).toEqual(planned.settlements);
    expect(unchanged.accounts[0]!.balanceMinor).toBe(bank.balanceMinor);

    await tab("Acreditar");
    await extract.fill(actualInput);
    await expect(fact(credit, "Neto previsto")).toHaveText(pesos(expectedNet));
    await expect(fact(credit, "Neto acreditado")).toHaveText(pesos(actualNet));
    await expect(fact(credit, "Diferencia")).toHaveText(pesos(-125));
    await confirm("Depósito en extracto");
    const credited = await books();
    expect(credited.settlements[0]).toMatchObject({status:"credited", actualNetMinor:actualNet, differenceMinor:-125});
    expect(credited.accounts[0]!.balanceMinor).toBe(bank.balanceMinor + actualNet);

    await tab("Conciliar");
    await expect(fact("fin-acreditar-lote", "Extracto")).toHaveText(pesos(actualNet));
    await expect(fact("fin-acreditar-lote", "Diferencia")).toHaveText(pesos(-125));
    await confirm("Verificado contra el banco");
    const actual = await page.evaluate(async (s) => {
      const api = window.gastronomy;
      const b = await api.getFinanceBooks({ from: s.date, to: s.date });
      const r = await api.getFinanceReport({ from: s.date, to: s.date });
      return {
        balance: b.accounts[0]?.balanceMinor,
        debt: b.obligations[0]?.outstandingMinor,
        paid: b.obligations[0]?.payments.length,
        status: b.settlements[0]?.status,
        commission: r.commissionCostsMinor,
        gain: r.estimatedOperatingProfitMinor,
        stock: (await api.bootstrap()).products.find(
          (p) => p.id === s.productId,
        )?.stockMinor,
      };
    }, source);
    expect(actual).toEqual({
      balance: bank.balanceMinor + actualNet,
      debt: 0,
      paid: 2,
      status: "reconciled",
      commission: 30000,
      gain: source.result - 30000,
      stock: source.stock,
    });
    await page.reload();
    await page
      .getByRole("button", { name: "Tesorería y cobros", exact: true })
      .click();
    await expect(
      page.getByRole("cell", { name: /^Conciliado/ }),
    ).toBeVisible();
  } finally {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
    );
    await app.close();
    if (
      dirname(resolve(dir)) === resolve(tmpdir()) &&
      basename(dir).startsWith("gastronomy-finance-books-")
    )
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
