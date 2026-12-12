import { expect, test, type Locator } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

const profilePrefix = "gastronomy-modal-chrome-";

const posTest = test.extend<{
  pos: Awaited<ReturnType<typeof launchConfiguredPos>>;
}>({
  pos: async ({}, use) => {
    const profile = await mkdtemp(join(tmpdir(), profilePrefix));
    let app: Awaited<ReturnType<typeof launchConfiguredPos>> | undefined;
    try {
      app = await launchConfiguredPos({
        args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
        cwd: process.cwd(),
      });
      await use(app);
    } finally {
      try {
        await app?.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
        );
        await app?.close();
      } finally {
        if (
          dirname(resolve(profile)) !== resolve(tmpdir()) ||
          !basename(profile).startsWith(profilePrefix)
        )
          throw new Error("Perfil temporal no válido");
        await rm(profile, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  },
});

function measureChrome(shell: Locator) {
  return shell.evaluate((root) => {
    const style = (selector: string) => {
      const element = root.querySelector(selector)!;
      const { x, y, width, height } = element.getBoundingClientRect();
      const { backgroundColor, color, fontSize } = getComputedStyle(element);
      return { x, y, width, height, backgroundColor, color, fontSize };
    };
    return {
      background: getComputedStyle(root).backgroundColor,
      sidebar: style(".dn-sidebar"),
      brand: style(".dn-sidebar-brand"),
      header: style(".dn-app-header"),
      title: style(".dn-app-header h1"),
    };
  });
}

async function assertChromeWhileOpen(
  shell: Locator,
  before: Awaited<ReturnType<typeof measureChrome>>,
  dialog: Locator,
) {
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("..")).toHaveAttribute(
    "data-testid",
    "modal-overlay",
  );
  await expect.poll(() => measureChrome(shell)).toEqual(before);
}

posTest(
  "Salón conserva la cabecera y el tablero detrás de sus modales",
  async ({ pos }) => {
    const page = await pos.firstWindow();
    const order = await page.evaluate(async () => {
      const api = window.gastronomy;
      await api.openCashSession({ openingAmountMinor: 0 });
      const data = await api.bootstrap();
      const table = data.tables.find(({ number }) => number === 2)!;
      const draft = await api.createOrder({
        type: "DINE_IN",
        tableId: table.id,
        waiterUserId: data.currentUser.id,
      });
      await api.addOrderItem({
        orderId: draft.id,
        productId: data.products.find(({ code }) => code === "MUZG")!.id,
      });
      return api.confirmOrder({ orderId: draft.id });
    });
    await page.reload();
    await page.getByRole("link", { name: "Salón", exact: true }).click();
    const occupied = page.getByRole("button", {
      name: "Abrir pedido de mesa 2",
      exact: true,
    });
    await expect(occupied).toBeVisible();
    const shell = page.locator(".dn-app");
    const before = await measureChrome(shell);

    for (const [button, title] of [
      ["Abrir mesa 1", "Abrir mesa 1"],
      ["Administrar mesas", "Administrar mesas"],
    ]) {
      await page.getByRole("button", { name: button, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: title, exact: true });
      await assertChromeWhileOpen(shell, before, dialog);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }

    await occupied.click();
    const editor = page.getByRole("dialog", {
      name: `Pedido #${order.number} · Salón`,
    });
    await assertChromeWhileOpen(shell, before, editor);
    await editor.getByRole("button", { name: /Cobrar.*F8/ }).click();
    const payment = page.getByRole("dialog", {
      name: "Cobrar pedido",
      exact: true,
    });
    await assertChromeWhileOpen(shell, before, payment);
    await page.keyboard.press("Escape");
    await expect(payment).toBeHidden();
    await expect(editor).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    await expect(
      page.getByLabel("Número de mesa", { exact: true }),
    ).toBeFocused();
    expect(await measureChrome(shell)).toEqual(before);
  },
);

posTest(
  "Pedidos conserva el estilo del tablero al crear y consultar pedidos",
  async ({ pos }) => {
    const page = await pos.firstWindow();
    const order = await page.evaluate(async () => {
      const api = window.gastronomy;
      await api.openCashSession({ openingAmountMinor: 0 });
      const draft = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Retiro QA",
        customerPhone: "1155550987",
      });
      const data = await api.bootstrap();
      await api.addOrderItem({
        orderId: draft.id,
        productId: data.products[0]!.id,
      });
      return api.confirmOrder({ orderId: draft.id });
    });
    await page.reload();
    await page.getByRole("link", { name: "Pedidos", exact: true }).click();
    const takeaway = page.getByRole("button", {
      name: "F3 Para retirar",
      exact: true,
    });
    await expect(takeaway).toBeEnabled();
    const shell = page.locator(".dn-app");
    const before = await measureChrome(shell);

    await takeaway.click();
    const create = page.getByRole("dialog", {
      name: "Nuevo pedido para retirar",
      exact: true,
    });
    await assertChromeWhileOpen(shell, before, create);
    await create.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(create).toBeHidden();

    await page
      .locator(`.dispatch-workspace tr[data-order-id="${order.id}"]`)
      .click();
    const editor = page.getByRole("dialog", {
      name: `Pedido #${order.number} · Para retirar`,
    });
    await assertChromeWhileOpen(shell, before, editor);
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    expect(await measureChrome(shell)).toEqual(before);
  },
);

posTest(
  "Clientes conserva el estilo del directorio al repetir un pedido desde la ficha",
  async ({ pos }) => {
    const page = await pos.firstWindow();
    const customer = await page.evaluate(async () => {
      const api = window.gastronomy;
      await api.openCashSession({ openingAmountMinor: 0 });
      const customer = await api.createCustomer({
        name: "Cliente QA",
        phone: "1155551122",
      });
      const draft = await api.createOrder({
        type: "TAKEAWAY",
        customerId: customer.id,
      });
      const data = await api.bootstrap();
      await api.addOrderItem({
        orderId: draft.id,
        productId: data.products[0]!.id,
      });
      await api.confirmOrder({ orderId: draft.id });
      return customer;
    });
    await page.reload();
    await page.getByRole("link", { name: "Clientes", exact: true }).click();
    const view = page.getByRole("button", {
      name: `Ver ficha de ${customer.name}`,
      exact: true,
    });
    await expect(view).toBeVisible();
    const shell = page.locator(".dn-app");
    const before = await measureChrome(shell);

    await view.click();
    const profile = page.getByRole("dialog", {
      name: `Ficha · ${customer.name}`,
      exact: true,
    });
    await assertChromeWhileOpen(shell, before, profile);
    await profile.getByRole("button", { name: "Repetir", exact: true }).click();
    const repeat = page.getByRole("dialog", {
      name: "Repetir pedido",
      exact: true,
    });
    await assertChromeWhileOpen(shell, before, repeat);
    await page.keyboard.press("Escape");
    await expect(repeat).toBeHidden();
    await expect(profile).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(profile).toBeHidden();
    expect(await measureChrome(shell)).toEqual(before);
  },
);

posTest(
  "Caja y Usuarios sólo superponen el modal sin cambiar el escritorio",
  async ({ pos }) => {
    const page = await pos.firstWindow();
    const shell = page.locator(".dn-app");
    for (const [route, title] of [
      ["Caja", "Abrir caja"],
      ["Usuarios", "Nuevo usuario"],
    ]) {
      await page.getByRole("link", { name: route, exact: true }).click();
      const trigger = page.getByRole("button", { name: title, exact: true });
      await expect(trigger).toBeVisible();
      const before = await measureChrome(shell);
      await trigger.click();
      const dialog = page.getByRole("dialog", { name: title, exact: true });
      await assertChromeWhileOpen(shell, before, dialog);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      expect(await measureChrome(shell)).toEqual(before);
    }
  },
);
