import { useEffect, useState } from "react";
import type { BackupInspection } from "@gastronomy/contracts";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react";
import { humanError } from "../lib";
import "./backup-inspection.css";

type Inspection =
  | { state: "idle" | "checking" | "cancelled" }
  | { state: "error"; message: string }
  | { state: "checked"; data: BackupInspection };

export function useBackupInspection() {
  const [result, setResult] = useState<Inspection>({ state: "idle" });
  const inspect = typeof window === "undefined" ? undefined : window.gastronomy?.inspectBackup;
  const busy = result.state === "checking";
  const reset = () => setResult({ state: "idle" });
  const check = async () => {
    if (!inspect || busy) return;
    setResult({ state: "checking" });
    try {
      const data = await inspect();
      setResult(data ? { state: "checked", data } : { state: "cancelled" });
    } catch (error) {
      setResult({ state: "error", message: humanError(error, "Revisá la unidad o elegí otra copia del POS.") });
    }
  };
  return { available: Boolean(inspect), busy, check, reset, result };
}

export function backupAge(iso: string, now: number) {
  const elapsed = now - Date.parse(iso);
  if (!Number.isFinite(elapsed)) return "fecha desconocida";
  if (elapsed < 0) return "fecha futura, revisá el reloj";
  const minutes = Math.floor(elapsed / 60_000);
  if (!minutes) return "hace menos de un minuto";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return `hace ${days} ${days === 1 ? "día" : "días"} y ${hours % 24} h`;
}

export function BackupAge({ iso }: { iso: string }) {
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => refresh((tick) => tick + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return <span>{backupAge(iso, Date.now())}</span>;
}

function formatDate(iso: string | null) {
  return iso ? new Date(iso).toLocaleString("es-AR", { hourCycle: "h23" }) : "Sin registros";
}

export function BackupInspectionResult({ result }: { result: Inspection }) {
  if (result.state === "cancelled")
    return <p className="mt-2 text-xs" role="status">Verificación cancelada. No se modificaron los datos.</p>;
  if (result.state === "error")
    return <p className="mt-2 text-xs text-red-800" role="alert">No se pudo verificar la copia. {result.message} No se restauró nada.</p>;
  if (result.state !== "checked") return null;
  const copy = result.data;
  return (
    <div className="backup-review" role="status" data-testid="backup-inspection">
      <strong><CheckCircle size={17} aria-hidden="true" /> Integridad verificada · Sin restaurar</strong>
      <span>{copy.fileName} · {(copy.sizeBytes / 1_048_576).toLocaleString("es-AR", { maximumFractionDigits: 2 })} MB</span>
      <dl>
        <div><dt>Último cobro</dt><dd>{formatDate(copy.lastPaymentAt)}</dd></div>
        <div><dt>Último cierre</dt><dd>{formatDate(copy.lastClosedAt)}</dd></div>
        <div><dt>Caja en la copia</dt><dd>{copy.cashOpen ? "Abierta" : "Sin turno abierto"}</dd></div>
      </dl>
      {copy.cashOpen && <strong className="backup-review-warning"><WarningCircle size={17} aria-hidden="true" /> Revisá los pedidos y cobros de ese turno antes de retomarlo.</strong>}
      <span>Archivo modificado el {formatDate(copy.modifiedAt)} (<BackupAge iso={copy.modifiedAt} />). La fecha puede cambiar al copiarlo.</span>
      <span>Compará los datos con tus comprobantes. Para restaurar, volvé a elegir el archivo y confirmá.</span>
    </div>
  );
}

export function BackupRecoveryGuide() {
  return (
    <details className="recovery-guide">
      <summary>Cómo volver a operar en otra PC</summary>
      <ol>
        <li><strong>Guardá una copia fuera del equipo.</strong> En «Copias programadas», activá la frecuencia y guardá las preferencias. Elegí una carpeta en un disco externo y usá «Crear copia ahora».</li>
        <li><strong>Verificá el archivo.</strong> Compará el último cobro y el cierre. Conservá el original. Si hubo un corte, revisá primero si el POS puede retomar el turno sin restaurar.</li>
        <li><strong>Prepará la otra PC.</strong> Instalá una versión compatible, solicitá el cambio de equipo e iniciá sesión una vez autorizado. La copia no transfiere la licencia.</li>
        <li><strong>Recuperá el negocio.</strong> Con la caja de destino cerrada, usá el PIN de administrador de esa PC. Restaurar reemplaza datos, no los combina. Después usá los PIN de la copia.</li>
        <li><strong>Antes de vender,</strong> cotejá caja, pedidos y cobros posteriores al respaldo. Revisá impresoras, celulares y destino de copias. No vuelvas a cobrar sin verificar.</li>
      </ol>
    </details>
  );
}
