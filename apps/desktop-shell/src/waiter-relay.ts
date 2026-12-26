/** Outbound-only terminal connection. No POS listener, no receive credential in the QR. */
export type RelayRequest = {
  requestId: string;
  resumeOnly?: boolean;
  kind: "pair" | "rpc";
  method: string;
  params: Record<string, unknown>;
  sessionId?: string;
  expiresAt: string | number;
};
type Reply = { result: unknown } | { error: { code: string; message: string } };
const invitationPath = "/v1/waiter/invitations";
type Config = {
  origin: string;
  publicOrigin?: string;
  storeId: string;
  installation: string;
  token: string;
};

export function waiterRelayConfig(
  env: NodeJS.ProcessEnv,
  installation?: string,
): Config | null {
  try {
    const u = new URL(env.GASTRONOMY_WEB_ORDERS_URL ?? "");
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    if (
      u.username ||
      u.password ||
      u.hash ||
      u.search ||
      u.pathname !== "/" ||
      !(u.protocol === "https:" || (loopback && u.protocol === "http:"))
    )
      return null;
    const token = env.GASTRONOMY_WEB_ORDERS_TOKEN ?? "";
    const storeId = env.GASTRONOMY_WEB_ORDERS_STORE_ID ?? "";
    if (
      !/^[\w-]{43,128}$/.test(token) ||
      !/^[\w-]{1,64}$/.test(storeId) ||
      !installation ||
      !/^[\w-]{1,128}$/.test(installation)
    )
      return null;
    // Explicitly configured mobile entry point, never a URL supplied by the relay response.
    // Allows a private loopback connector plus a separate HTTPS ingress in a local pilot.
    const publicUrl = env.GASTRONOMY_WAITER_PUBLIC_URL;
    if (publicUrl) {
      const p = new URL(publicUrl);
      if (p.protocol !== "https:" || p.username || p.password || p.hash || p.search || p.pathname !== "/") return null;
      return { origin: u.origin, publicOrigin: p.origin, storeId, installation, token };
    }
    return { origin: u.origin, storeId, installation, token };
  } catch {
    return null;
  }
}

type Options = {
  config(): Config | null;
  /** null means the register is explicitly closed; undefined means scope is unavailable. */
  cashSessionId?(): string | null | undefined;
  process(request: RelayRequest): Promise<unknown>;
  fetch?: typeof fetch;
  /** Wall time for timestamps and legacy absolute expirations. */
  now?: () => number;
  /** Monotonic elapsed time in milliseconds; injectable for deterministic tests. */
  monotonicNow?: () => number;
};
// One counter per POS process, not per relay instance or shift. The wall-clock
// prefix avoids ordinary process-restart collisions; the server can return a
// higher floor after a clock rollback or restart.
let pollSequence = 0;
function nextPollSequence() {
  pollSequence = Math.max(pollSequence + 1, Date.now() * 1000);
  return pollSequence;
}
export function createWaiterRelay(options: Options) {
  const fetcher = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  // Changing the wall clock must never move a retry or extend an RPC.
  const elapsedNow = options.monotonicNow ?? (() => performance.now());
  let activeUntil = 0,
    running = false,
    epoch = 0,
    backoff = 0;
  let connectionError: string | null = null;
  // A QR or a linked device is not evidence of a successful terminal poll.
  const pollScope = (c: Config, cash: string | null | undefined) =>
    JSON.stringify([c.origin, c.storeId, c.installation, cash]);
  let poll: { scope: string; lastCheckedAt: string | null; failed: boolean } | null = null;
  // Retain completed responses until acknowledgement: never re-execute pairing or print on a lost ACK.
  const replies = new Map<string, { until: number; reply: Reply }>();
  async function request(config: Config, path: string, body?: unknown, extraHeaders: Record<string, string> = {}, timeoutMs = 5_000) {
    const res = await fetcher(new URL(path, config.origin), {
      method: body === undefined ? "GET" : "POST",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        authorization: "Bearer " + config.token,
        "x-pos-installation": config.installation,
        "x-expected-store-id": config.storeId,
        ...extraHeaders,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (res.status === 429 && path === invitationPath)
      throw new Error("Se solicitaron demasiados códigos QR. Esperá un minuto y volvé a intentar.");
    if (!res.ok)
      throw new Error(
        res.status === 401 || res.status === 403
          ? "El conector no está autorizado para esta caja."
          : "No se pudo conectar al servicio de mozos. Revisá Internet y la configuración del servicio.",
      );
    return res.status === 204 ? {} : await res.json();
  }
  return {
    configured: () => !!options.config(),
    connectionError: () => connectionError,
    diagnostics() {
      const config = options.config();
      const cash = options.cashSessionId?.();
      const observation = config && cash && poll?.scope === pollScope(config, cash) ? poll : null;
      return {
        configured: !!config, cashOpen: !!cash,
        lastCheckedAt: observation?.lastCheckedAt ?? null, failed: observation?.failed ?? false,
      };
    },
    reset() {
      ++epoch;
      poll = null;
      activeUntil = 0;
      backoff = 0;
      replies.clear();
      connectionError = null;
    },
    wake() {
      activeUntil = elapsedNow() + 18 * 60_000;
    },
    async invite(
      challengeId: string,
      mode: "WAITER" | "CASHIER" = "WAITER",
    ): Promise<{ url: string; expiresAt: string }> {
      const config = options.config();
      if (!config)
        throw new Error("Configurá el conector seguro de esta instalación.");
      const generation = epoch;
      const cash = options.cashSessionId?.();
      const checkShift = () => {
        if (generation !== epoch || cash !== options.cashSessionId?.())
          throw new Error("Cambió el turno o la conexión de la caja. Generá un QR nuevo.");
      };
      // Only retry an unpublished invitation. The relay keys it by challengeId
      // and the POS still enforces the original expiry and single use.
      let value;
      for (const timeoutMs of [5_000, 10_000]) {
        try {
          value = await request(config, invitationPath, { challengeId }, {}, timeoutMs);
          break;
        } catch (error) {
          if (!(error instanceof Error) || !["TimeoutError", "AbortError"].includes(error.name))
            throw error;
          checkShift();
        }
      }
      checkShift();
      if (value === undefined)
        throw new Error("El servicio tardó demasiado en responder. Revisá Internet en esta caja y volvé a intentar.");
      if (
        value?.challengeId !== challengeId ||
        !Number.isFinite(Date.parse(value.expiresAt))
      )
        throw new Error("El servicio devolvió una invitación inválida.");
      const url = new URL(mode === "CASHIER" ? "/cashier" : "/waiter", config.publicOrigin ?? config.origin);
      url.hash = new URLSearchParams({
        tenant: config.storeId,
        terminal: config.installation,
        challenge: challengeId,
      }).toString();
      activeUntil = elapsedNow() + 18 * 60_000;
      connectionError = null;
      backoff = 0;
      return {
        url: url.href,
        expiresAt: new Date(value.expiresAt).toISOString(),
      };
    },
    async tick() {
      const config = options.config(),
        generation = epoch;
      if (running || !config || elapsedNow() < backoff) return;
      running = true;
      let scope: string | undefined;
      try {
        const cashSessionId = options.cashSessionId?.();
        // Keep serving an open shift, even after 18 minutes or a PC restart.
        // The short tail also reports closure and drains already queued replies.
        if (cashSessionId) activeUntil = elapsedNow() + 120_000;
        if (elapsedNow() >= activeUntil) return;
        scope = pollScope(config, cashSessionId);
        for (const [id, v] of replies) if (v.until <= elapsedNow()) replies.delete(id);
        const sequence = nextPollSequence();
        // Anchor server TTLs to the start of this poll. Counting the whole
        // round trip is conservative: a slow response must not revive work
        // that may already have expired on the server.
        const pollStartedAt = elapsedNow();
        const pollWallTime = now();
        const { requests, pollSequenceFloor, serverNow } = await request(
          config,
          "/v1/waiter/terminal/requests",
          undefined,
          {
            "x-pos-poll-sequence": String(sequence),
            "x-pos-pair-resume": "v1",
            ...(cashSessionId !== undefined ? { "x-pos-cash-session": cashSessionId ?? "" } : {}),
          },
        );
        if (Number.isSafeInteger(pollSequenceFloor) && pollSequenceFloor > pollSequence &&
            pollSequenceFloor < Number.MAX_SAFE_INTEGER)
          pollSequence = pollSequenceFloor;
        if (!Array.isArray(requests)) throw new Error("Respuesta inválida");
        for (const req of requests.slice(0, 32) as RelayRequest[]) {
          if (epoch !== generation) return;
          if (!req || !/^[a-zA-Z0-9_-]{8,128}$/.test(req.requestId)) continue;
          const expiresAt =
            typeof req.expiresAt === "number"
              ? req.expiresAt
              : Date.parse(req.expiresAt);
          // Server and POS wall clocks may differ. Convert the server's
          // remaining TTL to the local timer domain once per poll; legacy
          // servers without serverNow retain the old absolute-time behavior.
          const until = Number.isFinite(serverNow)
            ? pollStartedAt + (expiresAt - serverNow)
            : pollStartedAt + (expiresAt - pollWallTime);
          if (!Number.isFinite(until) || until <= elapsedNow()) continue;
          const key = [config.storeId, config.installation, req.requestId].join(
            ":",
          );
          let cached = replies.get(key);
          // A resumed delivery is never executable: only an existing reply may be sent.
          if (req.resumeOnly === true && !cached) continue;
          if (!cached) {
            let reply: Reply;
            try {
              reply = { result: await options.process(req) };
              if (Buffer.byteLength(JSON.stringify(reply)) > 512 * 1024) {
                reply = {
                  error: {
                    code: "response_too_large",
                    message:
                      "El menú supera el tamaño admitido en el teléfono. Usá la caja para este pedido.",
                  },
                };
              }
            } catch (e) {
              // Only known application errors cross the public relay; never send a stack, SQL, or an arbitrary exception.
              reply =
                e instanceof WaiterRequestError
                  ? {
                      error: { code: e.code, message: e.message.slice(0, 160) },
                    }
                  : {
                      error: {
                        code: "pos_unavailable",
                        message:
                          "No se pudo completar la operación en caja. Consultá la tanda antes de volver a enviarla.",
                      },
                    };
            }
            cached = { until: Math.min(until, elapsedNow() + 120_000), reply };
            if (epoch !== generation) return;
            replies.set(key, cached);
          }
          if (epoch !== generation) return;
          await request(
            config,
            "/v1/waiter/terminal/requests/" +
              encodeURIComponent(req.requestId) +
              "/response",
            cached.reply,
          );
          if (epoch !== generation) return;
          replies.delete(key);
        }
        if (epoch !== generation) return;
        poll = { scope, failed: false, lastCheckedAt: new Date(now()).toISOString() };
        connectionError = null;
      } catch {
        if (epoch !== generation) return;
        if (scope) poll = { scope, failed: true, lastCheckedAt: poll?.scope === scope ? poll.lastCheckedAt : null };
        connectionError =
          "Caja sin comunicación con el servicio de mozos. Revisá Internet.";
        backoff = elapsedNow() + 3000;
      } finally {
        running = false;
      }
    },
  };
}
export class WaiterRequestError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
