import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTransport } from "nodemailer";
import { renderSubscriptionEmail } from "../dist/subscription-email-template.js";
import { createRegistrationMailer } from "../dist/registration-mail.js";

const term = { businessName: "La Esquina", paidThrough: "2026-12-20T03:00:00.000Z" };
const notice = { ...term, trial: true, transferPublished: true };
const receipt = { ...term, kind: "PAYMENT", amountCents: 123456, paidAt: "2026-12-11T15:30:00Z", suspended: false };

test("trial copy directs to live transfer details only when published; no implied grace or fixed length", () => {
  const trial = renderSubscriptionEmail({ ...notice, kind: "REMINDER", days: 7 });
  assert.match(trial.subject, /Tu prueba gratuita vence en 7 días/);
  assert.match(trial.text, /20 de diciembre de 2026 · 00:00 h/);
  assert.match(trial.text, /Mi cuenta → Ver datos para transferir/);
  assert.doesNotMatch(trial.text, /20 días|30 días|gracia/);
  const ended = renderSubscriptionEmail({ ...notice, kind: "EXPIRED", transferPublished: false });
  assert.match(ended.text, /Terminó tu prueba gratuita/);
  assert.match(ended.text, /Contactanos para consultar/);
  assert.doesNotMatch(ended.text, /gracia|transferir/);
});

test("paid expiry and reminder include the exact end of grace, in local time", () => {
  const paid = { ...notice, trial: false };
  const reminder = renderSubscriptionEmail({ ...paid, kind: "REMINDER", days: 1 });
  assert.match(reminder.subject, /Tu suscripción vence en 1 día —/);
  const ended = renderSubscriptionEmail({ ...paid, kind: "EXPIRED" });
  assert.match(ended.text, /Estás en período de gracia/);
  assert.match(ended.text, /Fin del período de gracia: 23 de diciembre de 2026 · 00:00 h/);
});

test("payment formats ARS, timestamp, term and suspension, never prompts for another payment", () => {
  const paid = renderSubscriptionEmail(receipt);
  assert.match(paid.subject, /Registramos tu pago/);
  assert.match(paid.text, /\$\s?1\.234,56/);
  assert.match(paid.text, /12:30/);
  assert.match(paid.text, /Mi cuenta → Actualizar estado/);
  assert.doesNotMatch(paid.text, /transferir|suspendida|instante exclusivo/);
  const result = renderSubscriptionEmail({ ...receipt, paidThrough: "9999-12-31T23:59:59Z", suspended: true });
  assert.match(result.text, /Sin vencimiento/);
  assert.match(result.text, /sigue suspendida/);
  assert.doesNotMatch(result.text, /9999|Actualizar estado/);
});

test("HTML escapes business names; the only link is the official portal and the logo is inline", () => {
  const result = renderSubscriptionEmail({ ...notice, kind: "EXPIRED", businessName: '<img src=x> & "Bar"' });
  assert.match(result.html, /&lt;img src=x&gt; &amp; &quot;Bar&quot;/);
  assert.match(result.text, /<img src=x> & "Bar"/);
  assert.match(result.html, /src="cid:gastronomia-logo"/);
  assert.deepEqual([...result.html.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ["https://deltanubeweb.com/gastronomia/#contacto"]);
  assert.doesNotMatch(result.html, /<link|<style|src="http|<img src=x/);
  assert.doesNotMatch(result.subject, /<img|Bar/);
});

test("real MIME assembled in memory: text + HTML + embedded portal symbol, stable message ID; signup stays plain", async t => {
  const dir = await mkdtemp(join(tmpdir(), "mail-qa-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fake.txt");
  await writeFile(file, "test-only");
  const local = createTransport({ streamTransport: true, buffer: true, disableFileAccess: true, disableUrlAccess: true });
  let mime;
  const send = createRegistrationMailer({
    REGISTRATION_SMTP_HOST: "smtp.example.test", REGISTRATION_SMTP_USER: "test",
    REGISTRATION_SMTP_PASSWORD_FILE: file, REGISTRATION_MAIL_FROM: "test@example.test",
  }, () => ({
    async sendMail(message) {
      mime = (await local.sendMail(message)).message.toString();
      return { accepted: [message.to], rejected: [] };
    },
  }));
  const to = "cafe@example.test";
  const messageKey = "a".repeat(64);
  await send({ to, ...renderSubscriptionEmail(receipt), messageKey });
  assert.match(mime, /Content-Type: text\/plain/i);
  assert.match(mime, /Content-Type: text\/html/i);
  assert.match(mime, /Content-Disposition: inline/i);
  assert.match(mime, /Content-ID: <gastronomia-logo>/i);
  assert.match(mime, /Content-Type: image\/png/i);
  assert.match(mime, /iVBORw0KGgo/);
  assert.ok(mime.includes("<subscription-" + messageKey + "@example.test>"));
  await send({ to, subject: "Registro de prueba", text: "Enlace de prueba" });
  assert.doesNotMatch(mime, /gastronomia-logo|image\/png|text\/html|subscription-/);
});
