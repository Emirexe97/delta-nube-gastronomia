import { createPublicKey, generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import type { BusinessSessionState, LicenseStatusDto } from "@gastronomy/contracts";
import {
  leaseAccess,
  verifyLease,
  devicePublicKeyFingerprint,
  deviceSupportCode,
  signDeviceProof,
  VERIFICATION_INTERVAL_MS,
} from "@gastronomy/licensing";
import type { LicenseLease } from "@gastronomy/licensing";

const DAY = 86_400_000;
const ROLLBACK_TOLERANCE = 5 * 60_000;
const TIMEOUT_MS = 5_000;
const POS_AI_TIMEOUT_MS = 16_000;
const MAX_RESPONSE_BYTES = 16 * 1024;
const MAX_POS_AI_REQUEST_BYTES = 4 * 1024;
type Persisted = {
  schema: 1;
  installationId: string;
  token: string | null;
  lastTrustedTime: number;
  maxSeenWallClock: number;
  lastVerifiedAt: string | null;
  revision: number;
  businessSession?: BusinessSessionState;
  boundLicenseId?: string;
  // Retain the bound identity across logout. Only an open session exposes it.
  accountEmail?: string | null;
};
type Config = { serverUrl?: string; publicKey?: string };
type Options = {
  userDataPath: string;
  isPackaged: boolean;
  now?: () => number;
  monotonicNow?: () => number;
  fetch?: typeof fetch;
  config?: Config;
  configPath?: string;
  allowLoopbackHttp?: boolean;
  enforceLicense?: boolean;
  safeStorage?: { isAvailable?: () => boolean; encryptString(value: string): Buffer; decryptString(value: Buffer): string };
};
type DeviceIdentity = { schema: 1; publicKey: string; encryptedPrivateKey: string; enrollment?: NonNullable<LicenseStatusDto["enrollment"]> };
type WebSiteChoice = { slug: string; whatsappNumber: string };
const ACCOUNT_MISMATCH = "Esta instalación ya está vinculada a otra cuenta o negocio. Ingresá con la cuenta original.";
export const BUSINESS_SIGN_IN_REQUIRED = "Iniciá sesión con la cuenta de tu negocio para continuar.";

export class DesktopLicensing {
  private readonly now: () => number;
  private readonly monotonicNow: () => number;
  private readonly fetcher: typeof fetch;
  private state!: Persisted;
  private config: Config;
  private flight: Promise<LicenseStatusDto> | null = null;
  private operationQueue: Promise<void> = Promise.resolve();
  private invalid = false;
  private configured = false;
  private stateRecoveryError = false;
  private stateCommitInProgress = false;
  private readonly file: string;
  private readonly identityFile: string;
  private identity: DeviceIdentity | null = null;
  private identityPrivateKey: string | null = null;
  private identityLoadError: string | null = null;
  private enrollment: NonNullable<LicenseStatusDto["enrollment"]> = { requestId: null, status: null, keyFingerprint: null };
  private anchorMonotonic = 0;
  private anchorTrustedTime = 0;
  private lastPersistedEffective = 0;
  private persistChain: Promise<void> = Promise.resolve();
  private lastFailure: "offline" | "code" | "installation" | "invalid" | null =
    null;
  private enrollmentError: string | null = null;
  private webSiteProvisioner: ((ticket: string, signup: WebSiteChoice) => Promise<{ state?: string }>) | null = null;
  private refreshWebSiteAccess: ((ticket: string) => Promise<unknown>) | null = null;
  private getWebSiteChoice: (() => WebSiteChoice | null) | null = null;
  private selectWebSiteChoice: ((signup: WebSiteChoice) => Promise<unknown>) | null = null;
  private getWebSiteStatus: (() => { state?: string }) | null = null;
  private webSiteRetryAt = 0;
  private webSiteFailures = 0;
  private waiterProvisioner: ((ticket: string, identity: { installationId: string; licenseId: string }) => Promise<unknown>) | null = null;
  private readonly options: Options;
  constructor(options: Options) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.monotonicNow = options.monotonicNow ?? (() => performance.now());
    this.fetcher = options.fetch ?? fetch;
    this.config = options.config ?? {};
    this.file = join(options.userDataPath, "license-state.json");
    this.identityFile = join(options.userDataPath, "device-identity.json");
  }
  async initialize() {
    if (!this.options.config && this.options.configPath) {
      try {
        this.config = JSON.parse(
          await readFile(this.options.configPath, "utf8"),
        ) as Config;
      } catch {
        this.config = {};
      }
    }
    this.configured = this.validConfig();
    let stateWasMissing = false;
    try {
      const parsed = JSON.parse(await readFile(this.file, "utf8")) as Persisted;
      if (
        parsed.schema !== 1 ||
        typeof parsed.installationId !== "string" ||
        !parsed.installationId ||
        typeof parsed.maxSeenWallClock !== "number" ||
        typeof parsed.lastTrustedTime !== "number" ||
        !Number.isSafeInteger(parsed.revision) ||
        (parsed.businessSession !== undefined && !["SIGNED_OUT", "SIGNED_IN", "LEGACY"].includes(parsed.businessSession)) ||
        (parsed.boundLicenseId !== undefined && (typeof parsed.boundLicenseId !== "string" || !/^[a-zA-Z0-9_-]{8,128}$/.test(parsed.boundLicenseId))) ||
        (parsed.accountEmail != null && (typeof parsed.accountEmail !== "string" || parsed.accountEmail.length > 254)) ||
        (parsed.businessSession === "SIGNED_IN" && !parsed.accountEmail)
      )
        throw new Error("state");
      this.state = parsed;
    } catch (error) {
      // Never replace an unreadable/corrupt binding with a fresh identity.
      stateWasMissing = (error as NodeJS.ErrnoException)?.code === "ENOENT";
      this.stateRecoveryError = !stateWasMissing;
      this.state = {
        schema: 1,
        installationId: randomUUID(),
        token: null,
        lastTrustedTime: 0,
        maxSeenWallClock: this.now(),
        lastVerifiedAt: null,
        revision: 0,
      };
    }
    this.anchorTrustedTime = Math.max(
      this.state.lastTrustedTime,
      this.state.maxSeenWallClock,
    );
    this.anchorMonotonic = this.monotonicNow();
    this.lastPersistedEffective = this.anchorTrustedTime;
    try {
      const identity = JSON.parse(await readFile(this.identityFile, "utf8")) as DeviceIdentity;
      if (identity.schema !== 1 || typeof identity.publicKey !== "string" || typeof identity.encryptedPrivateKey !== "string") throw new Error("identity");
      const decrypt = this.options.safeStorage?.decryptString;
      if (!decrypt) throw new Error("secure storage unavailable");
      const privateKey = decrypt(Buffer.from(identity.encryptedPrivateKey, "base64"));
      const derived = createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString();
      if (derived !== identity.publicKey) throw new Error("key mismatch");
      // Drop legacy website tickets/choices: approval leases mint fresh tickets and the phone is stored encrypted by the provisioner.
      this.identity = { schema: 1, publicKey: identity.publicKey, encryptedPrivateKey: identity.encryptedPrivateKey, ...(identity.enrollment ? { enrollment: identity.enrollment } : {}) }; this.identityPrivateKey = privateKey;
      if (identity.enrollment) this.enrollment = identity.enrollment;
      await this.persistIdentity();
    } catch (error) {
      try { await readFile(this.identityFile); this.identityLoadError = "No se pudo recuperar de forma segura la identidad de este equipo. Contactá a soporte."; } catch { /* first run */ }
      this.identity = null; this.identityPrivateKey = null;
    }
    // A surviving identity without its state is not a first-run profile.
    if (stateWasMissing && (this.identity || this.identityLoadError)) this.stateRecoveryError = true;
    if (!this.stateRecoveryError) {
      const lease = this.configured ? this.safeLease() : null;
      const migration: Persisted = { ...this.state };
      if (!migration.businessSession) {
        migration.businessSession = lease
          ? (migration.accountEmail ? "SIGNED_IN" : "LEGACY")
          : (!migration.token && this.identity && ["PENDING", "APPROVED"].includes(this.enrollment.status ?? "") ? "LEGACY" : "SIGNED_OUT");
      }
      if (lease && !migration.boundLicenseId) migration.boundLicenseId = lease.licenseId;
      // When the authority is misconfigured, do not freeze a lease's legacy
      // migration; retry classification on restart after config is repaired.
      if ((this.configured || !migration.token) &&
        (this.state.businessSession !== migration.businessSession || this.state.boundLicenseId !== migration.boundLicenseId)) {
        await this.persist(migration);
        this.state = migration;
      }
    }
  }
  private validConfig() {
    if (!this.config.publicKey || !this.config.serverUrl) return false;
    try {
      if (
        createPublicKey(this.config.publicKey).asymmetricKeyType !== "ed25519"
      )
        return false;
      const url = new URL(this.config.serverUrl);
      if (url.username || url.password) return false;
      return (
        url.protocol === "https:" ||
        (this.options.allowLoopbackHttp === true &&
          !this.options.isPackaged &&
          url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      );
    } catch {
      return false;
    }
  }
  private async persist(snapshot: Persisted = { ...this.state }) {
    const data = JSON.stringify(snapshot);
    this.persistChain = this.persistChain.catch(() => undefined).then(async () => {
      await mkdir(dirname(this.file), { recursive: true });
      const temp = `${this.file}.${randomUUID()}.tmp`;
      await writeFile(temp, data, { mode: 0o600 });
      await rename(temp, this.file);
    });
    return this.persistChain;
  }
  private async commitState(next: Persisted) {
    this.stateCommitInProgress = true;
    try {
      await this.persist(next);
      this.state = next;
    } finally {
      this.stateCommitInProgress = false;
    }
  }
  private effectiveNow() {
    return Math.max(
      this.now(),
      this.anchorTrustedTime +
        Math.max(0, this.monotonicNow() - this.anchorMonotonic),
    );
  }
  private rollback() {
    return (
      this.now() + ROLLBACK_TOLERANCE <
      Math.max(this.state.maxSeenWallClock, this.effectiveNow())
    );
  }
  private async persistClockIfChanged() {
    if (this.stateRecoveryError || this.stateCommitInProgress) return;
    const wall = this.now();
    const effective = this.effectiveNow();
    let changed = false;
    if (wall > this.state.maxSeenWallClock) {
      this.state.maxSeenWallClock = wall;
      changed = true;
    }
    if (effective - this.lastPersistedEffective >= 60_000) {
      this.state.lastTrustedTime = Math.max(
        this.state.lastTrustedTime,
        effective,
      );
      this.lastPersistedEffective = effective;
      changed = true;
    }
    if (changed) await this.persist();
  }
  async getStatus(): Promise<LicenseStatusDto> {
    await this.persistClockIfChanged();
    return this.currentStatus();
  }
  /** Re-evaluate at the write boundary after asynchronous PIN preparation. */
  currentStatus(): LicenseStatusDto {
    if (!this.options.isPackaged && !this.options.enforceLicense)
      return this.dto(
        "DEVELOPMENT",
        true,
        null,
        "Modo desarrollo: licencia no requerida.",
      );
    if (!this.configured)
      return this.dto(
        "NOT_CONFIGURED",
        false,
        null,
        "La licencia aún no está configurada. Conectate con soporte.",
      );
    if (this.stateRecoveryError)
      return this.dto("INVALID", false, null, "No se pudo recuperar la licencia de este equipo. Contactá a soporte.");
    if (!this.state.token)
      return this.dto(
        "UNACTIVATED",
        false,
        null,
        this.enrollmentError ?? (this.enrollment.status === "PENDING" ? "Solicitud enviada. Esperando habilitación del negocio." : this.enrollment.status === "REJECTED" ? "La solicitud de habilitación fue rechazada. Verificá los datos e intentá nuevamente." : this.failureMessage("UNACTIVATED")),
      );
    if (this.rollback())
      return this.dto(
        "CLOCK_ROLLBACK",
        false,
        this.safeLease(),
        "Detectamos un retroceso del reloj. Corregí la fecha y hora del equipo para continuar.",
      );
    const lease = this.safeLease();
    if (!lease || this.invalid)
      return this.dto(
        "INVALID",
        false,
        null,
        "No se pudo validar esta licencia. Contactá a soporte.",
      );
    const access = leaseAccess(lease, this.effectiveNow());
    if (access === "SUSPENDED")
      return this.dto(
        "SUSPENDED",
        false,
        lease,
        lease.transferred ? "La cuenta del negocio se trasladó a otra PC. Este equipo ya no está habilitado para vender." :
          "Esta licencia está suspendida. Contactá a soporte.",
      );
    if (access === "EXPIRED")
      return this.dto(
        "EXPIRED",
        false,
        lease,
        lease.trial ? "Terminó tu prueba gratuita. Contratá una suscripción para iniciar nuevas ventas." : "Tu suscripción y el período de gracia vencieron. Renová para iniciar nuevas ventas.",
      );
    const message = this.lastFailure
      ? this.failureMessage("")
      : access === "GRACE"
        ? "Licencia en período de gracia. Conectate para verificar o renovar."
        : "Licencia activa.";
    return this.dto(access, true, lease, message);
  }
  private failureMessage(fallback: string) {
    if (this.lastFailure === "offline")
      return "No se pudo conectar con el servidor. Revisá internet; la licencia guardada se conserva.";
    if (this.lastFailure === "code")
      return "El código no es válido o ya no está disponible. Revisalo e intentá nuevamente.";
    if (this.lastFailure === "installation")
      return "Este código ya está asociado a otra instalación. Contactá a soporte.";
    if (this.lastFailure === "invalid")
      return "El servidor devolvió una licencia inválida. Contactá a soporte.";
    return fallback === "UNACTIVATED"
      ? "Ingresá con la cuenta de tu negocio para activar este equipo."
      : fallback;
  }
  private safeLease(): LicenseLease | null {
    try {
      if (!this.state.token) return null;
      const lease = verifyLease(this.state.token, this.config.publicKey!, this.state.installationId);
      if (this.state.boundLicenseId && lease.licenseId !== this.state.boundLicenseId)
        throw new ResponseProblem("invalid");
      return lease;
    } catch {
      this.invalid = true;
      return null;
    }
  }
  private dto(
    state: LicenseStatusDto["state"],
    canOperate: boolean,
    lease: LicenseLease | null,
    message: string,
  ): LicenseStatusDto {
    const businessSession = this.businessSession();
    const signedOut = businessSession === "SIGNED_OUT";
    const { businessName: enrollmentBusinessName, ...enrollment } = this.enrollment;
    return {
      state,
      canOperate,
      installationId: this.state.installationId,
      businessName: signedOut ? null : lease?.businessName ?? null,
      paidThrough: lease?.paidThrough ?? null,
      graceUntil: lease?.graceUntil ?? null,
      ...(lease?.trial ? { trial: { ...lease.trial } } : {}),
      ...(lease?.transferred ? { deviceTransferred: true } : {}),
      ...(businessSession === "SIGNED_IN" ? { deviceSupportCode: deviceSupportCode(this.state.installationId) } : {}),
      ...(businessSession === "SIGNED_IN" && lease?.transferSettings && !this.lastFailure &&
        ["ACTIVE", "EXPIRED", "GRACE"].includes(state) && new Date(lease.paidThrough).getUTCFullYear() < 9999
        ? { transferSettings: { ...lease.transferSettings } } : {}),
      lastVerifiedAt: this.state.lastVerifiedAt,
      verificationFailed: !!this.lastFailure,
      verificationOverdue:
        !!lease &&
        this.effectiveNow() - Date.parse(this.state.lastVerifiedAt ?? "") >=
          VERIFICATION_INTERVAL_MS,
      message,
      enrollment: { ...enrollment, ...(!signedOut && enrollmentBusinessName ? { businessName: enrollmentBusinessName } : {}) },
      account: businessSession === "SIGNED_IN" && this.state.accountEmail ? { email: this.state.accountEmail } : null,
      businessSession,
    };
  }
  businessSession(): BusinessSessionState {
    if (this.state.businessSession === "SIGNED_IN" || this.state.businessSession === "SIGNED_OUT" && !!this.state.accountEmail)
      return this.state.businessSession;
    if (!this.options.isPackaged && !this.options.enforceLicense) return "LEGACY";
    return this.state.businessSession ?? "SIGNED_OUT";
  }
  hasBusinessSession(): boolean { return this.businessSession() !== "SIGNED_OUT"; }
  assertBusinessSession() {
    if (!this.hasBusinessSession()) throw new Error(BUSINESS_SIGN_IN_REQUIRED);
  }
  assertLegacyActivation() {
    if (this.businessSession() !== "LEGACY") throw new Error(BUSINESS_SIGN_IN_REQUIRED);
  }
  signOutAccount(): Promise<LicenseStatusDto> {
    return this.enqueue(async () => {
      if (this.businessSession() === "SIGNED_IN")
        await this.commitState({ ...this.state, businessSession: "SIGNED_OUT" });
      return this.getStatus();
    });
  }
  activate(code: string) {
    return this.enqueue(() => {
      this.assertLegacyActivation();
      this.lastFailure = null;
      return this.online("/v1/activate", { code });
    });
  }
  setWebSiteProvisioner(handlers: { provision: (ticket: string, signup: WebSiteChoice) => Promise<{ state?: string }>; refreshAccess?: (ticket: string) => Promise<unknown>; getChoice: () => WebSiteChoice | null; selectChoice: (signup: WebSiteChoice) => Promise<unknown>; getStatus: () => { state?: string } }) {
    this.webSiteProvisioner = handlers.provision; this.refreshWebSiteAccess = handlers.refreshAccess ?? null; this.getWebSiteChoice = handlers.getChoice; this.selectWebSiteChoice = handlers.selectChoice; this.getWebSiteStatus = handlers.getStatus;
  }
  setWaiterProvisioner(provision: (ticket: string, identity: { installationId: string; licenseId: string }) => Promise<unknown>) {
    this.waiterProvisioner = provision;
  }
  waiterIdentity(): { installationId: string; licenseId: string } | null {
    if (this.enrollment.status !== "APPROVED" || !this.identity || !this.identityPrivateKey || this.rollback() || this.invalid) return null;
    const lease = this.safeLease();
    if (!lease || leaseAccess(lease, this.effectiveNow()) !== "ACTIVE") return null;
    return { installationId: this.state.installationId, licenseId: lease.licenseId };
  }
  hasEnrollmentIdentity() { return !!(this.identity && this.identityPrivateKey); }
  async askPosAssistantAi(input: { actorId: string; requestId: string; prompt: string }) {
    if (
      !input ||
      !/^[A-Za-z0-9_-]{8,128}$/.test(input.actorId) ||
      !/^[A-Za-z0-9_-]{8,128}$/.test(input.requestId) ||
      typeof input.prompt !== "string" ||
      !input.prompt.trim() ||
      input.prompt.trim().length > 500
    ) throw new ResponseProblem("invalid");
    if (
      !this.validConfig() ||
      new URL(this.config.serverUrl!).protocol !== "https:" ||
      !this.identity ||
      !this.identityPrivateKey
    ) throw new ResponseProblem("offline");
    const status = await this.getStatus();
    if (!status.canOperate) throw new ResponseProblem("offline");
    const installationId = this.state.installationId;
    const keyFingerprint = devicePublicKeyFingerprint(this.identity.publicKey);
    const challenge = await this.postEnrollment(
      "/v2/devices/challenge",
      { installationId, publicKey: this.identity.publicKey, purpose: "lease" },
    );
    this.validateChallenge(challenge);
    const prompt = input.prompt.trim();
    const proof = {
      purpose: "pos-ai" as const,
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      installationId,
      keyFingerprint,
      actorId: input.actorId,
      requestId: input.requestId,
      prompt,
    };
    const signature = signDeviceProof(proof, this.identityPrivateKey);
    const body = {
      installationId,
      publicKey: this.identity.publicKey,
      challengeId: challenge.challengeId,
      signature,
      actorId: input.actorId,
      requestId: input.requestId,
      prompt,
    };
    const serializedBody = JSON.stringify(body);
    if (Buffer.byteLength(serializedBody, "utf8") > MAX_POS_AI_REQUEST_BYTES) throw new ResponseProblem("invalid");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), POS_AI_TIMEOUT_MS);
    try {
      const response = await this.fetcher(
        new URL("/v2/pos/ai", this.config.serverUrl),
        {
          method: "POST",
          redirect: "error",
          headers: { "content-type": "application/json" },
          body: serializedBody,
          signal: controller.signal,
        },
      );
      const raw = await this.readBoundedBody(response, controller.signal);
      let payload: any;
      try { payload = JSON.parse(raw); } catch { throw new ResponseProblem("invalid"); }
      if (!response.ok) {
        return {
          ok: false as const,
          code: mapAiError(payload?.error ?? payload?.code, response.status),
          ...(Number.isFinite(payload?.retryAfter)
            ? { retryAfter: payload.retryAfter }
            : {}),
          ...(validRemaining(payload?.remaining)
            ? { remaining: payload.remaining }
            : {}),
        };
      }
      if (
        !validRemaining(payload?.remaining) ||
        !(payload.questionId === null ||
          (typeof payload.questionId === "string" &&
            /^[a-z][a-z0-9-]{1,40}$/.test(payload.questionId)))
      ) throw new ResponseProblem("invalid");
      return { ok: true as const, questionId: payload.questionId, remaining: payload.remaining };
    } catch (error) {
      if (error instanceof ResponseProblem) throw error;
      throw new ResponseProblem("offline");
    }
    finally { clearTimeout(timer); }
  }
  signInAccount(input: { email: string; password: string }): Promise<LicenseStatusDto> {
    return this.enqueue(() => this.performAccountSignIn(input));
  }
  private async performAccountSignIn(input: { email: string; password: string }): Promise<LicenseStatusDto> {
    const email = input.email.trim().toLowerCase();
    try {
      if (!/^[^\s@]{1,128}@[^\s@.]{1,128}(?:\.[^\s@.]{1,63})+$/.test(email) || email.length > 254 || typeof input.password !== "string" || input.password.length < 1 || input.password.length > 128) throw new Error("account:Ingresá un email y contraseña válidos.");
      if (!this.configured) throw new Error("account:La licencia aún no está configurada. Conectate con soporte.");
      if (this.stateRecoveryError) throw new Error("account:No se pudo recuperar la licencia de este equipo. Contactá a soporte.");
      if (this.identityLoadError) throw new Error(`account:${this.identityLoadError}`);
      if (this.state.accountEmail && this.state.accountEmail !== email) throw new Error(`account:${ACCOUNT_MISMATCH}`);
      await this.ensureDeviceIdentity();
      const keyFingerprint = devicePublicKeyFingerprint(this.identity!.publicKey);
      const challenge = await this.postEnrollment("/v2/devices/challenge", { installationId: this.state.installationId, publicKey: this.identity!.publicKey, purpose: "lease" });
      this.validateChallenge(challenge);
      const signature = signDeviceProof({ purpose: "lease", challengeId: challenge.challengeId, nonce: challenge.nonce, installationId: this.state.installationId, keyFingerprint }, this.identityPrivateKey!);
      const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      let response: Response; let raw: string;
      try {
        response = await this.fetcher(new URL("/v2/accounts/activate", this.config.serverUrl), { method: "POST", redirect: "error", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: input.password, installationId: this.state.installationId, publicKey: this.identity!.publicKey, challengeId: challenge.challengeId, signature, trialProtocol: 1, supportsTrial20: true }), signal: controller.signal });
        raw = await this.readBoundedBody(response, controller.signal);
      } finally { clearTimeout(timer); }
      if (!response.ok) {
        let problem: { error?: string; deviceTransferPending?: boolean } | undefined;
        try { problem = JSON.parse(raw); } catch { /* fall through to generic message */ }
        if (response.status === 409 && problem?.error === "installation_mismatch" && problem.deviceTransferPending === true)
          throw new Error(`account:Esta cuenta no puede activarse en esta instalación todavía. El cambio de PC quedó pendiente de aprobación. Indicá a soporte el código ${deviceSupportCode(this.state.installationId)}. Volvé a iniciar sesión cuando te avisen. La solicitud dura 24 horas.`);
        throw new Error(`account:${accountError(problem?.error ?? "", response.status)}`);
      }
      const result = JSON.parse(raw) as any;
      this.validateRequest(result, keyFingerprint);
      if (result.request.status !== "APPROVED" || typeof result.token !== "string") throw new ResponseProblem("invalid");
      const verifiedLease = this.validateIncomingLease(result.token, true);
      if (result.request.licenseId !== verifiedLease.licenseId || typeof result.account?.email !== "string" || result.account.email.length > 254 || result.account.email.toLowerCase() !== email) throw new ResponseProblem("invalid");
      if (result.webSiteTicket !== undefined && (typeof result.webSiteTicket !== "string" || !/^[A-Za-z0-9._~+\/-]{20,4096}={0,2}$/.test(result.webSiteTicket))) throw new ResponseProblem("invalid");
      const enrollment = { requestId: result.request.id, status: "APPROVED" as const, keyFingerprint, businessName: result.request.businessName };
      const identity = { ...this.identity!, enrollment };
      await this.persistIdentity(identity);
      await this.commitLease(result.token, verifiedLease, email);
      this.identity = identity;
      this.enrollment = enrollment;
      if (typeof result.webSiteTicket === "string") await this.acceptWebSiteTicket(result.webSiteTicket);
      if (result.request.status === "APPROVED" && typeof result.token === "string" && typeof result.waiterTicket === "string") await this.acceptWaiterTicket(result.waiterTicket);
      return this.getStatus();
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("account:")) throw new Error(error.message.slice(8));
      if (error instanceof Error && error.message.includes("almacenamiento seguro")) throw error;
      if (error instanceof ResponseProblem && error.kind === "invalid") throw new Error("El servidor devolvió una respuesta de licencia inválida. Contactá a soporte.");
      throw new Error("No se pudo conectar con el servidor. Revisá internet e intentá nuevamente; la licencia guardada se conserva.");
    } finally { input.password = ""; }
  }
  private async ensureDeviceIdentity() {
    if (this.identity && this.identityPrivateKey) return;
    if (!this.options.safeStorage || this.options.safeStorage.isAvailable?.() === false) throw new Error("El almacenamiento seguro del sistema no está disponible.");
    const pair = generateKeyPairSync("ed25519"); const publicKey = pair.publicKey.export({ type: "spki", format: "pem" }).toString(); const privateKey = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    this.identity = { schema: 1, publicKey, encryptedPrivateKey: this.options.safeStorage.encryptString(privateKey).toString("base64") }; this.identityPrivateKey = privateKey;
    await mkdir(dirname(this.identityFile), { recursive: true }); await this.persistIdentity();
  }
  async registerWebSite(signup: WebSiteChoice) {
    if (!this.identity || !this.selectWebSiteChoice || !this.getWebSiteStatus) throw new Error("Para habilitar una tienda, andá a Configuración → Licencia → Solicitar habilitación y esperá la aprobación sobre tu licencia existente.");
    if (this.getWebSiteStatus().state === "ACTIVE") throw new Error("Ya hay una tienda registrada; no se puede registrar otra.");
    const normalized = { slug: signup.slug.trim().toLowerCase(), whatsappNumber: signup.whatsappNumber.replace(/\D/g, "") };
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(normalized.slug) || !/^\d{8,15}$/.test(normalized.whatsappNumber)) throw new Error("Revisá el enlace y WhatsApp (8 a 15 dígitos con código de país).");
    await this.selectWebSiteChoice(normalized);
    // The fresh authenticated v2 lease mints a new, short-lived ticket; never reuse or persist one.
    await this.refresh();
    return this.getWebSiteStatus();
  }
  retryWebSiteProvisioning() {
    const activeSite = this.getWebSiteStatus?.().state === "ACTIVE";
    if (!this.identity || this.enrollment.status !== "APPROVED" || (!activeSite && !this.getWebSiteChoice?.()) || (!activeSite && this.now() < this.webSiteRetryAt) || (activeSite && (!this.refreshWebSiteAccess || this.webSiteFailures === 0 || this.now() < this.webSiteRetryAt))) return Promise.resolve(this.getWebSiteStatus?.());
    return this.refresh();
  }
  requestLicenseAccess(input: { businessName: string; webSite?: WebSiteChoice }) {
    return this.enqueue(() => {
      this.assertLegacyActivation();
      return this.performLicenseAccessRequest(input);
    });
  }
  private async performLicenseAccessRequest(input: { businessName: string; webSite?: WebSiteChoice }) {
    this.lastFailure = null;
    this.enrollmentError = null;
    const businessName = input.businessName.trim();
    if (!businessName || businessName.length > 120) return this.getStatus();
    const phone = input.webSite?.whatsappNumber.replace(/\D/g, "") ?? "";
    const webSite = input.webSite && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(input.webSite.slug.trim().toLowerCase()) && /^\d{8,15}$/.test(phone) ? { slug: input.webSite.slug.trim().toLowerCase(), whatsappNumber: phone } : undefined;
    if (input.webSite && !webSite) throw new Error("Revisá el enlace y WhatsApp (8 a 15 dígitos con código de país).");
    try {
      if (this.identityLoadError) throw new Error(this.identityLoadError);
      if (!this.identity) {
        if (!this.options.safeStorage || this.options.safeStorage.isAvailable?.() === false) throw new Error("El almacenamiento seguro del sistema no está disponible. No se puede solicitar la habilitación en este equipo.");
        const pair = generateKeyPairSync("ed25519");
        const publicKey = pair.publicKey.export({ type: "spki", format: "pem" }).toString();
        const privateKey = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
        const encryptedPrivateKey = this.options.safeStorage.encryptString(privateKey).toString("base64");
        this.identity = { schema: 1, publicKey, encryptedPrivateKey }; this.identityPrivateKey = privateKey;
        await mkdir(dirname(this.identityFile), { recursive: true }); await this.persistIdentity();
      }
      if (webSite) await this.selectWebSiteChoice?.(webSite);
      const keyFingerprint = devicePublicKeyFingerprint(this.identity.publicKey);
      const challenge = await this.postEnrollment("/v2/devices/challenge", { installationId: this.state.installationId, publicKey: this.identity.publicKey, purpose: "request" });
      this.validateChallenge(challenge);
      const signature = signDeviceProof({ purpose: "request", challengeId: challenge.challengeId, nonce: challenge.nonce, installationId: this.state.installationId, keyFingerprint, businessName }, this.identityPrivateKey!);
      const result = await this.postEnrollment("/v2/devices/request", { installationId: this.state.installationId, publicKey: this.identity.publicKey, businessName, challengeId: challenge.challengeId, signature });
      this.validateRequest(result, keyFingerprint);
      this.enrollment = { requestId: result.request.id, status: result.request.status, keyFingerprint, businessName };
      this.identity.enrollment = this.enrollment; await this.persistIdentity();
      if (result.request.status === "APPROVED" && typeof result.token === "string") await this.acceptToken(result.token);
      else if (result.token !== undefined) throw new ResponseProblem("invalid");
      if (typeof result.webSiteTicket === "string") await this.acceptWebSiteTicket(result.webSiteTicket);
      if (result.request.status === "APPROVED" && typeof result.token === "string" && typeof result.waiterTicket === "string") await this.acceptWaiterTicket(result.waiterTicket);
    } catch (error) {
      this.lastFailure = "offline";
      if (error instanceof Error && (error.message.includes("almacenamiento seguro") || error.message.includes("identidad de este equipo"))) { this.enrollment = { ...this.enrollment, status: null }; this.enrollmentError = error.message; }
    }
    return this.getStatus();
  }
  private async postEnrollment(path: string, body: Record<string, unknown>) {
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await this.fetcher(new URL(path, this.config.serverUrl), { method: "POST", redirect: "error", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
      const raw = await this.readBoundedBody(response, controller.signal);
      if (!response.ok) throw new Error("enrollment failed");
      return JSON.parse(raw) as any;
    } catch (error) { if (error instanceof ResponseProblem) throw error; throw new ResponseProblem("offline"); }
    finally { clearTimeout(timer); }
  }
  private validateChallenge(value: any) {
    if (!value || typeof value.challengeId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(value.challengeId) || typeof value.nonce !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value.nonce) || !Number.isFinite(Date.parse(value.expiresAt)) || Date.parse(value.expiresAt) <= this.now()) throw new ResponseProblem("invalid");
  }
  private validateRequest(value: any, fingerprint: string) {
    const request = value?.request;
    if (!request || typeof request.id !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(request.id) || request.installationId !== this.state.installationId || request.keyFingerprint !== fingerprint || !["PENDING", "APPROVED", "REJECTED"].includes(request.status) || typeof request.businessName !== "string" || !Number.isFinite(Date.parse(request.createdAt)) || !(request.licenseId === null || typeof request.licenseId === "string")) throw new ResponseProblem("invalid");
  }
  private async persistIdentity(snapshot = this.identity) {
    const temp = `${this.identityFile}.${randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(snapshot), { mode: 0o600 }); await rename(temp, this.identityFile);
  }
  refresh() {
    return this.enqueue(() => {
      this.lastFailure = null;
      if (this.identity && this.identityPrivateKey && (this.enrollment.status === "PENDING" || this.enrollment.status === "APPROVED")) return this.refreshEnrollmentLease();
      return this.online("/v1/verify", {});
    });
  }
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.operationQueue.then(work, work);
    this.operationQueue = next.then(() => undefined, () => undefined);
    return next;
  }
  private async refreshEnrollmentLease() {
    try {
      const keyFingerprint = devicePublicKeyFingerprint(this.identity!.publicKey);
      const challenge = await this.postEnrollment("/v2/devices/challenge", { installationId: this.state.installationId, publicKey: this.identity!.publicKey, purpose: "lease" });
      this.validateChallenge(challenge);
      const signature = signDeviceProof({ purpose: "lease", challengeId: challenge.challengeId, nonce: challenge.nonce, installationId: this.state.installationId, keyFingerprint }, this.identityPrivateKey!);
      const result = await this.postEnrollment("/v2/devices/lease", { installationId: this.state.installationId, publicKey: this.identity!.publicKey, challengeId: challenge.challengeId, signature });
      this.validateRequest(result, keyFingerprint);
      if (result.request.status === "REJECTED" && typeof result.token === "string") {
        const lease = this.validateIncomingLease(result.token);
        if (!lease.transferred || lease.status !== "SUSPENDED" || lease.licenseId !== result.request.licenseId)
          throw new ResponseProblem("invalid");
        await this.commitLease(result.token, lease);
        return this.getStatus();
      }
      const nextEnrollment: NonNullable<LicenseStatusDto["enrollment"]> = {
        requestId: result.request.id,
        status: result.request.status,
        keyFingerprint,
        ...(this.enrollment.businessName ? { businessName: this.enrollment.businessName } : {}),
      };
      const prevEnrollment = this.identity!.enrollment;
      const enrollmentChanged =
        !prevEnrollment ||
        prevEnrollment.requestId !== nextEnrollment.requestId ||
        prevEnrollment.status !== nextEnrollment.status ||
        prevEnrollment.keyFingerprint !== nextEnrollment.keyFingerprint ||
        prevEnrollment.businessName !== nextEnrollment.businessName;
      this.enrollment = nextEnrollment;
      this.identity!.enrollment = nextEnrollment;
      if (enrollmentChanged) await this.persistIdentity();
      if (result.request.status === "APPROVED" && typeof result.token === "string") await this.acceptToken(result.token);
      else if (result.token !== undefined) throw new ResponseProblem("invalid");
      if (typeof result.webSiteTicket === "string") await this.acceptWebSiteTicket(result.webSiteTicket);
      else if (this.getWebSiteChoice?.()) this.scheduleWebSiteRetry();
      if (result.request.status === "APPROVED" && typeof result.token === "string" && typeof result.waiterTicket === "string") await this.acceptWaiterTicket(result.waiterTicket);
    } catch (error) { this.lastFailure = error instanceof ResponseProblem && error.kind === "invalid" ? "invalid" : "offline"; if (this.enrollment.status === "APPROVED" && this.getWebSiteChoice?.()) this.scheduleWebSiteRetry(); }
    return this.getStatus();
  }
  private async acceptWebSiteTicket(ticket: string) {
    if (!/^[A-Za-z0-9._~+\/-]{20,4096}={0,2}$/.test(ticket)) throw new ResponseProblem("invalid");
    if (this.now() < this.webSiteRetryAt) return;
    const choice = this.getWebSiteChoice?.();
    if (this.getWebSiteStatus?.().state === "ACTIVE") {
      if (!this.refreshWebSiteAccess) return;
      try { await this.refreshWebSiteAccess(ticket); this.webSiteFailures = 0; this.webSiteRetryAt = 0; } catch { this.scheduleWebSiteRetry(); }
      return;
    }
    if (!choice || !this.webSiteProvisioner) return;
    try {
      const status = await this.webSiteProvisioner(ticket, choice);
      if (status.state === "ACTIVE") { this.webSiteFailures = 0; this.webSiteRetryAt = 0; }
      else this.scheduleWebSiteRetry();
    } catch { this.scheduleWebSiteRetry(); }
  }
  private async acceptWaiterTicket(ticket: string) {
    if (!/^[A-Za-z0-9._~+\/-]{20,4096}={0,2}$/.test(ticket)) return;
    const identity = this.waiterIdentity();
    if (!identity || !this.waiterProvisioner) return;
    // Dispatch after license state is committed; never await network I/O here.
    void Promise.resolve().then(() => this.waiterProvisioner?.(ticket, identity)).catch(() => { /* A later successful online lease supplies a fresh ticket. */ });
  }
  private scheduleWebSiteRetry() { this.webSiteFailures++; this.webSiteRetryAt = this.now() + Math.min(15_000 * 2 ** Math.min(this.webSiteFailures - 1, 5), 5 * 60_000); }
  private validateIncomingLease(token: string, authenticated = false) {
    let lease: LicenseLease;
    try { lease = verifyLease(token, this.config.publicKey!, this.state.installationId); }
    catch { throw new ResponseProblem("invalid"); }
    const currentLease = this.safeLease();
    const boundLicenseId = this.state.boundLicenseId ?? currentLease?.licenseId;
    if (boundLicenseId && boundLicenseId !== lease.licenseId) {
      if (authenticated) throw new Error(`account:${ACCOUNT_MISMATCH}`);
      throw new ResponseProblem("invalid");
    }
    // A new credential+challenge exchange may yield exactly the same signed
    // snapshot (same millisecond). Lease-only endpoints still reject repeats.
    if (authenticated && token === this.state.token) return lease;
    if (lease.revision < this.state.revision || (currentLease && lease.issuedAt <= currentLease.issuedAt)) throw new ResponseProblem("invalid");
    const issuedAt = Date.parse(lease.issuedAt);
    if (!Number.isFinite(issuedAt) || issuedAt + ROLLBACK_TOLERANCE < this.state.lastTrustedTime) throw new ResponseProblem("invalid");
    return lease;
  }
  private async acceptToken(token: string) {
    await this.commitLease(token, this.validateIncomingLease(token));
  }
  private async commitLease(token: string, lease: LicenseLease, accountEmail?: string) {
    const issuedAt = Date.parse(lease.issuedAt);
    const effective = Math.max(this.effectiveNow(), issuedAt);
    await this.commitState({
      ...this.state,
      token,
      revision: lease.revision,
      boundLicenseId: lease.licenseId,
      lastVerifiedAt: new Date(effective).toISOString(),
      lastTrustedTime: Math.max(this.state.lastTrustedTime, issuedAt),
      maxSeenWallClock: Math.max(this.state.maxSeenWallClock, this.now()),
      ...(accountEmail ? { accountEmail, businessSession: "SIGNED_IN" as const } : {}),
    });
    this.invalid = false;
    // Do not drop elapsed trusted time while the disk write was pending.
    this.anchorTrustedTime = Math.max(this.effectiveNow(), issuedAt);
    this.anchorMonotonic = this.monotonicNow();
    this.lastFailure = null;
  }
  private online(
    path: string,
    body: Record<string, string>,
  ): Promise<LicenseStatusDto> {
    if (this.flight) return this.flight;
    this.flight = this.performOnline(path, body).finally(() => {
      this.flight = null;
    });
    return this.flight;
  }
  private async performOnline(
    path: string,
    body: Record<string, string>,
  ): Promise<LicenseStatusDto> {
    const before = await this.getStatus();
    if (before.state === "NOT_CONFIGURED" || before.state === "DEVELOPMENT")
      return before;
    if (path.endsWith("verify") && !this.state.token) return before;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await this.fetcher(
        new URL(path, this.config.serverUrl),
        {
          method: "POST",
          redirect: "error",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...body,
            installationId: this.state.installationId,
            ...(path.endsWith("verify") ? { token: this.state.token } : {}),
          }),
          signal: controller.signal,
        },
      );
      const raw = await this.readBoundedBody(response, controller.signal);
      if (!response.ok) {
        let serverCode = "";
        try {
          serverCode = String(
            (JSON.parse(raw) as { error?: unknown }).error ?? "",
          );
        } catch {
          /* no server details are exposed */
        }
        this.lastFailure =
          serverCode === "installation_mismatch"
            ? "installation"
            : path.endsWith("activate") &&
                ["invalid_activation", "invalid_installation"].includes(
                  serverCode,
                )
              ? "code"
              : response.status === 429 || response.status >= 500
                ? "offline"
                : "invalid";
        return await this.getStatus();
      }
      let result: { token?: unknown };
      try {
        result = JSON.parse(raw) as { token?: unknown };
      } catch {
        const contentType = (
          response.headers.get("content-type") ?? ""
        ).toLowerCase();
        if (
          contentType.includes("text/html") ||
          (contentType.includes("html") && raw.trimStart().startsWith("<"))
        ) {
          this.lastFailure = "offline";
          return await this.getStatus();
        }
        throw new ResponseProblem("invalid");
      }
      if (typeof result.token !== "string")
        throw new ResponseProblem("invalid");
      await this.acceptToken(result.token);
      return await this.getStatus();
    } catch (error) {
      this.lastFailure =
        error instanceof ResponseProblem && error.kind === "invalid"
          ? "invalid"
          : "offline";
      return await this.getStatus();
    } finally {
      clearTimeout(timer);
    }
  }
  private async readBoundedBody(response: Response, signal: AbortSignal) {
    if (!response.body) throw new ResponseProblem("invalid");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    const cancelOnAbort = () => { void reader.cancel().catch(() => undefined); };
    signal.addEventListener("abort", cancelOnAbort, { once: true });
    try {
      while (true) {
        if (signal.aborted) throw new ResponseProblem("offline");
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          throw new ResponseProblem("invalid");
        }
        chunks.push(value);
      }
    } finally {
      signal.removeEventListener("abort", cancelOnAbort);
      reader.releaseLock();
    }
    const merged = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(merged);
    } catch {
      throw new ResponseProblem("invalid");
    }
  }
}

class ResponseProblem extends Error {
  readonly kind: "offline" | "invalid";
  constructor(kind: "offline" | "invalid") {
    super(kind);
    this.kind = kind;
  }
}

function validRemaining(value: any): value is { user: number; merchant: number } {
  const max = 100_000;
  return (
    !!value &&
    Number.isSafeInteger(value.user) &&
    value.user >= 0 &&
    value.user <= max &&
    Number.isSafeInteger(value.merchant) &&
    value.merchant >= 0 &&
    value.merchant <= max
  );
}
function mapAiError(
  code: unknown,
  status: number,
): "unavailable" | "unauthorized" | "user_daily_limit" | "merchant_daily_limit" | "cooldown" | "invalid" | "duplicate" {
  if (code === "unauthorized" || status === 401 || status === 403) return "unauthorized";
  if (code === "user_daily_limit" || code === "merchant_daily_limit" || code === "cooldown" || code === "duplicate" || code === "invalid") return code;
  if (status === 429) return code === "merchant_limit" ? "merchant_daily_limit" : code === "user_limit" ? "user_daily_limit" : "cooldown";
  if (status === 400) return "invalid";
  return "unavailable";
}

function accountError(code: string, status: number): string {
  if (code === "trial_client_update_required") return "Actualizá la aplicación para iniciar la prueba gratuita.";
  if (code === "invalid_credentials") return "Email o contraseña incorrectos.";
  if (code === "installation_mismatch") return "Esta cuenta no puede activarse en esta instalación. Contactá a soporte.";
  if (code === "rate_limited" || status === 429) return "Demasiados intentos. Esperá un momento y volvé a intentar.";
  if (status >= 500) return "El servicio no está disponible. Intentá nuevamente más tarde.";
  return "No se pudo activar la cuenta. Revisá los datos e intentá nuevamente.";
}
