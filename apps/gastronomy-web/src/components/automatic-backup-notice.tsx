import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { WarningCircle } from "@phosphor-icons/react";

export function AutomaticBackupNotice() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const api = window.gastronomy;
    if (!api?.getAutomaticBackups || !api.onAutomaticBackupProblem) return;
    let current = true;
    const unsubscribe = api.onAutomaticBackupProblem((problem) => {
      current = false;
      setFailed(problem);
    });
    void api.getAutomaticBackups().then(status => {
      if (current) setFailed(!!status.lastError);
    }).catch(() => { /* A transient IPC error is not a failed snapshot. */ });
    return () => { current = false; unsubscribe(); };
  }, []);

  if (!failed) return null;
  return <aside role="alert" className="mi-cuenta-notice mi-cuenta-notice--danger" data-testid="automatic-backup-warning">
    <WarningCircle size={19} weight="bold" aria-hidden="true" />
    <p><strong>Falló la copia de seguridad.</strong> Revisá la carpeta de destino y creá una copia ahora. No repitas el cierre de caja.</p>
    <Link to="/configuracion#settings-backup">Revisar copias</Link>
  </aside>;
}
