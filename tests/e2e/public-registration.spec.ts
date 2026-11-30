import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
const publicDir = resolve(process.cwd(), "apps/licensing-service/public");
const portalDir = resolve(process.cwd(), "apps/gastronomy-portal/public");
const portalAssetAllowlist = new Map([
  ["/portal-assets/simbolo.png", "portal-assets/simbolo.png"],
  ["/portal-assets/marca.png", "portal-assets/marca.png"],
  ["/portal-assets/site.css", "portal-assets/site.css"],
  [
    "/portal-assets/inter-latin-variable.woff2",
    "portal-assets/inter-latin-variable.woff2",
  ],
]);
async function serve() {
  const requests = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname.startsWith("/public/api/")) {
      const body = JSON.parse(
        await new Promise((resolve) => {
          let value = "";
          req.on("data", (chunk) => (value += chunk));
          req.on("end", () => resolve(value || "{}"));
        }),
      );
      requests.push({ path: url.pathname, body });
      res.setHeader("Content-Type", "application/json");
      if (url.pathname.endsWith("/config"))
        return res.end(
          JSON.stringify({ registrationEnabled: true, downloads: {} }),
        );
      if (url.pathname.endsWith("/start"))
        return res.end(JSON.stringify({ accepted: true }));
      if (url.pathname.endsWith("/complete"))
        return res.end(JSON.stringify({ ok: true }));
      res.statusCode = 404;
      return res.end("{}");
    }
    const portalAsset = portalAssetAllowlist.get(url.pathname);
    const name = url.pathname === "/" ? "/registro/" : url.pathname;
    const path = portalAsset
      ? resolve(portalDir, portalAsset)
      : resolve(
          publicDir,
          `.${name.endsWith("/") ? `${name}index.html` : name}`,
        );
    if (!path.startsWith(portalAsset ? portalDir : publicDir)) {
      res.statusCode = 404;
      return res.end();
    }
    try {
      res.setHeader(
        "Content-Type",
        extname(path) === ".css"
          ? "text/css"
          : extname(path) === ".js"
            ? "text/javascript"
            : extname(path) === ".png"
              ? "image/png"
              : extname(path) === ".woff2"
                ? "font/woff2"
                : "text/html; charset=utf-8",
      );
      res.end(await readFile(path));
    } catch {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let address = server.address();
  // Some Windows ephemeral ranges include ports Chromium reserves. Let the OS
  // pick another free port rather than guessing one another test could own.
  const reserved = new Set([
    2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
    6669, 6697, 10080,
  ]);
  while (reserved.has(address.port)) {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    address = server.address();
  }
  return {
    origin: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}

test("registro conserva formulario, reenvía después de cooldown y completa cuenta con token efímero", async ({
  page,
}) => {
  const fixture = await serve();
  try {
    await page.clock.install();
    await page.goto(`${fixture.origin}/registro/`);
    await expect(
      page.getByRole("heading", { name: "Probá gratis 30 días" }),
    ).toBeVisible();
    await page.getByLabel("Correo electrónico").fill("hola@example.com");
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Si el correo puede continuar",
    );
    await expect(page.getByLabel("Correo electrónico")).toBeVisible();
    const resend = page.getByRole("button", { name: /Reenviar enlace/ });
    await expect(resend).toBeDisabled();
    await page.getByRole("button", { name: "Cambiar correo" }).click();
    await page.getByLabel("Correo electrónico").fill("nuevo@example.com");
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByLabel("Correo electrónico")).toHaveAttribute(
      "readonly",
      "",
    );
    const availableResend = page.getByRole("button", {
      name: /Reenviar enlace/,
    });
    await expect(availableResend).toBeDisabled();
    await page.clock.runFor(61_000);
    await expect(
      page.getByRole("button", { name: "Reenviar enlace", exact: true }),
    ).toBeEnabled();
    await availableResend.click();
    expect(
      fixture.requests.filter((request) =>
        request.path.endsWith("/registration/start"),
      ),
    ).toHaveLength(3);
    await page.goto(`${fixture.origin}/registro/#token=one-time-token`);
    await expect(page).toHaveURL(`${fixture.origin}/registro/`);
    await page.getByLabel("Nombre del negocio").fill("El Buen Plato");
    await expect(page.getByLabel("Contraseña")).toHaveAttribute(
      "minlength",
      "8",
    );
    await expect(page.getByLabel("Contraseña")).toHaveAttribute(
      "maxlength",
      "128",
    );
    await page.getByLabel("Contraseña").fill("cajaQa8!");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(
      page.getByRole("heading", { name: "¡Tu cuenta está lista!" }),
    ).toBeVisible();
    await expect(
      page
        .locator("#completion-next")
        .getByRole("link", { name: "Descargar el programa" }),
    ).toHaveAttribute("href", "/descargas/");
    expect(fixture.requests.at(-1)).toEqual({
      path: "/public/api/registration/complete",
      body: {
        token: "one-time-token",
        businessName: "El Buen Plato",
        password: "cajaQa8!",
      },
    });
  } finally {
    await fixture.close();
  }
});

test("descargas guía por plataforma, instalación y activación, y ofrece asistencia con enlaces disponibles o ausentes", async ({
  page,
}) => {
  const fixture = await serve();
  try {
    await page.route("**/public/api/config", (route) =>
      route.fulfill({
        json: {
          registrationEnabled: false,
          downloads: {
            windows: {
              url: "https://downloads.example.test/windows.exe",
              label: "Windows · 64 bits",
            },
            macArm64: {
              url: "https://downloads.example.test/mac-arm.dmg",
              label: "Mac · Apple Silicon",
            },
            macX64: {
              url: "https://downloads.example.test/mac-intel.dmg",
              label: "Mac · Intel",
            },
          },
        },
      }),
    );
    await page.goto(`${fixture.origin}/descargas/`);
    await expect(
      page.getByRole("link", { name: "Windows · 64 bits" }),
    ).toHaveAttribute("href", "https://downloads.example.test/windows.exe");
    await expect(
      page.getByRole("link", { name: "Mac · Apple Silicon" }),
    ).toHaveAttribute("href", "https://downloads.example.test/mac-arm.dmg");
    await expect(
      page.getByRole("link", { name: "Mac · Intel" }),
    ).toHaveAttribute("href", "https://downloads.example.test/mac-intel.dmg");
    await expect(
      page.getByRole("heading", { name: "Prepará el acceso local" }),
    ).toBeVisible();
    await expect(page.locator(".install-steps")).toContainText("1234");
    await expect(page.locator(".install-steps")).toContainText(
      "Configuración → Licencia",
    );
    await expect(
      page.getByRole("link", { name: "Solicitar asistencia oficial" }),
    ).toHaveAttribute("href", "https://deltanubeweb.com/gastronomia/#contacto");

    await page.unrouteAll();
    await page.route("**/public/api/config", (route) =>
      route.fulfill({ json: { registrationEnabled: false, downloads: {} } }),
    );
    await page.reload();
    await expect(page.getByRole("status")).toContainText(
      "no hay enlaces de descarga publicados",
    );
    await expect(
      page.getByRole("link", { name: "Solicitar asistencia oficial" }),
    ).toBeVisible();

    await page.unrouteAll();
    await page.route("**/public/api/config", (route) =>
      route.fulfill({ status: 503, json: {} }),
    );
    await page.reload();
    await expect(page.getByRole("status")).toContainText(
      "No pudimos consultar las descargas",
    );
    await expect(
      page.getByRole("link", { name: "Solicitar asistencia oficial" }),
    ).toBeVisible();
  } finally {
    await fixture.close();
  }
});

test("recuperación sin conexión conserva el correo y permite reintentar", async ({
  page,
}) => {
  const fixture = await serve();
  try {
    await page.goto(`${fixture.origin}/recuperar/`);
    await page.route("**/public/api/password-reset/start", (route) =>
      route.abort("internetdisconnected"),
    );
    const input = page.getByLabel("Correo electrónico");
    await input.fill("prueba@example.test");
    const submit = page.getByRole("button", { name: "Enviar enlace" });
    await submit.click();
    await expect(page.getByRole("status")).toContainText("Revisá tu conexión");
    await expect(input).toHaveValue("prueba@example.test");
    await page.unroute("**/public/api/password-reset/start");
    await submit.click();
    await expect(
      page.getByRole("heading", { name: "Revisá tu correo" }),
    ).toBeVisible();
  } finally {
    await fixture.close();
  }
});

test("error de contraseña no invalida token ni borra el formulario", async ({
  page,
}) => {
  const fixture = await serve();
  try {
    await page.route("**/public/api/registration/complete", (route) =>
      route.fulfill({ status: 400, json: { error: "invalid_password" } }),
    );
    await page.goto(`${fixture.origin}/registro/#token=still-valid`);
    await page.getByLabel("Nombre del negocio").fill("Comedor");
    await page.getByLabel("Contraseña").fill("una-clave-muy-larga-123");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByRole("status")).toContainText(
      "No pudimos completar",
    );
    await expect(page.getByLabel("Nombre del negocio")).toHaveValue("Comedor");
    await expect(page.getByLabel("Contraseña")).toHaveValue(
      "una-clave-muy-larga-123",
    );
    await expect(
      page.getByRole("heading", { name: "Terminá de crear tu cuenta" }),
    ).toBeVisible();
  } finally {
    await fixture.close();
  }
});

test("registro pausado y token expirado ofrecen estado claro y una nueva solicitud", async ({
  page,
}) => {
  const fixture = await serve();
  try {
    await page.route("**/public/api/config", (route) =>
      route.fulfill({ json: { registrationEnabled: false, downloads: {} } }),
    );
    await page.goto(`${fixture.origin}/registro/`);
    await expect(
      page.getByRole("heading", {
        name: "El registro todavía no está disponible",
      }),
    ).toBeVisible();
    await expect(page.locator("#form")).toBeHidden();
    await page.unrouteAll();
    await page.reload();
    await page.route("**/public/api/registration/complete", (route) =>
      route.fulfill({
        status: 400,
        json: { error: "invalid_or_expired_token" },
      }),
    );
    await page.goto(`${fixture.origin}/registro/#token=expired`);
    await page.getByLabel("Nombre del negocio").fill("Comedor");
    await page.getByLabel("Contraseña").fill("una-clave-muy-larga-123");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(
      page.getByRole("heading", { name: "El enlace ya no es válido" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Solicitar otro enlace" }),
    ).toBeVisible();
  } finally {
    await fixture.close();
  }
});

test("recuperación responde igual sin enumerar cuentas, acepta enlace, vence y respeta pausa", async ({
  page,
}) => {
  const fixture = await serve();
  try {
    await page.goto(`${fixture.origin}/recuperar/`);
    await page.getByLabel("Correo electrónico").fill("no-existe@example.com");
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    const generic =
      "Si el correo puede continuar el proceso, vas a recibir un mensaje. Revisá también correo no deseado.";
    await expect(page.getByRole("status")).toHaveText(generic);
    await expect(page.getByLabel("Correo electrónico")).toHaveAttribute(
      "readonly",
      "",
    );
    expect(fixture.requests.at(-1)).toEqual({
      path: "/public/api/password-reset/start",
      body: { email: "no-existe@example.com" },
    });

    await page.goto(`${fixture.origin}/recuperar/#token=valid-reset-token`);
    await expect(
      page.getByRole("heading", { name: "Elegí una nueva contraseña" }),
    ).toBeVisible();
    await page.locator("#password").fill("clave-reset-9!segura");
    await page.getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(
      page.getByRole("heading", { name: "Contraseña actualizada" }),
    ).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("Listo.");
    await expect(page.locator("#password")).toHaveValue("");
    await expect(
      page.getByRole("link", { name: "Volver al portal" }),
    ).toHaveAttribute("href", "/");
    expect(fixture.requests.at(-1)).toEqual({
      path: "/public/api/password-reset/complete",
      body: { token: "valid-reset-token", password: "clave-reset-9!segura" },
    });

    await page.route("**/public/api/password-reset/complete", (route) =>
      route.fulfill({
        status: 410,
        json: { error: "invalid_or_expired_token" },
      }),
    );
    await page.goto(`${fixture.origin}/recuperar/#token=expired-reset-token`);
    await page.locator("#password").fill("clave-reset-9!segura");
    await page.getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(
      page.getByRole("heading", { name: "El enlace ya no es válido" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Solicitar otro enlace" }),
    ).toBeVisible();

    await page.unrouteAll();
    await page.route("**/public/api/config", (route) =>
      route.fulfill({ json: { registrationEnabled: false, downloads: {} } }),
    );
    await page.goto(`${fixture.origin}/recuperar/`);
    await expect(
      page.getByRole("heading", { name: "La recuperación no está disponible" }),
    ).toBeVisible();
    await expect(
      page.getByText(/Volvé a la aplicación e intentá más tarde/),
    ).toBeVisible();
    await expect(page.locator("#form")).toBeHidden();
  } finally {
    await fixture.close();
  }
});

test("descargas parciales no inventan enlaces para plataformas ausentes", async ({
  page,
}) => {
  const fixture = await serve();
  try {
    await page.route("**/public/api/config", (route) =>
      route.fulfill({
        json: {
          registrationEnabled: false,
          downloads: {
            windows: {
              url: "https://downloads.example.test/windows.exe",
              label: "Windows · 64 bits",
            },
          },
        },
      }),
    );
    await page.goto(`${fixture.origin}/descargas/`);
    await expect(
      page.getByRole("link", { name: "Windows · 64 bits" }),
    ).toHaveAttribute("href", "https://downloads.example.test/windows.exe");
    await expect(
      page.getByRole("link", { name: /Apple Silicon|Intel/ }),
    ).toHaveCount(0);
    await expect(page.locator(".download-unavailable")).toContainText(/macOS/);
    await expect(
      page.getByRole("link", { name: "Solicitar asistencia oficial" }),
    ).toBeVisible();
  } finally {
    await fixture.close();
  }
});

test("link de verificación recibido mientras start sigue pendiente no restaura el estado anterior", async ({
  page,
}) => {
  const fixture = await serve();
  let releaseStart!: () => void;
  const startGate = new Promise<void>((resolve) => (releaseStart = resolve));
  try {
    await page.goto(`${fixture.origin}/registro/`);
    await page.route("**/public/api/registration/start", async (route) => {
      await startGate;
      await route.fulfill({ json: { accepted: true } });
    });
    await page.getByLabel("Correo electrónico").fill("hola@example.com");
    const startRequest = page.waitForRequest(
      "**/public/api/registration/start",
    );
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await startRequest;
    await page.goto(`${fixture.origin}/registro/#token=fast-mail-token`);
    await expect(page).toHaveURL(`${fixture.origin}/registro/`);
    await expect(page.getByLabel("Nombre del negocio")).toBeVisible();
    releaseStart();
    await expect(
      page.getByRole("button", { name: /Reenviar enlace/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Crear cuenta" }),
    ).toBeEnabled();
    await page.getByLabel("Nombre del negocio").fill("Comedor");
    await page.getByLabel("Contraseña").fill("una-clave-muy-larga-123");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(
      page.getByRole("heading", { name: "¡Tu cuenta está lista!" }),
    ).toBeVisible();
  } finally {
    releaseStart();
    await fixture.close();
  }
});
