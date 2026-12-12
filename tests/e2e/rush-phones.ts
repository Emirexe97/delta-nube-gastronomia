import { expect, type Browser, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { kitchen, type Line, type localLab, type prepare } from "./rush-lab";

export type Setup = Awaited<ReturnType<typeof prepare>>;
export type Lab = Awaited<ReturnType<typeof localLab>>;
type Payload = {
  requestId: string;
  tableId: string;
  expectedOrderId?: string | null;
  expectedCashSessionId: string;
  printMode: string;
  lines: { productId: string; quantity: number; lineId: string }[];
};
export type Send = {
  table: number;
  wave: number;
  waiter: number;
  lines: Line[];
  price: number;
  fault: "before" | "after" | "twice" | "late" | "offline" | "normal";
  wire: Payload[];
  sentAt: number;
  ackAt: number;
  attempts: number;
};
export type Phone = { page: Page; active?: Send };

export function group(lines: Line[]) {
  const result: Record<string, number> = {};
  for (const line of lines)
    result[line.name] = (result[line.name] ?? 0) + line.quantity;
  return result;
}

export async function pair(
  browser: Browser,
  lab: Lab,
  staff: Setup["staff"][number],
  index: number,
) {
  const { decodeWebSiteQr } =
    await import("../../apps/desktop-shell/test/verify-website-qr.mjs");
  const qr = await lab.pos.evaluate(
    (waiterId) => window.gastronomy.issueWaiterQr({ waiterId }),
    staff.id,
  );
  const address = decodeWebSiteQr(
    Buffer.from(qr.image.split(",")[1]!, "base64"),
  );
  if (!address?.startsWith(lab.origin + "/waiter#"))
    throw Error("QR fuera de la prueba local");
  const phone: Phone = {
    page: await browser.newPage({
      viewport: { width: 360 + index * 10, height: 820 },
      hasTouch: true,
      isMobile: true,
    }),
  };
  const p = phone.page;
  p.on("response", async (res) => {
    if (res.url() !== lab.origin + "/v1/waiter/rpc" || res.ok()) return;
    const reason = await res.json().catch(() => ({}));
    const method = res.request().postDataJSON().method;
    const item = {
      waiter: index + 1,
      table: method === "waiter.getTable" ? phone.active?.table : undefined,
      method,
      status: res.status(),
      error: reason.error,
      accepted: lab.accepted.length,
      at: Date.now(),
    };
    lab.rejected.push(item);
    console.log(
      "Mozo",
      item.waiter,
      item.method,
      item.status,
      item.error,
      "aceptadas",
      item.accepted,
    );
  });
  p.setDefaultTimeout(16_000);
  await p.route("**/v1/waiter/rpc", async (route) => {
    const body = route.request().postDataJSON();
    if (body?.method !== "waiter.submitBatch") return route.continue();
    const current = phone.active;
    if (!current) throw Error("Envío móvil no previsto");
    const payload: Payload = body.params;
    current.wire.push(payload);
    if (!current.sentAt) current.sentAt = Date.now();
    if (current.fault === "before" && current.wire.length === 1)
      return route.abort("connectionreset");
    current.attempts++;
    if (current.fault === "after" || current.fault === "twice") {
      const response = await route.fetch();
      expect(response.status()).toBe(202);
      if (current.fault === "after") return route.abort("connectionreset");
      // The same saved request crosses the relay twice, with distinct transport IDs.
      current.attempts++;
      return route.continue({
        postData: JSON.stringify({ ...body, requestId: randomUUID() }),
      });
    }
    if (current.fault === "late")
      return route.continue({
        postData: JSON.stringify({
          ...body,
          params: {
            ...payload,
            submittedAt: new Date(Date.now() - 70_000).toISOString(),
          },
        }),
      });
    return route.continue();
  });
  await p.goto(address);
  await p.locator("#pin").fill(staff.pin);
  await p.locator("#pairSubmit").click();
  await expect(p.locator("#tableNumber")).toBeVisible({ timeout: 24000 });
  return phone;
}

export function plan(state: Setup, wave: number, waiter: number): Send {
  const table =
    41 + (wave === 5 ? 4 : wave === 6 ? 3 : wave) * state.staff.length + waiter;
  const cents = state.products;
  const indices = [(2 * wave + waiter) % 10, (2 * wave + waiter + 3) % 10];
  // The last two groups have 4–5 initial products, then two additions.
  // One product repeats in the penultimate group, neither in the last.
  if (wave === 3 || wave === 4)
    indices.push((2 * wave + waiter + 1) % 10, (2 * wave + waiter + 6) % 10);
  if (wave < 5 && (wave + waiter) % 2 === 0)
    indices.push((2 * wave + waiter + 8) % 10);
  const lines = indices.map((id, i) => ({
    name: cents[id]!.name,
    quantity: i === 0 && (wave + waiter) % 3 === 0 ? 2 : 1,
  }));
  return {
    table,
    wave,
    waiter,
    lines,
    price: lines.reduce(
      (sum, line, i) => sum + cents[indices[i]!]!.price * line.quantity,
      0,
    ),
    fault:
      wave === waiter && waiter < 5
        ? (["after", "before", "late", "twice", "offline"] as const)[waiter]!
        : "normal",
    wire: [],
    sentAt: 0,
    ackAt: 0,
    attempts: 0,
  };
}

export async function stage(phone: Phone, batch: Send) {
  const p = phone.page;
  if (phone.active?.table !== batch.table) {
    if (phone.active) await p.locator("#stageBack").click();
    await p.locator("#tableNumber").fill(String(batch.table));
    await p.locator("#openTableNumber").click();
  }
  phone.active = batch;
  await p.locator("#openMenu").click();
  await p
    .locator("#categories")
    .getByRole("button", { name: "Otros", exact: true })
    .click();
  for (const line of batch.lines)
    for (let k = 0; k < line.quantity; k++)
      await p
        .getByRole("button", { name: "Agregar " + line.name, exact: true })
        .click();
  await p.locator("#reviewOrder").click();
  await expect(p.locator("#draftCard")).toBeVisible();
  if (batch.fault === "offline") {
    const draft = await p.locator("#draft").innerText();
    await p.context().setOffline(true);
    await expect(p.locator("#send")).toBeDisabled();
    await p.context().setOffline(false);
    await expect(p.locator("#send")).toBeEnabled({ timeout: 15000 });
    await expect(p.locator("#draft")).toHaveText(draft, { useInnerText: true });
    expect(batch.wire).toHaveLength(0);
  }
  await p.locator("#send").click();
  await p.locator("#scopeAdded").click();
  await expect(p.locator("#scopeSubmit")).toBeEnabled();
}

export async function send(phone: Phone, batch: Send, lab: Lab, state: Setup) {
  const p = phone.page;
  await p.locator("#scopeSubmit").click();
  if (batch.fault === "after" || batch.fault === "before") {
    if (batch.fault === "after") {
      await expect
        .poll(
          async () =>
            (await lab.slips()).some(
              (s) => s.device === kitchen && s.table === batch.table,
            ),
          { timeout: 18000 },
        )
        .toBe(true);
    }
    // Delivery is ambiguous. Wait for the automatic status check, never
    // submit again unless the POS explicitly reports NOT_FOUND.
    if (batch.fault === "before") await p.locator("#retryPending").click();
  }
  if (batch.fault === "late") {
    await expect(p.locator("#pendingTitle")).toContainText(
      "Pedido pendiente de revisión",
      { timeout: 18000 },
    );
    const delayed = await lab.pos.evaluate(() =>
      window.gastronomy.listDelayedWaiterBatches(),
    );
    const requestId = batch.wire[0]!.requestId;
    expect(delayed.map((x) => x.requestId)).toEqual([requestId]);
    expect(
      (await lab.slips()).filter((t) => t.table === batch.table),
    ).toHaveLength(0);
    const approve = () =>
      lab.pos.evaluate(
        (requestId) =>
          window.gastronomy.confirmDelayedWaiterBatch({ requestId }),
        requestId,
      );
    expect((await approve()).created).toBe(true);
    expect((await approve()).created).toBe(false);
    await p.locator("#checkPending").click();
  }
  await expect(p.locator("#openMenu")).toBeVisible({ timeout: 24000 });
  await expect(p.locator("#openMenu")).toBeEnabled({ timeout: 16000 });
  batch.ackAt = Date.now();
  expect(batch.wire).toHaveLength(batch.fault === "before" ? 2 : 1);
  const saved = batch.wire[0]!;
  for (const payload of batch.wire) expect(payload).toEqual(saved);
  expect(saved.expectedCashSessionId).toBe(state.session);
  expect(saved.tableId).toBe(state.tables[batch.table]);
  expect(saved.printMode).toBe("ADDED");
  const lines = saved.lines.map((line) => ({
    name: state.products.find((product) => product.id === line.productId)!.name,
    quantity: line.quantity,
  }));
  expect(
    group(lines),
    "Lo elegido en el teléfono no coincide con el lote de la mesa " +
      batch.table,
  ).toEqual(group(batch.lines));
}
