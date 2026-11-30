import { formatMoney } from "../../packages/domain/src/money";
import { launchConfiguredPos } from "./pos-fixture";
import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

test("Resumen financiero: cobertura, períodos y pago persistente desde la agenda", async ({}, testInfo) => {
  test.setTimeout(120_000);
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-fin-overview-"));
  const app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    expect(
      resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
    ).toBe(resolve(profile));
    const fixture = await page.evaluate(async () => {
      const api = window.gastronomy;
      const session = await api.openCashSession({
        openingAmountMinor: 1_250_000,
      });
      const date = session.businessDate;
      const products = (await api.bootstrap()).products.filter((p) => p.active);
      const known = products.find((p) => p.code === "MUZG") ?? products[0]!;
      const unknown =
        products.find((p) => p.id !== known.id && p.stockMinor === null) ??
        products.find((p) => p.id !== known.id)!;
      await api.setProductCostConfiguration({
        productId: known.id,
        manualUnitCostMinor: 650_000,
        recipeEnabled: false,
        recipeItems: [],
      });
      await api.setProductCostConfiguration({
        productId: unknown.id,
        manualUnitCostMinor: null,
        recipeEnabled: false,
        recipeItems: [],
      });
      const addSale = async (
        product: typeof known,
        quantity: number,
        unitPriceMinor: number,
        methodCode: "CASH" | "TRANSFER",
      ) => {
        let order = await api.createOrder({
          type: "TAKEAWAY",
          customerName: "Cliente finanzas",
          customerPhone: "1155550101",
        });
        order = await api.addOrderItem({
          orderId: order.id,
          productId: product.id,
          quantity,
        });
        const item = order.items[0]!;
        if (item.unitPriceMinorSnapshot !== unitPriceMinor) {
          order = await api.updateOrderItemPrice({
            orderId: order.id,
            itemId: item.id,
            unitPriceMinor,
            authorizerPin: "748259",
          });
        }
        order = await api.confirmOrder({ orderId: order.id });
        await api.completeOrder({
          orderId: order.id,
          finalStatus: "DELIVERED",
          payments: [{ methodCode, amountMinor: order.totalMinor }],
          idempotencyKey: crypto.randomUUID(),
        });
      };
      await addSale(known, 3, 1_500_000, "CASH");
      await addSale(unknown, 1, 1_000_000, "TRANSFER");
      const expense = await api.createFinanceExpense({
        authorizerPin: "748259",
        title: "Servicio de limpieza",
        category: "Servicios",
        kind: "GENERAL",
        amountMinor: 740_000,
        incurredOn: date,
        dueOn: date,
        idempotencyKey: crypto.randomUUID(),
      });
      return { date, expenseId: expense.id };
    });

    await page.reload();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("link", { name: "Finanzas", exact: true }).click();
    // Keep the whole journey on the redesign's Resumen: it owns both the board and agenda.
    const month = page.getByLabel("Mes", { exact: true });
    const from = page.getByLabel("Desde", { exact: true });
    const to = page.getByLabel("Hasta", { exact: true });
    const result = page.getByRole("region", {
      name: "Resultado operativo estimado",
    });
    const agenda = page.getByRole("region", { name: "Agenda de vencimientos" });

    const monthStart = `${fixture.date.slice(0, 7)}-01`;
    const monthEnd = await page.evaluate(
      (value) => {
        const [year, monthNumber] = value.split("-").map(Number);
        return `${value}-${String(new Date(year!, monthNumber!, 0).getDate()).padStart(2, "0")}`;
      },
      fixture.date.slice(0, 7),
    );
    const monthBefore = await page.evaluate((value) => {
      const date = new Date(`${value}T12:00:00`);
      date.setDate(1);
      date.setMonth(date.getMonth() - 1);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    }, fixture.date);

    const total = result.locator("header strong");
    const pending = result
      .getByText("Pendiente de pago del período", { exact: true })
      .locator("..")
      .locator("b");
    const coverage = page.getByRole("region", { name: "Cobertura de costos" });
    if (
      (await from.inputValue()) > fixture.date ||
      (await to.inputValue()) < fixture.date
    )
      await month.fill(fixture.date.slice(0, 7));
    await expect(total).toHaveText(formatMoney(2_810_000));
    await expect(
      page.getByRole("region", { name: "Comparación con el período anterior" }),
    ).toBeVisible();
    await page.mouse.move(10, 12);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    // Save a 1440x900 image and attach it to the test result before the expense is paid.
    const screenshotPath = testInfo.outputPath(
      "finance-overview-before-payment.png",
    );
    await page.screenshot({ path: screenshotPath, animations: "disabled" });
    await testInfo.attach("finance-overview-before-payment", {
      path: screenshotPath,
      contentType: "image/png",
    });
    for (const width of [1024, 412]) {
      await page.setViewportSize({ width, height: 820 });
      for (const panel of [result, coverage, agenda]) {
        expect(await panel.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return rect.right <= innerWidth + 1 && rect.left >= 0 && el.scrollWidth <= el.clientWidth + 1;
        })).toBe(true);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // Check both calendar shortcuts. Month-until-today is a partial month except on its last day.
    await page
      .getByRole("button", { name: "Mes completo", exact: true })
      .click();
    await expect(from).toHaveValue(monthStart);
    await expect(to).toHaveValue(monthEnd);
    await expect(month).toHaveValue(fixture.date.slice(0, 7));
    await page
      .getByRole("button", { name: "Mes hasta hoy", exact: true })
      .click();
    const todayEnd = await to.inputValue();
    const todayMonth = todayEnd.slice(0, 7);
    const todayMonthEnd = await page.evaluate((value) => {
      const [year, monthNumber] = value.split("-").map(Number);
      return `${value}-${String(new Date(year!, monthNumber!, 0).getDate()).padStart(2, "0")}`;
    }, todayMonth);
    await expect(from).toHaveValue(`${todayMonth}-01`);
    if (todayEnd === todayMonthEnd) await expect(month).toHaveValue(todayMonth);
    else await expect(month).toHaveValue("");

    // Selecting another month must update both date controls and the visible report.
    await month.fill(monthBefore);
    const previousStart = `${monthBefore}-01`;
    const previousEnd = await page.evaluate((value) => {
      const [year, monthNumber] = value.split("-").map(Number);
      return `${value}-${String(new Date(year!, monthNumber!, 0).getDate()).padStart(2, "0")}`;
    }, monthBefore);
    await expect(from).toHaveValue(previousStart);
    await expect(to).toHaveValue(previousEnd);
    await expect(total).toHaveText(formatMoney(0));

    // Restore the fixture month, then choose its exact business date as a custom range.
    await month.fill(fixture.date.slice(0, 7));
    await expect(from).toHaveValue(monthStart);
    await expect(to).toHaveValue(monthEnd);
    await from.fill(fixture.date);
    await to.fill(fixture.date);
    await expect(month).toHaveValue("");
    const reportBefore = await page.evaluate(
      (d) => window.gastronomy.getFinanceReport({ from: d, to: d }),
      fixture.date,
    );
    expect(reportBefore.salesMinor).toBe(5_500_000);
    expect(reportBefore.cogsMinor).toBe(1_950_000);
    expect(reportBefore.unknownCostItems).toBe(1);
    expect(reportBefore.unknownCostSalesMinor).toBe(1_000_000);
    expect(reportBefore.unpaidMinor).toBe(740_000);
    expect(reportBefore.estimatedOperatingProfitMinor).toBe(2_810_000);

    await expect(
      result
        .getByText(/^Ventas confirmadas/)
        .first()
        .locator("..")
        .locator(":scope > b"),
    ).toHaveText(formatMoney(5_500_000));
    await expect(
      result
        .getByText(/^Costo conocido/)
        .first()
        .locator("..")
        .locator(":scope > b"),
    ).toHaveText("− " + formatMoney(1_950_000));
    await expect(total).toHaveText(formatMoney(2_810_000));
    await expect(pending).toHaveText(formatMoney(740_000));
    await expect(
      result.getByText("Costo parcial", { exact: true }),
    ).toBeVisible();
    await expect(coverage.getByText("50%", { exact: true })).toBeVisible();
    await expect(coverage.getByText("82%", { exact: true })).toBeVisible();

    const expense = agenda
      .locator("article")
      .filter({ hasText: "Servicio de limpieza" });
    await expect(expense).toBeVisible();
    await expect(
      expense.getByRole("button", { name: "Registrar pago", exact: true }),
    ).toBeVisible();
    await expense
      .getByRole("button", { name: "Registrar pago", exact: true })
      .click();
    await expect(
      expense.getByRole("button", { name: "Confirmar pago" }),
    ).toBeDisabled();
    await expense.getByRole("button", { name: "Cancelar" }).click();
    await expect(pending).toHaveText(formatMoney(740_000));
    await expense.getByRole("button", { name: "Registrar pago" }).click();
    await expense
      .getByLabel("Medio de pago de Servicio de limpieza")
      .selectOption("TRANSFER");
    await expense
      .getByLabel("PIN de autorización", { exact: true })
      .fill("748259");
    await expense
      .getByRole("button", { name: "Confirmar pago", exact: true })
      .click();
    await expect(
      page.getByText("Pago registrado.", { exact: true }),
    ).toBeVisible();

    const reportAfterPayment = await page.evaluate(
      (d) => window.gastronomy.getFinanceReport({ from: d, to: d }),
      fixture.date,
    );
    expect(reportAfterPayment.estimatedOperatingProfitMinor).toBe(
      reportBefore.estimatedOperatingProfitMinor,
    );
    expect(reportAfterPayment.unpaidMinor).toBe(0);
    expect(reportAfterPayment.expensesMinor).toBe(740_000);
    const persisted = reportAfterPayment.expenses.filter(
      (item) => item.id === fixture.expenseId,
    );
    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.paidAt).toBeTruthy();
    expect(persisted[0]!.paymentMethodCode).toBe("TRANSFER");
    await expect(expense).toHaveCount(0);
    await expect(total).toHaveText(formatMoney(2_810_000));
    await expect(pending).toHaveText(formatMoney(0));

    await page
      .getByLabel("Filtrar vencimientos", { exact: true })
      .selectOption("paid");
    const paidExpense = agenda
      .locator("article")
      .filter({ hasText: "Servicio de limpieza" });
    await expect(paidExpense).toBeVisible();
    await expect(
      paidExpense.getByRole("button", { name: "Registrar pago", exact: true }),
    ).toHaveCount(0);

    // Verify persistence across a real reload, then prove the item is absent from pending.
    await page.reload();
    await page.getByRole("link", { name: "Finanzas", exact: true }).click();
    const reloadedAgenda = page.getByRole("region", {
      name: "Agenda de vencimientos",
    });
    await page.getByLabel("Desde", { exact: true }).fill(fixture.date);
    await page.getByLabel("Hasta", { exact: true }).fill(fixture.date);
    await page
      .getByLabel("Filtrar vencimientos", { exact: true })
      .selectOption("paid");
    const reloadedPaid = reloadedAgenda
      .locator("article")
      .filter({ hasText: "Servicio de limpieza" });
    await expect(reloadedPaid).toBeVisible();
    await expect(
      reloadedPaid.getByRole("button", { name: "Registrar pago", exact: true }),
    ).toHaveCount(0);
    await page
      .getByLabel("Filtrar vencimientos", { exact: true })
      .selectOption("all");
    await expect(
      reloadedAgenda
        .locator("article")
        .filter({ hasText: "Servicio de limpieza" }),
    ).toHaveCount(0);

    // A period outside fixture activity has no missing-cost lines and no partial-cost notice.
    const emptyDate = await page.evaluate((d) => {
      const date = new Date(`${d}T12:00:00`);
      date.setDate(date.getDate() - 1);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    }, fixture.date);
    await page.getByLabel("Desde", { exact: true }).fill(emptyDate);
    await page.getByLabel("Hasta", { exact: true }).fill(emptyDate);
    await expect(total).toHaveText(formatMoney(0));
    await expect(
      result.getByText("Costo parcial", { exact: true }),
    ).toHaveCount(0);
    const emptyReport = await page.evaluate(
      (d) => window.gastronomy.getFinanceReport({ from: d, to: d }),
      emptyDate,
    );
    expect(emptyReport.salesMinor).toBe(0);
    expect(emptyReport.unknownCostItems).toBe(0);
  } finally {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
    );
    await app.close();
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-fin-overview-")
    )
      throw new Error("Unsafe disposable finance profile cleanup");
    await rm(profile, { recursive: true, force: true });
  }
});
