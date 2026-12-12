import { GRACE_MS } from "@gastronomy/licensing";

type Term = { businessName: string; paidThrough: string };
type Notice = Term & { trial: boolean; transferPublished: boolean };
export type SubscriptionEmailEvent =
  | (Notice & { kind: "REMINDER"; days: 7 | 3 | 1 })
  | (Notice & { kind: "EXPIRED" })
  | (Term & { kind: "PAYMENT"; amountCents: number; paidAt: string; suspended: boolean });

const CONTACT_URL = "https://deltanubeweb.com/gastronomia/#contacto";
const brand = "Delta Nube Gastronomía";
const timeZone = "America/Argentina/Buenos_Aires";
const date = new Intl.DateTimeFormat("es-AR", { timeZone, dateStyle: "long" });
const time = new Intl.DateTimeFormat("es-AR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const pesos = new Intl.NumberFormat("es-AR", {
  style: "currency", currency: "ARS", minimumFractionDigits: 2, maximumFractionDigits: 2,
});

function localDate(ms: number) {
  return date.format(ms) + " · " + time.format(ms) + " h";
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!);
}

function contentFor(event: SubscriptionEmailEvent) {
  // Use the same exact cutoff as Mi cuenta, not a date rounded up to the end of the day.
  const end = Date.parse(event.paidThrough);
  if (event.kind === "PAYMENT") {
    return {
      label: "Confirmación de pago",
      title: "Registramos tu pago",
      intro: "Gracias por elegir Delta Nube. Te confirmamos que recibimos el pago de tu suscripción.",
      rows: [
        ["Importe recibido (ARS)", pesos.format(event.amountCents / 100)],
        ["Fecha de registro", localDate(Date.parse(event.paidAt))],
        new Date(end).getUTCFullYear() >= 9999
          ? ["Vigencia", "Sin vencimiento"]
          : ["Vigencia hasta", localDate(end)],
      ],
      action: event.suspended
        ? "Tu cuenta sigue suspendida. Contactanos para revisar la reactivación."
        : "En el programa, abrí Mi cuenta → Actualizar estado para ver la nueva vigencia.",
    };
  }

  const expired = event.kind === "EXPIRED";
  const title = expired
    ? (event.trial ? "Terminó tu prueba gratuita" : "Tu suscripción venció")
    : (event.trial ? "Tu prueba gratuita" : "Tu suscripción") +
      " vence en " + event.days + (event.days === 1 ? " día" : " días");
  const intro = event.trial
    ? (expired
        ? "Para volver a tomar pedidos y hacer ventas nuevas, activá tu suscripción."
        : "Activá tu suscripción antes de que termine la prueba para seguir vendiendo sin interrupciones.")
    : (expired
        ? "Estás en período de gracia. Podés seguir vendiendo hasta la fecha indicada. Renová antes de ese límite."
        : "Renová tu suscripción para seguir vendiendo sin interrupciones.");
  const rows = [[event.trial ? "Fin de la prueba" : "Vencimiento", localDate(end)]];
  if (!event.trial) rows.push(["Fin del período de gracia", localDate(end + GRACE_MS)]);
  return {
    label: expired ? "Fin de vigencia" : "Próximo vencimiento",
    title, intro, rows,
    action: event.transferPublished
      ? "Consultá el precio en Mi cuenta → Ver datos para transferir. Después de transferir, envianos el comprobante y el correo de tu cuenta. Si ya los enviaste, esperá la confirmación."
      : "Contactanos para consultar el precio y las formas de pago. Si ya pagaste, esperá la confirmación.",
  };
}

export function renderSubscriptionEmail(event: SubscriptionEmailEvent) {
  const { label, title, intro, rows, action } = contentFor(event);
  const greeting = "Hola, " + event.businessName.replace(/[\r\n\t]+/g, " ").trim() + ".";
  const zone = "Horarios de Buenos Aires (Argentina).";
  const text = [
    title, greeting + " " + intro,
    rows.map(([key, value]) => key + ": " + value).join("\n") + "\n" + zone,
    action, "Contactar a Delta Nube: " + CONTACT_URL, brand,
  ].join("\n\n");
  const details = rows.map(([key, value], i) => `
    <tr><td style="padding:14px 18px;${i ? "border-top:1px solid #ffedd5;" : ""}">
      <div style="color:#9a3412;font-size:13px;font-weight:600">${key}</div>
      <div style="font-size:17px;line-height:1.4;font-weight:700;color:#0f172a">${value}</div>
    </td></tr>`).join("");
  // Only the fixed contact page is linked. No remote images, live transfer data or login tokens.
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f5f7fa;color:#0f172a;font-family:Inter,'Segoe UI',Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f7fa"><tr>
<td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #e2e8f0;border-radius:20px">
<tr><td style="padding:21px 6%;border-bottom:1px solid #e2e8f0">
  <table role="presentation" cellspacing="0" cellpadding="0"><tr>
    <td style="padding-right:10px"><img src="cid:gastronomia-logo" width="42" height="42" alt="" style="display:block"></td>
    <td style="font-size:26px;line-height:1;font-weight:800;letter-spacing:-1.2px;color:#1e293b">Delta Nube
      <div style="margin-top:4px;font-size:11px;letter-spacing:2.8px;color:#c2410c">GASTRONOMÍA</div></td>
  </tr></table>
</td></tr>
<tr><td style="padding:30px 6%;color:#334155;font-size:16px;line-height:1.55;overflow-wrap:anywhere">
  <p style="margin:0 0 10px;font-size:11px;letter-spacing:1.5px;color:#c2410c;font-weight:700">${label.toUpperCase()}</p>
  <h1 style="margin:0 0 16px;color:#0f172a;font-size:32px;letter-spacing:-1.2px;line-height:1.14">${title}</h1>
  <p style="margin:0 0 20px">${escapeHtml(greeting)} ${intro}</p>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#fff7ed;border:1px solid #fed7aa;border-radius:14px">${details}</table>
  <p style="margin:7px 0 20px;font-size:12px;color:#64748b">${zone}</p>
  <p style="margin:0 0 22px">${action.replace(/Mi cuenta → (?:Ver datos para transferir|Actualizar estado)/, "<strong>$&</strong>")}</p>
  <table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#c2410c" style="border-radius:32px">
    <a href="${CONTACT_URL}" style="display:inline-block;padding:12px 23px;color:#fff;font-size:14px;font-weight:700;text-decoration:none">Contactar a Delta Nube &rarr;</a>
  </td></tr></table>
</td></tr>
<tr><td style="padding:17px 6%;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px">${brand} · Mi cuenta</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: title + " — " + brand, text, html };
}
