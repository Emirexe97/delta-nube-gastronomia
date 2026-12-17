import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeFiscalProfile,
  normalizeWsassApplicant,
  suggestInvoiceClass,
} from "./fiscal-preview";

test("WSASS: el solicitante es una persona, no el emisor societario", () => {
  assert.equal(normalizeWsassApplicant("20-12345678-6"), "20123456786");
  assert.throws(() => normalizeWsassApplicant("30-12345678-1"), /personal/);
  assert.throws(() => normalizeWsassApplicant("20-12345678-7"), /WSASS/);
});

test("misma matriz local de kioscos para las doce combinaciones, sin medio de pago", () => {
  const receivers = [
    "CONSUMIDOR_FINAL",
    "EXENTO",
    "RESPONSABLE_INSCRIPTO",
    "MONOTRIBUTO",
  ] as const;
  for (const issuer of [
    "MONOTRIBUTO",
    "EXENTO",
    "RESPONSABLE_INSCRIPTO",
  ] as const) {
    assert.deepEqual(
      receivers.map((r) => suggestInvoiceClass(issuer, r)),
      issuer === "RESPONSABLE_INSCRIPTO"
        ? ["B", "B", "A", "A"]
        : ["C", "C", "C", "C"],
    );
  }
  assert.throws(
    () => suggestInvoiceClass("RESPONSABLE_INSCRIPTO", "OTRO" as never),
    /condiciones/,
  );
  assert.throws(
    () => suggestInvoiceClass("CONSUMIDOR_FINAL" as never, "EXENTO"),
    /condiciones/,
  );
});
test("perfil local: valida CUIT, condición, razón social y punto sin aceptar claves ni modo de producción", () => {
  const valid = {
    enabled: true,
    taxpayerName: " Local de prueba  ",
    taxId: "30-12345678-1",
    pointOfSaleNumber: 99999,
    issuerTaxCondition: "EXENTO" as const,
  };
  const extended = {
    ...valid,
    environment: "PRODUCCION",
    certificatePem: "no se guarda",
    privateKeyPem: "prueba",
  };
  assert.deepEqual(normalizeFiscalProfile(extended), {
    ...valid,
    taxId: "30123456781",
    taxpayerName: "Local de prueba",
  });
  for (const patch of [
    { taxId: "30123456780" },
    { taxId: "00000000000" },
    { taxId: "30zz12345678-1" },
    { pointOfSaleNumber: 0 },
    { pointOfSaleNumber: 100000 },
    { pointOfSaleNumber: 1.2 },
    { enabled: "false" },
    { issuerTaxCondition: "" },
    { taxpayerName: " " },
  ])
    assert.throws(() =>
      normalizeFiscalProfile({ ...valid, ...patch } as typeof valid),
    );
});
