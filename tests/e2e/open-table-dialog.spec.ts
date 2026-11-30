import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

test("Abrir mesa: cancelar no escribe y dos confirmaciones crean un único pedido con el mozo elegido", async () => {
  const profile = await mkdtemp(
    join(tmpdir(), "gastronomy-open-table-dialog-"),
  );
  const app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    expect(
      resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
    ).toBe(resolve(profile));
    const { a, b } = await page.evaluate(async () => {
      const api = window.gastronomy;
      await api.openCashSession({ openingAmountMinor: 0 });
      const add = (fullName: string, pin: string) =>
        api.createUser({
          fullName,
          roleCode: "WAITER",
          pin,
          authorizerPin: "748259",
        });
      return {
        a: (await add("Mozo apertura A", "2468")).id,
        b: (await add("Mozo apertura B", "1357")).id,
      };
    });

    // Observe the real IPC handler, without replacing the SQLite operation or its result.
    await app.evaluate(({ ipcMain, app }) => {
      const session = app as typeof app & { openTableCalls: number };
      const handlers = (
        ipcMain as unknown as {
          _invokeHandlers: Map<string, (...args: unknown[]) => unknown>;
        }
      )._invokeHandlers;
      const original = handlers.get("gastronomy:createOrder");
      if (!original)
        throw new Error("No se encontró el handler de creación de pedido");
      session.openTableCalls = 0;
      ipcMain.removeHandler("gastronomy:createOrder");
      ipcMain.handle("gastronomy:createOrder", (...args) => {
        session.openTableCalls++;
        return original(...args);
      });
    });
    const callCount = () =>
      app.evaluate(
        ({ app }) =>
          (app as typeof app & { openTableCalls: number }).openTableCalls,
      );
    await page.reload();
    await page.getByRole("link", { name: "Salón", exact: true }).click();
    const tableCard = page.getByRole("button", {
      name: "Abrir mesa 1",
      exact: true,
    });
    const dialog = page.getByRole("dialog", {
      name: "Abrir mesa 1",
      exact: true,
    });
    const waiter = dialog.getByRole("combobox", {
      name: "Mozo responsable",
      exact: true,
    });
    const snapshot = () =>
      page.evaluate(async () => {
        const { tables, orders, tableSectors } =
          await window.gastronomy.bootstrap();
        const table = tables.find((t) => t.number === 1)!;
        return {
          tableId: table.id,
          current: table.currentOrderId,
          sector: tableSectors.find((s) => s.id === table.sectorId)!.name,
          orders: orders.map((o) => o.id),
        };
      });
    const before = await snapshot();
    expect(before.current).toBeNull();
    await tableCard.click();
    await expect(dialog.getByText("Libre", { exact: true })).toBeVisible();
    await expect(
      dialog.getByText("Sector: " + before.sector, { exact: true }),
    ).toBeVisible();
    await expect(waiter).toBeFocused();
    const original = await waiter.inputValue();
    const chosen = original === a ? b : a;
    await waiter.selectOption(chosen);
    await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await callCount()).toBe(0);
    expect(await snapshot()).toEqual(before);

    await tableCard.click();
    await expect(waiter).toHaveValue(original);
    await waiter.selectOption(chosen);
    const confirm = dialog.getByRole("button", {
      name: "Abrir mesa",
      exact: true,
    });
    await expect(confirm).toBeEnabled();
    // Two submits in the same JS turn, not two Playwright clicks separated by a render.
    await confirm.evaluate((el: HTMLButtonElement) => {
      el.form!.requestSubmit(el);
      el.form!.requestSubmit(el);
    });
    const editor = page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ });
    await expect(editor).toBeVisible();
    const after = await snapshot();
    expect(after.orders).toHaveLength(before.orders.length + 1);
    const created = after.orders.filter((id) => !before.orders.includes(id));
    expect(created).toEqual([after.current]);
    expect(await callCount()).toBe(1);
    const order = await page.evaluate(
      (id) => window.gastronomy.getOrder({ orderId: id }),
      created[0]!,
    );
    expect(order).toMatchObject({
      id: after.current,
      type: "DINE_IN",
      tableId: before.tableId,
      waiterUserId: chosen,
      paidMinor: 0,
      payments: [],
    });
  } finally {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
    );
    await app.close();
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-open-table-dialog-")
    )
      throw new Error("Perfil temporal no válido");
    await rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});
