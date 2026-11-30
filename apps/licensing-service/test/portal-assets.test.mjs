import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { createPublicAccountHttp } from "../dist/public-account-http.js";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const source = resolve(repo, "apps/gastronomy-portal/public/portal-assets");
const staged = resolve(
  repo,
  "apps/licensing-service/dist/public/portal-assets",
);
const allowed = [
  "site.css",
  "simbolo.png",
  "marca.png",
  "inter-latin-variable.woff2",
  "inter-OFL.txt",
];

test("stages exactly the allowlisted shared portal assets", async () => {
  assert.deepEqual((await readdir(staged)).sort(), [...allowed].sort());
  for (const name of allowed) {
    assert.deepEqual(
      await readFile(resolve(staged, name)),
      await readFile(resolve(source, name)),
    );
  }
  const script = await readFile(
    resolve(repo, "apps/licensing-service/scripts/stage-panel.mjs"),
    "utf8",
  );
  assert.match(script, /gastronomy-portal\/public\/portal-assets/);
  assert.doesNotMatch(script, /mesa\.webp/);
});

test("Docker build supplies source assets and runtime images retain staged public assets", async () => {
  const [build, runtime] = await Promise.all([
    readFile(resolve(repo, "apps/licensing-service/Dockerfile"), "utf8"),
    readFile(resolve(repo, "docker/licensing/Dockerfile.runtime"), "utf8"),
  ]);
  assert.match(
    build,
    /COPY apps\/gastronomy-portal\/public\/portal-assets \.\/apps\/gastronomy-portal\/public\/portal-assets/,
  );
  assert.ok(
    build.includes(
      "COPY apps/licensing-service/public ./apps/licensing-service/public",
    ),
  );
  const pkg = JSON.parse(
    await readFile(
      resolve(repo, "apps/licensing-service/package.json"),
      "utf8",
    ),
  );
  assert.ok(
    build.includes(
      `/repo/node_modules/.pnpm/nodemailer@${pkg.dependencies.nodemailer}/node_modules/nodemailer /app/apps/licensing-service/node_modules/nodemailer`,
    ),
  );
  assert.match(
    build,
    /COPY --from=build[^\n]*\/repo\/apps\/licensing-service\/dist \/app\/apps\/licensing-service\/dist/,
  );
  assert.match(
    runtime,
    /COPY apps\/licensing-service\/dist \.\/apps\/licensing-service\/dist/,
  );
});

test("account asset routes use exact paths and restrictive CSP with self-hosted fonts", async () => {
  const source = await readFile(
    resolve(repo, "apps/licensing-service/src/public-account-http.ts"),
    "utf8",
  );
  for (const file of allowed)
    assert.ok(source.includes(`/portal-assets/${file}`), file);
  assert.match(source, /font-src 'self'/);
  assert.match(
    source,
    /default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'/,
  );
});

test("GET and HEAD serve only allowlisted branded assets with their MIME types", async (t) => {
  const db = new DatabaseSync(":memory:");
  const handler = createPublicAccountHttp(db);
  const server = createServer(async (req, res) => {
    if (
      !(await handler(
        req,
        res,
        new URL(req.url, "http://localhost"),
        "127.0.0.1",
      ))
    ) {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    db.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const types = {
    "site.css": "text/css; charset=utf-8",
    "simbolo.png": "image/png",
    "marca.png": "image/png",
    "inter-latin-variable.woff2": "font/woff2",
    "inter-OFL.txt": "text/plain; charset=utf-8",
  };
  for (const [name, type] of Object.entries(types)) {
    const get = await fetch(`${base}/portal-assets/${name}`);
    assert.equal(get.status, 200);
    assert.equal(get.headers.get("content-type"), type);
    assert.equal(
      get.headers.get("content-security-policy").includes("font-src 'self'"),
      true,
    );
    assert.deepEqual(
      Buffer.from(await get.arrayBuffer()),
      await readFile(resolve(staged, name)),
    );
    const head = await fetch(`${base}/portal-assets/${name}`, {
      method: "HEAD",
    });
    assert.equal(head.status, 200);
    assert.equal(
      head.headers.get("content-length"),
      get.headers.get("content-length"),
    );
    assert.equal(await head.text(), "");
  }
  assert.equal((await fetch(`${base}/portal-assets/mesa.webp`)).status, 404);
  assert.equal(
    (await fetch(`${base}/portal-assets/not-allowlisted.css`)).status,
    404,
  );
});
