import type { BootstrapDto, LicenseStatusDto } from "@gastronomy/contracts";
import { ArrowCounterClockwise, Storefront } from "@phosphor-icons/react";
import { useState } from "react";
import symbol from "../assets/brand/simbolo.png";
import wordmark from "../assets/brand/marca.png";
import "./first-run-restore.css";
import { humanError } from "../lib";
import { BackupInspectionResult, useBackupInspection } from "./backup-inspection";

export function firstRunRestoreKey(installationId: string) {
  return `gastronomy.first-run-restore.v1.${installationId}`;
}

export function shouldOfferFirstRunRestore(
  data: BootstrapDto,
  license: Pick<LicenseStatusDto, "installationId" | "businessSession"> | null | undefined,
  demoMode: boolean,
  storage: Pick<Storage, "getItem"> = localStorage,
) {
  if (demoMode || data.canOfferFirstRunRestore !== true ||
      license?.businessSession !== "SIGNED_IN" || !license.installationId) return false;
  try { return storage.getItem(firstRunRestoreKey(license.installationId)) !== "1"; }
  catch { return false; }
}

export function FirstRunRestore({
  installationId,
  onChooseNewBusiness,
}: {
  installationId: string;
  onChooseNewBusiness(): void;
}) {
  const [pin, setPin] = useState("");
  const inspection = useBackupInspection();
  const [restoring, setRestoring] = useState(false);
  const busy = restoring || inspection.busy;
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const restore = async () => {
    if (busy) return;
    inspection.reset();
    setError("");
    setStatus("");
    setRestoring(true);
    try {
      const result = await window.gastronomy.restoreBackup(pin);
      setPin("");
      if (!result.restored) {
        setStatus("No se eligió una copia. No hicimos cambios; podés intentarlo de nuevo.");
        setRestoring(false);
        return;
      }
      try { localStorage.setItem(firstRunRestoreKey(installationId), "1"); } catch { /* optional guard */ }
      setStatus("Copia restaurada. El PIN para ingresar será el que tenía el negocio en esa copia. La licencia no se copia. Estamos releyendo los datos…");
      window.setTimeout(() => window.location.reload(), 900);
    } catch (reason) {
      setPin("");
      setError(humanError(reason, "No se pudo recuperar la copia. Revisá el PIN e intentá nuevamente."));
      setRestoring(false);
    }
  };

  return <div className="first-run-restore-backdrop" role="presentation">
    <section className="first-run-restore" role="dialog" aria-modal="true" aria-labelledby="first-run-restore-title" data-testid="first-run-restore-choice">
      <div className="mb-5 flex items-center gap-2">
        <img src={symbol} width="38" height="38" alt="" />
        <img src={wordmark} width="124" alt="Delta Nube Gastronomía" />
        <p className="first-run-restore-eyebrow ml-auto">Primer inicio</p>
      </div>
      <h2 id="first-run-restore-title">¿Cómo querés empezar?</h2>
      <p>Podés preparar un negocio nuevo con la guía de inicio, o recuperar uno desde una copia de seguridad.</p>
      <button type="button" disabled={busy} className="first-run-restore-new" data-testid="first-run-new-business" onClick={onChooseNewBusiness}>
        <Storefront size={20} aria-hidden="true" />
        <span><strong>Configurar un negocio nuevo</strong><small>Te acompañamos con el tutorial y la guía para preparar tu primera venta.</small></span>
      </button>
      <div className="first-run-restore-divider" aria-hidden="true">o</div>
      <form onSubmit={event => { event.preventDefault(); void restore(); }}>
        <label htmlFor="first-run-restore-pin">Recuperar mi negocio desde una copia</label>
        <p className="first-run-restore-note">Ingresá el PIN que acabás de configurar en esta PC. La copia reemplaza los datos del equipo; la licencia no se transfiere. Después vas a usar el PIN que tenía el negocio en esa copia.</p>
        {inspection.available && (
          <button type="button" className="backup-verify" disabled={busy}
            onClick={() => { setError(""); setStatus(""); setPin(""); void inspection.check(); }}>
            {inspection.busy ? "Verificando…" : "Verificar sin restaurar"}
          </button>
        )}
        <BackupInspectionResult result={inspection.result} />
        <div className="first-run-restore-controls">
          <input id="first-run-restore-pin" data-testid="first-run-restore-pin" type="password" inputMode="numeric" maxLength={8} placeholder="PIN de administrador" autoComplete="off" disabled={busy} required value={pin} onChange={event => setPin(event.target.value)} aria-describedby="first-run-restore-message" />
          <button type="submit" data-testid="first-run-restore-submit" disabled={busy || !pin}>{restoring ? "Abriendo…" : <><ArrowCounterClockwise size={16} aria-hidden="true" /> Elegir copia</>}</button>
        </div>
      </form>
      <div id="first-run-restore-message" aria-live="polite">
        {error && <p className="first-run-restore-error" role="alert" data-testid="first-run-restore-error">{error}</p>}
        {status && <p className="first-run-restore-status" role="status" data-testid="first-run-restore-status">{status}</p>}
      </div>
    </section>
  </div>;
}
