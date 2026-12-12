// Local only. No remote argument, customer file or deployment configuration.
// The server runs separately: its memory/CPU exclude the simulated visitors.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { issueWebSiteTicket } from "@gastronomy/web-orders/provision";
import { createOrdersServer } from "../dist/server.js";

const loopback = "127.0.0.1";
const host = "carta-piloto.pilot.test";
const installationId = "demo-pos-piloto";
const count = 100;

async function serve() {
  const root = await mkdtemp(join(tmpdir(), "dng-pilot-metrics-"));
  try {
    const secret = randomBytes(32).toString("hex");
    const service = createOrdersServer({
      dbPath: join(root, "orders.sqlite"),
      stores: [],
      provisioning: { secret, baseDomain: "pilot.test" },
    });
    try {
      service.server.listen(0, loopback);
      await once(service.server, "listening");
      const ticket = issueWebSiteTicket(
        {
          licenseId: "demo-piloto",
          installationId,
          businessName: "Café ficticio · Piloto",
        },
        secret,
      );
      process.send({ port: service.server.address().port, ticket });
      let start = process.cpuUsage();
      while (process.connected) {
        const task = await new Promise((resolve) => {
          function finish(message) {
            process.off("message", finish);
            process.off("disconnect", disconnected);
            resolve(message);
          }
          function disconnected() {
            finish("stop");
          }
          process.once("message", finish);
          process.once("disconnect", disconnected);
        });
        if (task === "stop") break;
        const { user, system } = process.cpuUsage(start);
        const files = await readdir(root);
        const bytes = await Promise.all(
          files.map(async (f) => (await stat(join(root, f))).size),
        );
        process.send({
          cpuMs: (user + system) / 1000,
          peakMiB: Math.ceil(process.resourceUsage().maxRSS / 1024),
          sqliteKiB: Math.ceil(bytes.reduce((a, b) => a + b, 0) / 1024),
        });
        start = process.cpuUsage();
      }
    } finally {
      await service.close();
    }
  } finally {
    if (process.connected) process.disconnect();
    await rm(root, { recursive: true, force: true });
  }
}

async function measure() {
  const worker = fork(new URL(import.meta.url), ["--worker"], {
    env: {
      SystemRoot: process.env.SystemRoot,
      TEMP: tmpdir(),
      TMP: tmpdir(),
      TMPDIR: tmpdir(),
    },
  });
  const receive = () =>
    new Promise((resolve, reject) => {
      function cleanup() {
        worker.off("exit", exit);
        worker.off("message", msg);
      }
      function exit(code) {
        cleanup();
        reject(new Error("Pilot server exited: " + code));
      }
      function msg(message) {
        cleanup();
        resolve(message);
      }
      worker.once("exit", exit).once("message", msg);
    });
  try {
    const { port, ticket } = await receive();
    const metrics = async () => {
      const pending = receive();
      worker.send("sample");
      return pending;
    };
    let stats = [];
    async function call(
      path,
      { headers = {}, body, method = "GET", expected = 200 } = {},
    ) {
      const started = performance.now();
      const req = request({
        hostname: loopback,
        port,
        path,
        method,
        signal: AbortSignal.timeout(10000),
        headers: {
          host: path.startsWith("/v1/") ? loopback : host,
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers,
        },
      });
      const pending = once(req, "response");
      req.end(body ? JSON.stringify(body) : undefined);
      const [res] = await pending;
      const chunks = [];
      for await (const chunk of res) chunks.push(chunk);
      const response = Buffer.concat(chunks);
      assert.equal(
        res.statusCode,
        expected,
        method + " " + path + " returned " + res.statusCode,
      );
      stats.push({
        path,
        bytes: response.length,
        tag: res.headers.etag,
        ms: performance.now() - started,
      });
      if (expected === 304) {
        assert.equal(response.length, 0);
        return;
      }
      return path === "/" ? response.toString() : JSON.parse(response);
    }
    const shop = await call("/v1/web-sites", {
      method: "POST",
      headers: { authorization: "Bearer " + ticket },
      body: { slug: "carta-piloto", whatsappNumber: "5491100000000" },
      expected: 201,
    });
    const posHeaders = {
      authorization: "Bearer " + shop.receiveToken,
      "x-expected-store-id": shop.storeId,
      "x-pos-installation": installationId,
    };
    const products = Array.from({ length: count }, (_, i) => ({
      productRef: "p" + i,
      name: "Producto ficticio " + i,
      category: "Grupo " + Math.floor(i / 10),
      availableQuantity: 100,
      takeawayPriceMinor: 800000,
      deliveryPriceMinor: 900000,
    }));
    const origin = { latitude: -34.6037, longitude: -58.3816 };
    const policy = {
      paused: false,
      pauseOffline: true,
      weeklyHours: [],
      upsells: [{ category: "Grupo 0", productRefs: ["p21", "p45"] }],
      delivery: {
        ...origin,
        radiusMeters: 5000,
        includedMeters: 1000,
        perKmMinor: 50000,
        baseFeeMinor: 150000,
        minimumMinor: 100000,
        freeFromMinor: null,
      },
    };
    await call("/v1/web-catalog", {
      method: "PUT",
      headers: posHeaders,
      body: { products, policy },
    });
    const catalog = await call("/api/catalog");
    assert.equal(catalog.snapshot.products.length, count);
    const menuBytes = stats.at(-1).bytes;
    const tag = stats.at(-1).tag;
    assert.ok(tag);
    console.log(
      "Local only | products=" +
        count +
        " | no photos or TLS | catalog bytes=" +
        menuBytes +
        " | 10 visible tabs, full polls without validators per hour (bytes)=" +
        menuBytes * 800,
    );
    await metrics();
    async function run(label, n, action) {
      stats = [];
      const results = await Promise.all(
        Array.from({ length: n }, (_, i) => action(i)),
      );
      const counters = await metrics();
      stats.sort((a, b) => a.ms - b.ms);
      console.log(
        label,
        JSON.stringify({
          requests: stats.length,
          bodyBytes: stats.reduce((sum, item) => sum + item.bytes, 0),
          p95ms: +stats[Math.ceil(stats.length * 0.95) - 1].ms.toFixed(1),
          ...counters,
        }),
      );
      return results;
    }
    for (const n of [1, 10, 50])
      await run("open-" + n, n, async () => {
        assert.match(await call("/"), /carta/i);
        assert.equal((await call("/api/catalog")).accepting, true);
      });
    await run("unchanged-50", 50, () =>
      call("/api/catalog", {
        headers: { "if-none-match": tag },
        expected: 304,
      }),
    );
    const orders = await run("checkout-10", 10, async () =>
      call("/api/checkout", {
        method: "POST",
        expected: 201,
        headers: { origin: "https://" + host, "idempotency-key": randomUUID() },
        body: {
          schemaVersion: 1,
          currency: "ARS",
          customer: { name: "Cliente ficticio", phone: "1100000000" },
          fulfillment: {
            type: "DELIVERY",
            address: "Destino ficticio",
            location: origin,
          },
          items: [
            {
              productRef: "p0",
              name: products[0].name,
              quantity: 1,
              unitPriceMinor: 900000,
            },
          ],
          deliveryFeeMinor: 150000,
          paymentMethod: "OTHER",
        },
      }),
    );
    assert.equal(new Set(orders.map((o) => o.trackingToken)).size, 10);
    await run("tracking-10", 10, async (i) =>
      assert.equal(
        (
          await call("/api/order-status", {
            headers: { "x-order-tracking": orders[i].trackingToken },
          })
        ).status,
        "PENDING",
      ),
    );
    const inbox = await call("/v1/web-orders", { headers: posHeaders });
    assert.equal(inbox.orders.length, 10);
    console.log("PASS: 10 unique pilot orders, POS inbox=10");
  } finally {
    if (worker.connected) {
      const exited = once(worker, "exit");
      worker.send("stop");
      assert.equal((await exited)[0], 0);
    }
  }
}
if (process.argv[2] === "--worker" && process.send) await serve();
else await measure();
