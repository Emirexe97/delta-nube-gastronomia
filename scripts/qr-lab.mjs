#!/usr/bin/env node
// Interactive, networked QA only. No access token in this process, its
// arguments, environment or output. Enter it in the POS password field.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, realpath, rm, writeFile, access } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve, dirname, basename } from "node:path";
import { tmpdir } from "node:os";

const setup = process.argv.length === 3 && process.argv[2] === "--alta";
if (!setup && process.argv.length !== 2)
  throw Error(
    "El piloto sólo admite --alta. Ingresá la credencial en el campo protegido.",
  );
const root = resolve(import.meta.dirname, "..");
const shell = join(root, "apps/desktop-shell");
const desktopRequire = createRequire(join(shell, "package.json"));
const electron = desktopRequire("electron");
const base = await realpath(tmpdir());
const profile = await mkdtemp(join(base, "gastronomy-qr-lab-"));
const bootstrap = join(profile, "qr-lab.cjs");
try {
  // Build only the database-free setup window in this temporary
  // profile. Never ship its entry points with the POS or restart a running POS.
  if (setup) {
    await desktopRequire("tsup").build({
      entry: {
        "qr-lab-setup": join(shell, "src", "qr-lab-setup.ts"),
        "qr-lab-preload": join(shell, "src", "qr-lab-preload.ts"),
      },
      format: ["cjs"],
      outExtension: () => ({ js: ".cjs" }),
      platform: "node",
      target: "node20",
      external: ["electron"],
      config: false,
      silent: true,
      splitting: false,
      outDir: profile,
    });
  }
  const main = setup
    ? join(profile, "qr-lab-setup.cjs")
    : join(shell, "dist/main.js");
  await access(main);
  await writeFile(
    bootstrap,
    `
    const {app}=require("electron");
    const title="${setup ? "ALTA" : "PILOTO"} QR · SOLO PRUEBAS · DNCAJAQA01";
    app.setName(title);
    app.setPath("userData",__dirname);
    app.on("browser-window-created",(_event,win)=>{
      win.setTitle(title);
      win.on("page-title-updated",event=>event.preventDefault());
      win.webContents.getPrintersAsync=async()=>[];
      win.webContents.print=(_opts,done)=>done?.(false,"Impresión deshabilitada para pruebas.");
    });
    require(${JSON.stringify(main)});
  `,
    { mode: 0o600, flag: "wx" },
  );
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) =>
        !/^(GASTRONOMY_|MP_|MERCADO_?PAGO|ELECTRON_|NODE_OPTIONS$|NODE_DEBUG|DEBUG$)/i.test(
          k,
        ),
    ),
  );
  const child = spawn(
    electron,
    [
      bootstrap,
      "--disable-background-networking",
      "--user-data-dir=" + profile,
    ],
    {
      cwd: root,
      // This is the interactive POS, not a background worker. The operator
      // needs its PIN setup, password field and native confirmation dialog.
      windowsHide: false,
      stdio: "ignore",
      env: {
        ...env,
        GASTRONOMY_QR_LAB: "1",
        GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1",
        GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
      },
    },
  );
  const stop = () => child.kill();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log(
    setup
      ? "Alta QR temporal. Solo Mercado Pago de prueba, sin guardar credenciales ni operar el POS."
      : "Piloto QR temporal. Usá Configuración → General → Configurar QR → Prueba → DNCAJAQA01. No ingreses credenciales productivas.",
  );
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
} finally {
  // Never follow a replacement symlink or delete a configured/user path.
  if (
    dirname(profile) !== base ||
    !/^gastronomy-qr-lab-[a-zA-Z0-9]{6}$/.test(basename(profile)) ||
    (await realpath(profile)) !== profile
  )
    throw Error("El perfil temporal no pasó la verificación; no se eliminó.");
  await rm(profile, {
    recursive: true,
    force: true,
    maxRetries: 6,
    retryDelay: 250,
  });
}
