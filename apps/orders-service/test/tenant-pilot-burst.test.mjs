import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { request as httpRequest } from "node:http";
import { test } from "node:test";
import { createOrdersServer } from "../dist/server.js";
import { issueWebSiteTicket } from "@gastronomy/web-orders/provision";

const secret = "pilot-only-signing-secret-0123456789abcdef";
const token = () => randomBytes(24).toString("base64url");
const hash = (value) => createHash("sha256").update(value).digest("hex");

test("isolated signed onboarding and burst checkout stays tenant-scoped, stock-aware and idempotent", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-tenant-pilot-"));
  const dbPath = resolve(dir, "pilot.sqlite");
  const service = createOrdersServer({
    dbPath,
    stores: [],
    provisioning: { secret, baseDomain: "pilot.test" },
    rateLimit: 1000,
  });
  await new Promise((resolveListen) =>
    service.server.listen(0, "127.0.0.1", resolveListen),
  );
  t.after(async () => {
    await service.close();
    await rm(dir, { recursive: true, force: true });
  });

  const port = service.server.address().port;
  const apiBase = `http://127.0.0.1:${port}`;
  const api = async (method, path, { bearer, body, headers = {} } = {}) => {
    const response = await fetch(apiBase + path, {
      method,
      headers: {
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  const merchants = [
    {
      licenseId: "pilot-lic-almacafe",
      installationId: "pilot-pos-almacafe",
      businessName: "Almacén Café QA",
      slug: "almacafe-qa",
      phone: "5491100000101",
      products: [
        {
          productRef: "coffee:1",
          name: "Café ficticio",
          category: "Bebidas",
          takeawayPriceMinor: 1800,
          deliveryPriceMinor: 2000,
          availableQuantity: 5,
        },
        {
          productRef: "toast:1",
          name: "Tostado ficticio",
          category: "Comida",
          takeawayPriceMinor: 3200,
          deliveryPriceMinor: 3500,
          availableQuantity: 8,
        },
      ],
    },
    {
      licenseId: "pilot-lic-bistro",
      installationId: "pilot-pos-bistro",
      businessName: "Bistró QA",
      slug: "bistro-qa",
      phone: "5491100000102",
      products: [
        {
          productRef: "coffee:1",
          name: "Café del Bistró QA",
          category: "Bebidas",
          takeawayPriceMinor: 2400,
          deliveryPriceMinor: 2600,
          availableQuantity: 12,
        },
      ],
    },
  ];
  const provisioned = [];
  for (const merchant of merchants) {
    const ticket = issueWebSiteTicket(
      {
        licenseId: merchant.licenseId,
        installationId: merchant.installationId,
        businessName: merchant.businessName,
      },
      secret,
    );
    const registration = await api("POST", "/v1/web-sites", {
      headers: { authorization: `Bearer ${ticket}` },
      body: { slug: merchant.slug, whatsappNumber: merchant.phone },
    });
    assert.equal(
      registration.status,
      201,
      "only isolated signed fixtures provision tenants",
    );
    const tenant = registration.body;
    assert.ok(tenant.receiveToken);
    const catalog = await api("PUT", "/v1/web-catalog", {
      bearer: tenant.receiveToken,
      headers: {
        "x-expected-store-id": tenant.storeId,
        "x-pos-installation": merchant.installationId,
      },
      body: {
        products: merchant.products,
        policy: {
          paused: false,
          weeklyHours: [],
          pauseOffline: true,
          upsells: [
            {
              category: "Bebidas",
              productRefs: merchant.products.map((p) => p.productRef),
            },
          ],
          delivery: {
            latitude: -34.6037,
            longitude: -58.3816,
            radiusMeters: 5000,
            baseFeeMinor: 500,
            includedMeters: 1000,
            perKmMinor: 250,
            minimumMinor: 1000,
            freeFromMinor: null,
          },
        },
      },
    });
    assert.equal(
      catalog.status,
      200,
      `test exercises the locally published signed-tenant carta (${JSON.stringify(catalog.body)})`,
    );
    provisioned.push({ ...merchant, ...tenant });
  }

  const shopRequest = async (
    merchant,
    path,
    { method = "GET", body, key, tracking, validator } = {},
  ) => {
    const host = `${merchant.slug}.pilot.test`;
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const response = await new Promise((resolveResponse, reject) => {
      const req = httpRequest(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          headers: {
            host,
            ...(validator ? { "if-none-match": validator } : {}),
            ...(tracking ? { "x-order-tracking": tracking } : {}),
            ...(method === "POST"
              ? {
                  origin: `https://${host}`,
                  "content-type": "application/json",
                  "idempotency-key": key,
                }
              : {}),
            ...(payload === undefined
              ? {}
              : { "content-length": Buffer.byteLength(payload) }),
          },
        },
        (res) => {
          let text = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => {
            text += chunk;
          });
          res.on("end", () =>
            resolveResponse({
              status: res.statusCode,
              text,
              tag: res.headers.etag,
            }),
          );
        },
      );
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
    return {
      status: response.status,
      tag: response.tag,
      body: response.text ? JSON.parse(response.text) : null,
    };
  };
  const [menuA, menuB] = await Promise.all(
    provisioned.map((m) => shopRequest(m, "/api/catalog")),
  );
  assert.equal(menuA.status, 200);
  assert.equal(menuB.status, 200);
  assert.ok(menuA.tag);
  const refresh = (tenant) =>
    shopRequest(tenant, "/api/catalog", { validator: menuA.tag });
  const unchanged = await refresh(provisioned[0]);
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.body, null);
  assert.equal((await refresh(provisioned[1])).status, 200);
  assert.equal(menuA.body.snapshot.products[0].name, "Café ficticio");
  assert.equal(menuB.body.snapshot.products[0].name, "Café del Bistró QA");
  assert.equal(menuA.body.snapshot.products[0].availableQuantity, 5);
  assert.equal(menuA.body.snapshot.policy.delivery.radiusMeters, 5000);

  const makeOrder = (merchant, items) => ({
    schemaVersion: 1,
    currency: "ARS",
    customer: { name: "Cliente Piloto", phone: "1112345678" },
    fulfillment: {
      type: "DELIVERY",
      address: "Domicilio ficticio",
      location: { latitude: -34.6037, longitude: -58.3816 },
    },
    items,
    deliveryFeeMinor: 500,
    paymentMethod: "OTHER",
  });
  const coffee = (quantity) => ({
    productRef: "coffee:1",
    name: "Café ficticio",
    quantity,
    unitPriceMinor: 2000,
  });

  // Quantities are aggregated by ref within one request (two lines cannot evade stock).
  const oversell = await shopRequest(provisioned[0], "/api/checkout", {
    method: "POST",
    key: "pilot-oversell-0001",
    body: makeOrder(provisioned[0], [coffee(3), coffee(3)]),
  });
  assert.equal(
    oversell.status,
    409,
    "six requested units exceed the published five-unit availability",
  );

  // Concurrent identical retries must converge on one order; independent orders remain unreserved requests.
  const sameKey = "pilot-replay-key-0001";
  const replayPayload = makeOrder(provisioned[0], [coffee(1)]);
  const [first, replay] = await Promise.all([
    shopRequest(provisioned[0], "/api/checkout", {
      method: "POST",
      key: sameKey,
      body: replayPayload,
    }),
    shopRequest(provisioned[0], "/api/checkout", {
      method: "POST",
      key: sameKey,
      body: replayPayload,
    }),
  ]);
  assert.deepEqual([first.status, replay.status].sort(), [200, 201]);
  assert.equal(first.body.order.id, replay.body.order.id);
  assert.equal(
    first.body.order.submission.deliveryFeeMinor,
    500,
    "delivery fee matches policy.baseFeeMinor",
  );

  const burst = await Promise.all(
    Array.from({ length: 18 }, (_, i) =>
      shopRequest(provisioned[0], "/api/checkout", {
        method: "POST",
        key: `pilot-burst-${String(i).padStart(4, "0")}`,
        body: makeOrder(provisioned[0], [coffee(1)]),
      }),
    ),
  );
  assert.ok(
    burst.every((result) => result.status === 201),
    "availability represents a request limit, not a reservation",
  );

  const crossTenant = await shopRequest(provisioned[1], "/api/checkout", {
    method: "POST",
    key: "pilot-cross-tenant-01",
    body: makeOrder(provisioned[1], [coffee(1)]),
  });
  assert.equal(
    crossTenant.status,
    409,
    "same productRef in another tenant cannot reuse the first tenant's price/name",
  );
  const bOwnOrder = await shopRequest(provisioned[1], "/api/checkout", {
    method: "POST",
    key: "pilot-bistro-order-01",
    body: makeOrder(provisioned[1], [
      {
        productRef: "coffee:1",
        name: "Café del Bistró QA",
        quantity: 1,
        unitPriceMinor: 2600,
      },
    ]),
  });
  assert.equal(bOwnOrder.status, 201);

  const [ordersA, ordersB] = await Promise.all(
    provisioned.map((merchant) =>
      api("GET", "/v1/web-orders", {
        bearer: merchant.receiveToken,
        headers: { "x-pos-installation": merchant.installationId },
      }),
    ),
  );
  assert.equal(ordersA.status, 200);
  assert.equal(ordersB.status, 200);
  assert.equal(
    ordersA.body.orders.length,
    19,
    "one replayed order plus eighteen requests; rejected oversell is absent",
  );
  assert.equal(
    ordersB.body.orders.length,
    1,
    "tenant B sees only its own order",
  );
  const [shop, other] = provisioned;
  const checkout = (body, key = "delivery-validation-001") =>
    shopRequest(shop, "/api/checkout", { method: "POST", body, key });
  const order = makeOrder(shop, [coffee(1)]);
  assert.equal((await checkout({ ...order, deliveryFeeMinor: 0 })).status, 409);
  assert.equal(
    (
      await checkout({
        ...order,
        fulfillment: { ...order.fulfillment, location: undefined },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await checkout({
        ...order,
        fulfillment: {
          ...order.fulfillment,
          location: { latitude: 0, longitude: 0 },
        },
      })
    ).status,
    409,
  );
  const tracking = first.body.trackingToken;
  const track = (tenant) =>
    shopRequest(tenant, "/api/order-status", { tracking });
  assert.deepEqual((await track(shop)).body, {
    status: "PENDING",
    totalMinor: null,
  });
  assert.equal((await track(other)).status, 404);
  const fromPOS = (tenant, method, path, body) =>
    api(method, path, {
      bearer: tenant.receiveToken,
      body,
      headers: {
        "x-pos-installation": tenant.installationId,
        "x-expected-store-id": tenant.storeId,
      },
    });
  const id = first.body.order.id;
  assert.equal(
    (await fromPOS(shop, "POST", "/v1/web-orders/" + id + "/received")).status,
    200,
  );
  assert.equal((await track(shop)).body.status, "RECEIVED");
  const confirm = [{ id, status: "CONFIRMED", totalMinor: 2700 }];
  const decisions = "/v1/web-orders/decisions";
  assert.equal((await fromPOS(other, "POST", decisions, confirm)).status, 409);
  assert.equal((await fromPOS(shop, "POST", decisions, confirm)).status, 200);
  assert.deepEqual((await fromPOS(shop, "POST", decisions, confirm)).body, {
    ids: [id],
  });
  assert.equal(
    (await fromPOS(shop, "POST", decisions, [{ id, status: "REJECTED" }]))
      .status,
    409,
  );
  assert.deepEqual((await track(shop)).body, {
    status: "CONFIRMED",
    totalMinor: 2700,
  });
  const paused = structuredClone(menuA.body.snapshot);
  paused.policy.paused = true;
  assert.equal(
    (await fromPOS(shop, "PUT", "/v1/web-catalog", paused)).status,
    200,
  );
  const changed = await refresh(shop);
  assert.equal(changed.status, 200);
  assert.notEqual(changed.tag, menuA.tag);
  assert.equal(changed.body.accepting, false);
  assert.equal((await checkout(order)).status, 409);
  assert.equal(
    (await checkout(replayPayload, sameKey)).status,
    200,
    "lost response is recoverable even after the shop pauses",
  );
  assert.equal((await shopRequest(other, "/api/catalog")).body.accepting, true);
});
