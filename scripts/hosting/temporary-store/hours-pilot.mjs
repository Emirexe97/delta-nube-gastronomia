// One short-lived, synthetic shop. The only public listener is the optional
// HTTPS tunnel to this allowlist, never to the actual orders API.
import { createServer, request } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream";
import { createOrdersServer } from "../../../apps/orders-service/dist/server.js";
import { issueWebSiteTicket } from "../../../packages/web-orders/dist/provision.js";

const token = () => randomBytes(32).toString("base64url");
const loopback = "127.0.0.1";
const base = "hours.test";
const shop = "cafe." + base;
const listen = async (server) => {
  server.listen(0, loopback);
  await once(server, "listening");
  return server.address().port;
};

async function quickOrigin(child) {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error("No se pudo iniciar el túnel temporal de la tienda."));
    const timer = setTimeout(fail, 40000);
    child.on("error", fail);
    child.once("exit", () => {
      clearTimeout(timer);
      fail();
    });
    const scan = (stream) => {
      let tail = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        const lines = (tail + chunk).split("\n");
        tail = lines.pop().slice(-8192);
        for (const line of lines) {
          let event;
          try {
            event = JSON.parse(line);
          } catch {
            continue;
          }
          if (event?.type !== "run.localhost.tunnel.registered") continue;
          if (!/^[a-z0-9-]+\.app\.lhr\.life$/.test(event.subject)) return fail();
          clearTimeout(timer);
          resolve("https://" + event.subject);
        }
      });
    };
    scan(child.stdout);
    scan(child.stderr);
  });
}

export async function startHoursPilot(mode) {
  if (mode !== "local" && mode !== "https") throw new Error("Piloto no habilitado.");
  const dir = await mkdtemp(join(tmpdir(), "dng-hours-service-"));
  const secret = token(),
    buyer = token(),
    marker = randomUUID(),
    installationId = randomUUID();
  const events = [];
  let service, edge, tunnel, deadline;
  const close = async () => {
    clearTimeout(deadline);
    if (tunnel?.pid && tunnel.exitCode === null && tunnel.signalCode === null) {
      const ended = once(tunnel, "exit");
      tunnel.kill();
      await ended;
    }
    if (edge?.listening) {
      const stopped = once(edge, "close");
      edge.close();
      edge.closeAllConnections();
      await stopped;
    }
    if (service) await service.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 4 });
  };

  try {
    service = createOrdersServer({
      dbPath: join(dir, "pilot.sqlite"),
      stores: [],
      provisioning: { secret, baseDomain: base },
    });
    const port = await listen(service.server);
    const ticket = issueWebSiteTicket(
      {
        licenseId: randomUUID(),
        installationId,
        businessName: "Café Piloto · Solo pruebas",
      },
      secret,
    );
    const registration = await fetch("http://127.0.0.1:" + port + "/v1/web-sites", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: { "content-type": "application/json", authorization: "Bearer " + ticket },
      body: JSON.stringify({ slug: "cafe", whatsappNumber: "5491100000000" }),
    });
    if (registration.status !== 201) throw new Error("Falló el alta local de la tienda ficticia.");
    const { storeId, receiveToken } = await registration.json();
    if (!storeId || !receiveToken) throw new Error("Alta incompleta.");
    let origin;
    const until = Date.now() + 10 * 60_000;
    edge = createServer((req, res) => {
      const reject = (status) => {
        res.writeHead(status);
        res.end();
      };
      res.setHeader("x-robots-tag", "noindex, nofollow");
      res.setHeader("cache-control", "private, no-store");
      if (!origin || Date.now() >= until) return reject(410);
      if (req.headers.host !== new URL(origin).host) return reject(403);
      const path = req.url,
        method = req.method;
      if (method === "GET" && path === "/health") return res.end(marker);
      const read = method === "GET" && (path === "/" || path === "/api/catalog");
      const checkout = method === "POST" && path === "/api/checkout";
      const publish = method === "PUT" && path === "/v1/web-catalog";
      const list = method === "GET" && /^\/v1\/web-orders\?after=\d+&limit=\d+$/.test(path);
      const ack = method === "POST" && /^\/v1\/web-orders\/[a-f0-9-]{36}\/received$/.test(path);
      if (!read && !checkout && !publish && !list && !ack) return reject(404);
      if (checkout && (req.headers["x-pilot-buyer"] !== buyer || req.headers.origin !== origin))
        return reject(403);
      if (
        (publish || list || ack) &&
        (req.headers.authorization !== "Bearer " + receiveToken ||
          req.headers["x-pos-installation"] !== installationId ||
          req.headers.origin)
      )
        return reject(403);
      // One disposable HTTPS origin represents the shop and the POS API. The
      // upstream server still performs its normal host, credential and policy checks.
      const headers = { host: read || checkout ? shop : "pedidos." + base };
      for (const name of [
        "content-type",
        "content-encoding",
        "if-none-match",
        "idempotency-key",
        "x-pos-installation",
        "x-expected-store-id",
        "authorization",
      ]) {
        if (req.headers[name] && !(read && name === "authorization"))
          headers[name] = req.headers[name];
      }
      if (checkout) headers.origin = "https://" + shop;
      const upstream = request(
        { hostname: loopback, port, path, method, headers, signal: AbortSignal.timeout(12000) },
        (response) => {
          const code = response.statusCode;
          if (publish || checkout || ack)
            events.push({ action: publish ? "publish" : checkout ? "checkout" : "ack", code });
          const selected = {};
          for (const key of [
            "content-type",
            "content-security-policy",
            "etag",
            "referrer-policy",
            "x-content-type-options",
          ])
            if (response.headers[key]) selected[key] = response.headers[key];
          // Compress only the HTML on the temporary connection, not the POS API.
          const gzip = path === "/" && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
          if (gzip) selected["content-encoding"] = "gzip";
          res.writeHead(code, selected);
          pipeline(gzip ? [response, createGzip(), res] : [response, res], (error) => {
            if (error) res.destroy();
          });
        },
      );
      upstream.on("error", () => (res.headersSent ? res.destroy() : reject(502)));
      req.on("aborted", () => upstream.destroy());
      req.pipe(upstream);
    });
    const edgePort = await listen(edge);
    const local = "http://127.0.0.1:" + edgePort;
    if (mode === "https") {
      // Anonymous disposable endpoint. Use no SSH config, keys, agent or persistent trust.
      // ED25519 fingerprint verified against https://localhost.run/docs/security
      await writeFile(
        join(dir, "known_hosts"),
        "localhost.run ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILVqOuSMnyeGDVO1lG6EaG5In/dXABCchhmHKkuRU2s9\n",
      );
      tunnel = spawn(
        "ssh",
        [
          "-T",
          "-F",
          "none",
          "-o",
          "BatchMode=yes",
          "-o",
          "PubkeyAuthentication=no",
          "-o",
          "IdentityAgent=none",
          "-o",
          "ForwardAgent=no",
          "-o",
          "ConnectTimeout=12",
          "-o",
          "StrictHostKeyChecking=yes",
          "-o",
          "HostKeyAlgorithms=ssh-ed25519",
          "-o",
          "GlobalKnownHostsFile=none",
          "-o",
          "UserKnownHostsFile=known_hosts",
          "-o",
          "ExitOnForwardFailure=yes",
          "-o",
          "ServerAliveInterval=20",
          "-o",
          "ServerAliveCountMax=2",
          "-R",
          "80:127.0.0.1:" + edgePort,
          "nokey@localhost.run",
          "--",
          "--output",
          "json",
        ],
        {
          cwd: dir,
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
          env: {
            PATH: process.env.PATH,
            SystemRoot: process.env.SystemRoot,
            ProgramData: process.env.ProgramData,
            HOME: dir,
            USERPROFILE: dir,
            TEMP: dir,
            TMP: dir,
          },
        },
      );
      deadline = setTimeout(() => {
        if (tunnel.exitCode === null) tunnel.kill();
      }, 10 * 60_000);
      origin = await quickOrigin(tunnel);
      console.log("URL temporal, pendiente de verificación:", origin);
      await sleep(2000);
    } else origin = local;
    let previous;
    const readyBy = Date.now() + (mode === "https" ? 165_000 : 5_000);
    while (Date.now() < readyBy) {
      if (tunnel && (tunnel.exitCode !== null || tunnel.signalCode !== null))
        throw new Error("Túnel cerrado.");
      let error;
      const health = await fetch(origin + "/health", {
        redirect: "error",
        signal: AbortSignal.timeout(3500),
      }).catch((e) => {
        error = e.cause?.code ?? e.name;
        return null;
      });
      if (health?.ok && (await health.text()) === marker) {
        return { origin, storeId, installationId, receiveToken, buyer, events, close };
      }
      if (health?.ok) throw new Error("El marcador del piloto no coincide. No se conectó la caja.");
      const state = health?.status ?? error;
      if (state !== previous) console.log("Comprobando origen temporal:", state);
      previous = state;
      await sleep(3000);
    }
    throw new Error("El origen del piloto no devolvió su identificador. No se conectó la caja.");
  } catch (error) {
    await close();
    throw error;
  }
}
