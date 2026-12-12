import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AppUpdateStatusDto } from "@gastronomy/contracts";
import {
  ArrowClockwise,
  DownloadSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import { Button, Card } from "@gastronomy/ui";
import { humanError } from "../lib";
import { isDemoMode } from "../demo/install-demo";

import { appUpdateQueryKey, useAppUpdateStatus } from "../hooks/use-app-update-status";
export { appUpdateQueryKey, useAppUpdateStatus } from "../hooks/use-app-update-status";

export function AppUpdatePanel() {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const statusQuery = useAppUpdateStatus();
  const check = useMutation({
    mutationFn: () => window.gastronomy.checkAppUpdate(),
    onSuccess: (status) => {
      queryClient.setQueryData(appUpdateQueryKey, status);
      setActionError(null);
    },
    onError: (error) => setActionError(humanError(error)),
  });
  const install = useMutation({
    mutationFn: () => window.gastronomy.installAppUpdate(),
    onMutate: () => setActionError(null),
    onSuccess: (status) => {
      queryClient.setQueryData(appUpdateQueryKey, status);
      setActionError(null);
    },
    // Keep the last status (especially READY) visible if install is refused, e.g. an open cash session.
    onError: (error) => setActionError(humanError(error)),
  });
  const status = statusQuery.data;
  const busy =
    check.isPending ||
    install.isPending ||
    status?.state === "CHECKING" ||
    status?.state === "DOWNLOADING" ||
    status?.state === "INSTALLING";
  const stateLabels: Record<AppUpdateStatusDto["state"], string> = {
    DISABLED: "No disponible en esta instalación",
    IDLE: "Listo para buscar actualizaciones",
    CHECKING: "Buscando actualizaciones…",
    CURRENT: "La aplicación está actualizada",
    DOWNLOADING: "Descargando actualización…",
    READY: "Actualización lista para instalar",
    INSTALLING: "Preparando instalación…",
    ERROR: "No se pudo completar la actualización",
  };

  return (
    <Card id="settings-updates" className="scroll-mt-20 overflow-hidden p-0">
      <div className="border-b border-slate-100 bg-gradient-to-r from-brand-50/70 to-white px-4 py-4">
        <h3 className="text-sm font-bold">Actualizaciones</h3>
      </div>
      {isDemoMode ? (
        <p className="p-4 text-sm text-slate-600">Las actualizaciones se consultan desde la aplicación de escritorio.</p>
      ) : <div className="grid gap-4 p-4">
        {status?.previousUpdateIncomplete && (
          <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-950">
            La versión anterior sigue instalada. Podés seguir trabajando sin restaurar datos.
            {status.state === "DISABLED" ? " Si necesitás actualizar, contactá a soporte." : " Con la caja cerrada, volvé a intentar la actualización."}
          </p>
        )}
        {statusQuery.isPending && !status ? (
          <p role="status" className="text-xs text-slate-600">
            Consultando estado de actualizaciones…
          </p>
        ) : status ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Estado
                </p>
                <p className="mt-1 text-sm font-extrabold text-slate-900">
                  {stateLabels[status.state]}
                </p>
              </div>
              <div className="text-right text-xs text-slate-600">
                <p>
                  Versión instalada{" "}
                  <strong className="text-slate-900">
                    {status.currentVersion || "No disponible"}
                  </strong>
                </p>
                {status.availableVersion && (
                  <p className="mt-1">
                    Disponible{" "}
                    <strong className="text-slate-900">
                      {status.availableVersion}
                    </strong>
                  </p>
                )}
              </div>
            </div>
            {status.message && (
              <p className="text-xs leading-5 text-slate-600">
                {status.message}
              </p>
            )}
            {status.state === "DOWNLOADING" && (
              <div aria-live="polite" className="space-y-1">
                <div className="flex justify-between text-xs font-semibold">
                  <span>Descarga</span>
                  <span>
                    {status.progress == null
                      ? "En curso"
                      : `${Math.round(status.progress)}%`}
                  </span>
                </div>
                <progress
                  aria-label="Progreso de descarga"
                  max={100}
                  value={status.progress ?? undefined}
                  className="h-2 w-full accent-brand-600"
                />
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-slate-600">
            No se pudo consultar el estado de actualizaciones.
          </p>
        )}
        {(actionError || statusQuery.isError) && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            <p className="font-semibold">
              <WarningCircle className="mr-1 inline" />
              {actionError?.replace(/^Error:\s*/, "") ??
                `No se pudo consultar: ${humanError(statusQuery.error)}`}
            </p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => check.mutate()}
            disabled={!status || status.state === "DISABLED" || busy}
          >
            {check.isPending ? (
              "Buscando…"
            ) : (
              <>
                <ArrowClockwise className="mr-1 inline" />
                Buscar actualizaciones
              </>
            )}
          </Button>
          {status?.state === "READY" && (
            <Button
              onClick={() => install.mutate()}
              disabled={busy}
              aria-describedby="settings-update-install-help"
            >
              {install.isPending ? (
                "Preparando actualización…"
              ) : (
                <>
                  <DownloadSimple className="mr-1 inline" />
                  Instalar y reiniciar
                </>
              )}
            </Button>
          )}
        </div>
        {status?.state === "READY" && (
          <p
            id="settings-update-install-help"
            className="text-xs leading-5 text-slate-600"
          >
            Con la caja cerrada, al confirmar se guarda una copia local de los datos.
            Solo se reemplaza la copia de la actualización anterior, después de validar la nueva.
          </p>
        )}
      </div>}
    </Card>
  );
}
