import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { createWaiterRelay } from "../../apps/desktop-shell/src/waiter-relay";

const secret = () => randomBytes(32).toString("base64url");

export async function waiterBrowserRelayLab() {
  const { WaiterRelay } = await import("../../apps/orders-service/dist/waiter-relay.js");
  const { waiterHtml } = await import("../../apps/orders-service/dist/waiter-page.js");
  const { handleWaiterPwa } = await import("../../apps/orders-service/dist/waiter-pwa.js");
  const config = { origin: "", installation: "terminal01", storeId: "shop", token: secret() };
  const sessionToken = secret();
  let relay: InstanceType<typeof WaiterRelay>;
  let skew = 0, pairs = 0, stateReads = 0, beats = 0;
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, config.origin);
      if (await relay.handle(req, res, url.pathname, req.method!)) return;
      if (handleWaiterPwa(req, res, url, config.origin, waiterHtml)) return;
      res.writeHead(404).end();
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  config.origin = "http://127.0.0.1:" + address.port;
  relay = new WaiterRelay(key => key === config.token
    ? { storeId: "shop", role: "receive", receiveInstallationId: config.installation } : undefined,
    config.origin, waiterHtml);
  const connector = createWaiterRelay({
    config: () => config, cashSessionId: () => "cash", now: () => Date.now() + skew,
    process: async req => {
      const serverNow = new Date(Date.now() + skew).toISOString();
      if (req.method === "waiter.pair") {
        pairs++;
        return { sessionToken, expiresAt: null, validUntil: "CASH_CLOSE", cashSessionId: "cash" };
      }
      if (req.method === "waiter.getState") {
        stateReads++;
        return { serverNow, expiresAt: null, validUntil: "CASH_CLOSE", cashSessionId: "cash",
          waiter: { id: "waiter-1", name: "Ana" }, waiterTableWorkflow: true, waiterHeartbeat: true,
          tables: [{ id: "table-1", number: 4, name: "Mesa 4", servedByMe: true }],
          menu: { categories: [], products: [] } };
      }
      if (req.method === "waiter.heartbeat") {
        beats++;
        return { serverNow, waiterId: "waiter-1", cashSessionId: "cash" };
      }
      throw new Error("Unexpected RPC: " + req.method);
    },
  });
  const timer = setInterval(() => void connector.tick(), 150);
  return {
    origin: config.origin,
    setSkew: (ms: number) => { skew = ms; },
    stats: () => ({ pairs, stateReads, beats, failed: connector.diagnostics().failed }),
    invite: () => connector.invite(secret()),
    async close() {
      clearInterval(timer); relay.close(); server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}
