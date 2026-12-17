import { DOMParser, type Element } from "@xmldom/xmldom";
import type { FiscalProfile } from "@gastronomy/contracts";

// The transport has no configurable endpoint and no write operation.
const wsaa = "https://wsaahomo.afip.gov.ar/ws/services/LoginCms";
const wsfe = "https://wswhomo.afip.gov.ar/wsfev1/service.asmx";
const ns = "http://ar.gov.afip.dif.FEV1/";
const soap = "http://schemas.xmlsoap.org/soap/envelope/";
type Method =
  | "loginCms"
  | "FEDummy"
  | "FEParamGetPtosVenta"
  | "FEParamGetTiposCbte"
  | "FECompUltimoAutorizado";
type Ticket = {
  token: string;
  sign: string;
  expires: number;
  identity: string;
};
export type TestSigner = {
  fingerprint: string;
  signLogin: (now: Date) => string;
};
export class ArcaServiceError extends Error {}
const invalid =
  "Respuesta de homologación incompleta. No se pudo verificar la conexión.";
const maxBytes = 1_048_576;

function parse(xml: string) {
  if (!xml || /<!DOCTYPE|<!ENTITY/i.test(xml))
    throw new ArcaServiceError(invalid);
  try {
    const root = new DOMParser({
      onError() {
        throw new ArcaServiceError(invalid);
      },
    }).parseFromString(xml, "application/xml").documentElement;
    if (root) return root;
  } catch {
    /* Never expose a parser exception or an XML fragment. */
  }
  throw new ArcaServiceError(invalid);
}
function children(node: Element, name: string) {
  const matches = Array.from(node.childNodes).filter(
    (c): c is Element => c.nodeType === 1 && (c as Element).localName === name,
  );
  if (node.namespaceURI === ns && matches.some((c) => c.namespaceURI !== ns))
    throw new ArcaServiceError(invalid);
  return matches;
}
function optional(node: Element, name: string) {
  const found = children(node, name);
  if (found.length > 1) throw new ArcaServiceError(invalid);
  return found[0];
}
function child(node: Element, name: string) {
  const found = optional(node, name);
  if (!found) throw new ArcaServiceError(invalid);
  return found;
}
function field(node: Element, name: string) {
  const el = child(node, name);
  if (Array.from(el.childNodes).some((n) => n.nodeType === 1))
    throw new ArcaServiceError(invalid);
  return el.textContent?.trim() ?? "";
}
function escaped(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
async function readBody(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new ArcaServiceError(invalid);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ArcaServiceError(invalid);
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.concat(chunks),
  );
}

async function send(transport: typeof fetch, method: Method, contents = "") {
  const login = method === "loginCms";
  const namespace = login ? "http://wsaa.view.sua.dvadac.desein.afip.gov" : ns;
  const call =
    "<" +
    method +
    ' xmlns="' +
    namespace +
    '">' +
    contents +
    "</" +
    method +
    ">";
  let response: Response, text: string;
  try {
    response = await transport(login ? wsaa : wsfe, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: login ? '""' : ns + method,
      },
      body:
        '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="' +
        soap +
        '"><soap:Body>' +
        call +
        "</soap:Body></soap:Envelope>",
    });
    text = await readBody(response);
  } catch {
    throw new ArcaServiceError(
      "No se pudo conectar con ARCA en homologación (" +
        method +
        "). Verificá Internet y volvé a intentar.",
    );
  }
  const envelope = parse(text);
  if (envelope.localName !== "Envelope" || envelope.namespaceURI !== soap)
    throw new ArcaServiceError(invalid);
  const body = child(envelope, "Body");
  if (body.namespaceURI !== soap) throw new ArcaServiceError(invalid);
  const fault = optional(body, "Fault");
  if (
    fault &&
    login &&
    /ya posee un TA|ya tiene un TA|alreadyAuthenticated/i.test(
      fault.textContent ?? "",
    )
  )
    throw new ArcaServiceError(
      "ARCA informa un ticket de prueba vigente. Si reiniciaste el POS, esperá su vencimiento antes de volver a verificar.",
    );
  if (!response.ok || fault)
    throw new ArcaServiceError(
      "ARCA rechazó " +
        method +
        " en homologación. Revisá el certificado y la autorización de wsfe.",
    );
  const reply = child(body, method + "Response");
  if (reply.namespaceURI !== namespace) throw new ArcaServiceError(invalid);
  if (login) return reply;
  const result = child(reply, method + "Result");
  const errors = optional(result, "Errors");
  if (
    errors &&
    (errors.textContent?.trim() ||
      Array.from(errors.childNodes).some((n) => n.nodeType === 1))
  ) {
    const list = children(errors, "Err");
    if (
      method === "FEParamGetPtosVenta" &&
      list.length === 1 &&
      Array.from(errors.childNodes).filter((n) => n.nodeType === 1).length ===
        1 &&
      field(list[0]!, "Code") === "602" &&
      !optional(result, "ResultGet")
    )
      return null;
    throw new ArcaServiceError(
      "ARCA no pudo verificar " +
        method +
        ". Revisá el CUIT, el punto de venta y la autorización de wsfe.",
    );
  }
  return result;
}

function activePoints(result: Element | null) {
  if (!result) return [];
  const seen = new Set<number>(),
    active: number[] = [];
  for (const point of children(child(result, "ResultGet"), "PtoVenta")) {
    const number = field(point, "Nro"),
      n = Number(number);
    if (!/^\d{1,5}$/.test(number) || !n || seen.has(n))
      throw new ArcaServiceError(invalid);
    seen.add(n);
    const end = optional(point, "FchBaja")?.textContent?.trim() ?? "";
    if (
      field(point, "Bloqueado") === "N" &&
      /^CAE(?:$|[\s/-])/i.test(field(point, "EmisionTipo")) &&
      ["", "0", "00000000", "NULL"].includes(end.toUpperCase())
    )
      active.push(n);
  }
  return active.sort((a, b) => a - b);
}

export function testWsfe(
  transport: typeof fetch = (...args) => fetch(...args),
) {
  let ticket: Ticket | undefined;
  async function health() {
    const result = await send(transport, "FEDummy");
    if (
      !result ||
      !["AppServer", "DbServer", "AuthServer"].every(
        (name) => field(result, name) === "OK",
      )
    )
      throw new ArcaServiceError(
        "El servicio de facturación de prueba no está disponible en su totalidad.",
      );
  }
  async function login(profile: FiscalProfile, signer: TestSigner) {
    const identity = profile.taxId + ":" + signer.fingerprint;
    const now = new Date();
    if (
      ticket?.identity === identity &&
      ticket.expires > now.getTime() + 30_000
    )
      return ticket;
    ticket = undefined;
    const signed = signer.signLogin(now);
    const reply = await send(
      transport,
      "loginCms",
      "<in0>" + escaped(signed) + "</in0>",
    );
    const ta = parse(field(reply!, "loginCmsReturn"));
    if (ta.localName !== "loginTicketResponse")
      throw new ArcaServiceError(invalid);
    const credentials = child(ta, "credentials");
    const token = field(credentials, "token"),
      sign = field(credentials, "sign");
    const expires = Date.parse(field(child(ta, "header"), "expirationTime"));
    if (
      !token ||
      !sign ||
      !Number.isFinite(expires) ||
      expires <= Date.now() + 30_000
    )
      throw new ArcaServiceError(invalid);
    ticket = { token, sign, expires, identity };
    return ticket;
  }
  async function check(profile: FiscalProfile, signer: TestSigner) {
    if (
      !/^\d{11}$/.test(profile.taxId) ||
      !Number.isInteger(profile.pointOfSaleNumber) ||
      profile.pointOfSaleNumber < 1 ||
      profile.pointOfSaleNumber > 99999
    )
      throw new ArcaServiceError("Revisá los datos del emisor.");
    await health();
    const ta = await login(profile, signer);
    const auth =
      "<Auth><Token>" +
      escaped(ta.token) +
      "</Token><Sign>" +
      escaped(ta.sign) +
      "</Sign><Cuit>" +
      profile.taxId +
      "</Cuit></Auth>";
    const points = activePoints(
      await send(transport, "FEParamGetPtosVenta", auth),
    );
    const checkedClasses: Array<"A" | "B" | "C"> = [];
    const pv = profile.pointOfSaleNumber;
    if (points.includes(pv)) {
      const types = await send(transport, "FEParamGetTiposCbte", auth);
      const catalog = children(child(types!, "ResultGet"), "CbteTipo");
      const day = new Date(Date.now() - 3 * 3600_000)
        .toISOString()
        .slice(0, 10)
        .replaceAll("-", "");
      const candidates =
        profile.issuerTaxCondition === "RESPONSABLE_INSCRIPTO"
          ? ([
              ["A", 1],
              ["B", 6],
            ] as const)
          : ([["C", 11]] as const);
      for (const [name, code] of candidates) {
        const present = catalog.some((t) => {
          const from = optional(t, "FchDesde")?.textContent?.trim() ?? "";
          const to = optional(t, "FchHasta")?.textContent?.trim() ?? "";
          return (
            field(t, "Id") === String(code) &&
            (!from || (/^\d{8}$/.test(from) && from <= day)) &&
            (!to || to === "00000000" || (/^\d{8}$/.test(to) && to >= day))
          );
        });
        if (!present) continue;
        const last = await send(
          transport,
          "FECompUltimoAutorizado",
          auth + "<PtoVta>" + pv + "</PtoVta><CbteTipo>" + code + "</CbteTipo>",
        );
        if (
          !last ||
          field(last, "PtoVta") !== String(pv) ||
          field(last, "CbteTipo") !== String(code) ||
          !/^\d{1,8}$/.test(field(last, "CbteNro"))
        )
          throw new ArcaServiceError(invalid);
        checkedClasses.push(name);
      }
    }
    return {
      checkedAt: new Date().toISOString(),
      activePoints: points,
      checkedClasses,
    };
  }
  return { health, check };
}
