import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  open,
  mkdir,
  writeFile,
  link,
  unlink,
  readdir,
} from "node:fs/promises";
import { normalizeWsassApplicant } from "@gastronomy/domain";
import { join, extname } from "node:path";
import type {
  ArcaTestRequest,
  ArcaTestStatus,
  FiscalProfile,
} from "@gastronomy/contracts";
import { testIssuer } from "./arca-homologation-ca";
import {
  newTestRequest,
  readTestCertificate,
  signerForTest,
  type RequestMaterial,
} from "./arca-homologation-key";
import { testWsfe, ArcaServiceError } from "./arca-homologation-ws";

type Options = {
  profile: () => FiscalProfile | null;
  directory: string;
  storage: {
    isAvailable(): boolean;
    encryptString(value: string): Buffer;
    decryptString(value: Buffer): string;
  };
  saveCsrPath: () => Promise<string | undefined>;
  selectCertPath: () => Promise<string | undefined>;
};
class SetupError extends Error {}
const unavailable =
  "No se pudo acceder a la clave de homologación de este equipo. No se reemplazó la clave.";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

async function readSmallFile(path: string) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > 65536) throw Error();
  const file = await open(path, "r");
  try {
    const buf = Buffer.alloc(65537);
    const { bytesRead } = await file.read(buf, 0, buf.length, 0);
    if (bytesRead !== stat.size || bytesRead === 0) throw Error();
    return buf.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

async function exists(file: string) {
  try {
    await lstat(file);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw new SetupError(unavailable);
  }
}

export function createArcaTest(options: Options) {
  const ws = testWsfe();
  const prefix = (p: FiscalProfile) =>
    hash("homologacion:wsfe:" + p.taxId) + "-";
  async function hasRequest(p: FiscalProfile) {
    if (!(await exists(options.directory))) return false;
    const files = await readdir(options.directory, { withFileTypes: true });
    const start = prefix(p);
    return files.some(
      (f) => f.isFile() && f.name.startsWith(start) && f.name.endsWith(".bin"),
    );
  }
  function profileId(p: FiscalProfile) {
    return hash(JSON.stringify(p));
  }
  function current(expected: string) {
    const saved = options.profile();
    if (!saved?.enabled || profileId(saved) !== expected)
      throw new SetupError(
        "El emisor cambió o está desactivado. Cerrá y volvé a abrir Homologación.",
      );
    return saved;
  }
  async function status(
    outcome: ArcaTestStatus["outcome"],
    result?: ArcaTestStatus["result"],
  ): Promise<ArcaTestStatus> {
    const p = options.profile();
    return {
      environment: "HOMOLOGACION",
      outcome,
      result,
      profile: p?.enabled
        ? {
            id: profileId(p),
            taxpayerName: p.taxpayerName,
            pointOfSaleNumber: p.pointOfSaleNumber,
            hasRequest: await hasRequest(p),
          }
        : null,
    };
  }

  async function material(
    p: FiscalProfile,
    applicantTaxId: string,
    allowCreate: boolean,
  ) {
    if (!options.storage.isAvailable())
      throw new SetupError(
        "El cifrado seguro del equipo no está disponible. No se guardó ninguna clave.",
      );
    const path = join(
      options.directory,
      prefix(p) + hash(p.taxId + ":" + applicantTaxId) + ".bin",
    );
    try {
      if (await exists(path)) {
        const saved = JSON.parse(
          options.storage.decryptString(await readSmallFile(path)),
        );
        if (
          saved.taxId !== p.taxId ||
          saved.applicantTaxId !== applicantTaxId ||
          typeof saved.privateKeyPem !== "string" ||
          typeof saved.csrPem !== "string" ||
          !/^-----BEGIN CERTIFICATE REQUEST-----[a-zA-Z0-9+/=\r\n]+-----END CERTIFICATE REQUEST-----\s*$/.test(
            saved.csrPem,
          )
        )
          throw Error();
        return saved as RequestMaterial;
      }
      if (!allowCreate)
        throw new SetupError(
          "Este certificado no tiene una solicitud local para el emisor y titular de WSASS elegidos.",
        );
      const created = await newTestRequest(p.taxpayerName, applicantTaxId);
      current(profileId(p));
      const encrypted = options.storage.encryptString(
        JSON.stringify({ taxId: p.taxId, ...created }),
      );
      await mkdir(options.directory, { recursive: true, mode: 0o700 });
      // Link a complete file without overwriting another request for this CUIT.
      const temporary = path + "." + randomUUID() + ".tmp";
      await writeFile(temporary, encrypted, { mode: 0o600, flag: "wx" });
      try {
        await link(temporary, path);
      } finally {
        await unlink(temporary);
      }
      return created;
    } catch (e) {
      if (e instanceof SetupError) throw e;
      throw new SetupError(unavailable);
    }
  }

  let busy = false;
  return async (input: ArcaTestRequest): Promise<ArcaTestStatus> => {
    if (busy) throw Error("Ya hay una comprobación de homologación en curso.");
    busy = true;
    try {
      if (input?.action === "STATUS") return await status("STATUS");
      if (input?.action === "HEALTH") {
        await ws.health();
        return await status("SERVICE_OK");
      }
      if (input?.action !== "EXPORT_CSR" && input?.action !== "CHECK")
        throw new SetupError("Acción de homologación no válida.");
      const p = current(input.profileId);
      if (input.action === "EXPORT_CSR") {
        let applicant: string;
        try {
          applicant = normalizeWsassApplicant(input.applicantTaxId);
        } catch {
          throw new SetupError(
            "Revisá la CUIT personal con la que ingresás a WSASS. No uses la de una empresa.",
          );
        }
        const destination = await options.saveCsrPath();
        if (!destination) return await status("CANCELED");
        current(input.profileId);
        if (extname(destination).toLowerCase() !== ".csr")
          throw new SetupError("Guardá la solicitud con extensión .csr.");
        const { csrPem } = await material(p, applicant, true);
        current(input.profileId);
        try {
          await writeFile(destination, csrPem, {
            encoding: "ascii",
            flag: "wx",
            mode: 0o600,
          });
        } catch {
          throw new SetupError(
            "No se pudo guardar el CSR. Elegí un nombre nuevo en una carpeta con permiso de escritura.",
          );
        }
        return await status("CSR_SAVED");
      }
      const certificatePath = await options.selectCertPath();
      if (!certificatePath) return await status("CANCELED");
      current(input.profileId);
      let signer;
      try {
        if (
          ![".crt", ".pem", ".cer"].includes(
            extname(certificatePath).toLowerCase(),
          )
        )
          throw Error();
        const pem = (await readSmallFile(certificatePath))
          .toString("utf8")
          .trim();
        if (
          !/^-----BEGIN CERTIFICATE-----[a-zA-Z0-9+/=\r\n]+-----END CERTIFICATE-----$/.test(
            pem,
          )
        )
          throw Error();
        const verified = readTestCertificate(pem, testIssuer);
        const local = await material(p, verified.applicantTaxId, false);
        signer = signerForTest(verified, local);
      } catch (e) {
        if (e instanceof SetupError) throw e;
        throw new SetupError(
          "Elegí el certificado público PEM de WSASS vigente, emitido para la solicitud de este equipo. No uses una clave privada ni un certificado de producción.",
        );
      }
      current(input.profileId);
      const result = await ws.check(p, signer);
      current(input.profileId);
      return await status("CHECKED", result);
    } catch (e) {
      if (e instanceof SetupError || e instanceof ArcaServiceError) throw e;
      throw Error("No se pudo completar la verificación de homologación.");
    } finally {
      busy = false;
    }
  };
}
