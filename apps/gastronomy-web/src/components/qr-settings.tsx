import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Input, Modal, Select } from "@gastronomy/ui";
import { QrCode } from "@phosphor-icons/react";
import type {
  BootstrapDto,
  QrIntent,
  QrReleaseSummary,
  QrSettings,
} from "@gastronomy/contracts";
import { bootstrapKey } from "../api";
import { formatMoney, humanError } from "../lib";
import "./qr-payments.css";

const labels: Record<QrIntent["state"], string> = {
  CREATING: "Por verificar",
  PENDING: "Pendiente de pago",
  PAID: "Por liquidar",
  TEST_APPROVED: "Prueba aprobada",
  CANCELED: "Cancelado",
  EXPIRED: "Vencido",
  REJECTED: "Rechazado",
};
function date(value: string) {
  return new Date(value).toLocaleString("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

export function QrSettingsCard({ mode }: { mode: BootstrapDto["qrMode"] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mpqr-strip">
      <QrCode aria-hidden="true" size={26} />
      <div>
        <strong>Cobro QR · Mercado Pago</strong>
        <p>
          {mode === "LIVE"
            ? "Activo · Dinero real"
            : mode === "TEST"
              ? "Prueba · Sin dinero real"
              : "Desactivado"}{" "}
          · QR dinámico por pedido y conciliación de liquidaciones.
        </p>
      </div>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        {mode ? "Gestionar QR" : "Configurar QR"}
      </Button>
      {open && <QrPanel onClose={() => setOpen(false)} />}
    </div>
  );
}

function QrPanel({ onClose }: { onClose(): void }) {
  const api = window.gastronomy;
  const client = useQueryClient();
  const token = useRef<HTMLInputElement>(null);
  const [settings, setSettings] = useState<QrSettings>();
  const [intents, setIntents] = useState<QrIntent[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [preview, setPreview] = useState<{
    file: File;
    summary: QrReleaseSummary;
  }>();
  useEffect(() => {
    api.qrPanel!()
      .then((panel) => {
        setSettings(panel.settings);
        setIntents(panel.intents);
      })
      .catch((e) => setError(humanError(e)));
  }, []);

  async function submit(file?: File, confirmFingerprint?: string) {
    if (busy || !settings) return;
    setBusy(true);
    setError("");
    setNotice("");
    setPreview(undefined);
    try {
      if (file) {
        if (file.size > 5_000_000)
          throw Error("Elegí un archivo de hasta 5 MB.");
        let report: string;
        try {
          report = new TextDecoder("utf-8", { fatal: true }).decode(
            await file.arrayBuffer(),
          );
        } catch {
          throw Error(
            "No se pudo leer el CSV. Volvé a elegir el archivo original en UTF-8.",
          );
        }
        const result = await api.importQrReleases!({
          report,
          confirmFingerprint,
        });
        if (confirmFingerprint === undefined) {
          setPreview({ file, summary: result });
          return;
        }
        setNotice(
          "Liberaciones conciliadas: " +
            result.matched +
            " · Neto: " +
            formatMoney(result.netMinor) +
            (result.review
              ? " · Sin conciliar, para revisar: " + result.review
              : ""),
        );
      } else {
        // Do not put the token in React state or the query/mutation cache.
        const saved = await api.configureQr!({
          enabled: settings.enabled,
          test: settings.test,
          posId: settings.posId.trim(),
          token: settings.enabled ? token.current?.value.trim() : undefined,
          confirmLive: confirmed,
        });
        setSettings(saved);
        setConfirmed(false);
        await client.invalidateQueries({ queryKey: bootstrapKey });
        setNotice(
          saved.enabled
            ? saved.test
              ? "Prueba habilitada. No se registrarán pagos reales."
              : "Cobro con dinero real habilitado."
            : "Cobro QR desactivado.",
        );
      }
      setIntents((await api.qrPanel!()).intents);
    } catch (e) {
      setError(humanError(e));
    } finally {
      if (!file && token.current) token.current.value = "";
      setBusy(false);
    }
  }

  const pending = intents.filter(
    (i) => i.state === "CREATING" || i.state === "PENDING",
  );
  const unpaid = intents.filter((i) => i.state === "PAID" && !i.releasedAt);
  const summary = preview?.summary;
  return (
    <Modal
      open
      title="Cobro QR · Mercado Pago"
      onClose={onClose}
      closeDisabled={busy}
      width="max-w-3xl"
    >
      <div className="mpqr-panel">
        {settings ? (
          <fieldset disabled={busy} className="mpqr-controls">
            <div className="mpqr-head">
              <div>
                <strong>QR dinámico por pedido</strong>
                <p>Opcional. Conserva los medios de pago manuales.</p>
              </div>
              <button
                className="mpqr-switch"
                type="button"
                role="switch"
                aria-label="Habilitar cobro QR"
                aria-checked={settings.enabled}
                onClick={() => {
                  setSettings({ ...settings, enabled: !settings.enabled });
                  setConfirmed(false);
                }}
              >
                {settings.enabled ? "Habilitado" : "Desactivado"}
              </button>
            </div>
            {!settings.enabled && settings.sellerId && (
              <p className="mpqr-alert">
                Al guardar, se quitará la credencial de este equipo. El
                historial se conserva.
              </p>
            )}
            {settings.enabled && (
              <>
                <div className="mpqr-fields">
                  <label>
                    Entorno
                    <Select
                      value={settings.test ? "TEST" : "LIVE"}
                      onChange={(e) => {
                        if (token.current) token.current.value = "";
                        setConfirmed(false);
                        setSettings({
                          ...settings,
                          test: e.target.value === "TEST",
                        });
                      }}
                    >
                      <option value="TEST">Prueba · Sin dinero real</option>
                      <option value="LIVE">Producción · Dinero real</option>
                    </Select>
                  </label>
                  <label>
                    ID externo de caja
                    <Input
                      value={settings.posId}
                      maxLength={60}
                      placeholder="Ej. LOCAL1CAJA1"
                      onChange={(e) =>
                        setSettings({ ...settings, posId: e.target.value })
                      }
                    />
                  </label>
                </div>
                <label>
                  Access Token de Mercado Pago
                  <Input
                    ref={token}
                    type="password"
                    autoComplete="new-password"
                    spellCheck={false}
                    placeholder={
                      settings.sellerId
                        ? "Dejar vacío para conservar la credencial"
                        : "Ingresar en este equipo"
                    }
                  />
                </label>
                <p>
                  Usá la credencial del entorno elegido y una caja activa de la
                  misma cuenta. Se verifican el entorno y la caja, y se cifra la
                  credencial en este equipo. Si cambiás de entorno, volvé a
                  ingresarla.
                </p>
                {settings.test ? (
                  <p className="mpqr-alert">
                    Los QR de prueba no saldan pedidos ni generan movimientos de
                    caja.
                  </p>
                ) : (
                  <label className="mpqr-alert">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />{" "}
                    Confirmo que esta caja cobrará dinero real.
                  </label>
                )}
              </>
            )}
            <div className="mpqr-actions">
              <Button
                type="button"
                disabled={
                  busy || (settings.enabled && !settings.test && !confirmed)
                }
                onClick={() => void submit()}
              >
                Guardar QR
              </Button>
            </div>
          </fieldset>
        ) : (
          !error && <p>Consultando configuración…</p>
        )}
        {busy && <p role="status">Procesando…</p>}
        {error && (
          <p role="alert" className="mpqr-alert">
            {error}
          </p>
        )}
        {!busy && notice && (
          <p role="status" className="mpqr-notice">
            {notice}
          </p>
        )}
        {settings && (
          <section className="mpqr-history">
            <div className="mpqr-head">
              <div>
                <strong>Conciliación de liquidaciones</strong>
                <p>
                  {pending.length} por verificar · {unpaid.length} por liquidar
                  (
                  {formatMoney(
                    unpaid.reduce((sum, i) => sum + i.amountMinor, 0),
                  )}
                  )
                </p>
              </div>
              <label className="mpqr-file">
                Revisar CSV
                <input
                  aria-label="Revisar CSV de Liquidaciones"
                  type="file"
                  accept=".csv,text/csv"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void submit(file);
                  }}
                />
              </label>
            </div>
            <p>
              Elegí el CSV de Liquidaciones de Mercado Pago (hasta 5 MB).
              Revisalo antes de confirmar. No vuelve a cobrar ni suma efectivo.
            </p>
            {preview && summary && (
              <div className="mpqr-strip">
                <div role="status">
                  <strong>Vista previa · Sin cambios guardados</strong>
                  <p>
                    {summary.matched
                      ? "Para conciliar: " + summary.matched
                      : summary.skipped +
                            summary.duplicate +
                            summary.excluded +
                            summary.review ===
                          0
                        ? "El reporte no tiene movimientos."
                        : "No hay pagos nuevos para conciliar."}
                  </p>
                  {summary.matched > 0 && (
                    <p>
                      Bruto {formatMoney(summary.grossMinor)} · Neto{" "}
                      {formatMoney(summary.netMinor)} · Diferencia{" "}
                      {formatMoney(summary.grossMinor - summary.netMinor)}
                    </p>
                  )}
                  <p>
                    Repetidas: {summary.duplicate} · Sin pago coincidente:{" "}
                    {summary.skipped} · Otros movimientos: {summary.excluded}
                  </p>
                  {summary.review > 0 && (
                    <p className="mpqr-alert">
                      Para revisar: {summary.review}. Pedidos{" "}
                      {summary.reviewOrders.map((n) => "#" + n).join(", ")}
                      {summary.review > summary.reviewOrders.length ? "…" : ""}:
                      hay débitos o falta un crédito positivo. No se aplicarán
                      cambios a esos pagos.
                    </p>
                  )}
                </div>
                <div className="mpqr-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setPreview(undefined)}
                  >
                    {summary.matched ? "Descartar" : "Cerrar vista previa"}
                  </Button>
                  {summary.matched > 0 && (
                    <Button
                      type="button"
                      onClick={() =>
                        void submit(preview.file, summary.fingerprint)
                      }
                    >
                      Confirmar conciliación
                    </Button>
                  )}
                </div>
              </div>
            )}
            {!!pending.length && (
              <p className="mpqr-alert">
                Para consultar o cancelar un QR, abrí el pedido y elegí Cobrar.
              </p>
            )}
            {intents.length ? (
              <>
                <small>Últimos 50 intentos y todos los pendientes</small>
                <ul>
                  {intents.map((i) => (
                    <li key={i.id}>
                      <div>
                        <strong>
                          Pedido #{i.number} · {formatMoney(i.amountMinor)}
                        </strong>
                        <p>
                          {date(i.createdAt)}
                          {i.test ? " · Prueba" : ""}
                          {i.paymentRef ? " · Pago " + i.paymentRef : ""}
                        </p>
                        <p className="mpqr-id">{i.id}</p>
                      </div>
                      <div>
                        <strong>
                          {i.releasedAt
                            ? "Liquidado · " + date(i.releasedAt)
                            : labels[i.state]}
                        </strong>
                        {i.netMinor != null && (
                          <p>
                            Neto {formatMoney(i.netMinor)} · Diferencia{" "}
                            {formatMoney(i.amountMinor - i.netMinor)}
                          </p>
                        )}
                        {i.remoteId && <p className="mpqr-id">{i.remoteId}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>Todavía no hay cobros QR.</p>
            )}
          </section>
        )}
      </div>
    </Modal>
  );
}
