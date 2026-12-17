import { createHash } from "node:crypto";
import { basename, dirname, resolve } from "node:path";
import { realpathSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

export const testStoreId = "DNSUCQA01";
export const testPosId = "DNCAJAQA01";
const storeName = "Delta Nube QA";
const posName = "Caja QR QA";
const location = {
  street_name: "Calle de Prueba",
  street_number: "123",
  city_name: "San Nicolás",
  state_name: "Capital Federal",
  latitude: -34.60372,
  longitude: -58.38159,
  reference: "Sucursal ficticia para pruebas de integracion",
};

export function isQrLab(
  flag: string | undefined,
  packaged: boolean,
  profile: string,
  temp: string,
) {
  if (flag !== "1") return false;
  const actual = realpathSync(profile);
  if (
    packaged ||
    dirname(actual) !== realpathSync(temp) ||
    !/^gastronomy-qr-lab-[a-zA-Z0-9]{6}$/.test(basename(actual)) ||
    resolve(profile) !== actual
  )
    throw Error(
      "El piloto QR requiere un perfil temporal aislado de desarrollo.",
    );
  return true;
}

type Json = Record<string, unknown>;
export type TestPosRequest = (
  path: string,
  post?: { key: string; body: unknown },
) => Promise<Json | unknown[]>;

export function testLab(confirm: (message: string) => Promise<boolean>) {
  return {
    storeId: testStoreId,
    posId: testPosId,
    prepare: (sellerId: string, request: TestPosRequest) =>
      prepareTestPos(sellerId, request, confirm),
  };
}

const failure = "No se pudo verificar la sucursal o la caja de prueba.";
function validId(value: unknown) {
  return (
    (typeof value === "number" && Number.isSafeInteger(value) && value > 0) ||
    (typeof value === "string" && /^[1-9]\d{0,19}$/.test(value))
  );
}
function single(rows: unknown, externalId: string): Json | undefined {
  if (!Array.isArray(rows) || rows.length > 1)
    throw Error(failure + " Resultado ambiguo: " + externalId + ".");
  if (!rows.length) return;
  const row = rows[0];
  if (!row || row.external_id !== externalId || !validId(row.id))
    throw Error(failure + " Identificador inesperado: " + externalId + ".");
  return row as Json;
}

// A newly created resource can take a moment to appear in search.
// Retry only an empty read, never a failed request or a POST.
async function readAfterCreate(find: () => Promise<Json | undefined>) {
  let row = await find();
  for (const ms of [400, 1200]) {
    if (row) break;
    await delay(ms);
    row = await find();
  }
  return row;
}

// Called only after verifying a test seller in the dedicated local pilot.
// A retry always re-reads both resources and never updates or deletes them.
export async function prepareTestPos(
  sellerId: string,
  request: TestPosRequest,
  confirm: (message: string) => Promise<boolean>,
) {
  if (!/^[1-9]\d{0,19}$/.test(sellerId)) throw Error(failure);
  const key = (scope: string) =>
    createHash("sha256")
      .update("dn-qa:" + sellerId + ":" + scope)
      .digest("hex")
      .slice(0, 32);
  const findStore = async () => {
    const result = await request(
      "/users/" + sellerId + "/stores/search?external_id=" + testStoreId,
    );
    const page = Array.isArray(result)
      ? result.length === 1
        ? result[0]
        : null
      : result;
    if (!page || typeof page !== "object" || !("results" in page))
      throw Error(failure + " Formato de búsqueda de sucursal inesperado.");
    const row = single(page.results, testStoreId);
    if (
      row &&
      (row.name !== storeName ||
        (row.user_id != null &&
          (!validId(row.user_id) || String(row.user_id) !== sellerId)))
    )
      throw Error(
        failure +
          " La sucursal no coincide con el nombre o el vendedor de prueba.",
      );
    return row;
  };
  const findPos = async () => {
    const result = await request("/v2/pos?external_id=" + testPosId);
    if (Array.isArray(result))
      throw Error(failure + " Formato de búsqueda de caja inesperado.");
    return single(result.data, testPosId);
  };
  let store = await findStore();
  let pos = await findPos();
  if (!pos) {
    const message = store
      ? "Se usará la sucursal de prueba " + testStoreId + "."
      : "Se creará la sucursal ficticia " +
        testStoreId +
        " (Calle de Prueba 123, San Nicolás, Capital Federal).";
    if (
      !(await confirm(
        message +
          " Se creará la caja atendida " +
          testPosId +
          " en la cuenta de prueba verificada. No se realiza ningún cobro.",
      ))
    )
      throw Error("Alta de caja de prueba cancelada.");
    if (!store) {
      await request("/users/" + sellerId + "/stores", {
        key: key(testStoreId + ":" + JSON.stringify(location)),
        body: { name: storeName, external_id: testStoreId, location },
      });
      store = await readAfterCreate(findStore);
    }
    if (!store) throw Error(failure + " Sucursal aún no visible tras el alta.");
    await request("/v2/pos", {
      key: key(testPosId),
      body: {
        name: posName,
        store_id: String(store.id),
        external_id: testPosId,
        config: { qr: { operating_mode: "pdv" } },
      },
    });
    pos = await readAfterCreate(findPos);
  }
  if (!store || !pos) throw Error(failure + " Falta una de las dos lecturas.");
  if (pos.status !== "active" || pos.name !== posName)
    throw Error(failure + " Revisá el estado y el nombre de la caja.");
  if (!validId(pos.user_id) || String(pos.user_id) !== sellerId)
    throw Error(failure + " No se confirmó el vendedor de la caja.");
  // MP may send an empty external_store_id for a POS created using store_id.
  // The internal ID must always match the independently fetched store.
  if (
    !validId(pos.store_id) ||
    String(pos.store_id) !== String(store.id) ||
    (pos.external_store_id != null &&
      pos.external_store_id !== "" &&
      pos.external_store_id !== testStoreId)
  )
    throw Error(failure + " No se confirmó la sucursal asociada a la caja.");
  if (
    (pos.config as { qr?: { operating_mode?: string } } | undefined)?.qr
      ?.operating_mode !== "pdv"
  )
    throw Error(failure + " No se confirmó el modo atendido de la caja.");
}
