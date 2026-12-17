import type { WebInboxSnapshot } from "@gastronomy/contracts";

// Three normal 15-second cycles without a complete poll, even without a reported error.
export const INBOX_STALE_MS = 45_000;
const timeZone = "America/Argentina/Buenos_Aires";
const clock = new Intl.DateTimeFormat("es-AR", {
  timeZone,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const day = new Intl.DateTimeFormat("es-AR", {
  timeZone,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export function webInboxStatus(
  snapshot: WebInboxSnapshot | null | undefined,
  readFailed: boolean,
  now: number,
) {
  const receipt = snapshot?.reception;
  const checked = Date.parse(receipt?.lastCheckedAt ?? "");
  const valid = Number.isFinite(checked) && checked <= now;
  const current =
    !readFailed && receipt?.state === "CURRENT" && valid && now - checked < INBOX_STALE_MS;
  const time = valid
    ? (day.format(checked) === day.format(now) ? "" : day.format(checked) + " · ") +
      clock.format(checked)
    : "";
  const pending = snapshot?.pendingCount ?? 0;
  const count = current || pending > 0 ? pending : null;
  if (current) return { current, count, warning: false, label: "Al día · " + time, detail: "" };
  if (!readFailed && snapshot === null) {
    return {
      current,
      count,
      warning: false,
      label: "Sin configurar",
      detail: "Esta caja no tiene una tienda web vinculada.",
    };
  }
  if (!readFailed && (!receipt || receipt.state === "WAITING")) {
    return {
      current,
      count,
      warning: false,
      label: "Sin consultar",
      detail: "Esperando la primera consulta al servidor.",
    };
  }
  const detail = readFailed
    ? "No se pudo leer la bandeja de esta caja."
    : receipt?.state === "PARTIAL"
      ? "Todavía faltan solicitudes por descargar."
      : "Podría haber pedidos nuevos sin recibir.";
  return {
    current,
    count,
    warning: true,
    detail,
    label: time ? "Sin actualizar desde " + time : "Sin actualizar",
  };
}
