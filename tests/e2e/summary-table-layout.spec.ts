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
  "docs/qa/evidence/release-readiness-20261115/summary-table-rerun",
);
let app: ElectronApplication;
let page: Page;
let profile = "";

async function settleRenderer() {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => {})),
    );
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
  });
}

test.beforeEach(async () => {
  await mkdir(out, { recursive: true });
  profile = await mkdtemp(join(tmpdir(), "gastronomy-summary-table-"));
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
      !basename(profile).startsWith("gastronomy-summary-table-")
    )
      throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

test("Resumen mantiene la lista priorizada de retiros y envíos legible en tamaños y zoom", async () => {
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    await api.openCashSession({ openingAmountMinor: 0 });
    const initial = await api.bootstrap();
    const product = initial.products.find(
      (candidate) => candidate.code === "MUZG",
    )!;
    const expected: Array<{
      number: number;
      totalMinor: number;
      status: string;
      promisedAt: string | null;
      client: string | null;
      type: "TAKEAWAY" | "DELIVERY";
    }> = [];

    async function makeOrder(
      type: "TAKEAWAY" | "DELIVERY",
      status: "DRAFT" | "READY" | "IN_PREPARATION",
      suffix: string,
    ) {
      const draft = await api.createOrder({
        type,
        customerName: `Cliente con nombre deliberadamente extenso para probar el ancho de la tabla ${suffix}`,
        customerPhone: "1155000707",
        deliveryAddress:
          type === "DELIVERY"
            ? "Av. Siempre Viva 742, piso 12, departamento A, localidad de prueba"
            : undefined,
        promisedAt: "2030-02-03T18:45:00-03:00",
      });
      await api.addOrderItem({
        orderId: draft.id,
        productId: product.id,
        quantity: 35,
      });
      if (status === "DRAFT") {
        const stored = (await api.bootstrap()).orders.find(
          (candidate) => candidate.id === draft.id,
        )!;
        expected.push({
          number: stored.number,
          totalMinor: stored.totalMinor,
          status: "Borrador",
          promisedAt: stored.promisedAt,
          client: stored.customerNameSnapshot,
          type,
        });
        return;
      }
      const confirmed = await api.confirmOrder({ orderId: draft.id });
      if (confirmed.operationalStatus !== status)
        await api.updateOrderStatus({ orderId: draft.id, status });
      expected.push({
        number: confirmed.number,
        totalMinor: confirmed.totalMinor,
        status: status === "READY"
          ? type === "DELIVERY" ? "Listo para enviar" : "Listo para retirar"
          : "En preparación",
        promisedAt: confirmed.promisedAt,
        client: confirmed.customerNameSnapshot,
        type,
      });
    }

    await makeOrder("TAKEAWAY", "DRAFT", "retiro");
    await makeOrder("TAKEAWAY", "READY", "listo");
    await makeOrder("DELIVERY", "IN_PREPARATION", "envío");
    const seeded = await api.bootstrap();
    return {
      expected,
      baseline: {
        orders: seeded.orders,
        cashSession: seeded.cashSession,
        dashboard: seeded.dashboard,
      },
    };
  });

  await page.reload();
  await page.getByRole("link", { name: "Resumen", exact: true }).click();
  const region = page.getByRole("region", { name: "Qué atender ahora" });
  await expect(region.locator(".tag")).toHaveText("3 en curso");
  await expect(region.getByRole("link", { name: "Ver retiros y envíos" })).toHaveAttribute("href", /#\/pedidos$/);
  const list = region.locator("ul.work-list");
  await expect(list.locator("li.row")).toHaveCount(fixture.expected.length);

  for (const viewport of [
    { width: 1100, zoom: 1 },
    { width: 1280, zoom: 1 },
    { width: 1366, zoom: 1 },
    { width: 1366, zoom: 2 },
  ]) {
    await app.evaluate(({ BrowserWindow }, { width, zoom }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      window.setSize(width, 820);
      window.webContents.setZoomFactor(zoom);
    }, viewport);
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor(),
        ),
      )
      .toBe(viewport.zoom);
    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.getSize(),
      ),
    ).toEqual([viewport.width, 820]);
    await settleRenderer();

    const layout = await list.evaluate((element) => {
      const wrapper = element.parentElement!;
      const wrapperBox = wrapper.getBoundingClientRect();
      const rows = [...element.querySelectorAll("li.row")].map((row) => {
        const title = row.querySelector("b")!;
        const detail = row.querySelector(".sub")!;
        const amount = row.querySelector(".amount")!;
        const badge = row.querySelector(".badge")!;
        const range = document.createRange();
        range.selectNodeContents(amount);
        const ink = range.getBoundingClientRect();
        const box = amount.getBoundingClientRect();
        return {
          title: title.textContent?.trim(),
          status: badge.textContent?.trim(),
          detail: detail.textContent?.trim(),
          amount: amount.textContent?.trim(),
          amountFontSize: Number.parseFloat(getComputedStyle(amount).fontSize),
          badgeFontSize: Number.parseFloat(getComputedStyle(badge).fontSize),
          amountDoesNotWrap: range.getClientRects().length === 1,
          amountVisibleAtScrollEnd: ink.right <= wrapperBox.right + 1 && ink.left >= wrapperBox.left - 1,
          amountFits: ink.right <= box.right + 1 && ink.left >= box.left - 1,
        };
      });
      return {
        viewportWidth: window.innerWidth,
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
        wrapperClientWidth: wrapper.clientWidth,
        wrapperScrollWidth: wrapper.scrollWidth,
        wrapperScrollLeft: wrapper.scrollLeft,
        rows,
      };
    });
    const isTargetDesktop = viewport.width === 1366 && viewport.zoom === 1;
    expect(
      layout.documentScrollWidth,
      "el documento no presenta overflow horizontal a nivel de página",
    ).toBeLessThanOrEqual(layout.documentClientWidth + 1);
    expect(layout.rows).toHaveLength(3);
    for (const row of layout.rows) {
      expect(row.badgeFontSize, `badge ${row.status} conserva 12px`).toBeGreaterThanOrEqual(12);
      expect(row.title).toContain("Cliente con nombre deliberadamente extenso");
      expect(row.status).toBeTruthy();
      expect(row.amountFontSize, "el importe conserva 12px").toBeGreaterThanOrEqual(12);
      expect(row.amountDoesNotWrap).toBe(true);
      expect(row.amountFits).toBe(true);
    }
    for (const item of fixture.expected) {
      const kind = item.type === "DELIVERY" ? "Envío" : "Retiro";
      const row = layout.rows.find((candidate) => candidate.title?.includes(`${kind} #${item.number} · ${item.client}`));
      expect(row, `fila del pedido ${item.number}`).toBeTruthy();
      expect(row!.amount).toContain(formatMoney(item.totalMinor));
      expect(row!.status).toBe(item.status);
      if (item.promisedAt) {
        const shortDate = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit" }).format(new Date(item.promisedAt));
        expect(row!.detail, "el resumen conserva fecha corta y hora de promesa fuera del día actual").toContain(shortDate);
        const renderedRow = list.locator("li.row").filter({ hasText: `${kind} #${item.number} · ${item.client}` });
        await expect(renderedRow.locator("time")).toHaveAttribute("datetime", item.promisedAt);
      }
      if (isTargetDesktop)
        expect(row!.amountVisibleAtScrollEnd, `importe completo del pedido ${item.number} visible sin scroll a 1366`).toBe(true);
    }
    if (isTargetDesktop)
      expect(layout.wrapperScrollWidth, "la lista cabe sin desplazamiento horizontal innecesario a 1366px").toBeLessThanOrEqual(layout.wrapperClientWidth + 1);
    else {
      await list.evaluate((element) => { element.parentElement!.scrollLeft = element.parentElement!.scrollWidth; });
      await settleRenderer();
      const detailsVisible = await list.evaluate((element) => {
        const bounds = element.parentElement!.getBoundingClientRect();
        return [...element.querySelectorAll("li.row .amount")].map((detail) => {
          const range = document.createRange();
          range.selectNodeContents(detail);
          const ink = range.getBoundingClientRect();
          return ink.left >= bounds.left - 1 && ink.right <= bounds.right + 1;
        });
      });
      expect(detailsVisible.every(Boolean), "los detalles se alcanzan al desplazar la lista").toBe(true);
    }

    if (viewport.zoom === 2) {
      // Electron zoom can crop Playwright's fullPage capture; use native pixels.
      await list.scrollIntoViewIfNeeded();
      await list.evaluate((element) => {
        element.parentElement!.scrollLeft = element.parentElement!.scrollWidth;
      });
      await settleRenderer();
      const nativePixels = await app.evaluate(async ({ BrowserWindow }) =>
        (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage())
          .toPNG()
          .toString("base64"),
      );
      await writeFile(
        join(out, `summary-table-${viewport.width}-200.png`),
        Buffer.from(nativePixels, "base64"),
      );
    } else {
      await page.screenshot({
        path: join(out, `summary-table-${viewport.width}-100.png`),
        fullPage: true,
      });
    }
    const finalScrollLeft = await list.evaluate(
      (element) => element.parentElement!.scrollLeft,
    );
    await writeFile(
      join(out, `summary-table-${viewport.width}-${viewport.zoom * 100}.json`),
      JSON.stringify(
        {
          ...viewport,
          ...layout,
          finalScrollLeft,
          expected: fixture.expected.map((item) => ({
            ...item,
            formattedTotal: formatMoney(item.totalMinor),
          })),
          realElectronSqliteAndIpc: true,
        },
        null,
        2,
      ),
    );
  }

  await page.getByRole("link", { name: "Ver retiros y envíos" }).click();
  const ordersHeading = page.getByRole("heading", {
    name: "Retiros y envíos",
    exact: true,
  });
  await expect(ordersHeading).toBeVisible();
  await settleRenderer();
  const headerLayout = await ordersHeading.evaluate((heading) => {
    const header = heading.closest("header")!;
    const controls = header.children[1] as HTMLElement;
    const headingBounds = heading.getBoundingClientRect();
    const controlsBounds = controls.getBoundingClientRect();
    const overlaps =
      headingBounds.left < controlsBounds.right &&
      headingBounds.right > controlsBounds.left &&
      headingBounds.top < controlsBounds.bottom &&
      headingBounds.bottom > controlsBounds.top;
    return {
      viewportWidth: window.innerWidth,
      zoom: window.devicePixelRatio,
      headerClientWidth: header.clientWidth,
      headerScrollWidth: header.scrollWidth,
      documentClientWidth: document.documentElement.clientWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      heading: {
        text: heading.textContent?.trim(),
        x: headingBounds.x,
        y: headingBounds.y,
        width: headingBounds.width,
        height: headingBounds.height,
      },
      controls: {
        x: controlsBounds.x,
        y: controlsBounds.y,
        width: controlsBounds.width,
        height: controlsBounds.height,
      },
      headingAndControlsOverlap: overlaps,
    };
  });
  expect(headerLayout.heading.width, "el título conserva ancho a 200%").toBeGreaterThan(0);
  expect(
    headerLayout.headingAndControlsOverlap,
    "el título y los controles del encabezado no colisionan a 200%",
  ).toBe(false);
  expect(
    headerLayout.headerScrollWidth,
    "el encabezado no desborda horizontalmente a 200%",
  ).toBeLessThanOrEqual(headerLayout.headerClientWidth + 1);
  expect(
    headerLayout.documentScrollWidth,
    "la navegación a Pedidos no crea overflow horizontal de página a 200%",
  ).toBeLessThanOrEqual(headerLayout.documentClientWidth + 1);
  await writeFile(
    join(out, "summary-table-header-1366-200.json"),
    JSON.stringify({ ...headerLayout, route: "#/pedidos" }, null, 2),
  );
  const headerPixels = await app.evaluate(async ({ BrowserWindow }) =>
    (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage())
      .toPNG()
      .toString("base64"),
  );
  await writeFile(
    join(out, "summary-table-header-1366-200.png"),
    Buffer.from(headerPixels, "base64"),
  );
  const afterNavigation = await page.evaluate(async () => {
    const current = await window.gastronomy.bootstrap();
    return {
      orders: current.orders,
      cashSession: current.cashSession,
      dashboard: current.dashboard,
    };
  });
  expect(afterNavigation).toEqual(fixture.baseline);
  await writeFile(
    join(out, "summary-table-state-integrity.json"),
    JSON.stringify(
      {
        navigationLinkPreserved: true,
        stateUnchangedAfterNavigation: true,
        realElectronSqliteAndIpc: true,
      },
      null,
      2,
    ),
  );
});
