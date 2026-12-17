// Run after pnpm build. Only bundle/ goes to the disposable host, never local.json.
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "dng-carta-piloto-"));
const out = join(dir, "bundle");
await mkdir(join(out, "lib"), { recursive: true });
const inputs = {
  "apps/orders-service": [
    "tenant-storefront",
    "store",
    "storefront-page",
    "storefront-layout",
    "storefront-delivery",
    "storefront-rules",
    "mobile-preview",
    "banner-image",
  ],
  "packages/ui": ["storefront-cover"],
  "packages/web-orders": ["index", "client", "schedule"],
};
for (const [base, files] of Object.entries(inputs)) {
  for (const name of files) {
    const file = name + ".js";
    const source = await readFile(join(repo, base, "dist", file), "utf8");
    // Keep the inline storefront function and its CSP hash byte-identical.
    await writeFile(
      join(out, "lib", file),
      source
        .replaceAll("\r\n", "\n")
        .replace(/\/\/# sourceMappingURL=.*$/gm, "")
        .replaceAll("@gastronomy/web-orders", "./index.js")
        .replaceAll("@gastronomy/ui/storefront-cover", "./storefront-cover.js"),
    );
  }
}
await cp(new URL("app.mjs", import.meta.url), join(out, "app.js"));
await writeFile(
  join(out, "package.json"),
  JSON.stringify(
    {
      name: "dng-carta-temporal",
      private: true,
      version: "1.0.0",
      type: "module",
      main: "app.js",
      engines: { node: ">=22.13" },
      scripts: { start: "node app.js" },
      dependencies: { express: "^4.21.2" },
    },
    null,
    2,
  ),
);

const probe = createServer();
await new Promise((ok, fail) => probe.once("error", fail).listen(0, "127.0.0.1", ok));
const origin = "http://127.0.0.1:" + probe.address().port;
await new Promise((ok) => probe.close(ok));
const token = () => randomBytes(32).toString("base64url");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const receiveToken = token(),
  buyerToken = token();
const ids = {
  storeId: "pilot_" + randomBytes(12).toString("hex"),
  installationId: randomUUID(),
  marker: randomUUID(),
  expires: Date.now() + 7200000,
};
await writeFile(join(dir, "local.json"), JSON.stringify({ ...ids, origin, receiveToken, buyerToken }), {
  mode: 0o600,
});
await writeFile(
  join(out, "pilot-config.js"),
  "export default " +
    JSON.stringify({
      ...ids,
      receiveHash: hash(receiveToken),
      buyerHash: hash(buyerToken),
    }) +
    ";\n",
);
console.log(dir);
