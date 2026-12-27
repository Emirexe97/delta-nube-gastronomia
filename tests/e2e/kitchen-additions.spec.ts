import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let app: ElectronApplication;
let page: Page;
let userData = "";
let currentTableNumber: number | null = null;

async function launch(dineIn = false, narrowPaper = false) {
  currentTableNumber = dineIn ? 61 : null;
  userData = await mkdtemp(join(tmpdir(), "gastronomy-kitchen-additions-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();

  // Keep the real print preview, but make its final native print deterministic.
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    const install = (window: any) => {
      window.webContents.getPrintersAsync = async () => [
        { name: "Mock Printer", isDefault: true },
      ];
      window.webContents.print = (
        _options: unknown,
        callback: (ok: boolean) => void,
      ) => callback(true);
    };
    electronApp.on("browser-window-created", (_event: unknown, window: any) =>
      install(window),
    );
    for (const window of BrowserWindow.getAllWindows()) install(window);
  });

  return page.evaluate(async ({ isDineIn, narrowPaper }) => {
    const api = window.gastronomy;
    const data = await api.bootstrap();
    if (!data.cashSession)
      await api.openCashSession({ openingAmountMinor: 5_000_000 });
    const table = isDineIn ? await api.ensureTable({ number: 61 }) : null;
    const activeProducts = data.products.filter(
      (product: any) => product.active,
    );
    const [original, unchanged, added] = activeProducts;
    if (!original || !unchanged || !added) {
      throw new Error(
        "Se necesitan al menos tres productos activos para el caso E2E",
      );
    }
    const order = await api.createOrder({
      type: isDineIn ? "DINE_IN" : "TAKEAWAY",
      tableId: table?.id,
      customerName: "Comanda con agregados E2E",
      customerPhone: "11 5555-0022",
    });
    await api.addOrderItem({
      orderId: order.id,
      productId: original.id,
      quantity: 2,
    });
    await api.addOrderItem({
      orderId: order.id,
      productId: unchanged.id,
      quantity: 1,
    });
    await api.confirmOrder({ orderId: order.id });
    await api.saveSettings({
      ...data.settings,
      printing: {
        ...data.settings.printing,
        kitchen: {
          ...data.settings.printing.kitchen, mode: "SYSTEM_DIALOG",
          ...(narrowPaper ? { paperWidth: "58mm" as const, autoPaper: false } : {}),
        },
        bill: { ...data.settings.printing.bill, mode: "SYSTEM_DIALOG" },
      },
    });
    return { orderId: order.id, original, unchanged, added };
  }, { isDineIn: dineIn, narrowPaper });
}

async function openPreview(
  orderId: string,
  kind: "KITCHEN_ORDER" | "CUSTOMER_BILL" = "KITCHEN_ORDER",
) {
  await page.evaluate(
    ({ orderId, kind }) => {
      (window as any).__printResult = null;
      void window.gastronomy
        .printOrder({ orderId, kind })
        .then((result: unknown) => {
          (window as any).__printResult = result;
        });
    },
    { orderId, kind },
  );
  await expect
    .poll(
      () =>
        app
          .windows()
          .filter((candidate) =>
            candidate.url().includes("print-preview-controls"),
          ).length,
    )
    .toBe(1);
  return app
    .windows()
    .find((candidate) => candidate.url().includes("print-preview-controls"))!;
}

async function finishPreview(preview: Page, print: boolean) {
  await preview
    .getByRole("button", { name: print ? "Imprimir" : "Cancelar" })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__printResult))
    .not.toBeNull();
}

async function finishUiPreview(preview: Page, print: boolean) {
  await preview
    .getByRole("button", { name: print ? "Imprimir" : "Cancelar" })
    .click();
  await expect
    .poll(
      () =>
        app
          .windows()
          .filter((candidate) =>
            candidate.url().includes("print-preview-controls"),
          ).length,
    )
    .toBe(0);
}

async function openOrderEditor() {
  await page.reload();
  if (currentTableNumber != null) {
    await page.getByRole("link", { name: "Salón", exact: true }).click();
    await page
      .getByRole("button", {
        name: `Abrir pedido de mesa ${currentTableNumber}`,
        exact: true,
      })
      .click();
  } else {
    await page.getByRole("link", { name: "Pedidos" }).click();
    await page
      .getByRole("row")
      .filter({ hasText: "Comanda con agregados E2E" })
      .click();
  }
  return page.getByRole("dialog", { name: /Pedido #\d+ ·/ });
}

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
  });
  await app?.close();
  if (userData) await rm(userData, { recursive: true, force: true });
});

test("la reimpresión parcial conserva pendientes al cancelar y luego imprime sólo diferencias", async () => {
  const setup = await launch(true);
  const initial = await openPreview(setup.orderId);
  await expect(
    initial.getByText(setup.original.name, { exact: false }),
  ).toBeVisible();
  await finishPreview(initial, true);

  await page.evaluate(
    async ({ orderId, originalId, addedId }) => {
      const api = window.gastronomy;
      const order = (await api.bootstrap()).orders.find(
        (candidate: any) => candidate.id === orderId,
      )!;
      const originalItem = order.items.find(
        (item: any) => item.productId === originalId,
      )!;
      await api.updateOrderItemQuantity({
        orderId,
        itemId: originalItem.id,
        quantity: 3,
      });
      await api.addOrderItem({ orderId, productId: addedId, quantity: 1 });
    },
    {
      orderId: setup.orderId,
      originalId: setup.original.id,
      addedId: setup.added.id,
    },
  );

  let editor = await openOrderEditor();
  await expect(
    editor.getByRole("button", { name: /Reimprimir comanda/ }),
  ).toBeVisible();
  await editor.getByRole("button", { name: /Reimprimir comanda/ }).click();
  let confirmation = page.getByRole("dialog", {
    name: "Confirmar reimpresión",
  });
  const additions = confirmation.getByRole("radio", {
    name: "Sólo lo agregado",
  });
  await expect(additions).toBeChecked();
  await confirmation.screenshot({
    path: test.info().outputPath("kitchen-scope-choice.png"),
  });
  await expect(
    confirmation.getByText(setup.added.name, { exact: false }),
  ).toBeVisible();
  await expect(
    confirmation.getByText(`${1} × ${setup.added.name}`, { exact: true }),
  ).toBeVisible();
  await confirmation
    .getByRole("button", { name: "Reimprimir", exact: true })
    .click();
  let preview = await (async () => {
    await expect
      .poll(
        () =>
          app
            .windows()
            .filter((candidate) =>
              candidate.url().includes("print-preview-controls"),
            ).length,
      )
      .toBe(1);
    return app
      .windows()
      .find((candidate) => candidate.url().includes("print-preview-controls"))!;
  })();
  await expect(preview.getByText("AGREGADO", { exact: true })).toBeVisible();
  await preview.screenshot({
    path: test.info().outputPath("kitchen-additions-ticket.png"),
  });
  await expect(
    preview.getByText(setup.added.name, { exact: false }),
  ).toBeVisible();
  await expect(
    preview.getByText(setup.original.name, { exact: false }),
  ).toBeVisible();
  await expect(
    preview.getByText(setup.unchanged.name, { exact: false }),
  ).toHaveCount(0);
  await expect(
    preview.locator(".product").filter({ hasText: setup.original.name }),
  ).toContainText(/1\s*[×x]/i);
  await expect(
    preview.locator(".product").filter({ hasText: setup.added.name }),
  ).toContainText(/1\s*[×x]/i);
  await finishUiPreview(preview, false);

  // Reopening after cancellation must still offer the same pending delta.
  editor = await openOrderEditor();
  await editor.getByRole("button", { name: /Reimprimir comanda/ }).click();
  confirmation = page.getByRole("dialog", { name: "Confirmar reimpresión" });
  await expect(
    confirmation.getByRole("radio", { name: "Sólo lo agregado" }),
  ).toBeChecked();
  await confirmation
    .getByRole("button", { name: "Reimprimir", exact: true })
    .click();
  preview = await (async () => {
    await expect
      .poll(
        () =>
          app
            .windows()
            .filter((candidate) =>
              candidate.url().includes("print-preview-controls"),
            ).length,
      )
      .toBe(1);
    return app
      .windows()
      .find((candidate) => candidate.url().includes("print-preview-controls"))!;
  })();
  await expect(preview.getByText("AGREGADO", { exact: true })).toBeVisible();
  await expect(
    preview.getByText(setup.added.name, { exact: false }),
  ).toBeVisible();
  await expect(
    preview.getByText(setup.original.name, { exact: false }),
  ).toBeVisible();
  await expect(
    preview.getByText(setup.unchanged.name, { exact: false }),
  ).toHaveCount(0);
  await expect(
    preview.locator(".product").filter({ hasText: setup.original.name }),
  ).toContainText(/1\s*[×x]/i);
  await expect(
    preview.locator(".product").filter({ hasText: setup.added.name }),
  ).toContainText(/1\s*[×x]/i);
  await finishUiPreview(preview, true);

  editor = await openOrderEditor();
  await editor.getByRole("button", { name: /Reimprimir comanda/ }).click();
  confirmation = page.getByRole("dialog", { name: "Confirmar reimpresión" });
  await expect(
    confirmation.getByRole("radio", { name: "Sólo lo agregado" }),
  ).toBeDisabled();
  await expect(
    confirmation.getByRole("radio", { name: "Comanda completa" }),
  ).toBeChecked();
});

test("caja propone la modificación y cocina recibe solo bajas, cambios y agregados", async () => {
  const setup = await launch(true, true);
  const initial = await openPreview(setup.orderId);
  await finishPreview(initial, true);
  await page.evaluate(async ({ orderId, original, added }) => {
    const api = window.gastronomy;
    const { settings } = await api.bootstrap();
    settings.printing.receiptTemplate.kitchenProductFontPercent = 150;
    settings.printing.receiptTemplate.kitchenTopSpacingMm = 25;
    await api.saveSettings(settings);
    const order = await api.getOrder({ orderId });
    const itemId = order.items.find((item) => item.productId === original.id)!.id;
    await api.updateOrderItemQuantity({ orderId, itemId, quantity: 1 });
    await api.updateOrderItemNotes({ orderId, itemId, notes: "Sin ajo & sin sal" });
    await api.addOrderItem({ orderId, productId: added.id, quantity: 2 });
  }, setup);
  const editor = await openOrderEditor();
  const openChanges = editor.getByRole("button", { name: /Enviar cambios/ });
  await openChanges.click();
  const dialog = page.getByRole("dialog", { name: "Cambios para cocina" });
  await expect(dialog.getByRole("radio", { name: "Modificaciones" })).toBeChecked();
  await expect(dialog.getByText("Sin ajo & sin sal", { exact: false })).toBeVisible();
  await expect(dialog.getByText(setup.unchanged.name, { exact: false })).toHaveCount(0);
  await dialog.screenshot({ path: test.info().outputPath("kitchen-changes-dialog.png") });
  for (const print of [false, true]) {
    if (print)
      await editor.getByRole("button", { name: /Reintentar comanda|Enviar cambios/ }).click();
    await dialog.getByRole("button", { name: "Imprimir cambios" }).click();
    const previewWindow = () =>
      app.windows().find((w) => w.url().includes("print-preview-controls"));
    await expect.poll(() => Boolean(previewWindow())).toBe(true);
    const preview = previewWindow()!;
    await expect(preview.getByText("MODIFICACIÓN N.º 1", { exact: true })).toBeVisible();
    await expect(preview.getByText("NO REPETIR EL PEDIDO", { exact: true })).toBeVisible();
    await expect(preview.getByText(/MESA 61/)).toBeVisible();
    for (const element of [preview.locator(".kitchen-heading .title"), preview.getByText(/MESA 61/)]) {
      const fragments = await element.evaluate(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects().length;
      });
      expect(fragments).toBe(1);
    }
    const rows = preview.locator(".kitchen-change");
    await expect(rows).toHaveCount(3);
    const layout = await preview.evaluate(() => {
      const style = (selector: string) => getComputedStyle(document.querySelector(selector)!);
      return {
        spacingMm: parseFloat(style("header").paddingTop) * 25.4 / 96,
        productScale: parseFloat(style(".kitchen-change .current").fontSize) / parseFloat(style("body").fontSize),
      };
    });
    expect(layout.spacingMm).toBeCloseTo(25, 1);
    expect(layout.productScale).toBeCloseTo(1.15 * 1.5, 2);
    await expect(rows.filter({ hasText: "CANCELAR" })).toContainText("1× " + setup.original.name);
    await expect(rows.filter({ hasText: "CAMBIAR" })).toContainText("Sin ajo & sin sal");
    await expect(rows.filter({ hasText: "AGREGAR" })).toContainText("2× " + setup.added.name);
    await expect(preview.getByText(setup.unchanged.name, { exact: false })).toHaveCount(0);
    await expect(preview.locator(".amount, .totals, .reprint")).toHaveCount(0);
    await preview.screenshot({ path: test.info().outputPath("kitchen-changes-ticket.png") });
    await finishUiPreview(preview, print);
    await expect
      .poll(() =>
        page.evaluate(
          async (orderId) =>
            (await window.gastronomy.getOrder({ orderId })).kitchenChanges?.lines.length,
          setup.orderId,
        ),
      )
      .toBe(print ? 0 : 3);
  }
  await expect(editor.getByRole("button", { name: /Reimprimir comanda/ })).toBeVisible();
});

test("la reimpresión completa incluye todo el pedido y la cuenta no aplica alcance parcial", async () => {
  const setup = await launch();
  const initial = await openPreview(setup.orderId);
  await finishPreview(initial, true);
  await page.evaluate(
    async ({ orderId, originalId, addedId }) => {
      const api = window.gastronomy;
      const order = (await api.bootstrap()).orders.find(
        (candidate: any) => candidate.id === orderId,
      )!;
      const originalItem = order.items.find(
        (item: any) => item.productId === originalId,
      )!;
      await api.updateOrderItemQuantity({
        orderId,
        itemId: originalItem.id,
        quantity: 3,
      });
      await api.addOrderItem({ orderId, productId: addedId, quantity: 1 });
    },
    {
      orderId: setup.orderId,
      originalId: setup.original.id,
      addedId: setup.added.id,
    },
  );

  const editor = await openOrderEditor();
  await editor.getByRole("button", { name: /Reimprimir comanda/ }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Confirmar reimpresión",
  });
  await confirmation.getByRole("radio", { name: "Comanda completa" }).check();
  await confirmation
    .getByRole("button", { name: "Reimprimir", exact: true })
    .click();
  const fullPreview = await (async () => {
    await expect
      .poll(
        () =>
          app
            .windows()
            .filter((candidate) =>
              candidate.url().includes("print-preview-controls"),
            ).length,
      )
      .toBe(1);
    return app
      .windows()
      .find((candidate) => candidate.url().includes("print-preview-controls"))!;
  })();
  await expect(
    fullPreview.getByText(setup.original.name, { exact: false }),
  ).toBeVisible();
  await expect(
    fullPreview.getByText(setup.unchanged.name, { exact: false }),
  ).toBeVisible();
  await expect(
    fullPreview.getByText(setup.added.name, { exact: false }),
  ).toBeVisible();
  await expect(
    fullPreview.locator(".product").filter({ hasText: setup.original.name }),
  ).toContainText(/3\s*[×x]/i);
  await expect(
    fullPreview.locator(".product").filter({ hasText: setup.unchanged.name }),
  ).toContainText(/1\s*[×x]/i);
  await expect(
    fullPreview.locator(".product").filter({ hasText: setup.added.name }),
  ).toContainText(/1\s*[×x]/i);
  await expect(fullPreview.getByText("AGREGADO", { exact: true })).toHaveCount(
    0,
  );
  await finishUiPreview(fullPreview, true);

  const bill = await openPreview(setup.orderId, "CUSTOMER_BILL");
  await expect(
    bill.getByText(setup.original.name, { exact: false }),
  ).toBeVisible();
  await expect(
    bill.getByText(setup.unchanged.name, { exact: false }),
  ).toBeVisible();
  await expect(
    bill.getByText(setup.added.name, { exact: false }),
  ).toBeVisible();
  await expect(bill.getByText("AGREGADO", { exact: true })).toHaveCount(0);
  await finishPreview(bill, false);
});
