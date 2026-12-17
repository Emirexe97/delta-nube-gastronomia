import {
  X509Certificate,
  createPrivateKey,
  generateKeyPair,
} from "node:crypto";
import { promisify } from "node:util";
import forge from "node-forge";

export interface RequestMaterial {
  applicantTaxId: string;
  privateKeyPem: string;
  csrPem: string;
}
export async function newTestRequest(
  taxpayerName: string,
  applicantTaxId: string,
): Promise<RequestMaterial> {
  const pair = await promisify(generateKeyPair)("rsa", {
    modulusLength: 2048,
    publicExponent: 65537,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const csr = forge.pki.createCertificationRequest();
  csr.publicKey = forge.pki.publicKeyFromPem(pair.publicKey);
  csr.setSubject([
    { name: "countryName", value: "AR" },
    {
      name: "organizationName",
      value: Array.from(taxpayerName).slice(0, 64).join(""),
      valueTagClass: forge.asn1.Type.UTF8 as number,
    },
    { name: "commonName", value: "DeltaNubeGastronomiaHomo" },
    { type: "2.5.4.5", value: "CUIT " + applicantTaxId },
  ]);
  csr.sign(
    forge.pki.privateKeyFromPem(pair.privateKey),
    forge.md.sha256.create(),
  );
  if (!csr.verify()) throw Error("Solicitud no verificable.");
  return {
    applicantTaxId,
    privateKeyPem: pair.privateKey,
    csrPem: forge.pki.certificationRequestToPem(csr),
  };
}

export function readTestCertificate(
  certificatePem: string,
  issuer: X509Certificate,
) {
  const cert = new X509Certificate(certificatePem);
  const now = Date.now();
  if (
    !issuer.ca ||
    cert.ca ||
    !cert.checkIssued(issuer) ||
    !cert.verify(issuer.publicKey) ||
    [issuer, cert].some(
      (c) => !(Date.parse(c.validFrom) <= now && now < Date.parse(c.validTo)),
    )
  ) {
    throw Error("Certificado de prueba no válido.");
  }
  const certificate = forge.pki.certificateFromPem(certificatePem);
  const ids = certificate.subject.attributes.filter(
    (a) => a.type === "2.5.4.5",
  );
  const applicantTaxId = /^CUIT (\d{11})$/i.exec(
    String(ids[0]?.value).trim(),
  )?.[1];
  if (ids.length !== 1 || !applicantTaxId)
    throw Error("No se pudo verificar el CUIT del certificado.");
  return { cert, certificate, applicantTaxId };
}

export function signerForTest(
  { cert, certificate, applicantTaxId }: ReturnType<typeof readTestCertificate>,
  material: RequestMaterial,
) {
  if (material.applicantTaxId !== applicantTaxId)
    throw Error("No coincide el CUIT del certificado.");
  if (!cert.checkPrivateKey(createPrivateKey(material.privateKeyPem)))
    throw Error("El certificado no corresponde a esta solicitud.");
  return {
    fingerprint: cert.fingerprint256,
    signLogin(at: Date) {
      const generated = new Date(at.getTime() - 60_000).toISOString();
      const expires = new Date(at.getTime() + 10 * 60_000).toISOString();
      const request =
        '<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header>' +
        "<uniqueId>" +
        Math.floor(at.getTime() / 1000) +
        "</uniqueId><generationTime>" +
        generated +
        "</generationTime><expirationTime>" +
        expires +
        "</expirationTime></header><service>wsfe</service></loginTicketRequest>";
      const cms = forge.pkcs7.createSignedData();
      cms.content = forge.util.createBuffer(request, "utf8");
      cms.addCertificate(certificate);
      const oids = forge.pki.oids;
      cms.addSigner({
        key: forge.pki.privateKeyFromPem(material.privateKeyPem),
        certificate,
        digestAlgorithm: oids.sha256!,
        authenticatedAttributes: [
          { type: oids.contentType!, value: oids.data! },
          { type: oids.messageDigest! },
          { type: oids.signingTime!, value: at as unknown as string },
        ],
      });
      cms.sign({ detached: false });
      return forge.util.encode64(forge.asn1.toDer(cms.toAsn1()).getBytes());
    },
  };
}
