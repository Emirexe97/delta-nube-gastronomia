import { test as base, expect, type Page } from "@playwright/test";
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";
import { localLab, prepare } from "./rush-lab";

type Turn = Awaited<ReturnType<typeof localLab>> & {
  enter: (page: Page, index: number) => Promise<void>;
  devices: () => Promise<{ id: string; name: string }[]>;
  traffic: { pairs: number; sends: string[]; lookups: string[] };
};

export const test = base.extend<{ turn: Turn }>({
  turn: async ({ context }, use) => {
    const lab = await localLab();
    try {
      const { staff } = await prepare(lab.pos);
      const traffic: Turn["traffic"] = { pairs: 0, sends: [], lookups: [] };
      context.on("request", req => {
        if (req.method() !== "POST") return;
        if (req.url() === lab.origin + "/v1/waiter/pair") traffic.pairs++;
        if (req.url() !== lab.origin + "/v1/waiter/rpc") return;
        const { method, params } = req.postDataJSON();
        if (method === "waiter.submitBatch") traffic.sends.push(params.requestId);
        if (method === "waiter.getBatch") traffic.lookups.push(params.requestId);
      });
      const enter = async (page: Page, index: number) => {
        const user = staff[index]!;
        const qr = await lab.pos.evaluate(waiterId => window.gastronomy.issueWaiterQr({ waiterId }), user.id);
        const url = decodeWebSiteQr(Buffer.from(qr.image.split(",")[1]!, "base64"));
        if (!url?.startsWith(lab.origin + "/waiter#")) throw new Error("Se esperaba un QR local");
        await page.goto(url);
        await page.locator("#pin").fill(user.pin);
        await page.locator("#pairSubmit").click();
      };
      const devices = () => lab.pos.evaluate(async () =>
        (await window.gastronomy.getWaiterDeskStatus()).sessions
          .map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
      await use({ ...lab, enter, devices, traffic });
    } finally {
      await lab.close();
    }
  },
});

export async function recognized(page: Page, index: number) {
  await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 25000 });
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#welcome")).toHaveText("Mozo QA " + (index + 1));
  await expect(page.locator("#pin")).toBeHidden();
}

export async function reviewRavioli(page: Page) {
  await page.getByRole("button", { name: "Mesa 41", exact: true }).click();
  await page.locator("#productSearch").fill("QA Ravioles");
  await page.locator(".product-name").filter({ hasText: "QA Ravioles" }).click();
  await page.locator("#reviewOrder").click();
  await expect(page.locator("#send")).toBeEnabled();
}

export async function queueRavioli(page: Page) {
  await reviewRavioli(page);
  await page.context().setOffline(true);
  page.once("dialog", dialog => void dialog.accept());
  await page.locator("#queueOffline").click();
  await expect(page.locator("#pendingTitle")).toContainText("Guardado en este teléfono");
}
