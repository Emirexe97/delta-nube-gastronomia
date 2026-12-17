import type {
  PrinterDiagnostic,
  ShiftDiagnostics,
} from "@gastronomy/contracts";
import { backupAge } from "../components/backup-inspection";
import { INBOX_STALE_MS, webInboxStatus } from "./web-inbox-status";

type Signal = {
  tone: "ok" | "review" | "idle";
  label: string;
  detail: string;
  hint?: string;
};
const unavailable: Signal = {
  tone: "review",
  label: "Sin datos",
  detail: "No se pudo consultar esta sección. Volvé a actualizar.",
};
const clock = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const day = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export function diagnosticTime(iso: string | null, now: number) {
  if (!iso) return "sin registro";
  const time = Date.parse(iso);
  if (!Number.isFinite(time) || time > now)
    return "fecha inválida, revisá el reloj";
  return (
    (day.format(time) === day.format(now) ? "" : day.format(time) + " · ") +
    clock.format(time)
  );
}

function recent(iso: string | null, now: number, maxAge: number) {
  const age = now - Date.parse(iso ?? "");
  return age >= 0 && age < maxAge;
}

function printerLabel(check: PrinterDiagnostic) {
  if (check.state === "PROBLEM") return check.reason.toLowerCase();
  return check.state === "PREVIEW" ? "vista previa" : "detectada";
}

function printingSignal(value: ShiftDiagnostics["printing"]): Signal {
  if (!value) return unavailable;
  const { kitchen, bill } = value;
  const sharedProblem =
    kitchen.state === "PROBLEM" &&
    bill.state === "PROBLEM" &&
    kitchen.reason === bill.reason;
  const detail = sharedProblem
    ? "Cocina y cuenta: " + printerLabel(kitchen)
    : "Cocina: " + printerLabel(kitchen) + " · Cuenta: " + printerLabel(bill);
  if (kitchen.state === "PROBLEM" || bill.state === "PROBLEM")
    return {
      tone: "review",
      label: "Revisar",
      detail,
      hint: "Antes de reimprimir, confirmá si el ticket ya salió.",
    };
  const preview = kitchen.state === "PREVIEW" || bill.state === "PREVIEW";
  return {
    tone: preview ? "idle" : "ok",
    label: preview ? "Con vista previa" : "Detectadas",
    detail,
    hint:
      kitchen.state === "PREVIEW"
        ? "Para enviar comandas desde el celular, elegí impresión directa en cocina."
        : "La detección no confirma la salida del papel.",
  };
}

function mobileSignal(value: ShiftDiagnostics["mobile"], now: number): Signal {
  if (!value) return unavailable;
  if (!value.configured)
    return {
      tone: "idle",
      label: "Sin configurar",
      detail: "Vinculá el servicio para tomar pedidos desde los celulares.",
    };
  if (!value.cashOpen)
    return {
      tone: "idle",
      label: "Caja cerrada",
      detail: "La conexión del turno se comprueba con la caja abierta.",
    };
  const detail =
    "Última consulta correcta: " + diagnosticTime(value.lastCheckedAt, now);
  if (
    value.failed ||
    (value.lastCheckedAt && !recent(value.lastCheckedAt, now, 30_000))
  )
    return {
      tone: "review",
      label: value.failed ? "Sin conexión" : "Sin actualizar",
      detail,
      hint: "Revisá Internet. Mientras tanto, tomá los pedidos en caja.",
    };
  if (!value.lastCheckedAt)
    return {
      tone: "idle",
      label: "En espera",
      detail: "Todavía no hubo una consulta correcta en este turno.",
    };
  return {
    tone: "ok",
    label: "Con respuesta",
    detail,
    hint:
      "Celulares vinculados: " +
      value.waiterDevices +
      " de mozo · " +
      value.cashierDevices +
      " de cajero",
  };
}

function storeSignal(value: ShiftDiagnostics["store"], now: number): Signal {
  if (!value) return unavailable;
  const { registration, sync, linked } = value;
  const detail =
    "Última sincronización: " + diagnosticTime(sync.lastSyncedAt, now);
  if (registration === "ERROR")
    return {
      tone: "review",
      label: "Error de registro",
      detail,
      hint: "Revisá la vinculación de la página web.",
    };
  if (registration === "PENDING")
    return { tone: "idle", label: "Registro pendiente", detail };
  if (!linked && registration !== "ACTIVE")
    return {
      tone: "idle",
      label: "Sin vincular",
      detail: "Esta caja no tiene una tienda web vinculada.",
    };
  if (!linked || sync.state === "ERROR" || sync.state === "UNCONFIGURED")
    return {
      tone: "review",
      label: "Sin sincronizar",
      detail,
      hint: "Revisá la conexión y la configuración de la tienda.",
    };
  if (sync.state === "SYNCING")
    return { tone: "idle", label: "Sincronizando", detail };
  if (sync.state === "PENDING")
    return { tone: "idle", label: "Cambios pendientes", detail };
  if (!recent(sync.lastSyncedAt, now, INBOX_STALE_MS))
    return {
      tone: "review",
      label: "Sin actualizar",
      detail,
      hint: "Comprobá Internet y revisá la sincronización.",
    };
  return { tone: "ok", label: "Sincronizada", detail };
}

function inboxSignal({ inbox, store }: ShiftDiagnostics, now: number): Signal {
  if (!inbox)
    return store && !store.linked
      ? {
          tone: "idle",
          label: "Sin vincular",
          detail: "No hay una bandeja web vinculada a esta caja.",
        }
      : unavailable;
  const status = webInboxStatus(inbox, false, now);
  const time =
    "Última consulta completa: " +
    diagnosticTime(inbox.reception.lastCheckedAt, now);
  const detail =
    time +
    (status.count === null ? "" : " · Pendientes en caja: " + status.count);
  if (status.current) return { tone: "ok", label: "Al día", detail };
  return {
    tone: status.warning ? "review" : "idle",
    label:
      inbox.reception.state === "PARTIAL"
        ? "Descarga parcial"
        : status.warning
          ? "Sin actualizar"
          : "En espera",
    detail,
    hint: status.detail,
  };
}

function backupSignal(value: ShiftDiagnostics["backup"], now: number): Signal {
  if (!value) return unavailable;
  const { daily, onClose, failed, lastSuccessAt } = value;
  const detail =
    "Última copia correcta: " +
    (lastSuccessAt ? backupAge(lastSuccessAt, now) : "sin registro");
  if (failed)
    return {
      tone: "review",
      label: "Falló la copia",
      detail,
      hint: "Revisá el destino y creá una copia. No repitas el cierre de caja.",
    };
  if (!daily && !onClose)
    return {
      tone: "review",
      label: "Solo manual",
      detail,
      hint: "Activá la copia diaria o al cierre.",
    };
  if (!lastSuccessAt || !recent(lastSuccessAt, now, 86_400_000))
    return {
      tone: "review",
      label: lastSuccessAt ? "Revisar fecha" : "Sin copia registrada",
      detail,
      hint: "Verificá el destino y creá una copia actual.",
    };
  const schedule =
    daily && onClose ? "Diaria y al cierre" : daily ? "Diaria" : "Al cierre";
  return {
    tone: "ok",
    label: "Reciente",
    detail,
    hint:
      schedule +
      (value.defaultDirectory
        ? " · En esta PC. Guardá también una copia externa."
        : " · Carpeta elegida"),
  };
}

export function diagnosticSignals(snapshot: ShiftDiagnostics, now: number) {
  return {
    printing: printingSignal(snapshot.printing),
    mobile: mobileSignal(snapshot.mobile, now),
    store: storeSignal(snapshot.store, now),
    inbox: inboxSignal(snapshot, now),
    backup: backupSignal(snapshot.backup, now),
  };
}
