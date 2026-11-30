import { expect, test, type Page } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

const { PNG } = createRequire(resolve("apps/desktop-shell/package.json"))(
  "pngjs",
);

function measureBars(page: Page) {
  return page.locator(".dn-app").evaluate((shell) => {
    const brand = shell.querySelector(".dn-sidebar-brand")!;
    const header = shell.querySelector(".dn-app-header")!;
    return {
      brand: brand.getBoundingClientRect().toJSON(),
      header: header.getBoundingClientRect().toJSON(),
    };
  });
}

async function expectAlignedBars(page: Page) {
  const layout = await measureBars(page);
  expect(layout.brand.top).toBeCloseTo(layout.header.top, 3);
  expect(layout.brand.bottom).toBeCloseTo(layout.header.bottom, 3);
  return layout;
}

test("la barra de marca y la topbar se alinean sin bordes blancos", async ({}, testInfo) => {
  const prefix = "gastronomy-header-brand-";
  const profile = resolve(await mkdtemp(join(tmpdir(), prefix)));
  let app: Awaited<ReturnType<typeof launchConfiguredPos>> | undefined;
  try {
    app = await launchConfiguredPos({
      args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
      cwd: process.cwd(),
    });
    const page = await app.firstWindow();
    const brand = page.getByRole("link", { name: "Delta Nube Gastronomía" });
    const symbol = brand.locator("img").first();
    await expect(brand).toBeVisible();
    await symbol.evaluate((img: HTMLImageElement) => img.decode());
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const closed = await expectAlignedBars(page);

    const logo = (await symbol.boundingBox())!;
    const area = {
      x: 0,
      y: 0,
      width: 500,
      height: Math.ceil(closed.header.bottom) + 12,
    };
    const shot = await app.evaluate(
      async ({ BrowserWindow }, rect) =>
        (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(rect))
          .toPNG()
          .toString("base64"),
      area,
    );
    const screenshot = Buffer.from(shot, "base64");
    const screenshotPath = testInfo.outputPath("cabecera-operativa.png");
    await writeFile(screenshotPath, screenshot);
    await testInfo.attach("cabecera-operativa", {
      path: screenshotPath,
      contentType: "image/png",
    });
    const { width, height, data } = PNG.sync.read(screenshot);
    const rgb = (x: number, y: number) => {
      const i =
        4 *
        (Math.floor((y * height) / area.height) * width +
          Math.floor((x * width) / area.width));
      return [...data.subarray(i, i + 3)];
    };
    // The whole join and the margins around the emblem stay dark, not white.
    const midBarY = closed.header.top + closed.header.height / 2;
    expect(rgb(closed.header.left - 0.5, midBarY)).toEqual(
      rgb(closed.header.left + 1, midBarY),
    );
    let brightestEdge = 0;
    for (let y = 0.5; y < logo.height; y++) {
      for (let x = 0.5; x < logo.width; x++) {
        if (Math.min(x, y, logo.width - x, logo.height - y) <= 2) {
          brightestEdge = Math.max(
            brightestEdge,
            ...rgb(logo.x + x, logo.y + y),
          );
        }
      }
    }
    expect(brightestEdge).toBeLessThan(110);

    const portal = "https://gastronomia.deltanubeweb.com/";
    const posUrl = page.url();
    await expect(brand).toHaveAttribute("href", portal);
    // Observe the native handoff without opening a real browser during tests.
    const openedUrls = await app.evaluateHandle(({ shell }) => {
      const urls: string[] = [];
      shell.openExternal = async (url) => {
        urls.push(url);
      };
      return urls;
    });
    await brand.locator("img").nth(1).click();
    await expect.poll(() => openedUrls.jsonValue()).toEqual([portal]);
    await expect(page).toHaveURL(posUrl);

    await page.evaluate(() =>
      window.gastronomy.openCashSession({ openingAmountMinor: 52_500_000 }),
    );
    await page.reload();
    await expect(page.getByText(/Caja #\d+ abierta/)).toBeVisible();
    const open = await expectAlignedBars(page);
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      window.setSize(1100, 820);
      window.webContents.setZoomFactor(1.6);
    });
    // At this width the controls need a second row. Both bars must grow.
    await expect
      .poll(async () => (await measureBars(page)).header.height)
      .toBeGreaterThan(open.header.height);
    await expectAlignedBars(page);
    await expect(page.getByText(/Caja #\d+ abierta/)).toBeInViewport({
      ratio: 1,
    });

    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.webContents.setZoomFactor(1),
    );
    await page.getByRole("button", { name: "Contraer barra lateral" }).click();
    await expect(brand.locator("img")).toHaveCount(1);
    await expectAlignedBars(page);
    await brand.focus();
    await expect(brand).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => openedUrls.jsonValue()).toEqual([portal, portal]);
    await expect(page).toHaveURL(posUrl);
    expect(
      await app.evaluate(
        ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
      ),
    ).toBe(1);
    await openedUrls.dispose();
  } finally {
    try {
      await app?.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
      );
      await app?.close();
    } finally {
      if (
        dirname(profile) !== resolve(tmpdir()) ||
        !basename(profile).startsWith(prefix)
      ) {
        throw new Error("Unsafe disposable profile cleanup");
      }
      await rm(profile, { recursive: true, force: true });
    }
  }
});
