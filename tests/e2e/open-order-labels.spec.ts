import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { formatMoney } from "../../packages/domain/src/money";

const out = join(
  process.cwd(),
  "docs/qa/evidence/system-usability-us05-fix-2026-10-06",
);
let app: ElectronApplication;
let page: Page;
let profile = "";
test.beforeEach(async () => {
  await mkdir(out, { recursive: true });
  profile = await mkdtemp(join(tmpdir(), "gastronomy-us05-open-orders-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  expect(
    resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
  ).toBe(resolve(profile));
});
test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app?.close();
  if (profile) {
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-us05-open-orders-")
    )
      throw new Error("Unsafe profile cleanup");
    await rm(profile, { recursive: true, force: true });
  }
});
const states = [
  "empty",
  "table-only",
  "takeaway-draft",
  "delivery-confirmed",
  "paid-ready",
  "mixed-terminal",
] as const;
for (const width of [1280, 1100, 1366])
  for (const state of states) {
    test(`open order scope ${state} at ${width}px`, async () => {
      await app.evaluate(
        ({ BrowserWindow }, width) =>
          BrowserWindow.getAllWindows()[0]!.setSize(width, 820),
        width,
      );
      const fixture = await page.evaluate(async (state) => {
        const api = window.gastronomy;
        await api.openCashSession({ openingAmountMinor: 0 });
        const boot = await api.bootstrap();
        const product = boot.products.find(
          (product) => product.code === "MUZG",
        )!;
        const expectedNumbers: number[] = [];
        async function create(
          type: "DINE_IN" | "TAKEAWAY" | "DELIVERY",
          confirmed = true,
          tableIndex = 0,
        ) {
          const order = await api.createOrder({
            type,
            tableId:
              type === "DINE_IN"
                ? boot.tables.filter((table) => table.active)[tableIndex]!.id
                : undefined,
            customerName: "US05 aislado",
            customerPhone: "1155000500",
            deliveryAddress:
              type === "DELIVERY" ? "Calle de prueba 123" : undefined,
            promisedAt: "2030-02-03T18:45:00-03:00",
          });
          await api.addOrderItem({ orderId: order.id, productId: product.id });
          return confirmed
            ? api.confirmOrder({ orderId: order.id })
            : (await api.bootstrap()).orders.find(
                (candidate) => candidate.id === order.id,
              )!;
        }
        if (state === "table-only" || state === "mixed-terminal") {
          await create("DINE_IN", true, 0);
          await create("DINE_IN", true, 1);
        }
        if (state === "takeaway-draft" || state === "mixed-terminal")
          expectedNumbers.push((await create("TAKEAWAY", false)).number);
        if (state === "delivery-confirmed" || state === "mixed-terminal")
          expectedNumbers.push((await create("DELIVERY")).number);
        if (state === "paid-ready") {
          const order = await create("TAKEAWAY");
          await api.payOrder({
            orderId: order.id,
            payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }],
          });
          await api.updateOrderStatus({ orderId: order.id, status: "READY" });
          expectedNumbers.push(order.number);
        }
        if (state === "mixed-terminal") {
          const cancelled = await create("TAKEAWAY");
          await api.cancelOrder({
            orderId: cancelled.id,
            reason: "US05 cancelado de prueba",
            authorizerPin: "748259",
          });
          const delivered = await create("TAKEAWAY");
          await api.completeOrder({
            orderId: delivered.id,
            finalStatus: "DELIVERED",
            payments: [
              { methodCode: "CASH", amountMinor: delivered.totalMinor },
            ],
          });
        }
        const data = await api.bootstrap();
        const tableOrders = data.orders.filter(
          (order) =>
            order.type === "DINE_IN" &&
            order.paymentStatus !== "PAID" &&
            !["DELIVERED", "CANCELLED"].includes(order.operationalStatus),
        );
        return {
          data,
          expectedNumbers,
          tableTotal: tableOrders.reduce(
            (sum, order) => sum + order.totalMinor - order.paidMinor,
            0,
          ),
          tableCount: tableOrders.length,
          expectedOrders: data.orders
            .filter((order) => expectedNumbers.includes(order.number))
            .map((order) => ({
              number: order.number,
              client: order.customerNameSnapshot,
              type: order.type,
              promisedAt: order.promisedAt,
              totalMinor: order.totalMinor,
              status: order.lifecycleStatus === "DRAFT"
                ? "Borrador"
                : order.operationalStatus === "READY"
                  ? order.type === "DELIVERY" ? "Listo para enviar" : "Listo para retirar"
                  : "En preparación",
            })),
          expectedTables: tableOrders.map((order) => ({
            number: order.number,
            pendingMinor: order.totalMinor - order.paidMinor,
          })),
        };
      }, state);
      expect(fixture.expectedNumbers.length).toBe(
        state === "empty" || state === "table-only"
          ? 0
          : state === "mixed-terminal"
            ? 2
            : 1,
      );
      expect(fixture.tableCount).toBe(
        state === "table-only" || state === "mixed-terminal" ? 2 : 0,
      );
      await page.reload();
      await page.getByRole("link", { name: "Resumen", exact: true }).click();
      await expect(page.locator(".panel-enter")).toHaveCSS("opacity", "1");
      const dispatchRegion = page.getByRole("region", { name: "Qué atender ahora" });
      await expect(dispatchRegion.locator(".tag")).toHaveText(`${fixture.expectedNumbers.length} en curso`);
      await expect(dispatchRegion.getByRole("link", { name: "Ver retiros y envíos" })).toHaveAttribute("href", /#\/pedidos$/);
      const workList = dispatchRegion.locator("ul.work-list");
      await expect(
        workList.locator("li.row"),
      ).toHaveCount(fixture.expectedNumbers.length);
      if (fixture.expectedNumbers.length) {
        for (const order of fixture.expectedOrders) {
          const kind = order.type === "DELIVERY" ? "Envío" : "Retiro";
          const row = workList.locator("li.row").filter({ hasText: `${kind} #${order.number} · ${order.client}` });
          await expect(row.locator("b")).toContainText(`${kind} #${order.number} · ${order.client}`);
          await expect(row.locator(".badge")).toHaveText(order.status);
          const detail = row.locator(".sub");
          await expect(detail).toContainText(formatMoney(order.totalMinor));
          if (order.promisedAt) {
            const date = new Date(order.promisedAt);
            const localDate = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit" }).format(date);
            await expect(row.locator("time")).toHaveAttribute("datetime", order.promisedAt);
            await expect(row.locator("time"), "una promesa en otra fecha conserva fecha corta y hora").toContainText(localDate);
          }
          expect(await row.evaluate((element) => {
            const box = element.getBoundingClientRect();
            return [...element.querySelectorAll(".sub, .badge")].every((node) => {
              const rect = node.getBoundingClientRect();
              return rect.left >= box.left - 1 && rect.right <= box.right + 1 && node.scrollWidth <= node.clientWidth + 1;
            });
          })).toBe(true);
        }
      } else {
        await expect(dispatchRegion.getByText("No hay retiros ni envíos abiertos", { exact: true })).toBeVisible();
      }
      const tableRegion = page.getByRole("region", { name: "Mesas con saldo" });
      const tableList = tableRegion.locator("ul");
      await expect(tableList.locator("li")).toHaveCount(fixture.tableCount);
      if (fixture.tableCount) {
        for (const table of fixture.expectedTables) {
          const row = tableList.locator("li").filter({ hasText: `#${table.number}` });
          await expect(row).toContainText(formatMoney(table.pendingMinor));
        }
        if (fixture.tableCount > 1)
          await expect(tableRegion.locator(".footlink")).toContainText(formatMoney(fixture.tableTotal));
      } else {
        await expect(tableRegion.getByText("No hay mesas con saldo pendiente.", { exact: true })).toBeVisible();
      }
      await expect(
        page.getByText("Pedidos abiertos", { exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByText("operación al día", { exact: true }),
      ).toHaveCount(0);
      const after = await page.evaluate(() => window.gastronomy.bootstrap());
      expect(after.orders).toEqual(fixture.data.orders);
      expect(after.cashSession).toEqual(fixture.data.cashSession);
      expect(after.dashboard).toEqual(fixture.data.dashboard);
      await page.screenshot({
        path: join(out, `${state}-${width}.png`),
        fullPage: true,
      });
      await writeFile(
        join(out, `${state}-${width}.json`),
        JSON.stringify(
          {
            state,
            width,
            expectedCount: fixture.expectedNumbers.length,
            tableCount: fixture.tableCount,
            unchanged: true,
            realSqliteAndIpc: true,
          },
          null,
          2,
        ),
      );
    });
  }
