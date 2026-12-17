import { test } from "node:test";
import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import forge from "node-forge";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import * as keys from "./arca-homologation-key.ts";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import { testIssuer } from "./arca-homologation-ca.ts";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import * as ws from "./arca-homologation-ws.ts";

const profile = {
  enabled: true,
  taxpayerName: "Pizzería QA",
  taxId: "30123456781",
  pointOfSaleNumber: 7,
  issuerTaxCondition: "RESPONSABLE_INSCRIPTO",
} as const;

test("CSR local y firma CMS: solo la clave, el CUIT y la autoridad correctos", async () => {
  const applicantTaxId = "20123456786";
  const material = await keys.newTestRequest(
    profile.taxpayerName,
    applicantTaxId,
  );
  const csr = forge.pki.certificationRequestFromPem(material.csrPem);
  assert.ok(csr.verify());
  assert.equal(
    csr.subject.getField({ type: "2.5.4.5" }).value,
    "CUIT " + applicantTaxId,
  );
  assert.equal(
    forge.util.decodeUtf8(csr.subject.getField("O").value),
    profile.taxpayerName,
  );
  assert.equal((csr.publicKey as forge.pki.rsa.PublicKey).n.bitLength(), 2048);
  assert.doesNotMatch(material.csrPem, /PRIVATE KEY/);
  assert.equal(
    testIssuer.fingerprint256.replaceAll(":", ""),
    "40FDCAA7BAF766D3A644E60759D4EA48DD9EABE2D542EFEB5EF073B68957769E",
  );

  // Test-only CA, never added to the desktop trust store.
  const caPair = forge.pki.rsa.generateKeyPair(2048);
  const ca = forge.pki.createCertificate();
  ca.publicKey = caPair.publicKey;
  ca.serialNumber = "01";
  ca.validity.notBefore = new Date(Date.now() - 3600000);
  ca.validity.notAfter = new Date(Date.now() + 3600000);
  ca.setSubject([{ name: "commonName", value: "QA offline" }]);
  ca.setIssuer(ca.subject.attributes);
  ca.setExtensions([
    { name: "basicConstraints", cA: true },
    { name: "keyUsage", keyCertSign: true },
  ]);
  ca.sign(caPair.privateKey, forge.md.sha256.create());
  const issuer = new X509Certificate(forge.pki.certificateToPem(ca));
  function leaf(offset: number) {
    const cert = forge.pki.createCertificate();
    cert.publicKey = csr.publicKey!;
    cert.serialNumber = "02";
    cert.validity.notBefore = new Date(Date.now() - 600000);
    cert.validity.notAfter = new Date(Date.now() + offset);
    cert.setSubject(csr.subject.attributes);
    cert.setIssuer(ca.subject.attributes);
    cert.setExtensions([
      { name: "basicConstraints", cA: false },
      { name: "keyUsage", digitalSignature: true },
    ]);
    cert.sign(caPair.privateKey, forge.md.sha256.create());
    return forge.pki.certificateToPem(cert);
  }
  const pem = leaf(600000);
  const verified = keys.readTestCertificate(pem, issuer);
  const signer = keys.signerForTest(verified, material);
  const cms = Buffer.from(signer.signLogin(new Date()), "base64").toString(
    "binary",
  );
  assert.match(cms, /<service>wsfe<\/service>/);
  assert.doesNotMatch(cms, /PRIVATE KEY/);
  assert.throws(() => keys.readTestCertificate(pem, testIssuer));
  assert.throws(
    () =>
      keys.signerForTest(verified, {
        ...material,
        applicantTaxId: profile.taxId,
      }),
    /CUIT/,
  );
  assert.throws(() => keys.readTestCertificate(leaf(-1000), issuer));
  assert.throws(() =>
    keys.signerForTest(verified, {
      ...material,
      privateKeyPem: forge.pki.privateKeyToPem(caPair.privateKey),
    }),
  );
});

const ns = "http://ar.gov.afip.dif.FEV1/";
const wrap = (s: string) =>
  '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>' +
  s +
  "</s:Body></s:Envelope>";
const reply = (method: string, s: string) =>
  wrap(
    "<" +
      method +
      'Response xmlns="' +
      ns +
      '"><' +
      method +
      "Result>" +
      s +
      "</" +
      method +
      "Result></" +
      method +
      "Response>",
  );
const ok =
  "<AppServer>OK</AppServer><DbServer>OK</DbServer><AuthServer>OK</AuthServer>";
const signer = { fingerprint: "cert-a", signLogin: () => "signed-TRA" };
function point(n: number, type = "CAE", blocked = "N", end = "") {
  return (
    "<PtoVenta><Nro>" +
    n +
    "</Nro><EmisionTipo>" +
    type +
    "</EmisionTipo><Bloqueado>" +
    blocked +
    "</Bloqueado><FchBaja>" +
    end +
    "</FchBaja></PtoVenta>"
  );
}
function fixture(overrides: Record<string, string> = {}) {
  const calls: string[] = [];
  const payloads: string[] = [];
  const server = ws.testWsfe(async (url, opts) => {
    const action = new Headers(opts?.headers).get("soapaction")!;
    const login = action === '""';
    const method = login ? "loginCms" : action.slice(ns.length);
    const body = String(opts?.body);
    calls.push(method);
    payloads.push(body);
    assert.equal(
      url,
      login
        ? "https://wsaahomo.afip.gov.ar/ws/services/LoginCms"
        : "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
    );
    assert.equal(opts?.redirect, "error");
    assert.equal(opts?.method, "POST");
    assert.ok(opts?.signal);
    assert.ok(body.includes("<" + method + " "));
    if (overrides[method] !== undefined) return new Response(overrides[method]);
    if (login) {
      const ta =
        "<loginTicketResponse><header><expirationTime>" +
        new Date(Date.now() + 3600000).toISOString() +
        "</expirationTime></header><credentials><token>test-token</token><sign>test-sign</sign></credentials></loginTicketResponse>";
      return new Response(
        wrap(
          '<loginCmsResponse xmlns="http://wsaa.view.sua.dvadac.desein.afip.gov"><loginCmsReturn>' +
            ta.replaceAll("<", "&lt;").replaceAll(">", "&gt;") +
            "</loginCmsReturn></loginCmsResponse>",
        ),
      );
    }
    const code = body.match(/<CbteTipo>(\d+)</)?.[1];
    const results: Record<string, string> = {
      FEDummy: ok,
      FEParamGetPtosVenta:
        "<ResultGet>" +
        point(9, "CAE", "N", "NULL") +
        point(7, "CAE - Monotributo") +
        point(2, "CAEA") +
        point(5, "CAE", "S") +
        point(1, "CAE", "N", "20201231") +
        "</ResultGet>",
      FEParamGetTiposCbte:
        "<ResultGet>" +
        [1, 6, 11]
          .map(
            (id) =>
              "<CbteTipo><Id>" +
              id +
              "</Id><FchDesde>20090101</FchDesde><FchHasta/></CbteTipo>",
          )
          .join("") +
        "</ResultGet>",
      FECompUltimoAutorizado:
        "<PtoVta>7</PtoVta><CbteTipo>" +
        code +
        "</CbteTipo><CbteNro>0</CbteNro>",
    };
    assert.ok(results[method]);
    return new Response(reply(method, results[method]!));
  });
  return { server, calls, payloads };
}

test("solo lectura: comprueba servicio, ticket, puntos CAE y numeración sin reservar ni emitir", async () => {
  const { server, calls, payloads } = fixture();
  const result = await server.check(profile, signer);
  assert.deepEqual(calls, [
    "FEDummy",
    "loginCms",
    "FEParamGetPtosVenta",
    "FEParamGetTiposCbte",
    "FECompUltimoAutorizado",
    "FECompUltimoAutorizado",
  ]);
  assert.deepEqual(result.activePoints, [7, 9]);
  assert.deepEqual(result.checkedClasses, ["A", "B"]);
  assert.doesNotMatch(
    JSON.stringify(result),
    /test-token|test-sign|30123456781|signed-TRA/,
  );
  assert.doesNotMatch(payloads[0]!, /Auth|Cuit|30123456781|signed-TRA/);
  assert.match(payloads[1]!, /<in0>signed-TRA<\/in0>/);
  assert.match(payloads[2]!, /<Cuit>30123456781<\/Cuit>/);
  const mono = await server.check(
    { ...profile, issuerTaxCondition: "MONOTRIBUTO" },
    signer,
  );
  assert.deepEqual(mono.checkedClasses, ["C"]);
  assert.equal(calls.filter((x) => x === "loginCms").length, 1);
  await server.check(profile, { ...signer, fingerprint: "cert-b" });
  await server.check(
    { ...profile, taxId: "20123456786" },
    { ...signer, fingerprint: "cert-b" },
  );
  assert.equal(calls.filter((x) => x === "loginCms").length, 3);
});

test("no sustituye un punto inactivo ni consulta clases fuera de vigencia", async () => {
  const { server, calls } = fixture();
  const result = await server.check(
    { ...profile, pointOfSaleNumber: 2 },
    signer,
  );
  assert.deepEqual(result.activePoints, [7, 9]);
  assert.deepEqual(result.checkedClasses, []);
  assert.deepEqual(calls, ["FEDummy", "loginCms", "FEParamGetPtosVenta"]);
  const empty = fixture({
    FEParamGetPtosVenta: reply(
      "FEParamGetPtosVenta",
      "<Errors><Err><Code>602</Code></Err></Errors>",
    ),
  });
  assert.deepEqual(
    (await empty.server.check(profile, signer)).activePoints,
    [],
  );
  const old = fixture({
    FEParamGetTiposCbte: reply(
      "FEParamGetTiposCbte",
      "<ResultGet><CbteTipo><Id>6</Id><FchHasta>20200101</FchHasta></CbteTipo><CbteTipo><Id>1</Id><FchDesde>20990101</FchDesde></CbteTipo></ResultGet>",
    ),
  });
  assert.deepEqual(
    (await old.server.check(profile, signer)).checkedClasses,
    [],
  );
  assert.ok(!old.calls.includes("FECompUltimoAutorizado"));
});

test("rechaza errores, XML ambiguo o excesivo y discrepancias sin filtrar contenido", async () => {
  const cases: Record<string, string>[] = [
    { FEDummy: "<!DOCTYPE doc>" + reply("FEDummy", ok) },
    { FEDummy: reply("FEDummy", ok + "<AppServer>OK</AppServer>") },
    { FEDummy: reply("FEDummy", ok.replace("OK", "FAIL")) },
    { FEDummy: reply("FEDummy", ok).replace(ns, "urn:otra") },
    {
      FEDummy: reply(
        "FEDummy",
        ok.replace("<AppServer>", '<AppServer xmlns="urn:otra">'),
      ),
    },
    {
      FEDummy: reply(
        "FEDummy",
        ok + "<Errors><Error>test-token</Error></Errors>",
      ),
    },
    { FEDummy: "x".repeat(1048577) },
    {
      loginCms: wrap(
        "<s:Fault><faultstring>test-token</faultstring></s:Fault>",
      ),
    },
    {
      loginCms: wrap(
        "<loginCmsResponse><loginCmsReturn>test-token</loginCmsReturn></loginCmsResponse>",
      ),
    },
    {
      FEParamGetPtosVenta: reply(
        "FEParamGetPtosVenta",
        "<ResultGet>" + point(7) + point(7) + "</ResultGet>",
      ),
    },
    {
      FEParamGetPtosVenta: reply(
        "FEParamGetPtosVenta",
        "<Errors><Err><Code>501</Code><Msg>test-token</Msg></Err></Errors>",
      ),
    },
    {
      FECompUltimoAutorizado: reply(
        "FECompUltimoAutorizado",
        "<PtoVta>8</PtoVta><CbteTipo>1</CbteTipo><CbteNro>2</CbteNro>",
      ),
    },
    {
      FECompUltimoAutorizado: reply(
        "FECompUltimoAutorizado",
        "<PtoVta>7</PtoVta><CbteTipo>6</CbteTipo><CbteNro>2</CbteNro>",
      ),
    },
  ];
  for (const item of cases) {
    await assert.rejects(
      fixture(item).server.check(profile, signer),
      (e: unknown) =>
        e instanceof ws.ArcaServiceError &&
        !/test-token|test-sign|30123456781|signed-TRA/.test(e.message),
    );
  }
  await assert.rejects(
    ws
      .testWsfe(async () => {
        throw Error("test-token");
      })
      .health(),
    /Verificá Internet/,
  );
  await assert.rejects(
    fixture({
      loginCms: wrap(
        "<s:Fault><faultstring>alreadyAuthenticated</faultstring></s:Fault>",
      ),
    }).server.check(profile, signer),
    /ticket de prueba vigente/,
  );
});
