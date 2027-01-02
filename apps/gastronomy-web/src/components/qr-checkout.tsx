import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@gastronomy/ui";
import { QrCode } from "@phosphor-icons/react";
import type { BootstrapDto, OrderDto, QrIntent } from "@gastronomy/contracts";
import { bootstrapKey } from "../api";
import { formatMoney, humanError } from "../lib";
import "./qr-payments.css";

type Props = {
  order: OrderDto;
  mode: BootstrapDto["qrMode"];
  open: boolean;
  disabled: boolean;
  onWriting?(value: boolean): void;
  onClose(): void;
  children: ReactNode;
};
export function QrCheckout(props: Props) {
  if (!props.open || !props.mode || !window.gastronomy.activeQr)
    return <>{props.children}</>;
  return <QrSession key={props.order.id} {...props} />;
}
function QrSession({ mode, order, disabled, children, onClose, onWriting }: Props) {
  const test = mode === "TEST";
  const client = useQueryClient();
  const [intent, setIntent] = useState<QrIntent | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recover, setRecover] = useState("");
  const [cancel, setCancel] = useState(false);
  const lock = useRef(false);
  const api = window.gastronomy;
  const remaining = order.totalMinor - order.paidMinor;
  const allowed =
    order.lifecycleStatus === "CONFIRMED" &&
    !order.collectedByDriver &&
    !!order.version &&
    remaining > 0;
  const paid = intent?.state === "PAID";
  const active = intent?.state === "PENDING" || intent?.state === "CREATING";

  async function run(action: "load" | "start" | "check" | "cancel") {
    if (lock.current) return;
    lock.current = true;
    const writing = action === "start" || action === "cancel";
    if (writing) onWriting?.(true);
    setBusy(true);
    try {
      const target = { orderId: order.id, intentId: intent?.id ?? "" };
      let result =
        action === "load"
          ? await api.activeQr!({ orderId: order.id })
          : action === "start"
            ? await api.startQr!({
                orderId: order.id,
                version: order.version!,
                amountMinor: remaining,
                test,
              })
            : action === "cancel"
              ? await api.cancelQr!(target)
              : await api.checkQr!({
                  ...target,
                  recoverId: recover.trim() || undefined,
                });
      // On resume, never show a previously cached QR until the original
      // order has been checked again. CREATING needs an explicit retry.
      if (action === "load" && result?.state === "PENDING") {
        const pending = result;
        try {
          result = await api.checkQr!({
            orderId: order.id,
            intentId: pending.id,
          });
        } catch (e) {
          setIntent(pending);
          throw e;
        }
      }
      setIntent(result);
      setError(
        action === "cancel" && result?.state === "PENDING"
          ? "Mercado Pago aún no confirmó la cancelación. Consultá el estado del mismo QR antes de volver a cobrar."
          : "",
      );
      setCancel(false);
      if (result?.state === "PAID")
        await client.invalidateQueries({ queryKey: bootstrapKey });
    } catch (e) {
      // A cancellation may have reached Mercado Pago before the connection
      // dropped. Return to a read-only check, not a second confirmation.
      if (action === "cancel") setCancel(false);
      setError(humanError(e));
      if (action === "start") {
        // Even if a POST timed out, the original intention may have been saved.
        try {
          setIntent(await api.activeQr!({ orderId: order.id }));
        } catch {
          setIntent(undefined);
        }
      }
    } finally {
      if (writing) onWriting?.(false);
      lock.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    void run("load");
  }, []);
  useEffect(() => {
    if (intent?.state !== "PENDING" || busy || error || cancel) return;
    const timer = setTimeout(() => void run("check"), 5000);
    return () => clearTimeout(timer);
  }, [intent, busy, error, cancel]);
  if (intent === undefined)
    return (
      <div className="mpqr-box">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <Button type="button" onClick={() => void run("load")}>
              Revisar cobro
            </Button>
          </>
        ) : (
          <p role="status">Verificando si hay un QR pendiente…</p>
        )}
      </div>
    );
  if (!intent)
    return (
      <>
        <div className="mpqr-strip">
          <div>
            <strong>Mercado Pago {test ? "· Prueba" : "· QR dinámico"}</strong>
            <p>
              {!allowed
                ? "Disponible para pedidos confirmados con saldo a cobrar en caja."
                : test
                  ? "Simulación: no descuenta el saldo del pedido."
                  : "Cobra el saldo completo. La entrega o el cierre se hacen aparte."}
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={!allowed || busy || disabled}
            onClick={() => void run("start")}
          >
            <QrCode size={18} aria-hidden="true" />
            {busy
              ? "Generando…"
              : test
                ? "Generar QR de prueba"
                : "Generar QR por " + formatMoney(remaining)}
          </Button>
        </div>
        {error && (
          <p role="alert" className="mpqr-alert">
            {error}
          </p>
        )}
        {!busy && children}
      </>
    );
  return (
    <div className="mpqr-box">
      <div className="mpqr-head">
        <strong>Mercado Pago · Pedido #{intent.number}</strong>
        <strong>{formatMoney(intent.amountMinor)}</strong>
      </div>
      {intent.test && (
        <p className="mpqr-alert">
          Modo de prueba · No se registra dinero en caja.
        </p>
      )}
      {active ? (
        <>
          {intent.qrImage && !error && !cancel && (
            <img
              src={intent.qrImage}
              alt="QR de Mercado Pago para el saldo de este pedido"
            />
          )}
          <h3>
            {error || !intent.qrImage
              ? "Cobro pendiente de verificación"
              : "Esperando confirmación de Mercado Pago"}
          </h3>
          {error && (
            <p role="alert" className="mpqr-alert">
              {error}
            </p>
          )}
          <p>
            El pedido sigue pendiente. No cobres por otro medio hasta recibir la
            confirmación o la cancelación. Podés cerrar y retomar desde Cobrar.
          </p>
          <p className="mpqr-id">Referencia: {intent.id}</p>
          {!intent.remoteId && (
            <label>
              ID de orden de Mercado Pago (opcional para recuperar)
              <input
                placeholder="ORD…"
                value={recover}
                onChange={(e) => setRecover(e.target.value)}
              />
            </label>
          )}
          {cancel ? (
            <div className="mpqr-actions">
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setCancel(false)}
              >
                Volver
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={busy}
                onClick={() => void run("cancel")}
              >
                Confirmar cancelación del QR
              </Button>
            </div>
          ) : (
            <div className="mpqr-actions">
              {intent.remoteId && !error && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setCancel(true)}
                >
                  Cancelar QR
                </Button>
              )}
              <Button
                type="button"
                disabled={busy}
                onClick={() => void run("check")}
              >
                {busy ? "Consultando…" : "Consultar estado"}
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <h3 role="status">
            {paid
              ? "Pago acreditado y registrado"
              : intent.state === "TEST_APPROVED"
                ? "Prueba aprobada · El saldo no cambió"
                : intent.state === "EXPIRED"
                  ? "QR vencido"
                  : intent.state === "REJECTED"
                    ? "QR rechazado"
                    : "QR cancelado"}
          </h3>
          <p>
            {paid
              ? "El pedido está cobrado. La liquidación se concilia aparte."
              : "No se aplicó un pago al pedido."}
          </p>
          <Button
            type="button"
            onClick={() => {
              if (paid) onClose();
              else {
                setIntent(null);
                setRecover("");
              }
            }}
          >
            {paid ? "Listo" : "Volver a medios de pago"}
          </Button>
        </>
      )}
    </div>
  );
}
