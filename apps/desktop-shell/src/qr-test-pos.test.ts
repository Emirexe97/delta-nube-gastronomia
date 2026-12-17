import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { QrLedger } from "@gastronomy/database";
import type { TestPosRequest } from "./qr-test-pos";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import * as lab from "./qr-test-pos.ts";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import * as mp from "./mercado-pago-qr.ts";

const { MercadoPagoQr, MercadoPagoQrClient } = mp;

const { isQrLab, prepareTestPos, testStoreId, testPosId } = lab;

test("el laboratorio sólo se activa en desarrollo y en un perfil de QA temporal", () => {
  const p = mkdtempSync(join(tmpdir(), "gastronomy-qr-lab-"));
  try {
    assert.equal(isQrLab(undefined, false, p, tmpdir()), false);
    assert.equal(isQrLab("1", false, p, tmpdir()), true);
    assert.throws(() => isQrLab("1", true, p, tmpdir()));
    assert.throws(() => isQrLab("1", false, tmpdir(), tmpdir()));
  } finally {
    rmdirSync(p);
  }
});

const store = { name: "Delta Nube QA", id: 101, external_id: testStoreId };
const pos = {
  name: "Caja QR QA",
  id: 102,
  external_id: testPosId,
  user_id: 777,
  status: "active",
  store_id: "101",
  config: { qr: { operating_mode: "pdv" } },
};
test("alta recuperable de una caja atendida; tras perder la respuesta no duplica recursos", async () => {
  let stored = false,
    created = false;
  const writes: string[] = [];
  const keys = new Set<string>();
  const request: TestPosRequest = async (path, post) => {
    if (!post) {
      if (path === "/users/777/stores/search?external_id=" + testStoreId)
        return [{ results: stored ? [store] : [] }];
      assert.equal(path, "/v2/pos?external_id=" + testPosId);
      return { data: created ? [pos] : [] };
    }
    writes.push(path);
    keys.add(post.key);
    if (path === "/users/777/stores") {
      assert.deepEqual(
        (post.body as { location: { city_name: string } }).location.city_name,
        "San Nicolás",
      );
      stored = true;
      return store;
    }
    assert.equal(path, "/v2/pos");
    assert.deepEqual(post.body, {
      name: pos.name,
      store_id: "101",
      external_id: testPosId,
      config: pos.config,
    });
    created = true;
    throw Error("Sin respuesta");
  };
  await assert.rejects(
    prepareTestPos("777", request, async () => false),
    /cancelada/,
  );
  assert.equal(writes.length, 0);
  await assert.rejects(
    prepareTestPos("777", request, async () => true),
    /Sin respuesta/,
  );
  await prepareTestPos("777", request, async () =>
    assert.fail("No debe recrear la caja"),
  );
  assert.deepEqual(writes, ["/users/777/stores", "/v2/pos"]);
  assert.equal(keys.size, 2);
});

test("reconoce external_store_id vacío solo con coincidencia del ID interno verificado", async () => {
  const request: TestPosRequest = async (path, post) => {
    assert.ok(!post);
    return path.startsWith("/users/")
      ? { results: [store] }
      : { data: [{ ...pos, external_store_id: "" }] };
  };
  await prepareTestPos("777", request, async () => assert.fail());
});

test("rechaza identificadores ocupados o respuesta incompleta sin tocar los registros existentes", async () => {
  for (const data of [
    [{ ...pos, user_id: 999 }],
    [{ ...pos, store_id: "202" }],
    [{ ...pos, external_store_id: "", store_id: "202" }],
    [{ ...pos, external_store_id: "", store_id: undefined }],
    [{ ...pos, external_store_id: "", store_id: [101] }],
    [{ ...pos, external_store_id: "OTRA" }],
    [{ ...pos, user_id: [777] }],
    [{ ...pos, status: "inactive" }],
    [{ ...pos, config: { qr: { operating_mode: "standalone" } } }],
    [pos, pos],
    undefined,
  ]) {
    const request: TestPosRequest = async (path, post) => {
      assert.ok(!post);
      return path.startsWith("/users/") ? { results: [store] } : { data };
    };
    await assert.rejects(
      prepareTestPos("777", request, async () => assert.fail()),
      /verificar/,
    );
  }
});

test("el laboratorio no crea sucursales con una credencial productiva, ni acepta modo real", async () => {
  let provisions = 0,
    requests = 0;
  const qr = new MercadoPagoQr(
    () => ({ config: () => ({}) }) as unknown as QrLedger,
    {
      isAvailable: () => true,
      encryptString: () => Buffer.alloc(0),
      decryptString: () => "",
    },
    async () => "",
    async () => {
      requests++;
      return Response.json({ id: 777, site_id: "MLA", tags: ["normal"] });
    },
    {
      posId: testPosId,
      storeId: testStoreId,
      prepare: async () => {
        provisions++;
      },
    },
  );
  const setup = {
    enabled: true,
    test: true,
    posId: testPosId,
    token: "APP_USR-" + "X".repeat(32),
  };
  await assert.rejects(
    qr.configure({ ...setup, test: false, confirmLive: true }),
    /piloto/,
  );
  await assert.rejects(qr.configure({ ...setup, posId: "OTRA" }), /piloto/);
  assert.equal(requests, 0);
  await assert.rejects(qr.configure(setup), /entorno elegido/);
  assert.equal(requests, 1);
  assert.equal(provisions, 0);
});

const fakeToken = "TEST-" + "X".repeat(32);
const me = { id: 777, site_id: "MLA", tags: ["test_user"] };
const storePath = "/users/777/stores/search?external_id=" + testStoreId;
const posPath = "/v2/pos?external_id=" + testPosId;

test("el diagnóstico del piloto informa el campo inválido sin copiar datos del proveedor", async () => {
  const client = new MercadoPagoQrClient(async (url) =>
    String(url).endsWith("/users/me")
      ? Response.json(me)
      : Response.json(
          {
            error: "validation_error",
            cause: [
              { description: "location.city_name was invalid: " + fakeToken },
            ],
          },
          { status: 400 },
        ),
  );
  await assert.rejects(
    client.verifyBinding(
      fakeToken,
      true,
      testPosId,
      lab.testLab(async () => assert.fail()),
    ),
    (e: Error) => {
      assert.match(
        e.message,
        /HTTP 400 · validation_error · campo: city_name\.$/,
      );
      assert.ok(!e.message.includes(fakeToken));
      return true;
    },
  );
});

test("el 404 de sucursal permite el alta; ante demora en aparecer solo repite lecturas", async () => {
  const sequence: [string, number, unknown][] = [
    ["GET /users/me", 200, me],
    ["GET " + storePath, 404, { error: "store_not_found" }],
    ["GET " + posPath, 200, { data: [] }],
    ["POST /users/777/stores", 201, store],
    ["GET " + storePath, 404, { error: "store_not_found" }],
    ["GET " + storePath, 200, { results: [store] }],
    ["POST /v2/pos", 201, pos],
    ["GET " + posPath, 200, { data: [] }],
    ["GET " + posPath, 200, { data: [pos] }],
    ["GET " + posPath, 200, { data: [pos] }],
  ];
  let confirmations = 0;
  const client = new MercadoPagoQrClient(async (url, init) => {
    const next = sequence.shift();
    assert.ok(next);
    const [expected, status, body] = next;
    const uri = new URL(String(url));
    assert.equal(uri.origin, "https://api.mercadopago.com");
    assert.equal(init?.method + " " + uri.pathname + uri.search, expected);
    if (init?.method === "POST") assert.equal(confirmations, 1);
    return Response.json(body, { status });
  });
  const seller = await client.verifyBinding(
    fakeToken,
    true,
    testPosId,
    lab.testLab(async (message) => {
      assert.ok(message.includes(testStoreId) && message.includes(testPosId));
      confirmations++;
      return true;
    }),
  );
  assert.equal(seller, "777");
  assert.equal(confirmations, 1);
  assert.equal(sequence.length, 0);
});

test("no crea ante rechazos ambiguos, faltas de permiso o 404 de caja; no muestra el cuerpo de error", async () => {
  for (const [path, status, error] of [
    [storePath, 400, "store_not_found"],
    [storePath, 401, "store_not_found"],
    [storePath, 403, "forbidden"],
    [storePath, 404, "not_found"],
    [storePath, 404, fakeToken],
    [storePath, 500, "store_not_found"],
    [posPath, 404, "store_not_found"],
  ] as const) {
    let writes = 0;
    const client = new MercadoPagoQrClient(async (url, init) => {
      if (init?.method !== "GET") writes++;
      if (String(url).endsWith("/users/me")) return Response.json(me);
      if (String(url).endsWith(path))
        return Response.json({ error, message: fakeToken }, { status });
      return Response.json({ results: [] });
    });
    await assert.rejects(
      client.verifyBinding(
        fakeToken,
        true,
        testPosId,
        lab.testLab(async () => assert.fail()),
      ),
      (e: Error) => {
        assert.ok(e.message.includes("HTTP " + status));
        assert.ok(!e.message.includes(fakeToken));
        return true;
      },
    );
    assert.equal(writes, 0);
  }
});

test("el 404 de un alta nunca se interpreta como una búsqueda vacía", async () => {
  let writes = 0;
  const client = new MercadoPagoQrClient(async (url, init) => {
    if (init?.method === "POST") {
      writes++;
      return Response.json({ error: "store_not_found" }, { status: 404 });
    }
    if (String(url).endsWith("/users/me")) return Response.json(me);
    if (String(url).endsWith(storePath)) return Response.json({ results: [] });
    return Response.json({ data: [] });
  });
  await assert.rejects(
    client.verifyBinding(
      fakeToken,
      true,
      testPosId,
      lab.testLab(async () => true),
    ),
    /crear la sucursal.*HTTP 404/,
  );
  assert.equal(writes, 1);
});
