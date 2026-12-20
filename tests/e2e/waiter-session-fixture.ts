import { createServer, type ServerResponse } from "node:http";
import { once } from "node:events";

type Rpc = { method: string; params?: Record<string, unknown> };
type Mode = "normal" | "offline-once" | "unauthorized" | "closed" | "infra-unauthorized-once" | "stale-bearer"
  | "hang" | "lookup404" | "partial" | "revoked";

// Use an actual HTTP origin: the browser, not Playwright route interception,
// must store Set-Cookie and send the HttpOnly cookie on subsequent requests.
export async function fixture(state: ReturnType<typeof sampleState>) {
  const { waiterHtml } = await import("../../apps/orders-service/dist/waiter-page.js");
  const calls: Rpc[] = [];
  const pairSubmits: { tenantId: string; terminalId: string; challengeId: string; pin: string }[] = [];
  let pairMode: "success" | "invalid" = "success";
  const authEvidence: string[] = [], sessionCalls: string[] = [];
  const authModes: Mode[] = ["normal"];
  let offlineConsumed = false, infraUnauthorizedConsumed = false;
  let stalled: ServerResponse | undefined;
  const tableDetail = { tableId: "table-owned", orderId: "order-1", items: [], canPrint: true, canReprint: false };
  const cookie = "waiter_session=" + "A".repeat(48);
  function release() {
    if (stalled && !stalled.destroyed) {
      stalled.writeHead(401, { "Content-Type": "application/json" });
      stalled.end(JSON.stringify({ error: "session_revoked" }));
    }
    stalled = undefined;
  }
  const server = createServer(async (req, res) => {
    const path = req.url ?? "", mode = authModes.at(-1);
    if (path === "/waiter") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(waiterHtml);
    }
    const json = (data: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data));
    };
    const hasCookie = req.headers.cookie?.includes(cookie);
    const credential = req.headers.authorization?.startsWith("Bearer ") ? "bearer" : hasCookie ? "cookie" : null;
    const readBody = async () => {
      let raw = ""; for await (const chunk of req) raw += chunk;
      return JSON.parse(raw);
    };
    if (path === "/v1/waiter/pair" && req.method === "POST") {
      pairSubmits.push(await readBody()); return json({ requestId: "pair-" + pairSubmits.length }, 202);
    }
    if (path.startsWith("/v1/waiter/pair/") && req.method === "GET") {
      if (pairMode === "invalid") return json({ status: "failed", error: { code: "invalid_pin", message: "El PIN del mozo es incorrecto." } });
      res.setHeader("Set-Cookie", cookie + "; Path=/v1/waiter; HttpOnly; SameSite=Strict");
      return json({ status: "completed", result: { sessionToken: "test-token" } });
    }
    if (path === "/v1/waiter/session") {
      if (!hasCookie) return json({ error: "unauthorized", sessionStatus: "missing" }, 401);
      sessionCalls.push(credential!);
      if (mode === "lookup404") { res.writeHead(404); return res.end("upstream not found"); }
      return json({ tenantId: "test-tenant", terminalId: "test-terminal", cashSessionId: state.cashSessionId });
    }
    if (!credential) return json({ error: "unauthorized", sessionStatus: "missing" }, 401);
    authEvidence.push(credential);
    if (path === "/v1/waiter/rpc" && req.method === "POST") {
      const call: Rpc = await readBody();
      calls.push(call);
      if (mode === "stale-bearer" && credential === "bearer") return json({ error: "unauthorized" }, 401);
      if (call.method === "waiter.getState") {
        if (mode === "hang") { stalled = res; return; }
        if (mode === "revoked" || mode === "unauthorized") return json({ error: mode === "revoked" ? "session_revoked" : "unauthorized" }, 401);
        if (mode === "offline-once" && !offlineConsumed) { offlineConsumed = true; return json({ error: "offline" }, 503); }
        if (mode === "infra-unauthorized-once" && !infraUnauthorizedConsumed) {
          infraUnauthorizedConsumed = true; res.writeHead(401, { "content-type": "text/plain" }); return res.end("upstream unavailable");
        }
      } else if (call.method !== "waiter.getTable") return json({ error: "unexpected_rpc" }, 500);
      return json({ requestId: "r" + calls.length }, 202);
    }
    if (path.startsWith("/v1/waiter/requests/") && req.method === "GET") {
      const id = path.split("/").at(-1) ?? "", call = calls[Number(id.slice(1)) - 1];
      if (!call) return json({ error: "not_found" }, 404);
      if (call.method === "waiter.getTable") return json({ status: "completed", result: tableDetail });
      const result = mode === "closed" ? { ...state, cashSessionId: "cash-closed" } : mode === "partial" ? { ...state, waiter: {} } : state;
      return json({ status: "completed", result });
    }
    return json({ error: "unexpected_request" }, 500);
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  return { origin: "http://127.0.0.1:" + address.port, server, release, calls, authModes, authEvidence, sessionCalls, pairSubmits,
    setPairMode: (mode: "success" | "invalid") => { pairMode = mode; } };
}

export const sampleState = () => ({
  serverNow: new Date().toISOString(), cashSessionId: "cash", validUntil: "CASH_CLOSE",
  waiter: { id: "waiter-1", name: "Ana" }, waiterTableWorkflow: true,
  tables: [
    { id: "table-owned", number: 4, name: "Mesa 4", openOrderId: "order-1", servedByMe: true },
    { id: "table-other", number: 5, name: "Mesa 5", openOrderId: "order-2", servedByMe: false },
  ],
  menu: { categories: [{ id: "food", name: "Comidas" }], products: [{ id: "dish", name: "Milanesa", categoryId: "food" }] },
});
