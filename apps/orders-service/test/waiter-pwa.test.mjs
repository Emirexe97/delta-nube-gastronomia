import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Script } from "node:vm";
import { createOrdersServer } from "../dist/server.js";

async function freePort() {
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve, reject) => probe.close(e => e ? reject(e) : resolve()));
  return port;
}

test("public waiter PWA resources are valid, bounded and independent of sessions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "waiter-pwa-"));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const service = createOrdersServer({
    dbPath: join(dir, "orders.sqlite"), stores: [],
    waiterProvisionSecret: "x".repeat(32), waiterPublicBaseUrl: base + "/",
  });
  await new Promise(resolve => service.server.listen(port, "127.0.0.1", resolve));
  try {
    const manifestResponse = await fetch(base + "/waiter/manifest.webmanifest");
    assert.equal(manifestResponse.status, 200);
    assert.match(manifestResponse.headers.get("content-type"), /^application\/manifest\+json/);
    const manifest = await manifestResponse.json();
    assert.equal(manifest.start_url, "/waiter");
    assert.equal(manifest.scope, "/waiter");
    assert.equal(manifest.display, "standalone");
    assert.ok(manifest.icons.some(i => i.purpose === "maskable"));
    for (const icon of [...manifest.icons, { src: "/waiter/icon-180.png", sizes: "180x180" }]) {
      const response = await fetch(base + icon.src);
      assert.equal(response.headers.get("content-type"), "image/png");
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      const [width, height] = icon.sizes.split("x").map(Number);
      assert.equal(bytes.readUInt32BE(16), width);
      assert.equal(bytes.readUInt32BE(20), height);
    }
    const worker = await fetch(base + "/waiter/sw.js");
    assert.equal(worker.headers.get("service-worker-allowed"), "/waiter");
    assert.equal(worker.headers.get("cache-control"), "no-cache");
    assert.equal(worker.headers.get("set-cookie"), null);
    const source = await worker.text();
    new Script(source); // Catch syntax errors before browser registration.
    assert.doesNotMatch(source, /skipWaiting\s*\(/);
    assert.equal((await fetch(base + "/waiter/sw.js?challenge=secret")).status, 404);
    assert.equal((await fetch(base + "/waiter/sw.js", { method: "POST" })).status, 404);
    assert.equal((await fetch(base + "/waiter/icon-192.png", { method: "HEAD" })).status, 200);
    assert.equal((await fetch(base + "/cashier")).headers.get("service-worker-allowed"), null);
    assert.equal((await fetch(base + "/v1/waiter/session")).headers.get("cache-control"), "no-store");
  } finally {
    await service.close();
    await rm(dir, { recursive: true, force: true });
  }
});
