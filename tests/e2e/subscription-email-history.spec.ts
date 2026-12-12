import { expect, test } from "@playwright/test";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:net";

test("superadmin reintenta un correo fallido sin volver a cobrar ni cambiar la vigencia", async ({ page }, testInfo) => {
  const { createLicenseServer } = await import("../../apps/licensing-service/dist/server.js");
  const { hashPanelPassword } = await import("../../apps/licensing-service/dist/panel-auth.js");
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const { port } = reservation.address() as { port: number };
  await new Promise<void>((done, reject) => reservation.close(error => error ? reject(error) : done()));
  const origin = "http://127.0.0.1:" + port;
  const password = randomBytes(20).toString("hex");
  const id = "comercio_qa_correos";
  const otherId = "comercio_qa_ajeno";
  const day = 86_400_000;
  const base = new Date().setUTCHours(15, 0, 0, 0);
  let clock = base;
  let transportWorks = false;
  const attempts: string[] = [];
  const inbox: { to: string; text: string; messageKey: string }[] = [];
  const db = new DatabaseSync(":memory:");
  const authority = createLicenseServer({
    dbPath: resolve("unused-email-history.sqlite"), adminToken: randomBytes(32).toString("hex"),
    privateKey: generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    panelAuth: { origin, username: "superadmin-qa", passwordHash: await hashPanelPassword(password) },
    subscriptionEmails: {
      now: () => clock,
      sendMail: async (message: { to: string; text: string; messageKey: string }) => {
        attempts.push(message.messageKey);
        if (!transportWorks) throw new Error("Diagnóstico SMTP privado de prueba");
        inbox.push(message);
      },
    },
  }, db);

  try {
    const insert = db.prepare(`INSERT INTO licenses
      (id,business_name,paid_through,revision,status,activation_hash,created_at) VALUES(?,?,?,1,'ACTIVE',?,?)`);
    const stamp = new Date(base).toISOString();
    insert.run(id, "Café Jacarandá Ficticio", new Date(base + 14 * day).toISOString(), id, stamp);
    insert.run(otherId, "Otro comercio ficticio", new Date(base + 14 * day).toISOString(), otherId, stamp);
    db.prepare("INSERT INTO accounts VALUES(?,?,?,'ACTIVE',?,?)")
      .run("jacaranda@example.test", "hash-de-prueba", id, stamp, stamp);
    authority.server.listen(port, "127.0.0.1");
    await once(authority.server, "listening");
    await page.route("**/*", route => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
    await page.goto(origin + "/manage/");
    await page.getByLabel("Usuario", { exact: true }).fill("superadmin-qa");
    await page.getByLabel("Contraseña", { exact: true }).fill(password);
    await page.getByRole("button", { name: /Ingresar/ }).click();
    await page.getByRole("row").filter({ hasText: "Café Jacarandá Ficticio" })
      .getByRole("button", { name: "Ver detalle", exact: true }).click();
    const detail = page.locator("#merchantDetail");
    const emails = detail.getByTestId("subscription-email-history");
    const dialog = page.getByRole("dialog");
    const refresh = emails.getByTestId("subscription-emails-refresh");
    const retry = emails.getByTestId("subscription-email-retry");
    const paymentRows = () => db.prepare("SELECT * FROM merchant_payments").all();
    const job = () => db.prepare("SELECT event_key,status,attempts FROM subscription_email_outbox").get()!;
    const license = () => db.prepare("SELECT * FROM licenses WHERE id=?").get(id);
    const audit = () => db.prepare("SELECT action,actor,reason FROM owner_audit WHERE action='SUBSCRIPTION_EMAIL_RETRY_QUEUED'").all();

    await expect(emails).toContainText("Todavía no hay correos de suscripción registrados.");
    await detail.getByRole("button", { name: "Registrar pago ARS", exact: true }).click();
    await dialog.getByLabel("Importe recibido (ARS)", { exact: true }).fill("1234.56");
    await dialog.getByLabel("Vigente hasta", { exact: true }).fill(new Date(base + 40 * day).toISOString().slice(0, 10));
    await dialog.getByLabel("Motivo", { exact: true }).fill("Pago ficticio para la prueba local");
    await dialog.getByRole("button", { name: "Registrar pago manual" }).click();
    await expect(detail).toContainText("Pago manual registrado");

    await expect.poll(() => job()?.attempts).toBe(1);
    for (const minutes of [1, 6, 36, 156]) {
      clock = base + minutes * 60_000;
      await authority.subscriptionEmails!.runOnce();
    }
    expect(job()).toMatchObject({ status: "FAILED", attempts: 5 });
    const initialPaymentRows = paymentRows();
    const initialLicense = license();
    expect(initialPaymentRows).toHaveLength(1);
    expect(inbox).toHaveLength(0);
    await refresh.click();
    await expect(emails).toContainText("Fallido");
    await expect(emails).toContainText("Intentos: 5");
    await expect(emails).not.toContainText("Diagnóstico SMTP privado");
    await emails.screenshot({ path: testInfo.outputPath("historial-correo-fallido.png") });

    const eventId = job().event_key;
    const apiPath = (merchantId: string) => origin + "/manage/api/merchants/" + merchantId + "/emails/" + eventId + "/retry";
    const csrf = (await (await page.request.get(origin + "/manage/api/session")).json()).csrfToken;
    const unauthorized = await fetch(apiPath(id), { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: "{}" });
    expect(unauthorized.status).toBe(401);
    const withoutCsrf = await page.request.post(apiPath(id), { headers: { origin }, data: { reason: "No corresponde" } });
    expect(withoutCsrf.status()).toBe(403);
    const post = (merchantId: string, reason: string) => page.request.post(apiPath(merchantId), {
      headers: { origin, "X-Panel-CSRF": csrf }, data: { reason },
    });
    expect((await post(otherId, "Comercio equivocado")).status()).toBe(404);
    expect((await post(id, "   ")).status()).toBe(400);
    expect(audit()).toHaveLength(0);
    // Audit and queue transition must be atomic.
    db.exec(`CREATE TRIGGER qa_audit_failure BEFORE INSERT ON owner_audit
      WHEN NEW.action='SUBSCRIPTION_EMAIL_RETRY_QUEUED'
      BEGIN SELECT RAISE(ABORT,'audit failure fixture'); END;`);
    expect((await post(id, "Prueba de rollback")).status()).toBe(500);
    expect(job()).toMatchObject({ status: "FAILED", attempts: 5 });
    expect(audit()).toHaveLength(0);
    expect(attempts).toHaveLength(5);
    db.exec("DROP TRIGGER qa_audit_failure");

    transportWorks = true;
    await retry.click();
    await expect(dialog).toContainText("No duplica ni modifica el pago ni la vigencia.");
    await dialog.getByLabel("Motivo", { exact: true }).fill("Transporte de prueba recuperado");
    await dialog.screenshot({ path: testInfo.outputPath("confirmar-reintento.png") });
    await dialog.getByRole("button", { name: "Reintentar envío", exact: true }).click();
    await expect(page.getByText("Reintento encolado. No se modificó el pago ni la vigencia.", { exact: true })).toBeVisible();
    await expect.poll(() => job()?.status).toBe("SENT");
    await refresh.click();
    await expect(emails).toContainText("Aceptado por el servidor de correo");
    await expect(emails).toContainText("Intentos: 6");
    await expect(retry).toHaveCount(0);
    expect((await post(id, "Ya se aceptó")).status()).toBe(409);

    expect(attempts).toHaveLength(6);
    expect(new Set(attempts)).toEqual(new Set([eventId]));
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ to: "jacaranda@example.test", messageKey: eventId });
    expect(inbox[0]!.text).toContain("1.234,56");
    expect(paymentRows()).toEqual(initialPaymentRows);
    expect(license()).toEqual(initialLicense);
    expect(audit()).toEqual([{ action: "SUBSCRIPTION_EMAIL_RETRY_QUEUED", actor: "superadmin-qa", reason: "Transporte de prueba recuperado" }]);
    await expect(detail.getByText("Pago manual registrado", { exact: true })).toHaveCount(1);
    await expect(detail.getByText("Reintento de correo de suscripción encolado", { exact: true })).toBeVisible();
    await emails.screenshot({ path: testInfo.outputPath("historial-correo-aceptado.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await emails.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(await emails.evaluate(node => node.clientWidth));
    await emails.screenshot({ path: testInfo.outputPath("historial-correo-celular.png") });
  } finally {
    authority.close();
  }
});
