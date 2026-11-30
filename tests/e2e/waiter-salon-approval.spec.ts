import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

async function withInbox(
  cash: "closed" | "open",
  run: (page: Page) => Promise<void>,
) {
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-waiter-salon-"));
  const db = resolve("packages/database");
  const electron = createRequire(resolve("apps/desktop-shell/package.json"))(
    "electron",
  ) as string;
  try {
    execFileSync(
      electron,
      [
        "--import",
        "tsx",
        resolve("tests/e2e/waiter-salon-seed.ts"),
        profile,
        cash,
      ],
      {
        cwd: db,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        windowsHide: true,
      },
    );
    const app = await launchConfiguredPos({
      executablePath: electron,
      args: ["apps/desktop-shell", "--user-data-dir=" + profile],
    });
    try {
      const page = await app.firstWindow();
      await page.getByRole("link", { name: "Salón", exact: true }).click();
      await page.getByRole("tab", { name: /Mozos/ }).click();
      await run(page);
    } finally {
      await app.close();
    }
  } finally {
    await rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 150,
    });
  }
}

const choice = (page: Page, number: number) =>
  page.getByRole("button", {
    name: new RegExp("Mesa " + number + ".*Lucía Fernández"),
  });
async function discard(page: Page, number: number) {
  await page
    .getByRole("button", { name: "Descartar pedido", exact: true })
    .click();
  await expect(choice(page, number)).toHaveCount(0);
  await expect(
    page.getByText("Pedido descartado. No se agregó a la mesa.", {
      exact: true,
    }),
  ).toBeVisible();
}

test("Salón → Mozos: revisa tres unidades con notas, descarta un envío y aprueba el otro sin cobrar ni duplicar", async () => {
  await withInbox("open", async (page) => {
    await choice(page, 7).click();
    await discard(page, 7);
    expect(
      await page.evaluate(
        async () => (await window.gastronomy.bootstrap()).orders,
      ),
    ).toHaveLength(0);
    await choice(page, 4).click();
    const review = page.getByRole("article", { name: "Detalle del envío" });
    await expect(review.getByText("3 unidades", { exact: true })).toBeVisible();
    const table = review.getByRole("table", { name: "Productos del envío" });
    for (const [product, count, note] of [
      ["Muzzarella grande", "2", "Sin aceitunas"],
      ["Empanada de carne", "1", "Bien dorada"],
    ]) {
      const row = table
        .getByRole("row")
        .filter({
          has: page.getByRole("cell", { name: product, exact: true }),
        });
      await expect(
        row.getByRole("cell", { name: count, exact: true }),
      ).toBeVisible();
      await expect(
        row.getByRole("cell", { name: note, exact: true }),
      ).toBeVisible();
    }
    await expect(review.getByRole("note")).toContainText(
      "ya lo cargó manualmente para no duplicarlo",
    );
    await expect(review.getByRole("note")).toContainText(
      "todavía no se agregó a la mesa ni se mandó a cocina",
    );
    const approve = review.getByRole("button", {
      name: "Aprobar pedido",
      exact: true,
    });
    await expect(approve).toBeEnabled();
    await approve.click();
    await expect(
      page.getByText("Pedido registrado en la mesa, sin impresión.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(choice(page, 4)).toHaveCount(0);
    const result = await page.evaluate(async () => {
      const api = window.gastronomy;
      const again = await api.confirmDelayedWaiterBatch({
        requestId: "salon-waiter-review-table-4",
      });
      const boot = await api.bootstrap();
      return {
        again,
        orders: boot.orders,
        jobs: boot.printJobs,
        detail: await api.getOrder({ orderId: again.orderId! }),
      };
    });
    expect(result.again.created).toBe(false);
    expect(result.orders).toHaveLength(1);
    expect(result.detail).toMatchObject({
      tableNumber: 4,
      paymentStatus: "UNPAID",
      payments: [],
      items: expect.arrayContaining([
        expect.objectContaining({
          productId: "starter-muzza-grande",
          quantity: 2,
          notes: "Sin aceitunas",
        }),
        expect.objectContaining({
          productId: "starter-emp-carne",
          quantity: 1,
          notes: "Bien dorada",
        }),
      ]),
    });
    expect(result.detail.items).toHaveLength(2);
    expect(result.jobs).toHaveLength(0);
  });
});

test("Salón → Mozos: permite descartar en caja cerrada; confirmar se bloquea también por IPC", async () => {
  await withInbox("closed", async (page) => {
    await choice(page, 4).click();
    await expect(
      page.getByRole("button", { name: "Aprobar pedido", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByText("Abrí caja para aprobar pedidos.", { exact: true }),
    ).toBeVisible();
    const confirm = () =>
      page.evaluate(() =>
        window.gastronomy.confirmDelayedWaiterBatch({
          requestId: "salon-waiter-review-table-4",
        }),
      );
    await expect(confirm()).rejects.toThrow(/caja/i);
    await choice(page, 7).click();
    await discard(page, 7);
    const state = await page.evaluate(async () => ({
      pending: await window.gastronomy.listDelayedWaiterBatches(),
      boot: await window.gastronomy.bootstrap(),
    }));
    expect(state.pending.map((p) => p.requestId)).toEqual(["salon-waiter-review-table-4"]);
    expect(state.boot.orders).toHaveLength(0);
    expect(state.boot.printJobs).toHaveLength(0);
    await page.evaluate(() =>
      window.gastronomy.openCashSession({ openingAmountMinor: 0 }),
    );
    await expect(confirm()).rejects.toThrow(/otro turno/i);
  });
});
