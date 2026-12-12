import { launchConfiguredPos } from "./pos-fixture";
import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-drivers-workspace-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
    env: { ...process.env, GASTRONOMY_E2E_BACKGROUND: "1" },
  });
  page = await app.firstWindow();
  expect(
    resolve(
      await app.evaluate(({ app: electron }) => electron.getPath("userData")),
    ).toLowerCase(),
  ).toBe(resolve(profile).toLowerCase());
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app?.close();
  if (
    profile &&
    resolve(profile).startsWith(
      resolve(tmpdir(), "gastronomy-drivers-workspace-"),
    )
  ) {
    await rm(profile, { recursive: true, force: true });
  }
});

test("Repartidores conserva saldos separados, filtros compartidos y revisión sin confirmar", async () => {
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    const initial = await api.bootstrap();
    await api.saveSettings({
      ...initial.settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: true,
      deliveryDriverPaymentMode: "ACCUMULATED",
    });
    const cash = await api.openCashSession({ openingAmountMinor: 800_000 });
    const pin = "748259";
    const drivers = await Promise.all(
      ["Sofía Álvarez", "Mateo Benítez", "Valentina Ríos"].map((fullName) =>
        api.createDriver({ fullName, authorizerPin: pin }),
      ),
    );
    const makeDelivery = async (
      index: number,
      collectedByDriver: boolean,
      fee: number,
    ) => {
      const order = await api.createOrder({
        type: "DELIVERY",
        customerName: ["Julia Méndez", "Tomás Silva", "Abril Castro"][index]!,
        customerPhone: `115550-${8100 + index}`,
        deliveryAddress: `Av. QA ${145 + index}`,
        deliveryFeeMinor: fee,
        driverUserId: drivers[index]!.id,
      });
      await api.addOrderItem({
        orderId: order.id,
        productId: initial.products[0]!.id,
      });
      const confirmed = await api.confirmOrder({ orderId: order.id });
      await api.completeOrder({
        orderId: order.id,
        finalStatus: "DELIVERED",
        collectedByDriver,
        payments: [
          {
            methodCode: collectedByDriver ? "CASH" : "TRANSFER",
            amountMinor: confirmed.totalMinor,
          },
        ],
      });
      return {
        id: order.id,
        number: confirmed.number,
        driverId: drivers[index]!.id,
      };
    };

    // One settled driver collection and two opposite, still-pending balances.
    const settledOrder = await makeDelivery(0, true, 220_000);
    const incoming = await makeDelivery(1, true, 190_000);
    const outgoing = await makeDelivery(2, false, 260_000);
    const ledger = (await api.bootstrap()).deliveryLedger;
    const settledRow = ledger.find((row) => row.orderId === settledOrder.id)!;
    await api.settleDelivery({
      ledgerIds: [settledRow.id],
      reason: "Rendición de fixture ya conciliada",
      authorizerPin: pin,
      paymentMethodCode: "TRANSFER",
    });
    return { cashId: cash.id, pin, drivers, settledOrder, incoming, outgoing };
  });

  await page.reload();
  await page.getByRole("link", { name: "Repartidores", exact: true }).click();
  const amountFigures = page
    .getByRole("region", { name: "Importes y actividad de la selección" })
    .locator(".rep-figure strong");
  const expectAmounts = (amounts: string[]) =>
    expect
      .poll(async () =>
        (await amountFigures.allTextContents()).map((value) =>
          value.replace(/\D/g, ""),
        ),
      )
      .toEqual(amounts);
  const expectMoney = (
    locator: ReturnType<typeof page.locator>,
    amount: string,
  ) =>
    expect
      .poll(async () => (await locator.innerText()).replace(/\D/g, ""))
      .toBe(amount);
  await expectAmounts(["3", "6700", "20000", "2600", "20000"]);

  const driverTable = page.locator(".rep-drivers table");
  const mateoRow = driverTable
    .locator("tbody tr")
    .filter({ hasText: "Mateo Benítez" });
  const valentinaRow = driverTable
    .locator("tbody tr")
    .filter({ hasText: "Valentina Ríos" });
  await expectMoney(mateoRow.locator("td").nth(3), "20000");
  await expectMoney(mateoRow.locator("td").nth(4), "0");
  await expectMoney(valentinaRow.locator("td").nth(3), "0");
  await expectMoney(valentinaRow.locator("td").nth(4), "2600");

  // Selecting a person filters balances; selecting a period also affects the other tab.
  await page
    .getByRole("button", { name: "Ver movimientos de Valentina Ríos" })
    .click();
  await expectAmounts(["1", "2600", "0", "2600", "0"]);
  await page.getByRole("tab", { name: "Rendiciones", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  const shipmentsTab = page.getByRole("tab", {
    name: "Pedidos con envío",
    exact: true,
  });
  await expect(shipmentsTab).toHaveAttribute("aria-selected", "true");
  const shipmentPanel = page.getByRole("tabpanel", {
    name: "Pedidos con envío",
  });
  const shipmentSearch = shipmentPanel.getByPlaceholder(
    "Nº de pedido, cliente o repartidor",
  );
  await shipmentSearch.fill("Abril Castro");
  await expect(shipmentPanel.locator("tbody tr")).toHaveCount(1);
  await expect(shipmentPanel.locator("tbody tr")).toContainText(
    "Valentina Ríos",
  );
  await shipmentSearch.fill("Tomás Silva");
  await expect(
    shipmentPanel.getByText("No hay pedidos con envío para estos filtros."),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Rendiciones", exact: true }).click();

  // The current-period and driver filters are common to both views.
  await page.getByLabel("Período").selectOption("DATE");
  const otherDay = new Date(Date.now() + 3 * 24 * 60 * 60_000)
    .toISOString()
    .slice(0, 10);
  await page.getByLabel("Día", { exact: true }).fill(otherDay);
  await expectAmounts(["0", "0", "0", "0", "0"]);
  await page
    .getByRole("tab", { name: "Pedidos con envío", exact: true })
    .click();
  await expect(
    shipmentPanel.getByText("No hay pedidos con envío para estos filtros."),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: /^Repartidor/ })).toHaveValue(
    fixture.drivers[2]!.id,
  );
  await page.getByLabel("Período").selectOption("CURRENT_SHIFT");
  await page.getByRole("tab", { name: "Rendiciones", exact: true }).click();
  await page.getByRole("button", { name: "Ver todos", exact: true }).click();
  await expectAmounts(["3", "6700", "20000", "2600", "20000"]);

  const readSnapshot = () =>
    page.evaluate(
      async ({ cashId, orderIds, driverIds }) => {
        const api = window.gastronomy;
        const boot = await api.bootstrap();
        const report = await api.getCashSessionReport({
          cashSessionId: cashId,
        });
        return {
          ledger: boot.deliveryLedger.filter((row) =>
            orderIds.includes(row.orderId),
          ),
          orders: boot.orders.filter((order) => orderIds.includes(order.id)),
          driverDeliveryActivity: boot.driverDeliveryActivity.filter((row) =>
            driverIds.includes(row.driverUserId),
          ),
          cashSession: boot.cashSession,
          report: { session: report.session, totals: report.totals },
        };
      },
      {
        cashId: fixture.cashId,
        orderIds: [
          fixture.settledOrder.id,
          fixture.incoming.id,
          fixture.outgoing.id,
        ],
        driverIds: fixture.drivers.map((driver) => driver.id),
      },
    );
  const baseline = await readSnapshot();

  // Search and select both opposite pending rows, then back out at each review step.
  const ledger = page.locator(".rep-movements");
  const search = page.getByPlaceholder("Nº de pedido, cliente o repartidor");
  await page
    .getByRole("tab", { name: "Pedidos con envío", exact: true })
    .click();
  await search.fill("Tomás Silva");
  await expect(
    page
      .getByRole("tabpanel", { name: "Pedidos con envío" })
      .locator("tbody tr"),
  ).toHaveCount(1);
  await page.getByRole("tab", { name: "Rendiciones", exact: true }).click();
  await expect(ledger.locator("tr[data-ledger-id]")).toHaveCount(3);
  const pendingCheckboxes = ledger.getByRole("checkbox", {
    name: /Seleccionar movimiento del pedido/,
  });
  await expect(pendingCheckboxes).toHaveCount(2);
  const actions = ledger.getByRole("group", { name: "Liquidación de movimientos" });
  const settle = actions.getByRole("button", { name: /^Liquidar/ });
  const selectedAmounts = actions.getByRole("status");
  const outgoing = ledger.locator("tr[data-ledger-id]").filter({
    has: page.getByLabel(`Seleccionar movimiento del pedido ${fixture.outgoing.number}`),
  });
  await expect(settle).toBeDisabled();
  await outgoing.getByText("Valentina Ríos", { exact: true }).click();
  await expect(outgoing.getByRole("checkbox")).toBeChecked();
  await expect(outgoing).toHaveAttribute("data-selected", "true");
  await expect(selectedAmounts).toContainText("1 seleccionado");
  await expect(selectedAmounts).toContainText("Valentina Ríos");
  await expectMoney(selectedAmounts.locator(".rep-pay"), "2600");
  await expect(selectedAmounts.locator(".rep-receive")).toHaveCount(0);
  await outgoing.focus();
  await page.keyboard.press("Space");
  await expect(outgoing.getByRole("checkbox")).not.toBeChecked();
  await expect(settle).toBeDisabled();
  await pendingCheckboxes.first().check();
  await expect(pendingCheckboxes.first()).toBeChecked();
  await page
    .getByRole("tab", { name: "Pedidos con envío", exact: true })
    .click();
  await page.getByRole("tab", { name: "Rendiciones", exact: true }).click();
  await expect(pendingCheckboxes.first()).not.toBeChecked();
  await expect(settle).toBeDisabled();
  await page.getByRole("button", { name: "Seleccionar 2 pendientes" }).click();
  await expect(selectedAmounts).toContainText("2 seleccionados");
  await expect(selectedAmounts).toContainText("2 repartidores");
  await expectMoney(selectedAmounts.locator(".rep-receive"), "20000");
  await expectMoney(selectedAmounts.locator(".rep-pay"), "2600");
  await expect(ledger.locator('tr[data-selected="true"]')).toHaveCount(2);
  await page
    .getByRole("button", { name: /Liquidar movimientos seleccionados/ })
    .click();
  const review = page.getByRole("dialog", { name: "Revisar pago o rendición" });
  await review
    .getByLabel("PIN de autorización", { exact: true })
    .fill(fixture.pin);
  await review.getByRole("button", { name: "Revisar liquidación" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Confirmar movimiento de caja",
  });
  await expect(confirmation).toContainText("17.400");
  await confirmation.getByRole("button", { name: "Volver a revisar" }).click();
  await review.getByRole("button", { name: "Volver", exact: true }).click();
  await expect(review).toBeHidden();
  await expect(selectedAmounts).toContainText("2 seleccionados");
  await actions.getByRole("button", { name: "Quitar selección" }).click();
  await expect(ledger.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(settle).toBeDisabled();

  // No confirmation means no ledger, order, or cash/report mutation.
  const after = await readSnapshot();
  expect(after).toEqual(baseline);
  expect(after.ledger).toHaveLength(3);
  expect(
    after.ledger.find((row) => row.orderId === fixture.incoming.id)?.status,
  ).toBe("PENDING");
  expect(
    after.ledger.find((row) => row.orderId === fixture.outgoing.id)?.status,
  ).toBe("PENDING");
  expect(
    after.ledger.find((row) => row.orderId === fixture.settledOrder.id)?.status,
  ).toBe("SETTLED");
  expect(
    after.orders.filter((order) =>
      [
        fixture.settledOrder.id,
        fixture.incoming.id,
        fixture.outgoing.id,
      ].includes(order.id),
    ),
  ).toHaveLength(3);
  expect(after.cashSession?.id).toBe(fixture.cashId);
  expect(after.report.session.id).toBe(fixture.cashId);
});
