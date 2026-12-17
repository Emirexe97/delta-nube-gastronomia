import { useEffect, useState } from "react";
import type { ArcaTestRequest, ArcaTestStatus } from "@gastronomy/contracts";
import { Button, Field, Input, Modal } from "@gastronomy/ui";
import { humanError } from "../lib";

const pv = (n: number) => String(n).padStart(5, "0");

export function ArcaHomologation({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<ArcaTestStatus>();
  const [busy, setBusy] = useState(false);
  const [applicantTaxId, setApplicantTaxId] = useState("");
  const [error, setError] = useState("");
  async function run(input: ArcaTestRequest) {
    setBusy(true);
    setError("");
    // Never present a previous check as current after another action or failure.
    setState((old) =>
      old ? { ...old, outcome: "STATUS", result: undefined } : undefined,
    );
    try {
      const next = await window.gastronomy.arcaHomologation!(input);
      setState(next);
      if (next.outcome === "CSR_SAVED") setApplicantTaxId("");
    } catch (e) {
      setError(humanError(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void run({ action: "STATUS" });
    });
    return () => {
      active = false;
    };
  }, []);
  const profile = state?.profile;
  const result = state?.result;
  const validPoint =
    profile && result?.activePoints.includes(profile.pointOfSaleNumber);
  return (
    <Modal
      open
      title="ARCA · Homologación"
      onClose={onClose}
      closeDisabled={busy}
      width="max-w-xl"
    >
      <div className="grid gap-4 text-sm">
        <p className="rounded-xl bg-amber-50 p-3 text-amber-950">
          <strong>Solo pruebas.</strong> No emite comprobantes ni reserva
          números. No uses certificados de producción.
        </p>
        <section className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>1. Disponibilidad del servicio</strong>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void run({ action: "HEALTH" })}
            >
              Probar servicio
            </Button>
          </div>
          <p className="text-xs text-slate-600">
            Consulta pública sin CUIT. No comprueba la autorización de tu
            comercio.
          </p>
          {state?.outcome === "SERVICE_OK" && (
            <p role="status" className="font-semibold text-emerald-800">
              Servicio disponible · Aplicación, base de datos y autenticación en
              línea.
            </p>
          )}
        </section>
        {profile ? (
          <>
            <section className="grid gap-2 border-t border-slate-200 pt-3">
              <strong>2. Solicitud de certificado (CSR)</strong>
              <p className="break-words">
                {profile.taxpayerName} · Punto de venta{" "}
                {pv(profile.pointOfSaleNumber)}
              </p>
              <p>
                Usá la CUIT de la persona que ingresa a WSASS. Puede ser
                distinta de la del negocio. Solo se exporta la solicitud; la
                clave privada queda cifrada en este equipo.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="CUIT personal de WSASS">
                  <Input
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={13}
                    placeholder="11 dígitos"
                    value={applicantTaxId}
                    disabled={busy}
                    onChange={(e) => {
                      setApplicantTaxId(e.target.value);
                      setError("");
                      setState((old) =>
                        old
                          ? { ...old, outcome: "STATUS", result: undefined }
                          : old,
                      );
                    }}
                  />
                </Field>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || !applicantTaxId.trim()}
                  onClick={() =>
                    void run({
                      action: "EXPORT_CSR",
                      profileId: profile.id,
                      applicantTaxId,
                    })
                  }
                >
                  Guardar CSR
                </Button>
              </div>
              {state?.outcome === "CSR_SAVED" && (
                <p role="status" className="text-emerald-800">
                  Solicitud guardada. En WSASS creá el certificado y autorizá
                  wsfe para la CUIT del emisor.
                </p>
              )}
            </section>
            <section className="grid gap-2 border-t border-slate-200 pt-3">
              <strong>3. Certificado y punto de venta</strong>
              <p>
                Cuando autorices <strong>wsfe</strong> en WSASS para el emisor,
                elegí el certificado público PEM de esta solicitud. Se
                consultarán los puntos de venta y tipos de comprobante en ARCA
                de prueba.
              </p>
              <div>
                <Button
                  type="button"
                  disabled={busy || !profile.hasRequest}
                  onClick={() =>
                    void run({ action: "CHECK", profileId: profile.id })
                  }
                >
                  Elegir certificado y verificar
                </Button>
              </div>
              {result && (
                <div
                  role="status"
                  className="grid gap-1 rounded-xl bg-slate-50 p-3"
                >
                  <strong>
                    {validPoint
                      ? "Punto de venta activo para CAE"
                      : "El punto de venta configurado no figura activo para CAE"}
                  </strong>
                  <p>
                    Puntos activos:{" "}
                    {result.activePoints.map(pv).join(", ") || "ninguno"}.
                  </p>
                  {validPoint && (
                    <p>
                      Clases con numeración consultada:{" "}
                      {result.checkedClasses.join(", ") || "ninguna"}. Esto no
                      autoriza la emisión.
                    </p>
                  )}
                  <p className="text-xs text-slate-600">
                    Consulta en homologación ·{" "}
                    {new Date(result.checkedAt).toLocaleString("es-AR")}
                  </p>
                </div>
              )}
            </section>
          </>
        ) : (
          state && (
            <p>
              Para crear el CSR, habilitá la revisión y guardá el emisor en{" "}
              <strong>Configurar facturación</strong>.
            </p>
          )
        )}
        {busy && <p role="status">Procesando…</p>}
        {error && (
          <p role="alert" className="text-rose-700">
            {error}
          </p>
        )}
        <div className="flex justify-end">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cerrar homologación
          </Button>
        </div>
      </div>
    </Modal>
  );
}
