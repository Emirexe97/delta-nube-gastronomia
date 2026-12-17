import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueWebSiteTicket } from "@gastronomy/web-orders/provision";
import { createOrdersServer } from "../dist/server.js";

test("wildcard: signed signup immediately serves only its own shop, never platform hosts", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orders-domains-"));
  const secret = randomBytes(32).toString("hex");
  const baseDomain = "deltanubeweb.com";
  const service = createOrdersServer({
    dbPath: join(dir, "orders.sqlite"),
    stores: [],
    provisioning: { secret, baseDomain, reservedSlugs: ["Servicio-Extra"] },
  });
  t.after(async () => {
    await service.close();
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise((resolve) => service.server.listen(0, "127.0.0.1", resolve));
  const port = service.server.address().port;
  // Only the Host header varies. Never resolve or send a ticket to a live domain.
  const visit = (slug, path = "/") =>
    new Promise((resolve, reject) => {
      get(
        { hostname: "127.0.0.1", port, path, headers: { host: slug + "." + baseDomain } },
        (res) => {
          res.setEncoding("utf8");
          let body = "";
          res.on("data", (part) => {
            body += part;
          });
          res.on("end", () => resolve({ status: res.statusCode, body }));
          res.on("error", reject);
        },
      ).on("error", reject);
    });
  const register = (slug, id) => {
    const ticket = issueWebSiteTicket(
      {
        licenseId: "license-" + id,
        installationId: "device-" + id,
        businessName: "Restaurante " + id,
      },
      secret,
    );
    return fetch("http://127.0.0.1:" + port + "/v1/web-sites", {
      method: "POST",
      redirect: "error",
      headers: { authorization: "Bearer " + ticket, "content-type": "application/json" },
      body: JSON.stringify({ slug, whatsappNumber: "5491100000000" }),
    });
  };
  for (const name of [
    "actualizaciones",
    "POS",
    "almacen-piloto",
    "autodiscover",
    "autoconfig",
    "send",
    "gastronomia",
    "pedidos",
    "servicio-extra",
  ]) {
    assert.equal((await register(name, "A")).status, 409, name);
  }
  for (const [slug, id] of [
    ["cafe-delta", "A"],
    ["otro-cafe", "B"],
  ]) {
    assert.equal((await visit(slug)).status, 404);
    const response = await register(slug, id);
    assert.equal(response.status, 201);
    assert.equal((await response.json()).url, "https://" + slug + "." + baseDomain);
    const home = await visit(slug);
    assert.equal(home.status, 200);
    assert.ok(home.body.includes("Restaurante " + id));
    assert.equal((await visit(slug, "/v1/web-catalog")).status, 404);
    assert.equal((await visit(slug, "/health")).status, 404);
  }
  assert.equal((await register("cafe-delta", "C")).status, 409);
  assert.equal((await visit("cafe-delta")).body.includes("Restaurante B"), false);
  assert.equal((await visit("inexistente", "/api/catalog")).status, 404);
  assert.equal((await visit("otra.cafe-delta")).status, 404);
});
