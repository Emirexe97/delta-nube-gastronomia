import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

test("Tesorería y resultados revisan las cuatro operaciones de libros", async () => {
  const dir = await mkdtemp(
    join(tmpdir(), "gastronomy-finance-ledger-operations-"),
  );
  const app = await launchConfiguredPos({
    args: ["apps/desktop-shell", "--user-data-dir=" + dir],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    const seeded = await page.evaluate(async () => {
      const api = window.gastronomy;
      const shift = await api.openCashSession({ openingAmountMinor: 0 });
      const date = shift.businessDate;
      const [year, monthNo] = date.slice(0, 7).split("-").map(Number) as [
        number,
        number,
      ];
      const previousEnd = new Date(Date.UTC(year, monthNo - 1, 0))
        .toISOString()
        .slice(0, 10);
      const previousMonth = previousEnd.slice(0, 7);
      const nextMonth = new Date(Date.UTC(year, monthNo, 1))
        .toISOString()
        .slice(0, 7);
      const itemId = (await api.bootstrap()).products.find(
        (p) => p.code === "MUZG",
      )!.id;
      await api.createPurchase({
        authorizerPin: "748259",
        supplierName: "Molino de prueba",
        invoiceNumber: "CONTEO-001",
        items: [
          { productId: itemId, quantityMinor: 10000, unitCostMinor: 3000 },
        ],
      });
      const financeBooks = await api.getFinanceBooks({ from: date, to: date });
      const product = financeBooks.sources.theoreticalInventory.find(
        (p) => p.itemId === itemId,
      );
      if (!product)
        throw new Error(
          "La configuración de prueba no ofrece inventario teórico.",
        );
      await api.createFinanceExpense({
        authorizerPin: "748259",
        kind: "GENERAL",
        title: "Alquiler mes de prueba",
        category: "Alquiler",
        amountMinor: 1862500,
        incurredOn: previousEnd,
        dueOn: previousEnd,
      });
      const expense = await api.createFinanceExpense({
        authorizerPin: "748259",
        kind: "GENERAL",
        title: "Comprobante ajuste E2E",
        category: "Servicios",
        amountMinor: 825075,
        incurredOn: date,
        dueOn: date,
      });
      const accountEvent = await api.postFinanceEntry({
        authorizerPin: "748259",
        idempotencyKey: crypto.randomUUID(),
        kind: "account_open",
        date: previousEnd,
        reason: "Cuenta sintética de prueba",
        account: {
          id: crypto.randomUUID(),
          name: "Cuenta de prueba E2E",
          kind: "bank",
          active: true,
          openingBalanceMinor: 2500000,
        },
      });
      if (accountEvent.input.kind !== "account_open")
        throw new Error("No se creó la cuenta sintética.");
      return {
        date,
        previousMonth,
        nextMonth,
        itemId,
        theoretical: product.quantity,
        unit: product.unit,
        expenseId: expense.id,
        accountId: accountEvent.input.account.id,
      };
    });

    await page.reload();
    await page.getByRole("link", { name: "Finanzas", exact: true }).click();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
    const review = (id: string) =>
      dialog.locator(`[data-operation-review="${id}"]`);
    const books = () =>
      page.evaluate((range) => window.gastronomy.getFinanceBooks(range), {
        from: seeded.previousMonth + "-01",
        to: seeded.date,
      });
    const fact = (id: string, label: string) =>
      review(id)
        .locator(".or-facts > div")
        .filter({ has: page.getByText(label, { exact: true }) })
        .locator("dd");
    const balanceAndStock = () =>
      page.evaluate(
        async (s) => ({
          balance: (
            await window.gastronomy.getFinanceBooks({
              from: s.date,
              to: s.date,
            })
          ).accounts.find((a) => a.id === s.accountId)?.balanceMinor,
          stock: (await window.gastronomy.bootstrap()).products.find(
            (p) => p.id === s.itemId,
          )?.stockMinor,
          cash: (await window.gastronomy.bootstrap()).cashSession
            ?.expectedAmountMinor,
          expenseMinor: (
            await window.gastronomy.getFinanceReport({
              from: s.date,
              to: s.date,
            })
          ).expenses.find((e) => e.id === s.expenseId)?.amountMinor,
        }),
        seeded,
      );
    async function cancel() {
      await dialog
        .getByRole("button", { name: "Cancelar", exact: true })
        .click();
      await expect(dialog).toHaveCount(0);
    }
    async function authorize(reason: string) {
      await dialog.getByLabel("Concepto o motivo").fill(reason);
      await dialog.getByLabel("PIN de autorización financiera").fill("748259");
      await dialog.getByRole("button", { name: "Confirmar registro" }).click();
    }

    // Conteo físico: la fecha del día es de sólo lectura y las cantidades aceptan decimales.
    await button("Resultados y costos").click();
    const initialBooks = await books();
    const initialBalances = await balanceAndStock();
    await button("Registrar conteo físico").click();
    await expect(review("fin-conteo-fisico")).toBeVisible();
    const countDate = dialog.getByLabel("Fecha del conteo físico de hoy");
    await expect(countDate).toHaveAttribute("readonly", "");
    await expect(countDate).toHaveValue(seeded.date);
    await dialog.getByLabel("Producto contado").selectOption(seeded.itemId);
    await expect(fact("fin-conteo-fisico", "Conteo físico")).toHaveText(
      "No disponible",
    );
    await dialog.getByLabel("Cantidad física contada").fill("1,25");
    await dialog.getByLabel("Merma identificada (unidades)").fill("0,25");
    await expect(
      fact("fin-conteo-fisico", "Diferencia (contado − teórico)"),
    ).toHaveText(
      (1.25 - seeded.theoretical).toLocaleString("es-AR") + " " + seeded.unit,
    );
    await cancel();
    expect((await books()).inventoryCounts).toEqual(
      initialBooks.inventoryCounts,
    );
    expect(await balanceAndStock()).toEqual(initialBalances);

    await button("Registrar conteo físico").click();
    await dialog.getByLabel("Producto contado").selectOption(seeded.itemId);
    await dialog.getByLabel("Cantidad física contada").fill("1,25");
    await dialog.getByLabel("Merma identificada (unidades)").fill("0,25");
    await authorize("Conteo E2E, no ajusta stock operativo");
    await expect(dialog).toHaveCount(0);
    const counted = await books();
    expect(counted.inventoryCounts).toHaveLength(
      initialBooks.inventoryCounts.length + 1,
    );
    expect(counted.inventoryCounts.at(-1)).toMatchObject({
      occurredAt: seeded.date,
      items: [
        expect.objectContaining({
          itemId: seeded.itemId,
          actualQuantity: 1.25,
          wasteQuantity: 0.25,
          theoreticalQuantity: seeded.theoretical,
        }),
      ],
    });
    expect(await balanceAndStock()).toEqual(initialBalances);

    // Un mes que aún no terminó y un cierre repetido se rechazan, incluso al correr el test el último día del mes.
    await button("Cerrar mes").click();
    await expect(review("fin-cerrar-mes")).toBeVisible();
    await dialog.getByLabel("Mes contable").fill(seeded.nextMonth);
    await authorize("Intento de cierre anticipado");
    await expect(dialog.getByRole("alert")).toContainText(
      /al finalizar el mes|antes de que termine/,
    );
    await cancel();
    await button("Cerrar mes").click();
    await dialog.getByLabel("Mes contable").fill(seeded.previousMonth);
    const cancelledClosures = (await books()).monthlyClosures;
    await expect(
      fact("fin-cerrar-mes", "Resultado estimado del mes"),
    ).toHaveText("Se calcula al confirmar");
    await cancel();
    expect((await books()).monthlyClosures).toEqual(cancelledClosures);

    await button("Cerrar mes").click();
    await dialog.getByLabel("Mes contable").fill(seeded.previousMonth);
    await authorize("Cierre de mes anterior E2E");
    await expect(dialog).toHaveCount(0);
    const closed = await books();
    const closure = closed.monthlyClosures.find(
      (c) => c.month === seeded.previousMonth,
    );
    expect(closure).toBeTruthy();
    expect(closure?.pnlSnapshot.netMinor).toBe(-1862500);
    expect(closure?.accountBalances[seeded.accountId]).toBe(2500000);
    const closureId = closure?.id;
    await button("Cerrar mes").click();
    await dialog.getByLabel("Mes contable").fill(seeded.previousMonth);
    await authorize("Intento de cierre duplicado E2E");
    await expect(dialog.getByRole("alert")).toContainText("ya está cerrado");
    await cancel();
    expect(
      (await books()).monthlyClosures
        .filter((c) => c.month === seeded.previousMonth)
        .map((c) => c.id),
    ).toEqual([closureId]);

    // Ajuste negativo enlazado a un gasto real y a una cuenta; cancelarlo no modifica ningún saldo.
    const beforeAdjustment = await books();
    const beforeAdjustmentBalances = await balanceAndStock();
    await button("Registrar ajuste").click();
    await expect(review("fin-registrar-ajuste")).toBeVisible();
    await dialog
      .getByLabel("Comprobante del ajuste")
      .selectOption("expense-" + seeded.expenseId);
    await dialog.getByLabel("Sentido del ajuste").selectOption("minus");
    await dialog.getByLabel("Importe del ajuste").fill("125,75");
    await dialog
      .getByLabel("Cuenta afectada (opcional)")
      .selectOption(seeded.accountId);
    await expect(fact("fin-registrar-ajuste", "Importe con signo")).toHaveText(
      /-\s*\$\s*125,75/,
    );
    await cancel();
    expect((await books()).adjustments).toEqual(beforeAdjustment.adjustments);
    expect(await balanceAndStock()).toEqual(beforeAdjustmentBalances);

    await button("Registrar ajuste").click();
    await dialog
      .getByLabel("Comprobante del ajuste")
      .selectOption("expense-" + seeded.expenseId);
    await dialog.getByLabel("Sentido del ajuste").selectOption("minus");
    await dialog.getByLabel("Importe del ajuste").fill("125,75");
    await dialog
      .getByLabel("Cuenta afectada (opcional)")
      .selectOption(seeded.accountId);
    await authorize("Diferencia a la baja del comprobante E2E");
    await expect(dialog).toHaveCount(0);
    const adjusted = await books();
    const adjustment = adjusted.adjustments.find(
      (a) => a.reason === "Diferencia a la baja del comprobante E2E",
    );
    expect(adjustment).toMatchObject({
      amountMinor: -12575,
      targetRef: { type: "expense", id: seeded.expenseId },
    });
    expect(await balanceAndStock()).toEqual({
      ...beforeAdjustmentBalances,
      balance: beforeAdjustmentBalances.balance! - 12575,
    });

    // Revertir desde la fila del ajuste: el original queda auditado y se agrega el asiento inverso.
    await button("Tesorería y cobros").click();
    const adjustmentRow = page
      .getByRole("row")
      .filter({ hasText: "Diferencia a la baja del comprobante E2E" });
    await adjustmentRow
      .getByRole("button", { name: "Revertir", exact: true })
      .click();
    await expect(review("fin-revertir-movimiento")).toBeVisible();
    await expect(
      dialog.getByText("Diferencia a la baja del comprobante E2E", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      fact("fin-revertir-movimiento", "Efecto de la reversión"),
    ).toContainText(/Cuenta de prueba E2E · \$\s*125,75/);
    await dialog.getByLabel("Concepto o motivo").fill("Revisión sin autorizar");
    await dialog.getByRole("button", { name: "Confirmar registro" }).click();
    await expect(
      dialog.getByLabel("PIN de autorización financiera"),
    ).toBeFocused();
    await cancel();
    expect((await books()).reversedEventIds).not.toContain(adjustment?.id);
    expect((await balanceAndStock()).balance).toBe(
      beforeAdjustmentBalances.balance! - 12575,
    );

    await adjustmentRow
      .getByRole("button", { name: "Revertir", exact: true })
      .click();
    await authorize("Revertir ajuste E2E sin borrar original");
    await expect(dialog).toHaveCount(0);
    const reversed = await books();
    expect(reversed.reversedEventIds).toContain(adjustment?.id);
    expect(reversed.entries.some((e) => e.id === adjustment?.id)).toBe(true);
    expect(
      reversed.entries.some(
        (e) =>
          e.input.kind === "reverse" &&
          e.input.targetEventId === adjustment?.id,
      ),
    ).toBe(true);
    expect(
      reversed.adjustments
        .filter(
          (a) =>
            a.targetRef.type === "expense" &&
            a.targetRef.id === seeded.expenseId,
        )
        .map((a) => a.amountMinor),
    ).toEqual([-12575, 12575]);
    expect((await balanceAndStock()).balance).toBe(
      beforeAdjustmentBalances.balance,
    );

    await page.reload();
    await page.getByRole("link", { name: "Finanzas", exact: true }).click();
    await button("Tesorería y cobros").click();
    const persistedRow = page
      .getByRole("row")
      .filter({ hasText: "Diferencia a la baja del comprobante E2E" });
    await expect(persistedRow).toContainText("Revertido");
    await expect(
      persistedRow.getByRole("button", { name: "Revertir", exact: true }),
    ).toHaveCount(0);
    expect(await balanceAndStock()).toEqual(initialBalances);
    const persisted = await books();
    expect(
      persisted.monthlyClosures.find((c) => c.id === closureId)?.pnlSnapshot,
    ).toEqual(closure?.pnlSnapshot);
    expect(persisted.inventoryCounts).toEqual(counted.inventoryCounts);
    await page.getByLabel("Mes", { exact: true }).fill(seeded.previousMonth);
    await button("Resultados y costos").click();
    await button("Cerrar mes").click();
    await expect(fact("fin-cerrar-mes", "Resultado guardado")).toHaveText(
      /-\s*\$\s*18\.625/,
    );
    await cancel();
  } finally {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
    );
    await app.close();
    if (
      dirname(resolve(dir)) === resolve(tmpdir()) &&
      basename(dir).startsWith("gastronomy-finance-ledger-operations-")
    )
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
