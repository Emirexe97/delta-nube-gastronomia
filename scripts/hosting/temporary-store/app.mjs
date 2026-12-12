// Disposable single-shop harness. No provisioning, real payment, SMS or WhatsApp.
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { resolve } from "node:path";
import { OrdersStore } from "./lib/store.js";
import { createTenantStorefront } from "./lib/tenant-storefront.js";
import cfg from "./pilot-config.js";

const local = process.env.DNG_PILOT_LOCAL === "1";
const port = Number(process.env.PORT || 3000);
const { storeId, installationId, receiveHash, buyerHash, expires } = cfg;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const store = new OrdersStore(":memory:", [
  {
    id: storeId,
    whatsappNumber: "5491100000000",
    receiveTokenHash: receiveHash,
    receiveInstallationId: installationId,
    sites: [{ id: "web", submitTokenHash: randomBytes(32).toString("hex") }],
  },
]);
const submit = store.submit.bind(store);
store.submit = (id, site, key, input, required) => {
  if (input.customer.name !== "Cliente Piloto" || input.customer.phone !== "1100000000")
    throw Object.assign(new Error(), { status: 400 });
  const result = submit(id, site, key, input, required);
  delete result.result.whatsappUrl;
  return result;
};
const tenant = createTenantStorefront({
  store,
  dbPath: resolve("unused"),
  hostSuffix: local ? "0.0.1" : "hostingersite.com",
  protocol: local ? "http" : "https",
  rateLimit: 120,
});
let activeHost;
function bind(host) {
  if (activeHost) return activeHost === host;
  store.db
    .prepare(
      "INSERT INTO tenant_sites (license_id,installation_id,store_id,slug,display_name,tagline,receive_hash,access_until) VALUES (?,?,?,?,?,?,?,?)",
    )
    .run(
      "pilot",
      installationId,
      storeId,
      host.split(".")[0],
      "Café Piloto",
      "Prueba sin cobro · Solo datos ficticios",
      receiveHash,
      new Date(expires).toISOString(),
    );
  activeHost = host;
  return true;
}

async function body(req, limit) {
  if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) throw new Error();
  const chunks = [];
  let bytes = 0;
  for await (const part of req) {
    if ((bytes += part.length) > limit) throw new Error();
    chunks.push(part);
  }
  const raw = Buffer.concat(chunks);
  return JSON.parse(
    (req.headers["content-encoding"] === "gzip" ? gunzipSync(raw, { maxOutputLength: limit }) : raw).toString(
      "utf8",
    ),
  );
}

createServer(async (req, res) => {
  res.setHeader("x-robots-tag", "noindex, nofollow");
  res.setHeader("cache-control", "private, no-store");
  const reply = (code, value) => {
    res.writeHead(code, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(value));
  };
  try {
    if (!(Date.now() < expires)) return reply(410);
    const host = (req.headers.host || "").toLowerCase();
    const url = new URL(req.url, "http://pilot.local");
    const path = url.pathname,
      method = req.method;
    if (url.origin !== "http://pilot.local") return reply(400);
    if (method === "GET" && path === "/health") return reply(200, { marker: cfg.marker });
    const allowed = local ? host === "127.0.0.1:" + port : /^[a-z0-9-]+\.hostingersite\.com$/.test(host);
    const cookie = /(?:^|;\s*)pilot=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || "");
    const buyer = cookie && hash(cookie[1]) === buyerHash;
    if (!buyer && path === "/" && (method === "GET" || method === "HEAD"))
      return reply(200, { status: "Piloto temporal privado" });
    if (!allowed) return reply(403);
    if (method === "POST" && path === "/pilot-access") {
      const { token } = await body(req, 512);
      if (typeof token !== "string" || hash(token) !== buyerHash || !bind(host)) return reply(403);
      res.setHeader(
        "set-cookie",
        "pilot=" + token + "; Path=/; SameSite=Strict; HttpOnly" + (local ? "" : "; Secure"),
      );
      return reply(204);
    }
    if (buyer && ["/", "/api/catalog", "/api/checkout", "/api/order-status"].includes(path)) {
      if (bind(host) && (await tenant.handle(req, res, host))) return;
      return reply(404);
    }
    const auth = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || "");
    if (
      !auth ||
      store.authenticate(auth[1])?.role !== "receive" ||
      req.headers["x-pos-installation"] !== installationId ||
      !bind(host)
    )
      return reply(403);
    if (method === "GET" && path === "/v1/web-orders") {
      const after = Number(url.searchParams.get("after") ?? 0),
        limit = Number(url.searchParams.get("limit") ?? 50);
      if (!Number.isSafeInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100)
        return reply(400);
      store.noteConnection(storeId);
      return reply(200, store.list(storeId, after, limit));
    }
    const ack = /^\/v1\/web-orders\/([a-f0-9-]{36})\/received$/.exec(path);
    if (method === "POST" && ack) {
      const order = store.acknowledge(storeId, ack[1]);
      return order ? reply(200, { order }) : reply(404);
    }
    if (req.headers["x-expected-store-id"] !== storeId) return reply(403);
    if (method === "PUT" && path === "/v1/web-catalog")
      return reply(200, store.publishCatalog(storeId, await body(req, 256 * 1024)));
    if (method === "POST" && path === "/v1/web-orders/decisions")
      return reply(200, { ids: store.recordDecisions(storeId, await body(req, 16384)) });
    return reply(404);
  } catch {
    if (!res.headersSent) reply(400);
    else res.end();
  }
}).listen(port, local ? "127.0.0.1" : "0.0.0.0");
