import type { BootstrapDto } from "@gastronomy/contracts";
import {
  ArrowClockwise,
  ArrowRight,
  Database,
  DeviceMobile,
  Globe,
  Printer,
  Pulse,
  Tray,
} from "@phosphor-icons/react";
import { Button, Modal } from "@gastronomy/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { diagnosticSignals, diagnosticTime } from "./shift-diagnostics";
import "./shift-diagnostics.css";

const sections = [
  [
    "printing",
    Printer,
    "Impresoras",
    "Impresión",
    "/configuracion#settings-printing",
  ],
  [
    "mobile",
    DeviceMobile,
    "Servicio móvil",
    "Celulares",
    "/configuracion#settings-waiter",
  ],
  [
    "store",
    Globe,
    "Tienda web",
    "Página web",
    "/configuracion#settings-website",
  ],
  ["inbox", Tray, "Pedidos web", "Ver bandeja", "/pedidos?bandeja=web"],
  [
    "backup",
    Database,
    "Copias de seguridad",
    "Copias",
    "/configuracion#settings-backup",
  ],
] as const;

type Props = {
  scope: string;
  session: BootstrapDto["cashSession"];
  canReviewWeb: boolean;
};

export function ShiftDiagnosticsButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Pulse size={18} weight="bold" aria-hidden="true" />
        Diagnóstico del turno
      </Button>
      {open && <DiagnosticsDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}

function DiagnosticsDialog({
  scope,
  session,
  canReviewWeb,
  close,
}: Props & { close(): void }) {
  const result = useQuery({
    queryKey: ["shift-diagnostics", scope, session?.id ?? null],
    queryFn: () => window.gastronomy.getShiftDiagnostics!(),
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    networkMode: "always",
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const now = Date.now();
  const snapshot = result.isError ? undefined : result.data;
  const signals = snapshot && diagnosticSignals(snapshot, now);
  const reviews =
    signals && Object.values(signals).filter((s) => s.tone === "review").length;
  const summary =
    reviews === 1
      ? "1 área para revisar"
      : reviews
        ? reviews + " áreas para revisar"
        : "Sin alertas detectadas";

  return (
    <Modal
      open
      onClose={close}
      title="Diagnóstico del turno"
      width="max-w-3xl"
      description={
        (session ? "Caja #" + session.number : "Caja cerrada") +
        " · Este panel solo consulta datos. No envía trabajos ni modifica pedidos."
      }
    >
      <div className="shift-diagnostic">
        <div className="sd-summary">
          <div>
            <strong role="status" data-review={!!reviews}>
              {result.isError
                ? "No se pudo leer el diagnóstico"
                : signals
                  ? summary
                  : "Consultando esta caja…"}
            </strong>
            <p>
              {snapshot
                ? "Lectura local: " +
                  diagnosticTime(snapshot.checkedAt, now) +
                  " · Se actualiza cada 15 s"
                : "Los servicios se consultan por separado."}
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={result.isFetching}
            onClick={() => void result.refetch()}
          >
            <ArrowClockwise size={17} aria-hidden="true" />
            {result.isFetching ? "Consultando…" : "Actualizar"}
          </Button>
        </div>
        {result.isError && (
          <p role="alert">
            Volvé a actualizar. Si el problema sigue, revisá la sesión del
            operador.
          </p>
        )}
        {signals && (
          <ul aria-label="Estado de los servicios">
            {sections.map(([key, Icon, title, action, route]) => {
              const { tone, label, detail, hint } = signals[key];
              return (
                <li key={key} data-tone={tone}>
                  <span className="sd-icon">
                    <Icon size={21} aria-hidden="true" />
                  </span>
                  <div>
                    <div className="sd-title">
                      <h3>{title}</h3>
                      <span>{label}</span>
                    </div>
                    <p>{detail}</p>
                    {hint && <p className="sd-hint">{hint}</p>}
                  </div>
                  {(key !== "inbox" || canReviewWeb) && (
                    <Link to={route} onClick={close}>
                      {action}{" "}
                      <ArrowRight size={14} weight="bold" aria-hidden="true" />
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
