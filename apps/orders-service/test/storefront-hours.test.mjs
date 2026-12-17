import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OrdersStore } from "../dist/store.js";
import { createTenantStorefront } from "../dist/tenant-storefront.js";

test("the shop and checkout respect breaks, special dates and reopening without republishing", async (t) => {
  let now = Date.parse("2026-12-18T14:59:59-03:00"); // Friday
  t.mock.method(Date, "now", () => now);
  const dir = await mkdtemp(join(tmpdir(), "web-schedule-"));
  const dbPath = join(dir, "orders.sqlite");
  const store = new OrdersStore(dbPath, []);
  const handler = createTenantStorefront({
    dbPath,
    store,
    hostSuffix: "food.example",
    protocol: "http",
  });
  const server = createServer((req, res) => {
    void handler.handle(req, res, "cafe.food.example").catch((e) => {
      res.writeHead(500);
      res.end(String(e));
    });
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    handler.close();
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  const site = store.provisionTenant({
    licenseId: "license-hours",
    installationId: "installation-hours",
    businessName: "Café",
    slug: "cafe",
    whatsappNumber: "5491112345678",
    receiveToken: randomBytes(32).toString("base64url"),
  });
  const product = {
    productRef: "tea",
    name: "Té",
    category: "Bebidas",
    takeawayPriceMinor: 100,
    deliveryPriceMinor: 100,
  };
  const policy = {
    paused: false,
    pauseOffline: false,
    upsells: [],
    delivery: null,
    weeklyHours: [
      { day: 5, open: "12:00", close: "15:00" },
      { day: 5, open: "19:00", close: "02:00" },
    ],
    dateExceptions: [
      { date: "2026-12-19", hours: [] },
      { date: "2026-12-20", hours: [{ open: "11:00", close: "13:00" }] },
    ],
  };
  store.publishCatalog(site.storeId, { products: [product], policy });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port + "/api/";
  const catalog = (tag) =>
    fetch(base + "catalog", { headers: tag ? { "if-none-match": tag } : {} });
  const checkout = (key) =>
    fetch(base + "checkout", {
      method: "POST",
      headers: {
        "idempotency-key": key,
        "content-type": "application/json",
        origin: "http://cafe.food.example",
      },
      body: JSON.stringify({
        schemaVersion: 1,
        currency: "ARS",
        customer: { name: "Ana", phone: "1100000000" },
        fulfillment: { type: "TAKEAWAY" },
        deliveryFeeMinor: 0,
        paymentMethod: "OTHER",
        items: [{ productRef: "tea", name: "Té", quantity: 1, unitPriceMinor: 100 }],
      }),
    });
  const first = await catalog();
  const oldTag = first.headers.get("etag");
  assert.ok(oldTag);
  const opened = await first.json();
  assert.equal(opened.accepting, true);
  assert.deepEqual(opened.snapshot.policy, policy);
  const sent = await checkout("test-hours-lunch-0001");
  assert.equal(sent.status, 201);
  const { order } = await sent.json();

  now = Date.parse("2026-12-18T15:00:00-03:00");
  const gap = await catalog(oldTag);
  assert.equal(gap.status, 200);
  const closed = await gap.json();
  assert.equal(closed.accepting, false);
  assert.match(closed.reason, /hoy a las 19:00/);
  assert.equal(closed.snapshot.products.length, 1);
  const refused = await checkout("test-hours-dinner-0001");
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error, "catalog_changed");
  // A lost response to an accepted checkout remains recoverable after closing time.
  const retry = await checkout("test-hours-lunch-0001");
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).order.id, order.id);

  now = Date.parse("2026-12-18T19:00:00-03:00");
  const reopened = await catalog(gap.headers.get("etag"));
  assert.equal((await reopened.json()).accepting, true);
  assert.equal((await checkout("test-hours-dinner-0001")).status, 201);
  now = Date.parse("2026-12-19T00:01:00-03:00");
  assert.equal((await checkout("test-hours-holiday-01")).status, 409);
  const holiday = await (await catalog()).json();
  assert.match(holiday.reason, /mañana a las 11:00/);
  now = Date.parse("2026-12-20T11:00:00-03:00");
  assert.equal((await checkout("test-hours-special-01")).status, 201);
  now = Date.parse("2026-12-20T13:00:00-03:00");
  assert.equal((await checkout("test-hours-special-02")).status, 409);
});
