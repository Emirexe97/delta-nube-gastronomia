import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../../..", import.meta.url));
const workflow = await readFile(
  `${project}/.github/workflows/build-macos.yml`,
  "utf8",
);
test("clean Mac build generates workspace dependencies before the renderer", () => {
  const buildStep = workflow.split("- name: Build web and workspace")[1]?.split("- name:")[0];
  assert.ok(buildStep, "The clean build step must exist");
  assert.match(buildStep, /pnpm build/);
  assert.doesNotMatch(buildStep, /pnpm --filter @gastronomy\/web build/);
});
const verifier = await readFile(
  new URL("./verify-macos-dmg.mjs", import.meta.url),
  "utf8",
);
const smoke = await readFile(
  new URL("./smoke-macos-app.mjs", import.meta.url),
  "utf8",
);
const desktop = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);

test("Mac CFBundleName matches v26 NFD helper filenames without changing display branding", () => {
  assert.notEqual(
    desktop.build.productName.normalize("NFD"),
    desktop.build.productName,
  );
  assert.equal(
    desktop.build.mac.extendInfo.CFBundleName,
    desktop.build.productName.normalize("NFD"),
  );
  assert.equal(desktop.build.mac.extendInfo.CFBundleDisplayName, undefined);
  assert.match(verifier, /helpers\.includes\(`\$\{bundleName\} Helper/);
});

test("macOS workflow creates explicit ad-hoc signatures and verifies the DMG before upload", () => {
  assert.equal((workflow.match(/-c\.mac\.identity=-/g) ?? []).length, 2);
  assert.equal(
    (workflow.match(/-c\.mac\.hardenedRuntime=false/g) ?? []).length,
    2,
  );
  assert.match(workflow, /Verify app signature and native addon inside DMG/);
  assert.ok(
    workflow.indexOf("Verify app signature and native addon inside DMG") <
      workflow.indexOf("Upload DMG artifacts"),
  );
  assert.match(workflow, /verify-macos-dmg\.mjs/);
  assert.match(verifier, /--verify", "--deep", "--strict/);
  assert.match(verifier, /Signature=adhoc/);
  assert.match(
    verifier,
    /attach",\s*"-readonly",\s*"-nobrowse",\s*"-mountpoint",\s*mount,\s*dmg/,
  );
  assert.match(verifier, /mounted\.stdout\.includes/);
  assert.match(verifier, /const mount = await realpath\(/);
  assert.match(verifier, /timeout: 30000/);
  assert.match(verifier, /timeout: 120000/);
  assert.match(verifier, /better_sqlite3\.node/);
  assert.match(verifier, /run\("lipo",\s*\[addon,\s*"-verify_arch"/);
  assert.match(verifier, /verify-macos-license\.mjs/);
});

test("packaged runtime smoke reads unactivated licensing only in disposable userData", () => {
  assert.match(smoke, /--user-data-dir=/);
  assert.match(smoke, /await realpath\(profile\)/);
  assert.match(smoke, /getByRole\("heading",\s*\{\s*name: "Iniciar sesión"/);
  assert.match(smoke, /assert\.rejects\([\s\S]*?isInitialAdminPinSetupRequired\(\)[\s\S]*?Iniciá sesión con la cuenta de tu negocio/);
  assert.match(smoke, /new DatabaseSync\(join\(profile, "gastronomy\.sqlite"\),\s*\{\s*readOnly: true/);
  assert.match(smoke, /SELECT must_change_pin FROM users/);
  assert.match(smoke, /Fresh isolated profile should require initial administrator PIN setup/);
  assert.match(smoke, /getLicenseStatus/);
  assert.match(smoke, /UNACTIVATED/);
  assert.match(smoke, /assert\.equal\(status\.canOperate, false\)/);
  assert.doesNotMatch(smoke, /activateLicense|refreshLicense/);
  assert.doesNotMatch(smoke, /setInitialAdminPin/);
  assert.match(smoke, /rm\(profile, \{ recursive: true, force: true \}\)/);
});
