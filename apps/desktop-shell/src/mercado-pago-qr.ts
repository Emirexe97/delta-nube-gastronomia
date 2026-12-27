import { createHash } from "node:crypto";
import type { testLab } from "./qr-test-pos";
import type { QrIntent, QrSetup, QrTarget } from "@gastronomy/contracts";
import type { QrLedger, QrResult, QrRow, QrSecret } from "@gastronomy/database";

type Storage = {
  isAvailable(): boolean;
  encryptString(v: string): Buffer;
  decryptString(v: Buffer): string;
};
type Render = (data: string) => Promise<string>;
type Json = Record<string, unknown>;
const object = (v: unknown): Json =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {};
const orderId = /^ORD[A-Za-z0-9_-]{5,80}$/;
const uncertain =
  "Mercado Pago no confirmó el resultado. Consultá el mismo QR antes de volver a cobrar.";
const mismatch =
  "La respuesta no coincide con este QR. No vuelvas a cobrar; verificá la operación en Mercado Pago.";
const credential =
  "Volvé a vincular esta misma caja y cuenta de Mercado Pago desde Configuración.";
function amount(s: unknown) {
  if (typeof s !== "string" || !/^\d{1,13}(?:\.\d{1,2})?$/.test(s)) return -1;
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export function parseQrOrder(
  input: unknown,
  row: QrRow,
  expected?: string,
): QrResult {
  const v = object(input),
    qr = object(object(v.config).qr);
  const remoteId = v.id;
  if (
    typeof remoteId !== "string" ||
    !orderId.test(remoteId) ||
    (expected && expected !== remoteId) ||
    (row.remoteId && row.remoteId !== remoteId) ||
    v.type !== "qr" ||
    v.external_reference !== row.id ||
    String(v.user_id) !== row.sellerId ||
    qr.external_pos_id !== row.posId ||
    qr.mode !== "dynamic" ||
    v.currency !== "ARS" ||
    (v.country_code != null && v.country_code !== "ARG") ||
    (v.live_mode != null && v.live_mode !== !row.sandbox) ||
    amount(v.total_amount) !== row.amountMinor
  )
    throw Error(mismatch);
  const payments = object(v.transactions).payments;
  if (!Array.isArray(payments) || payments.length !== 1) throw Error(mismatch);
  const p = object(payments[0]);
  if (
    amount(p.amount) !== row.amountMinor ||
    (p.refunded_amount != null && amount(p.refunded_amount) !== 0)
  )
    throw Error(mismatch);
  if (
    v.status === "processed" &&
    v.status_detail === "accredited" &&
    p.status === "processed" &&
    p.status_detail === "accredited"
  ) {
    if (
      typeof p.id !== "string" ||
      !/^PAY[\w-]{5,80}$/.test(p.id) ||
      (p.paid_amount != null && amount(p.paid_amount) !== row.amountMinor)
    )
      throw Error(mismatch);
    const paymentRef = p.reference_id == null ? null : String(p.reference_id);
    if (paymentRef !== null && !/^\d{1,32}$/.test(paymentRef))
      throw Error(mismatch);
    return { state: "PAID", remoteId, transactionId: p.id, paymentRef };
  }
  if (
    (v.status === "expired" || v.status === "canceled") &&
    v.status_detail === v.status &&
    (p.status === v.status ||
      p.status === "canceled" ||
      p.status === "expired") &&
    p.status_detail !== "accredited" &&
    (p.paid_amount == null || amount(p.paid_amount) === 0)
  )
    return { state: v.status === "expired" ? "EXPIRED" : "CANCELED", remoteId };
  if (v.status !== "created" || p.status !== "created") throw Error(uncertain);
  const qrData = object(v.type_response).qr_data;
  return {
    state: "PENDING",
    remoteId,
    ...(typeof qrData === "string" && qrData.length > 20 && qrData.length < 3000
      ? { qrData }
      : {}),
  };
}

class Refused extends Error {}
type TestLab = ReturnType<typeof testLab>;

// Only known provider codes may reach the pilot. Do not echo messages,
// request parameters, arbitrary response bodies or credentials.
const labCodes = new Set([
  "store_not_found",
  "not_found",
  "unauthorized",
  "forbidden",
  "invalid_user_id",
  "invalid_external_id",
  "invalid_store_id",
  "invalid_location",
  "invalid_city_name",
  "invalid_state_name",
  "invalid_query_param",
  "invalid_parameters",
  "bad_request",
  "duplicate_external_id",
  "external_id_already_exists",
  "invalid_token",
  "invalid_name",
  "invalid_reference",
  "invalid_street_name",
  "invalid_street_number",
  "invalid_business_hours",
  "invalid_external_store_id",
  "idempotency_key_already_used",
  "pos_already_exists",
  "validation_error",
  "conflict",
  "unprocessable_entity",
]);

function labDiagnostic(body: Json) {
  const code = body.error ?? body.code;
  const known =
    typeof code === "string" && labCodes.has(code.toLowerCase())
      ? " · " + code.toLowerCase()
      : "";
  // Details can contain identifiers or echoed input. Return static field names only.
  const fields = [
    "city_name",
    "state_name",
    "street_name",
    "street_number",
    "latitude",
    "longitude",
    "reference",
    "business_hours",
    "external_id",
    "store_id",
    "operating_mode",
    "category",
    "idempotency",
    "location",
    "name",
  ];
  const details = JSON.stringify(body).toLowerCase();
  const field = fields.find((f) => new RegExp("\\b" + f + "\\b").test(details));
  return known + (field ? " · campo: " + field : "");
}

export class MercadoPagoQrClient {
  private readonly transport: typeof fetch;
  constructor(transport: typeof fetch = (...args) => fetch(...args)) {
    this.transport = transport;
  }
  async request(
    token: string,
    path: string,
    post?: { key: string; body?: unknown },
  ) {
    return object(await this.requestJson(token, path, post));
  }
  private async requestJson(
    token: string,
    path: string,
    post?: { key: string; body?: unknown },
    labStep?: { label: string; searchingStore: boolean },
  ) {
    let res: Response;
    if (!path.startsWith("/") || path.startsWith("//")) throw Error(uncertain);
    try {
      res = await this.transport("https://api.mercadopago.com" + path, {
        method: post ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.timeout(9000),
        headers: {
          Authorization: "Bearer " + token,
          ...(post
            ? {
                "X-Idempotency-Key": post.key,
                "Content-Type": "application/json",
              }
            : {}),
        },
        ...(post?.body ? { body: JSON.stringify(post.body) } : {}),
      });
    } catch {
      if (labStep)
        throw Error(
          labStep.label +
            " Sin respuesta. Volvé a verificar antes de reintentar.",
        );
      throw Error(uncertain);
    }
    if (labStep && !res.ok) {
      const body = object(await res.json().catch(() => null));
      const code = body.error ?? body.code;
      if (
        labStep.searchingStore &&
        res.status === 404 &&
        code === "store_not_found"
      )
        return { results: [] };
      throw Error(
        labStep.label +
          " Mercado Pago: HTTP " +
          res.status +
          labDiagnostic(body) +
          ".",
      );
    }
    if ([400, 401, 403, 404, 422].includes(res.status))
      throw new Refused(
        "Mercado Pago rechazó la solicitud. Verificá la credencial, la caja y el importe.",
      );
    if (!res.ok) throw Error(uncertain);
    if (res.status === 204) return {};
    try {
      const data: unknown = await res.json();
      return Array.isArray(data) ? data : object(data);
    } catch {
      if (labStep) throw Error(labStep.label + " Respuesta inválida.");
      throw Error(uncertain);
    }
  }

  // Argentina QR test and live Access Tokens can BOTH start with APP_USR.
  // Use the authenticated seller, never the token prefix, to choose a mode.
  async verifySeller(token: string, test: boolean) {
    const user = await this.request(token, "/users/me").catch((e) => {
      if (e instanceof Refused) throw e;
      throw Error(
        "No pudimos verificar la cuenta de Mercado Pago. Revisá Internet. No se generó un QR.",
      );
    });
    if (
      user.site_id !== "MLA" ||
      !/^[1-9]\d{0,19}$/.test(String(user.id)) ||
      !Array.isArray(user.tags) ||
      !user.tags.length ||
      !user.tags.every((tag) => typeof tag === "string") ||
      user.tags.includes("test_user") !== test
    )
      throw Error(
        "No se pudo validar la cuenta argentina para el entorno elegido. Revisá la credencial de Mercado Pago.",
      );
    return String(user.id);
  }
  async verifyBinding(
    token: string,
    test: boolean,
    posId: string,
    lab?: TestLab,
  ) {
    if (lab && (!test || posId !== lab.posId))
      throw Error("Caja no autorizada en el piloto.");
    if (
      !/^(?:TEST|APP_USR)-[\w-]{15,512}$/.test(token) ||
      (!test && token.startsWith("TEST-"))
    )
      throw Error("La credencial no corresponde al modo elegido.");
    const sellerId = await this.verifySeller(token, test);
    if (lab) {
      await lab.prepare(sellerId, (path, post) => {
        const step =
          (post ? "crear " : "buscar ") +
          (path.startsWith("/users/") ? "la sucursal" : "la caja");
        return this.requestJson(token, path, post, {
          label: "No se pudo " + step + " de prueba.",
          searchingStore:
            !post &&
            path ===
              "/users/" +
                sellerId +
                "/stores/search?external_id=" +
                lab.storeId,
        });
      });
    }
    const result = await this.request(
      token,
      "/v2/pos?external_id=" + encodeURIComponent(posId),
    );
    const pos = Array.isArray(result.data)
      ? result.data
          .map(object)
          .filter((p) => p.external_id === posId && p.status === "active")
      : [];
    if (pos.length !== 1 || String(pos[0]?.user_id) !== sellerId)
      throw Error(
        "No encontramos una caja activa con ese ID en la cuenta de Mercado Pago.",
      );
    return sellerId;
  }
}

export class MercadoPagoQr {
  private readonly running = new Set<string>();
  private readonly ledger: () => QrLedger;
  private readonly storage: Storage;
  private readonly render: Render;
  private readonly client: MercadoPagoQrClient;
  private readonly lab?: TestLab;
  private configuring = false;
  constructor(
    ledger: () => QrLedger,
    storage: Storage,
    render: Render,
    transport: typeof fetch = (...args) => fetch(...args),
    lab?: MercadoPagoQr["lab"],
  ) {
    this.ledger = ledger;
    this.storage = storage;
    this.render = render;
    this.client = new MercadoPagoQrClient(transport);
    this.lab = lab;
  }
  private token(cfg: QrSecret) {
    if (this.lab && (!cfg.test || cfg.posId !== this.lab.posId))
      throw Error(credential);
    try {
      const saved = JSON.parse(
        this.storage.decryptString(Buffer.from(cfg.cipher, "base64")),
      );
      if (
        !saved.token ||
        saved.test !== cfg.test ||
        saved.sellerId !== cfg.sellerId ||
        saved.posId !== cfg.posId
      )
        throw Error();
      return String(saved.token);
    } catch {
      throw Error(credential);
    }
  }
  async configure(input: QrSetup) {
    if (this.configuring) throw Error("Ya se está verificando una caja.");
    this.configuring = true;
    try {
      return await this.configureOnce(input);
    } finally {
      this.configuring = false;
    }
  }
  private async configureOnce(input: QrSetup) {
    const ledger = this.ledger(),
      old = ledger.config();
    if (input?.enabled === false)
      return ledger.configure({
        enabled: false,
        test: true,
        cipher: "",
        sellerId: "",
        posId: "",
      });
    if (
      input?.enabled !== true ||
      typeof input.test !== "boolean" ||
      typeof input.posId !== "string" ||
      !/^[A-Za-z0-9_-]{1,60}$/.test(input.posId) ||
      !this.storage.isAvailable()
    )
      throw Error(
        "Verificá el ID externo de caja y el almacenamiento seguro de este equipo.",
      );
    if (this.lab && (!input.test || input.posId !== this.lab.posId))
      throw Error(
        "Este piloto solo admite el entorno Prueba y la caja " +
          this.lab.posId +
          ".",
      );
    if (!input.test && input.confirmLive !== true)
      throw Error("Confirmá expresamente el uso de dinero real.");
    if (!input.token?.trim() && (!old.cipher || input.test !== old.test))
      throw Error("Ingresá la credencial del entorno elegido.");
    const token = input.token?.trim() || this.token(old);
    const sellerId = await this.client.verifyBinding(
      token,
      input.test,
      input.posId,
      this.lab,
    );
    const binding = { test: input.test, posId: input.posId, sellerId };
    const cipher = this.storage
      .encryptString(JSON.stringify({ ...binding, token }))
      .toString("base64");
    if (
      ledger.config().cipher !== old.cipher ||
      ledger.config().enabled !== old.enabled
    )
      throw Error("La configuración cambió. Volvé a abrirla.");
    return ledger.configure({ ...binding, enabled: true, cipher });
  }
  private async dto(row: QrRow, ledger = this.ledger()): Promise<QrIntent> {
    const dto = ledger.toIntent(row);
    if (row.state === "PENDING" && row.qrData)
      dto.qrImage = await this.render(row.qrData);
    return dto;
  }
  async active(input: { orderId: string }) {
    const row = this.ledger().active(input.orderId);
    return row ? this.dto(row) : null;
  }
  private async locked(id: string, run: () => Promise<QrIntent>) {
    if (this.running.has(id))
      throw Error("Hay una consulta de este QR en curso.");
    this.running.add(id);
    try {
      return await run();
    } finally {
      this.running.delete(id);
    }
  }
  async start(input: {
    orderId: string;
    version: number;
    amountMinor: number;
    test: boolean;
  }, ledger = this.ledger()) {
    const cfg = ledger.config();
    if (!cfg.enabled) throw Error("El cobro QR está desactivado.");
    const token = this.token(cfg);
    // A failed, read-only preflight must not leave the order reserved offline.
    if ((await this.client.verifySeller(token, cfg.test)) !== cfg.sellerId)
      throw Error(credential);
    const row = ledger.reserve(input, cfg);
    return this.locked(row.id, () => this.create(row, token, true, ledger));
  }
  private async create(row: QrRow, token: string, first: boolean, ledger: QrLedger) {
    const target = { intentId: row.id, orderId: row.orderId };
    const total =
      Math.floor(row.amountMinor / 100) +
      "." +
      String(row.amountMinor % 100).padStart(2, "0");
    const body = {
      type: "qr",
      total_amount: total,
      description: "Pedido " + row.number,
      external_reference: row.id,
      expiration_time: "PT10M",
      config: { qr: { external_pos_id: row.posId, mode: "dynamic" } },
      transactions: { payments: [{ amount: total }] },
    };
    let order: Json;
    try {
      order = await this.client.request(token, "/v1/orders", {
        key: row.id,
        body,
      });
    } catch (e) {
      // Never release a prior ambiguous attempt on a later credentials error.
      if (first && e instanceof Refused) ledger.rejectCreation(row);
      throw e;
    }
    const result = parseQrOrder(order, row);
    if (result.state === "PENDING")
      return this.dto(ledger.apply(target, result), ledger);
    // Even an idempotent replay cannot post money from a POST response.
    return this.lookup(row, token, result.remoteId, ledger);
  }
  private async lookup(row: QrRow, token: string, remoteId: string, ledger: QrLedger) {
    const result = parseQrOrder(
      await this.client.request(token, "/v1/orders/" + remoteId),
      row,
      remoteId,
    );
    return this.dto(
      ledger.apply({ orderId: row.orderId, intentId: row.id }, result), ledger,
    );
  }
  async check(target: QrTarget & { recoverId?: string }, cancel = false, ledger = this.ledger()) {
    const row = ledger.get(target);
    if (row.state !== "CREATING" && row.state !== "PENDING")
      return this.dto(row, ledger);
    return this.locked(row.id, async () => {
      const cfg = ledger.config();
      if (
        cfg.sellerId !== row.sellerId ||
        cfg.posId !== row.posId ||
        cfg.test !== !!row.sandbox
      )
        throw Error(credential);
      const token = this.token(cfg);
      let remoteId = row.remoteId;
      // A recovery ID from the renderer must pass a read-only lookup first.
      if (cancel && !remoteId)
        throw Error("Consultá la orden original antes de cancelarla.");
      if (!remoteId && target.recoverId) {
        if (
          typeof target.recoverId !== "string" ||
          !orderId.test(target.recoverId)
        )
          throw Error("Revisá el ID de orden de Mercado Pago.");
        remoteId = target.recoverId;
      }
      if (!remoteId) {
        const age = Date.now() - Date.parse(row.createdAt);
        if (!(age >= 0 && age < 600000))
          throw Error(
            "Para recuperar este intento ingresá el ID de orden original de Mercado Pago. No generes otro QR.",
          );
        const recovered = await this.create(row, token, false, ledger);
        if (recovered.state !== "PENDING") return recovered;
        remoteId = recovered.remoteId;
        if (!remoteId) throw Error(uncertain);
      }
      if (!orderId.test(remoteId)) throw Error(mismatch);
      if (cancel) {
        const key = createHash("sha256")
          .update("cancel:" + row.id)
          .digest("hex")
          .slice(0, 32);
        try {
          await this.client.request(
            token,
            "/v1/orders/" + remoteId + "/cancel",
            {
              key,
            },
          );
        } catch {
          /* Cancellation can race a successful scan. Only a GET may release the order. */
        }
      }
      return this.lookup(row, token, remoteId, ledger);
    });
  }
}
