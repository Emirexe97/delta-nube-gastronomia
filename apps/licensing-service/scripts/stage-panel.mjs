import { cp, mkdir, copyFile } from "node:fs/promises";
const source = new URL("../panel/", import.meta.url);
const target = new URL("../dist/panel/", import.meta.url);
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true });
const publicSource = new URL("../public/", import.meta.url);
const publicTarget = new URL("../dist/public/", import.meta.url);
await mkdir(publicTarget, { recursive: true });
await cp(publicSource, publicTarget, { recursive: true });

// License-account pages reuse only the portal's canonical brand assets.
// Keep this list explicit: portal-assets also contains photography not needed here.
const portalAssets = new URL(
  "../../gastronomy-portal/public/portal-assets/",
  import.meta.url,
);
const portalAssetsTarget = new URL(
  "../dist/public/portal-assets/",
  import.meta.url,
);
await mkdir(portalAssetsTarget, { recursive: true });
for (const name of [
  "site.css",
  "simbolo.png",
  "marca.png",
  "inter-latin-variable.woff2",
  "inter-OFL.txt",
]) {
  await copyFile(
    new URL(name, portalAssets),
    new URL(name, portalAssetsTarget),
  );
}
