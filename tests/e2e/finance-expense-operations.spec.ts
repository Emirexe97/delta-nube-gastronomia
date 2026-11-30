import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { launchConfiguredPos } from "./pos-fixture";

test("Gastos y vencimientos revisa y persiste sus tres operaciones", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-finance-expense-operations-"));
  const app = await launchConfiguredPos({
    args: ["apps/desktop-shell", "--user-data-dir=" + dir],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    const seeded = await page.evaluate(async () => {
      const api = window.gastronomy;
      const shift = await api.openCashSession({ openingAmountMinor: 1000000 });
      const date = shift.businessDate;
      const month = date.slice(0, 7);
      const [year, number] = month.split("-").map(Number) as [number, number];
      const next = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
      const product = (await api.bootstrap()).products.find(p => p.code === "MUZG")!;
      const purchase = await api.createPurchase({
        authorizerPin: "748259", supplierName: "Proveedor de prueba", invoiceNumber: "EXP-001",
        items: [{ productId: product.id, quantityMinor: 1000, unitCostMinor: 250000 }],
      });
      const rule = await api.createFinanceRecurring({
        authorizerPin: "748259", title: "Abono de prueba", category: "Servicios",
        kind: "FIXED", amountMinor: 500000, startMonth: month, dayOfMonth: 1,
      });
      const current = await api.getFinanceReport({ from: month + "-01", to: date });
      const instalment = current.expenses.find(e => e.recurringId === rule.id)!;
      const paid = await api.payFinanceExpense({
        authorizerPin: "748259", expenseId: instalment.id, expectedRevision: instalment.revision ?? 0,
        paymentMethodCode: "TRANSFER", fromCash: false,
      });
      await api.registerCashMovement({
        authorizerPin: "748259", type: "EXPENSE", amountMinor: 125000,
        reason: "Reparación sin clasificar", paymentMethodCode: "CASH",
      });
      const expenses = (await api.getFinanceReport({ from: date, to: date })).expenses;
      const movement = expenses.find(e => e.title === "Reparación sin clasificar")!;
      return { date, month, next, purchaseId: purchase.id, ruleId: rule.id,
        productId: product.id, paidId: paid.id, paidAt: paid.paidAt, movementId: movement.id, oldCategory: movement.category };
    });
    expect(seeded.paidAt).toBeTruthy();

    await page.reload();
    await page.getByRole("link", { name: "Finanzas", exact: true }).click();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
    const books = () => page.evaluate(date => window.gastronomy.getFinanceBooks({ from: date, to: date }), seeded.date);
    const report = (from = seeded.date, to = seeded.date) =>
      page.evaluate(range => window.gastronomy.getFinanceReport(range), { from, to });
    const balances = () => page.evaluate(async id => {
      const b = await window.gastronomy.bootstrap();
      return { drawer: b.cashSession!.expectedAmountMinor, stock: b.products.find(p => p.id === id)!.stockMinor };
    }, seeded.productId);
    const fact = (reviewId: string, label: string) => dialog.locator(`[data-operation-review="${reviewId}"] .or-facts > div`)
      .filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
    async function cancel() {
      await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
    async function authorize(reason: string) {
      await dialog.getByLabel("Concepto o motivo").fill(reason);
      await dialog.getByLabel("PIN de autorización financiera").fill("748259");
      await dialog.getByRole("button", { name: "Confirmar registro" }).click();
    }

    await button("Gastos y vencimientos").click();
    const initial = await books();
    const originalBalances = await balances();
    const due = seeded.next + "-08";
    const link = "fin-vincular-compra";
    const startLink = async () => {
      await button("Vincular compra a proveedor").click();
      await dialog.getByLabel("Compra recibida").selectOption(seeded.purchaseId);
      await dialog.getByLabel("Vencimiento del proveedor").fill(due);
    };
    await startLink();
    await expect(fact(link, "Proveedor")).toHaveText("Proveedor de prueba");
    await expect(fact(link, "Comprobante")).toHaveText("EXP-001");
    await expect(fact(link, "Importe de la deuda")).toHaveText(/\$\s*2\.500/);
    await expect(fact(link, "Vencimiento")).toHaveText(due.split("-").reverse().join("/"));
    await cancel();
    expect((await books()).obligations).toEqual(initial.obligations);
    await startLink();
    await authorize("Vencimiento de la factura EXP-001");
    await expect(dialog).toHaveCount(0);
    const linked = await books();
    expect(linked.obligations).toHaveLength(initial.obligations.length + 1);
    const debt = linked.obligations.find(o => o.purchaseRef.id === seeded.purchaseId)!;
    expect(debt).toMatchObject({ supplierName: "Proveedor de prueba", documentNumber: "EXP-001", amountMinor: 250000,
      outstandingMinor: 250000, paidMinor: 0, payments: [] });
    expect(debt.dueAt?.slice(0, 10)).toBe(due);
    await expect(button("Vincular compra a proveedor")).toBeDisabled();
    expect(await balances()).toEqual(originalBalances);

    const classify = "fin-clasificar-egreso";
    const startClassification = async () => {
      await button("Clasificar gasto de caja").click();
      await dialog.getByLabel("Egreso de caja").selectOption(seeded.movementId);
      await dialog.getByLabel("Categoría del egreso").fill("Mantenimiento");
    };
    await startClassification();
    await expect(fact(classify, "Categoría actual")).toHaveText(seeded.oldCategory);
    await expect(fact(classify, "Nueva categoría")).toHaveText("Mantenimiento");
    await expect(fact(classify, "Importe del egreso")).toHaveText(/\$\s*1\.250/);
    await cancel();
    expect((await report()).expenses.find(e => e.id === seeded.movementId)?.category).toBe(seeded.oldCategory);
    await startClassification();
    await authorize("Clasificar la reparación");
    await expect(dialog).toHaveCount(0);
    const classified = (await report()).expenses.filter(e => e.title === "Reparación sin clasificar");
    expect(classified).toHaveLength(1);
    expect(classified[0]).toMatchObject({ id: seeded.movementId, category: "Mantenimiento", amountMinor: 125000 });
    expect(await balances()).toEqual(originalBalances);

    const rate = "fin-cambiar-importe-mensual";
    const startRate = async () => {
      await button("Cambiar importe mensual").click();
      await dialog.getByLabel("Gasto recurrente").selectOption(seeded.ruleId);
      await dialog.getByLabel("Aplicar desde el mes").fill(seeded.next);
    };
    const amount = dialog.getByLabel("Nuevo importe mensual");
    await startRate();
    await expect(fact(rate, "Importe actual")).toHaveText(/\$\s*5\.000/);
    await expect(fact(rate, "Nuevo importe")).toHaveText("No disponible");
    await amount.fill("0");
    await expect(fact(rate, "Nuevo importe")).toHaveText(/^\$\s*0$/);
    await amount.fill("7500");
    await expect(fact(rate, "Nuevo importe")).toHaveText(/\$\s*7\.500/);
    await expect(fact(rate, "Vigencia desde")).toHaveText(seeded.next.split("-").reverse().join("/"));
    await cancel();
    const nextInstalments = async () => (await report(seeded.next + "-01", seeded.next + "-28"))
      .expenses.filter(e => e.title === "Abono de prueba");
    expect((await nextInstalments()).map(e => e.amountMinor)).toEqual([500000]);
    await startRate();
    await amount.fill("7500");
    await dialog.getByLabel("Aplicar desde el mes").fill(seeded.month);
    await authorize("Actualización mensual del abono");
    await expect(dialog.getByRole("alert")).toContainText(/mes futuro|vigencia posterior/);
    expect((await nextInstalments()).map(e => e.amountMinor)).toEqual([500000]);
    await dialog.getByLabel("Aplicar desde el mes").fill(seeded.next);
    await authorize("Actualización mensual del abono");
    await expect(dialog).toHaveCount(0);

    await page.reload();
    expect((await nextInstalments()).map(e => e.amountMinor)).toEqual([750000]);
    const historical = await report(seeded.month + "-01", seeded.date);
    expect(historical.expenses.find(e => e.id === seeded.paidId)).toMatchObject({ amountMinor: 500000, paidAt: seeded.paidAt });
    expect(historical.expenses.find(e => e.id === seeded.movementId)?.category).toBe("Mantenimiento");
    expect((await books()).obligations.find(o => o.id === debt.id)).toEqual(debt);
    expect(await balances()).toEqual(originalBalances);
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy()));
    await app.close();
    if (dirname(resolve(dir)) === resolve(tmpdir()) && basename(dir).startsWith("gastronomy-finance-expense-operations-"))
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
