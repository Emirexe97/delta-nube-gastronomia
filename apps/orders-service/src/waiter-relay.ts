import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { cashierHtml } from "./cashier-page.js";
import { issueRecovery, openRecovery } from "./waiter-recovery.js";

type Scope = {
  storeId: string;
  role: "submit" | "receive";
  receiveInstallationId?: string;
};
type StaffMode = "waiter" | "cashier";
type RelayRequest = {
  id: string;
  storeId: string;
  terminalId: string;
  kind: "pair" | "rpc";
  method: string;
  params: unknown;
  sessionId?: string;
  sessionHash?: string;
  createdAt: number;
  expiresAt: number;
  result?: unknown;
  error?: RelayError;
  dedupeKey?: string;
  payloadHash?: string;
  pairReceiptHash?: string;
  pairMode?: StaffMode;
  receiptConsumed?: boolean;
  receiptBytes?: number;
  readDelivered?: boolean;
  wake?: () => void;
};
type Challenge = { storeId: string; terminalId: string; expiresAt: number };
type Session = {
  storeId: string; terminalId: string; expiresAt: number; validUntil?: "CASH_CLOSE"; cashSessionId?: string;
  mode?: StaffMode; invitationHash?: string; recoveryKey?: string;
};
type EndReason = "shift_closed" | "shift_changed" | "pos_denied" | "logout" | "legacy_expired";
type RelayError = { code: string; message?: string };
const digest = (v: string) => createHash("sha256").update(v).digest("hex");
const MAX_BODY = 64 * 1024;
const MAX_RESPONSE = 512 * 1024;
const QUEUE_LIMIT = 32;
// Reserve a worst-case response while pending. Once resolved, charge for
// actual payload with a floor bounding even tiny receipts (1,024 per store).
const STORE_BUDGET = 64 * MAX_RESPONSE;
const TOTAL_BUDGET = 512 * MAX_RESPONSE;
const MIN_RECEIPT_BYTES = 32 * 1024;
const QUEUE_TTL_MS = 120_000;
const HEARTBEAT_TTL_MS = 15_000;
const TERMINAL_STALE_MS = 15_000;
const HEARTBEAT_STORE_LIMIT = 8;
const SESSION_TTL_MS = 8 * 60 * 60_000;
const SESSION_LIMIT = 10_000;
const SESSION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const RPC_METHODS = new Set([
  "cashier.getState",
  "cashier.getMenu",
  "cashier.getCustomers",
  "cashier.command",
  "waiter.getState",
  "waiter.heartbeat",
  "waiter.getMenuPage",
  "waiter.getTable",
  "waiter.tablePayment",
  "waiter.submitBatch",
  "waiter.reprintTable",
  "waiter.getBatch",
  "waiter.revoke",
]);

function send(
  res: ServerResponse,
  status: number,
  value: unknown,
  headers: Record<string, string> = {},
) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  res.end(body);
}
function fail(status: number, code: string): never {
  throw Object.assign(new Error(code), { status, code });
}
async function body(
  req: IncomingMessage,
  limit = MAX_BODY,
): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? ""))
    fail(415, "unsupported_media_type");
  if (Number(req.headers["content-length"]) > limit) {
    req.resume();
    fail(413, "too_large");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > limit) fail(413, "too_large");
    chunks.push(Buffer.from(part));
  }
  try {
    const v: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!v || typeof v !== "object" || Array.isArray(v))
      fail(400, "bad_request");
    return v as Record<string, unknown>;
  } catch (e) {
    if ((e as { status?: number }).status) throw e;
    fail(400, "bad_request");
  }
}
function bearer(req: IncomingMessage) {
  const h = req.headers.authorization;
  if (typeof h !== "string") return undefined;
  return /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(h)?.[1];
}
// The mode selects a cookie jar, never permissions. The POS still validates the
// actual role and open cash session for each RPC, including bearer clients.
function staffMode(req: IncomingMessage): StaffMode | undefined {
  const mode = req.headers["x-staff-mode"];
  if (mode !== undefined && mode !== "waiter" && mode !== "cashier") fail(400, "bad_request");
  return mode;
}
function waiterCookie(req: IncomingMessage): string | undefined {
  const name = (staffMode(req) ?? "waiter") + "_session";
  return typeof req.headers.cookie === "string"
    ? new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_-]{43,128})(?:;|$)`).exec(req.headers.cookie)?.[1]
    : undefined;
}
function validId(v: unknown): v is string {
  return typeof v === "string" && ID.test(v);
}
function validRelayError(v: unknown): v is RelayError {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const e = v as Record<string, unknown>;
  return (
    Object.keys(e).every((k) => k === "code" || k === "message") &&
    typeof e.code === "string" &&
    /^[A-Za-z0-9_-]{1,80}$/.test(e.code) &&
    (e.message === undefined ||
      (typeof e.message === "string" && e.message.length <= 160))
  );
}

function validHeartbeat(v: unknown): boolean {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const p = v as Record<string, unknown>;
  return Object.keys(p).every(k => ["pendingCount", "lastIssue", "lastIssueAt"].includes(k)) &&
    Number.isInteger(p.pendingCount) && (p.pendingCount as number) >= 0 && (p.pendingCount as number) <= 10_000 &&
    (p.lastIssue === undefined || (typeof p.lastIssue === "string" &&
      ["network", "box", "busy", "timeout", "session", "storage"].includes(p.lastIssue))) &&
    (p.lastIssueAt === undefined || (typeof p.lastIssueAt === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(p.lastIssueAt) &&
      Number.isFinite(Date.parse(p.lastIssueAt))));
}

/** Short-lived, RAM-only bridge. It deliberately does not write mobile payloads, PINs, or session tokens to disk/logs. */
export class WaiterRelay {
  private readonly publicBaseUrl: string;
  private challenges = new Map<string, Challenge>();
  private requests = new Map<string, RelayRequest>();
  private pendingByStore = new Map<string, Set<RelayRequest>>();
  private byKey = new Map<string, RelayRequest>();
  private terminalPolls = new Map<string, number>();
  private heartbeats = new Set<RelayRequest>();
  private sessions = new Map<string, Session>();
  private recoverySessions = new Map<string, string>();
  private recoveryNonces = new Map<string, { id: string; until: number }>();
  private ended = new Map<string, { reason: EndReason; at: number; reference: string }>();
  private rates = new Map<string, { count: number; reset: number }>();
  constructor(
    private readonly authenticateTerminal: (token: string) => Scope | undefined,
    publicBaseUrl: string,
    private readonly waiterHtml: string,
    private readonly sessionDb?: DatabaseSync,
  ) {
    const base = new URL(publicBaseUrl);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(
      base.hostname.toLowerCase(),
    );
    if (
      (base.protocol !== "https:" &&
        !(base.protocol === "http:" && loopback)) ||
      base.username ||
      base.password ||
      base.search ||
      base.hash ||
      base.pathname !== "/"
    )
      throw new Error("Invalid waiter public URL");
    this.publicBaseUrl = `${base.origin}/`;
    if (sessionDb) {
      sessionDb.exec(`CREATE TABLE IF NOT EXISTS waiter_relay_sessions (
        token_hash TEXT PRIMARY KEY, store_id TEXT NOT NULL, terminal_id TEXT NOT NULL,
        expires_at INTEGER, valid_until TEXT, cash_session_id TEXT
      )`);
      // Additive and nullable: previous releases can still read the same rows.
      const columns = sessionDb.prepare("PRAGMA table_info(waiter_relay_sessions)").all();
      for (const column of ["staff_mode", "invitation_hash", "recovery_key"]) {
        if (!columns.some(c => c.name === column))
          sessionDb.exec(`ALTER TABLE waiter_relay_sessions ADD COLUMN ${column} TEXT`);
      }
      const rows = sessionDb.prepare("SELECT token_hash, store_id, terminal_id, expires_at, valid_until, cash_session_id, staff_mode, invitation_hash, recovery_key FROM waiter_relay_sessions").all() as Array<{token_hash:string;store_id:string;terminal_id:string;expires_at:number|null;valid_until:string|null;cash_session_id:string|null;staff_mode:string|null;invitation_hash:string|null;recovery_key:string|null}>;
      for (const row of rows) {
        if (!/^[a-f0-9]{64}$/.test(row.token_hash) || (row.valid_until === "CASH_CLOSE" && (!validId(row.cash_session_id) || row.expires_at !== null))) {
          sessionDb.prepare("DELETE FROM waiter_relay_sessions WHERE token_hash=?").run(row.token_hash);
          continue;
        }
        const value: Session = { storeId: row.store_id, terminalId: row.terminal_id, expiresAt: row.expires_at ?? Number.POSITIVE_INFINITY,
          ...(row.staff_mode === "waiter" || row.staff_mode === "cashier" ? { mode: row.staff_mode } : {}),
          ...(row.invitation_hash ? { invitationHash: row.invitation_hash } : {}),
          ...(row.valid_until === "CASH_CLOSE" ? { validUntil: "CASH_CLOSE" as const, cashSessionId: row.cash_session_id! } : {}) };
        if (value.validUntil !== "CASH_CLOSE" && (!Number.isFinite(value.expiresAt) || value.expiresAt <= Date.now())) {
          sessionDb.prepare("DELETE FROM waiter_relay_sessions WHERE token_hash=?").run(row.token_hash);
          continue;
        }
        if (value.validUntil === "CASH_CLOSE" && value.mode === "waiter" && row.recovery_key && /^[a-f0-9]{64}$/.test(row.recovery_key)) {
          value.recoveryKey = row.recovery_key;
          this.recoverySessions.set(digest(row.recovery_key), row.token_hash);
        }
        this.sessions.set(row.token_hash, value);
      }
    }
  }
  private setSession(hash: string, value: Session) {
    this.sessionDb?.prepare(`INSERT INTO waiter_relay_sessions(token_hash,store_id,terminal_id,expires_at,valid_until,cash_session_id,staff_mode,invitation_hash,recovery_key)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(token_hash) DO UPDATE SET store_id=excluded.store_id,terminal_id=excluded.terminal_id,expires_at=excluded.expires_at,valid_until=excluded.valid_until,cash_session_id=excluded.cash_session_id,staff_mode=excluded.staff_mode,invitation_hash=excluded.invitation_hash,recovery_key=excluded.recovery_key`)
      .run(hash, value.storeId, value.terminalId, value.validUntil === "CASH_CLOSE" ? null : value.expiresAt, value.validUntil ?? null, value.cashSessionId ?? null, value.mode ?? null, value.invitationHash ?? null, value.recoveryKey ?? null);
    const prior = this.sessions.get(hash)?.recoveryKey;
    if (prior) this.recoverySessions.delete(digest(prior));
    if (value.recoveryKey) this.recoverySessions.set(digest(value.recoveryKey), hash);
    this.sessions.set(hash, value);
    this.ended.delete(hash);
  }
  private deleteSession(hash: string, reason: EndReason) {
    const session = this.sessions.get(hash);
    if (!session) return;
    this.sessionDb?.prepare("DELETE FROM waiter_relay_sessions WHERE token_hash=?").run(hash);
    this.sessions.delete(hash);
    if (session.recoveryKey) this.recoverySessions.delete(digest(session.recoveryKey));
    // Short-lived support reference only. Never log identities, hashes or credentials.
    const event = { reason, at: Date.now(), reference: randomUUID().slice(0, 8) };
    if (this.ended.size >= SESSION_LIMIT) this.ended.delete(this.ended.keys().next().value!);
    this.ended.set(hash, event);
    console.info(JSON.stringify({ event: "staff_session_ended", mode: session.mode ?? "legacy", ...event }));
  }
  private cookie(token: string, mode: StaffMode = "waiter") {
    const secure = new URL(this.publicBaseUrl).protocol === "https:" ? "; Secure" : "";
    return `${mode}_session=${token}; Path=/v1/waiter; HttpOnly; SameSite=Strict${secure}; Max-Age=${token ? SESSION_COOKIE_MAX_AGE : 0}`;
  }
  private dequeue(entry: RelayRequest) {
    const queue = this.pendingByStore.get(entry.storeId);
    if (queue?.delete(entry) && !queue.size) this.pendingByStore.delete(entry.storeId);
  }
  private drop(entry: RelayRequest) {
    this.dequeue(entry);
    this.heartbeats.delete(entry);
    this.requests.delete(entry.id);
    if (entry.dedupeKey) this.byKey.delete(entry.dedupeKey);
    entry.wake?.();
  }
  private sweep(now = Date.now()) {
    for (const [nonce, challenge] of this.recoveryNonces) {
      if (challenge.until > now) break;
      this.recoveryNonces.delete(nonce);
    }
    for (const [k, v] of this.challenges)
      if (v.expiresAt <= now) this.challenges.delete(k);
    // Heartbeats have a shorter TTL than normal requests.
    for (const v of this.heartbeats)
      if (v.expiresAt <= now) this.drop(v);
    // Insertion order is expiry order for normal requests; avoid scanning every
    // retained receipt on each status poll.
    for (const v of this.requests.values()) {
      if (v.method === "waiter.heartbeat") continue;
      if (v.expiresAt > now) break;
      this.drop(v);
    }
    for (const [k, v] of this.sessions)
      if (v.validUntil !== "CASH_CLOSE" && v.expiresAt <= now) this.deleteSession(k, "legacy_expired");
    for (const [key, event] of this.ended) {
      if (event.at + 15 * 60_000 > now) break;
      this.ended.delete(key);
    }
    for (const [k, v] of this.rates) if (v.reset <= now) this.rates.delete(k);
  }
  private rate(key: string, cap: number, windowMs = 60_000) {
    const now = Date.now();
    this.sweep(now);
    let r = this.rates.get(key);
    if (!r && this.rates.size >= 10_000) fail(429, "rate_limited");
    if (!r || r.reset <= now) {
      r = { count: 0, reset: now + windowMs };
      this.rates.set(key, r);
    }
    if (++r.count > cap) fail(429, "rate_limited");
  }
  private terminal(req: IncomingMessage, storeId?: string): Scope {
    const token = bearer(req);
    const scope = token ? this.authenticateTerminal(token) : undefined;
    if (
      !scope ||
      scope.role !== "receive" ||
      (storeId && storeId !== scope.storeId)
    )
      fail(401, "unauthorized");
    if (
      scope.receiveInstallationId &&
      req.headers["x-pos-installation"] !== scope.receiveInstallationId
    )
      fail(401, "unauthorized");
    return scope;
  }
  private session(req: IncomingMessage): {
    token: string;
    hash: string;
    value: Session;
  } {
    const authToken = bearer(req);
    const cookieToken = waiterCookie(req);
    const token = authToken ?? cookieToken;
    const hash = token ? digest(token) : "";
    const value = this.sessions.get(hash);
    if (!authToken && cookieToken && req.method === "POST" && req.headers.origin !== new URL(this.publicBaseUrl).origin) fail(403, "forbidden");
    if (!authToken && cookieToken && req.method === "GET" && req.headers["sec-fetch-site"] !== undefined && req.headers["sec-fetch-site"] !== "same-origin") fail(403, "forbidden");
    if (!token || !value || (value.validUntil !== "CASH_CLOSE" && value.expiresAt <= Date.now()))
      fail(401, "unauthorized");
    return { token, hash, value };
  }
  private sessionResponse(req: IncomingMessage, res: ServerResponse) {
    try {
      const session = this.session(req);
      const mode = staffMode(req);
      if (mode && session.value.mode && mode !== session.value.mode) {
        send(res, 401, { error: "unauthorized", sessionStatus: "wrong_mode" });
        return undefined;
      }
      return session;
    }
    catch (error) {
      const cookieToken = waiterCookie(req), headerToken = bearer(req);
      if ((error as { code?: string }).code === "unauthorized") {
        const token = headerToken ?? cookieToken;
        const event = token ? this.ended.get(digest(token)) : undefined;
        send(res, 401, {
          error: "unauthorized", sessionStatus: token ? "ended" : "missing", ...event,
        }, cookieToken && cookieToken === token ? { "set-cookie": this.cookie("", staffMode(req)) } : {});
        return undefined;
      }
      throw error;
    }
  }
  // A recovery is not a new login. Never issue a bearer, replace a different
  // cookie, or enqueue an order. The next getState still requires POS approval.
  private async recover(req: IncomingMessage, res: ServerResponse, challenge: boolean) {
    if (staffMode(req) !== "waiter" || req.headers.origin !== new URL(this.publicBaseUrl).origin ||
        req.headers.authorization !== undefined) fail(403, "forbidden");
    this.rate("recovery-global", 600);
    const { id, nonce, ticket, proof } = await body(req, 1024);
    if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id)) fail(400, "bad_request");
    const hash = this.recoverySessions.get(id);
    const session = hash && this.sessions.get(hash);
    if (!session || session.mode !== "waiter" || session.validUntil !== "CASH_CLOSE" || !session.recoveryKey) {
      send(res, 401, { error: "unauthorized", sessionStatus: "ended" });
      return true;
    }
    const cookie = waiterCookie(req);
    if (cookie && digest(cookie) !== hash) fail(409, "session_changed");
    this.rate("recovery:" + id, 24);
    if (challenge) {
      const value = randomBytes(32).toString("hex");
      this.recoveryNonces.set(value, { id, until: Date.now() + 30_000 });
      send(res, 200, { nonce: value });
      return true;
    }
    if (typeof nonce !== "string" || typeof ticket !== "string" || typeof proof !== "string") fail(400, "bad_request");
    const pending = this.recoveryNonces.get(nonce);
    if (!pending || pending.id !== id || pending.until <= Date.now()) fail(409, "challenge_expired");
    this.recoveryNonces.delete(nonce);
    const token = openRecovery(session.recoveryKey, ticket, nonce, proof);
    if (!token || digest(token) !== hash) fail(403, "invalid_recovery");
    send(res, 200, { restored: true }, { "set-cookie": this.cookie(token) });
    return true;
  }
  private add(
    req: Omit<RelayRequest, "id" | "createdAt" | "expiresAt">,
  ): RelayRequest {
    this.sweep();
    const queue = this.pendingByStore.get(req.storeId) ?? new Set<RelayRequest>();
    if (queue.size >= QUEUE_LIMIT) fail(429, "queue_full");
    let storeBytes = MAX_RESPONSE, totalBytes = MAX_RESPONSE;
    for (const entry of this.requests.values()) {
      const bytes = entry.receiptBytes ?? MAX_RESPONSE;
      totalBytes += bytes;
      if (entry.storeId === req.storeId) storeBytes += bytes;
    }
    // Under pressure only replace already delivered reads. Never evict a
    // pending operation, an unclaimed reply or a write's idempotency key.
    if (storeBytes > STORE_BUDGET || totalBytes > TOTAL_BUDGET) {
      for (const entry of this.requests.values()) {
        if (!entry.readDelivered || !entry.receiptBytes) continue;
        if (storeBytes > STORE_BUDGET && entry.storeId !== req.storeId) continue;
        if (entry.storeId === req.storeId) storeBytes -= entry.receiptBytes;
        totalBytes -= entry.receiptBytes;
        this.drop(entry);
        if (storeBytes <= STORE_BUDGET && totalBytes <= TOTAL_BUDGET) break;
      }
      if (storeBytes > STORE_BUDGET || totalBytes > TOTAL_BUDGET) fail(429, "queue_full");
    }
    const now = Date.now();
    const entry: RelayRequest = {
      ...req,
      id: randomUUID(),
      createdAt: now,
      expiresAt: now + (req.method === "waiter.heartbeat" ? HEARTBEAT_TTL_MS : QUEUE_TTL_MS),
    };
    this.requests.set(entry.id, entry);
    if (entry.method === "waiter.heartbeat") this.heartbeats.add(entry);
    queue.add(entry);
    this.pendingByStore.set(entry.storeId, queue);
    if (entry.dedupeKey) this.byKey.set(entry.dedupeKey, entry);
    return entry;
  }
  private waitForReply(entry: RelayRequest, res: ServerResponse) {
    // At most one short wait per pending request. Legacy clients keep polling.
    return new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        res.off("close", finish);
        entry.wake = undefined;
        resolve();
      };
      const timer = setTimeout(finish, Math.min(3000, entry.expiresAt - Date.now()));
      entry.wake = finish;
      res.once("close", finish);
      if (res.destroyed) finish();
    });
  }
  private requestStatus(id: string) {
    const r = this.requests.get(id);
    if (!r || r.expiresAt <= Date.now()) return { status: "expired" };
    if (r.receiptConsumed) return { status: "expired" };
    return r.error
      ? { status: "failed", error: r.error }
      : r.result !== undefined
        ? { status: "completed", result: r.result }
        : { status: "pending" };
  }
  async handle(
    req: IncomingMessage,
    res: ServerResponse,
    pathname: string,
    method: string,
  ): Promise<boolean> {
    this.sweep();
    if (
      (pathname === "/cashier" || pathname === "/cashier/" ||
        pathname === "/waiter" ||
        pathname === "/waiter/" ||
        pathname.startsWith("/v1/waiter/")) &&
      (req.headers.host ?? "").toLowerCase() !==
        new URL(this.publicBaseUrl).host.toLowerCase()
    )
      fail(403, "forbidden");
    const isCashier = pathname === "/cashier" || pathname === "/cashier/";
    if (isCashier || pathname === "/waiter" || pathname === "/waiter/") {
      if (method !== "GET" && method !== "HEAD") fail(404, "not_found");
      const page = isCashier ? cashierHtml : this.waiterHtml;
      const inlineScripts = [
        ...page.matchAll(
          /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi,
        ),
      ].map(
        (m) =>
          `'sha256-${createHash("sha256")
            .update(m[1] ?? "")
            .digest("base64")}'`,
      );
      const data = Buffer.from(page);
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "content-length": data.length,
        "cache-control": "no-cache",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy": `default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' ${inlineScripts.join(" ")}; base-uri 'none'; frame-ancestors 'none'`,
      });
      if (method === "HEAD") res.end();
      else res.end(data);
      return true;
    }
    if (!pathname.startsWith("/v1/waiter/")) return false;
    // Browser APIs are same-origin only; native POS requests omit Origin.
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== new URL(this.publicBaseUrl).origin)
      fail(403, "forbidden");
    if (method === "POST" && (pathname === "/v1/waiter/recovery" || pathname === "/v1/waiter/recovery/challenge"))
      return this.recover(req, res, pathname.endsWith("/challenge"));
    if (method === "POST" && pathname === "/v1/waiter/invitations") {
      const b = await body(req);
      const scope = this.terminal(req);
      if (
        Object.keys(b).length !== 1 ||
        typeof b.challengeId !== "string" ||
        !/^[A-Za-z0-9_-]{32,128}$/.test(b.challengeId)
      )
        fail(400, "bad_request");
      if (!scope.receiveInstallationId) fail(401, "unauthorized");
      this.rate(
        `invite:${scope.storeId}:${scope.receiveInstallationId ?? scope.storeId}`,
        10,
      );
      if (!this.challenges.has(b.challengeId) && this.challenges.size >= 10_000)
        fail(429, "queue_full");
      const terminalId = scope.receiveInstallationId;
      const now = Date.now();
      this.challenges.set(b.challengeId, {
        storeId: scope.storeId,
        terminalId,
        expiresAt: now + QUEUE_TTL_MS,
      });
      const u = new URL("waiter", this.publicBaseUrl);
      u.hash = new URLSearchParams({
        tenant: scope.storeId,
        terminal: terminalId,
        challenge: b.challengeId,
      }).toString();
      return (
        send(res, 201, {
          inviteUrl: u.toString(),
          challengeId: b.challengeId,
          expiresAt: new Date(now + QUEUE_TTL_MS).toISOString(),
        }),
        true
      );
    }
    if (method === "POST" && pathname === "/v1/waiter/pair") {
      const pairMode = staffMode(req);
      const b = await body(req);
      if (
        Object.keys(b).some(
          (k) => !["tenantId", "terminalId", "challengeId", "pin"].includes(k),
        ) ||
        !validId(b.tenantId) ||
        !validId(b.terminalId) ||
        typeof b.challengeId !== "string" ||
        typeof b.pin !== "string" ||
        !/^\d{4,8}$/.test(b.pin)
      )
        fail(400, "bad_request");
      this.rate(`pair-global`, 500, 60_000);
      this.rate(`pair-tenant:${b.tenantId}`, 30, 60_000);
      const c = this.challenges.get(b.challengeId);
      if (
        !c ||
        c.storeId !== b.tenantId ||
        c.terminalId !== b.terminalId ||
        c.expiresAt <= Date.now()
      )
        fail(401, "pairing_expired");
      const entry = this.add({
        storeId: c.storeId,
        terminalId: c.terminalId,
        kind: "pair",
        method: "waiter.pair",
        params: { challengeId: b.challengeId, pin: b.pin },
        pairReceiptHash: digest(b.challengeId),
        pairMode,
      });
      this.challenges.delete(b.challengeId);
      return (send(res, 202, { requestId: entry.id }), true);
    }
    const pair = /^\/v1\/waiter\/pair\/([0-9a-f-]{36})$/.exec(pathname);
    if (method === "GET" && pair) {
      const r = this.requests.get(pair[1]!);
      if (!r || r.kind !== "pair") fail(404, "not_found");
      if (
        typeof req.headers["x-waiter-challenge"] !== "string" ||
        digest(req.headers["x-waiter-challenge"] as string) !==
          r.pairReceiptHash
      )
        fail(401, "unauthorized");
      const status = this.requestStatus(pair[1]!);
      const pairedToken = status.status === "completed" && typeof (status.result as {sessionToken?: unknown})?.sessionToken === "string"
        ? (status.result as {sessionToken: string}).sessionToken : undefined;
      // Legacy clients did not identify their role. Keep an existing cookie
      // until the first POS-validated getState tells us which jar to refresh.
      const install = pairedToken && (r.pairMode || !waiterCookie(req));
      const key = pairedToken && this.sessions.get(digest(pairedToken))?.recoveryKey;
      const receipt = key && pairedToken && req.headers["x-waiter-recovery"] === "v1" && staffMode(req) === "waiter"
        ? { ...status, recovery: { id: digest(key), ...issueRecovery(key, pairedToken) } } : status;
      send(res, 200, receipt, install ? { "set-cookie": this.cookie(pairedToken, r.pairMode) } : {});
      if (status.status === "completed") {
        r.result = undefined;
        r.receiptConsumed = true;
      }
      return true;
    }
    if (method === "GET" && pathname === "/v1/waiter/terminal/requests") {
      const scope = this.terminal(req);
      if (!scope.receiveInstallationId) fail(401, "unauthorized");
      const terminalId = scope.receiveInstallationId;
      const cashSessionHeader = req.headers["x-pos-cash-session"];
      if (cashSessionHeader !== undefined) {
        if (typeof cashSessionHeader !== "string" || (cashSessionHeader !== "" && !validId(cashSessionHeader))) fail(400, "bad_request");
        for (const [key, session] of this.sessions)
          if (session.storeId === scope.storeId && session.terminalId === terminalId && session.validUntil === "CASH_CLOSE" && session.cashSessionId !== cashSessionHeader)
            this.deleteSession(key, cashSessionHeader ? "shift_changed" : "shift_closed");
      }
      // Only authenticated terminal polls count as liveness evidence. No
      // entry means unknown (e.g. relay restart or an older terminal).
      const pollKey = JSON.stringify([scope.storeId, terminalId]);
      this.terminalPolls.delete(pollKey);
      if (this.terminalPolls.size >= 10_000)
        this.terminalPolls.delete(this.terminalPolls.keys().next().value!);
      this.terminalPolls.set(pollKey, Date.now());
      // Idle terminals never scan other stores or the retained receipts.
      const requests = [...(this.pendingByStore.get(scope.storeId) ?? [])]
        .filter((x) => x.terminalId === terminalId && x.expiresAt > Date.now())
        .map((x) => ({
          requestId: x.id,
          kind: x.kind,
          ...(x.sessionId ? { sessionId: x.sessionId } : {}),
          method: x.method,
          params: x.params,
          createdAt: new Date(x.createdAt).toISOString(),
          expiresAt: new Date(x.expiresAt).toISOString(),
        }));
      return (send(res, 200, { requests }), true);
    }
    const response =
      /^\/v1\/waiter\/terminal\/requests\/([0-9a-f-]{36})\/response$/.exec(
        pathname,
      );
    if (method === "POST" && response) {
      const current = this.requests.get(response[1]!);
      if (!current) fail(404, "not_found");
      const scope = this.terminal(req, current.storeId);
      if (!scope.receiveInstallationId) fail(401, "unauthorized");
      const terminalId = scope.receiveInstallationId;
      if (current.terminalId !== terminalId) fail(404, "not_found");
      if (current.receiptBytes !== undefined)
        return (send(res, 200, { ok: true }), true);
      const b = await body(req, MAX_RESPONSE);
      // Another POST may have completed the same request while we read its body.
      if (current.receiptBytes !== undefined)
        return (send(res, 200, { ok: true }), true);
      if (this.requests.get(current.id) !== current || current.expiresAt <= Date.now())
        fail(404, "not_found");
      const resultBytes = b.result === undefined ? 0 : Buffer.byteLength(JSON.stringify(b.result));
      if (
        Object.keys(b).some((k) => !["result", "error"].includes(k)) ||
        (b.error !== undefined && !validRelayError(b.error)) ||
        resultBytes > MAX_RESPONSE
      )
        fail(400, "bad_request");
      if (b.error === undefined && b.result === undefined)
        fail(400, "bad_request");
      if (b.error !== undefined) current.error = b.error as RelayError;
      else {
        current.result = b.result;
        if (current.kind === "rpc" && (current.method === "waiter.getState" || current.method === "cashier.getState") && current.sessionHash) {
          const state = b.result as { expiresAt?: unknown; validUntil?: unknown; cashSessionId?: unknown };
          const session = this.sessions.get(current.sessionHash);
          const reportsCashClose = state?.expiresAt === null || state?.validUntil === "CASH_CLOSE";
          const validCashState = state?.expiresAt === null && state?.validUntil === "CASH_CLOSE" && validId(state.cashSessionId);
          if ((session?.validUntil === "CASH_CLOSE" || reportsCashClose) && !validCashState) {
            current.result = undefined;
            current.error = { code: "pos_unavailable" };
          } else if (session?.validUntil === "CASH_CLOSE" && state.cashSessionId !== session.cashSessionId) {
            current.result = undefined;
            current.error = { code: "session_revoked" };
          } else if (session && !session.mode) {
            this.setSession(current.sessionHash, { ...session, mode: current.method === "cashier.getState" ? "cashier" : "waiter" });
          }
        }
        if (current.kind === "pair") {
          const result = b.result as {
            sessionToken?: unknown;
            expiresAt?: unknown;
            validUntil?: unknown;
            cashSessionId?: unknown;
          };
          const cashClose = result?.expiresAt === null && result?.validUntil === "CASH_CLOSE" && validId(result?.cashSessionId);
          const finiteExpiry = typeof result?.expiresAt === "string" && Number.isFinite(Date.parse(result.expiresAt)) && result.expiresAt.length > 0 && result?.validUntil === undefined && result?.cashSessionId === undefined;
          if (
            typeof result?.sessionToken !== "string" ||
            result.sessionToken.length < 32 ||
            result.sessionToken.length > 256 ||
            (!cashClose && !finiteExpiry) ||
            (cashClose && Object.keys(result).some((k) => !["sessionToken", "expiresAt", "validUntil", "cashSessionId", "waiter"].includes(k))) ||
            this.sessions.size >= SESSION_LIMIT
          ) {
            current.result = undefined;
            current.error = { code: "pair_failed" };
          } else if (cashClose)
            this.setSession(digest(result.sessionToken), {
              storeId: current.storeId, terminalId: current.terminalId,
              expiresAt: Number.POSITIVE_INFINITY, validUntil: "CASH_CLOSE",
              cashSessionId: result.cashSessionId as string,
              mode: current.pairMode, invitationHash: current.pairReceiptHash,
              ...(current.pairMode === "waiter" ? { recoveryKey: randomBytes(32).toString("hex") } : {}),
            });
          else
            this.setSession(digest(result.sessionToken), {
              storeId: current.storeId,
              terminalId: current.terminalId,
              mode: current.pairMode, invitationHash: current.pairReceiptHash,
              expiresAt: Math.min(
                Date.now() + SESSION_TTL_MS,
                Date.parse(result.expiresAt as string),
              ),
            });
        }
      }
      current.params = null;
      current.sessionId = undefined;
      current.receiptBytes = Math.max(MIN_RECEIPT_BYTES, resultBytes);
      this.dequeue(current);
      current.wake?.();
      if (current.sessionHash) {
        if (current.method === "waiter.revoke" && !current.error)
          this.deleteSession(current.sessionHash, "logout");
        else if (current.error?.code === "session_revoked")
          this.deleteSession(current.sessionHash, "shift_changed");
        else if (current.error?.code === "unauthorized")
          this.deleteSession(current.sessionHash, "pos_denied");
      }
      return (send(res, 200, { ok: true }), true);
    }
    if (method === "GET" && pathname === "/v1/waiter/session") {
      const session = this.sessionResponse(req, res);
      if (!session) return true;
      const { storeId, terminalId, cashSessionId } = session.value;
      const invitation = req.headers["x-waiter-invitation"];
      send(res, 200, {
        tenantId: storeId, terminalId, cashSessionId,
        ...(session.value.recoveryKey && staffMode(req) === "waiter" && req.headers["x-waiter-recovery"] === "v1"
          ? { recoveryId: digest(session.value.recoveryKey) } : {}),
        ...(invitation !== undefined ? {
          invitationMatches: typeof invitation === "string" && session.value.invitationHash === invitation,
        } : {}),
      });
      return true;
    }
    if (method === "POST" && pathname === "/v1/waiter/rpc") {
      const s = this.sessionResponse(req, res);
      if (!s) return true;
      const b = await body(req);
      if (
        Object.keys(b).some(
          (k) => !["requestId", "method", "params"].includes(k),
        ) ||
        typeof b.requestId !== "string" ||
        !/^[A-Za-z0-9_-]{16,128}$/.test(b.requestId) ||
        typeof b.method !== "string" ||
        !RPC_METHODS.has(b.method) ||
        b.params === undefined ||
        Buffer.byteLength(JSON.stringify(b.params)) > MAX_BODY
      )
        fail(400, "bad_request");
      // Never let an old cashier tab present a waiter's implicit cookie to
      // cashier.getState. A wrong-role rejection must not revoke either session.
      const mode = staffMode(req) ?? (bearer(req) ? undefined : "waiter");
      const methodMode = b.method.startsWith("cashier.") ? "cashier" : "waiter";
      if ((s.value.mode && mode && mode !== s.value.mode) ||
          (b.method !== "waiter.revoke" && ((mode && mode !== methodMode) ||
            (s.value.mode && s.value.mode !== methodMode)))) {
        send(res, 401, { error: "unauthorized", sessionStatus: "wrong_mode" });
        return true;
      }
      this.rate(`session:${s.hash}`, 60);
      if (b.method === "waiter.heartbeat" && !validHeartbeat(b.params))
        fail(400, "bad_request");
      const dedupeKey = `${s.hash}:${b.requestId}`;
      const payloadHash = digest(
        JSON.stringify({ method: b.method, params: b.params }),
      );
      const existing = this.byKey.get(dedupeKey);
      if (existing) {
        if (existing.payloadHash !== payloadHash)
          fail(409, "idempotency_conflict");
        return (send(res, 202, { requestId: existing.id }), true);
      }
      if (b.method === "waiter.heartbeat") {
        const lastPoll = this.terminalPolls.get(JSON.stringify([s.value.storeId, s.value.terminalId]));
        if (lastPoll !== undefined && Date.now() - lastPoll > TERMINAL_STALE_MS) {
          send(res, 503, { error: "pos_unavailable" });
          return true;
        }
        let outstanding = 0;
        for (const heartbeat of this.heartbeats) {
          // Keep at most the latest delivered receipt per session.
          if (heartbeat.readDelivered) {
            if (heartbeat.sessionHash === s.hash) this.drop(heartbeat);
            continue;
          }
          if (heartbeat.storeId === s.value.storeId) {
            if (heartbeat.sessionHash === s.hash) {
              send(res, 429, { error: "heartbeat_busy" });
              return true;
            }
            outstanding++;
          }
        }
        if (outstanding >= HEARTBEAT_STORE_LIMIT) {
          send(res, 429, { error: "heartbeat_busy" });
          return true;
        }
      }
      const entry = this.add({
        storeId: s.value.storeId,
        terminalId: s.value.terminalId,
        kind: "rpc",
        method: b.method,
        params: b.params,
        sessionId: s.token,
        sessionHash: s.hash,
        dedupeKey,
        payloadHash,
      });
      return (send(res, 202, { requestId: entry.id }), true);
    }
    const rpcStatus = /^\/v1\/waiter\/requests\/([0-9a-f-]{36})$/.exec(
      pathname,
    );
    if (method === "GET" && rpcStatus) {
      const s = this.sessionResponse(req, res);
      if (!s) return true;
      const r = this.requests.get(rpcStatus[1]!);
      if (!r || r.sessionHash !== s.hash) fail(404, "not_found");
      if (req.headers.prefer === "wait=3" && r.receiptBytes === undefined && !r.wake) {
        await this.waitForReply(r, res);
        if (res.destroyed) return true;
        // Session may have changed or the shift closed while waiting.
        if (!this.sessionResponse(req, res)) return true;
      }
      const status = this.requestStatus(r.id);
      if (status.status !== "pending" && (r.method === "waiter.heartbeat" || r.method.startsWith("waiter.get") || r.method.startsWith("cashier.get")))
        r.readDelivered = true;
      const cookieHeaders: Record<string, string> = {};
      const mode = r.method === "cashier.getState" ? "cashier" : "waiter";
      if ((r.method === "waiter.getState" || r.method === "cashier.getState") && status.status === "completed" &&
          (!waiterCookie(req) || waiterCookie(req) === s.token))
        cookieHeaders["set-cookie"] = this.cookie(s.token, mode);
      return (send(res, 200, status, cookieHeaders), true);
    }
    return (send(res, 404, { error: "not_found" }), true);
  }
  close() {
    this.challenges.clear();
    this.recoverySessions.clear();
    this.recoveryNonces.clear();
    for (const entry of this.requests.values()) entry.wake?.();
    this.requests.clear();
    this.pendingByStore.clear();
    this.byKey.clear();
    this.heartbeats.clear();
    this.terminalPolls.clear();
    this.sessions.clear();
    this.ended.clear();
    this.rates.clear();
  }
}
