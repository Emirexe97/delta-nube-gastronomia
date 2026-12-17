import { test } from "node:test";
import assert from "node:assert/strict";
import type { FiscalReviewInput } from "@gastronomy/contracts";
import {
  fiscalReceiverIdentity,
  finalConsumerIdThresholdMinor,
} from "./fiscal-preview";

const base: FiscalReviewInput = {
  orderId: "qa",
  version: 1,
  receiver: "CONSUMIDOR_FINAL",
};
const identified: FiscalReviewInput = {
  ...base,
  receiver: "MONOTRIBUTO",
  receiverName: " Cliente  ficticio ",
  receiverAddress: "Calle QA 123",
  receiverTaxId: "20-12345678-6",
};
test("receptor local: valida y normaliza CUIT, denominación y domicilio sin consultar el padrón", () => {
  for (const receiver of [
    "RESPONSABLE_INSCRIPTO",
    "EXENTO",
    "MONOTRIBUTO",
  ] as const) {
    assert.deepEqual(fiscalReceiverIdentity({ ...identified, receiver }, 1), {
      number: "20123456786",
      type: "CUIT",
      name: "Cliente ficticio",
      address: "Calle QA 123",
    });
  }
  for (const invalid of [
    { receiver: "OTRA" },
    { receiverTaxId: "20123456780" },
    { receiverTaxId: "20-00000000-0" },
    { receiverName: "  " },
    { receiverName: "A\u0000B" },
    { receiverAddress: "12345" },
    { receiverName: "A".repeat(121) },
    { receiverAddress: " \n" },
    { receiverDocumentType: "DNI" },
  ])
    assert.throws(() =>
      fiscalReceiverIdentity(
        { ...identified, ...invalid } as FiscalReviewInput,
        500,
      ),
    );
});
test("consumidor final: el límite en centavos es inclusivo y sin documento no se admite un número residual", () => {
  assert.equal(finalConsumerIdThresholdMinor, 1_000_000_000);
  assert.equal(fiscalReceiverIdentity(base, 999999999).type, "NONE");
  for (const value of [1000000000, 1000000001, NaN])
    assert.throws(() => fiscalReceiverIdentity(base, value), /identificá/);
  assert.throws(
    () => fiscalReceiverIdentity({ ...base, receiverTaxId: "12345678" }, 1),
    /tipo de documento/,
  );
  assert.throws(() =>
    fiscalReceiverIdentity({ ...base, receiverName: "Cliente anterior" }, 1),
  );
});
test("consumidor identificado: documento argentino, extranjero y CUIT solicitado aun por debajo del límite", () => {
  for (const [type, raw, number] of [
    ["DNI", "12.345.678", "12345678"],
    ["CUIL", "20-12345678-6", "20123456786"],
    ["CDI", "20123456786", "20123456786"],
    ["PASSPORT", " ab12345 ", "AB12345"],
    ["FOREIGN_ID", "x-1234", "X-1234"],
    ["CUIT", "20-12345678-6", "20123456786"],
  ] as const) {
    const input = { ...base, receiverDocumentType: type, receiverTaxId: raw };
    for (const amount of [1000, 1_000_000_000])
      assert.deepEqual(fiscalReceiverIdentity(input, amount), { type, number });
  }
  for (const [type, raw] of [
    ["DNI", "00000000"],
    ["DNI", "123456789"],
    ["DNI", "12.3.45678"],
    ["CUIL", "30123456781"],
    ["CDI", "200"],
    ["CUIT", ""],
    ["PASSPORT", "A<>#1"],
    ["FOREIGN_ID", "--"],
    ["OTRO", "12345"],
  ] as const) {
    assert.throws(() =>
      fiscalReceiverIdentity(
        {
          ...base,
          receiverDocumentType: type,
          receiverTaxId: raw,
        } as FiscalReviewInput,
        1,
      ),
    );
  }
});
