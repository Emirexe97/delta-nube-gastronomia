import { useCallback, useEffect, useState } from "react";
import type { AutomaticBackupStatus } from "@gastronomy/contracts";
import { FolderOpen, WarningCircle } from "@phosphor-icons/react";
import { Button, Field, HelpTip, Input } from "@gastronomy/ui";
import { humanError, humanErrorMessage } from "../lib";
import { BackupAge } from "./backup-inspection";
import "./automatic-backups-panel.css";

const EMPTY: AutomaticBackupStatus = {
  daily: false, onClose: false, keep: 7, directory: "", lastSuccessAt: null,
  lastFile: null, lastError: null, lastTrigger: null,
};

export function AutomaticBackupsPanel() {
  const [status, setStatus] = useState<AutomaticBackupStatus>(EMPTY);
  const [draft, setDraft] = useState({ daily: false, onClose: false, keep: 7 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"save" | "directory" | "run" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const bridge = typeof window === "undefined" ? undefined : window.gastronomy;
  const applyStatus = useCallback((next: AutomaticBackupStatus) => {
    setStatus(next);
    setDraft({ daily: next.daily, onClose: next.onClose, keep: next.keep });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const get = bridge?.getAutomaticBackups;
    if (!get) { setLoading(false); return () => { cancelled = true; }; }
    get().then((next) => { if (!cancelled) applyStatus(next); })
      .catch((error) => { if (!cancelled) setMessage(humanError(error)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    const unsubscribe = bridge?.onAutomaticBackupProblem?.(() => {
      void get().then((next) => {
        if (!cancelled) setStatus(next);
      }).catch(() => { /* A concurrent restore can temporarily block reads. */ });
    });
    return () => { cancelled = true; unsubscribe?.(); };
  }, [bridge, applyStatus]);

  const invoke = async (action: "save" | "directory" | "run") => {
    if (!bridge) return;
    setBusy(action); setMessage(null);
    try {
      const next = action === "save"
        ? await bridge.configureAutomaticBackups?.(draft)
        : action === "directory"
          ? await bridge.chooseBackupDirectory?.()
          : await bridge.runAutomaticBackup?.();
      if (next) {
        if (action !== "save") {
          setStatus(next);
          // Folder selection is independent from the unsaved schedule draft.
        } else applyStatus(next);
      }
      else if (action === "save") setMessage("La configuración automática no está disponible en esta versión.");
      else if (action === "run") setMessage("La copia manual no está disponible en esta versión.");
      else setMessage("La selección de carpeta no está disponible en esta versión.");
      if (action === "save" && next) setMessage("Preferencias de copias automáticas guardadas.");
      if (action === "directory" && next && next.directory !== status.directory) setMessage("Carpeta actualizada. Las copias anteriores no se movieron. Usá «Crear copia ahora» para probar el destino.");
      if (action === "run" && next && !next.lastError) setMessage("Copia creada correctamente.");
    } catch (error) { setMessage(humanError(error)); }
    finally { setBusy(null); }
  };

  const available = Boolean(bridge?.getAutomaticBackups || bridge?.configureAutomaticBackups || bridge?.chooseBackupDirectory || bridge?.runAutomaticBackup);
  if (!available) return <p className="auto-backups-unavailable" role="status">
    Las copias automáticas no están disponibles en este modo de demostración. Podés usar las opciones manuales.
  </p>;
  const validKeep = Number.isInteger(draft.keep) && draft.keep >= 2 && draft.keep <= 60;
  const date = status.lastSuccessAt && Number.isFinite(Date.parse(status.lastSuccessAt))
    ? new Date(status.lastSuccessAt).toLocaleString("es-AR") : null;
  return <section aria-label="Copias automáticas" className="auto-backups">
    <div className="auto-backups-head">
      <h3>Copias programadas</h3>
      <HelpTip label="Cómo se programan las copias">
        La copia diaria se hace al abrir el programa o durante su uso, sin una hora fija.
        Usá «Guardar preferencias» para aplicar estos cambios.
      </HelpTip>
    </div>
    <div className="auto-backups-options">
      <label className="auto-backups-option"><strong>Una vez al día</strong><input data-testid="auto-backup-daily" type="checkbox" checked={draft.daily} disabled={loading || busy !== null} onChange={e => setDraft(v => ({ ...v, daily: e.target.checked }))} /></label>
      <label className="auto-backups-option"><strong>Al cerrar la caja</strong><input data-testid="auto-backup-on-close" type="checkbox" checked={draft.onClose} disabled={loading || busy !== null} onChange={e => setDraft(v => ({ ...v, onClose: e.target.checked }))} /></label>
    </div>
    <div className="auto-backups-controls">
      <Field label="Copias a conservar (2 a 60)">
        <Input data-testid="auto-backup-retention" type="number" min={2} max={60} value={draft.keep || ""} disabled={loading || busy !== null} onChange={e => setDraft(v => ({ ...v, keep: Number(e.target.value) }))} />
      </Field>
      <div className="auto-backups-directory"><Field label="Carpeta de destino"><Input data-testid="auto-backup-directory" value={status.directory || "Carpeta predeterminada del sistema"} readOnly /></Field><Button data-testid="auto-backup-choose-directory" variant="secondary" onClick={() => void invoke("directory")} disabled={!bridge?.chooseBackupDirectory || busy !== null}><FolderOpen size={16}/>Elegir carpeta</Button></div>
    </div>
    <p className="auto-backups-note"><WarningCircle size={15} aria-hidden="true"/>
      {status.defaultDirectory
        ? "La carpeta predeterminada está en esta PC. Elegí un disco externo para no perder las copias si falla el equipo."
        : "Comprobá que esta carpeta esté fuera del equipo. Una carpeta distinta puede estar en el mismo disco."}
    </p>
    {status.lastError ? <p className="auto-backups-error" role="alert">Falló la última copia. {humanErrorMessage(status.lastError, "Revisá la carpeta de destino.")}</p> : null}
    <div className="auto-backups-status" data-testid="auto-backup-last-status">
      <strong>{date && status.lastSuccessAt
        ? <>Última copia correcta: {date} (<BackupAge iso={status.lastSuccessAt} />)</>
        : loading ? "Consultando copias…" : "Sin copias registradas en esta carpeta"}</strong>
      {status.lastTrigger ? <span>Origen: {status.lastTrigger === "daily" ? "diario" : status.lastTrigger === "close" ? "cierre de caja" : "manual"}</span> : null}
      {status.lastFile && <details>
        <summary className="cursor-pointer font-semibold">Ver ubicación de la última copia</summary>
        <span className="select-all">{status.lastFile}</span>
      </details>}
    </div>
    <div className="auto-backups-actions">
      <Button data-testid="auto-backup-save" onClick={() => void invoke("save")} disabled={!validKeep || !bridge?.configureAutomaticBackups || loading || busy !== null || (draft.keep === status.keep && draft.daily === status.daily && draft.onClose === status.onClose)}>{busy === "save" ? "Guardando…" : "Guardar preferencias"}</Button>
      <Button data-testid="auto-backup-run" variant="secondary" onClick={() => void invoke("run")} disabled={!bridge?.runAutomaticBackup || busy !== null}>{busy === "run" ? "Creando copia…" : "Crear copia ahora"}</Button>
    </div>
    {message ? <p className="auto-backups-message" role="status" aria-live="polite">{message}</p> : null}
  </section>;
}
