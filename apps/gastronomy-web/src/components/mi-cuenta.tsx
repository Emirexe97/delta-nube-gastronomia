import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowClockwise, ArrowSquareOut, Bank, CalendarBlank, Storefront, WarningCircle } from "@phosphor-icons/react";
import type { LicenseStatusDto } from "@gastronomy/contracts";
import { GASTRONOMY_RECOVER_URL, GASTRONOMY_SUBSCRIBE_URL } from "@gastronomy/contracts";
import { Button } from "@gastronomy/ui";
import { humanError } from "../lib";
import { formatMonthlyPrice, SubscriptionTransfer } from "./subscription-transfer";
import { licenseQueryKey, useLicenseStatus } from "../hooks/use-license-status";
import "./mi-cuenta.css";

const labels: Record<LicenseStatusDto["state"], string> = {
  DEVELOPMENT: "Modo de desarrollo", NOT_CONFIGURED: "Sin configurar", UNACTIVATED: "Pendiente de activación",
  ACTIVE: "Activa", GRACE: "Período de gracia", EXPIRED: "Vencida", SUSPENDED: "Suspendida",
  INVALID: "No válida", CLOCK_ROLLBACK: "Reloj del equipo desajustado",
};
function date(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Sin fecha informada";
  return new Date(value).toLocaleString("es-AR", {
    day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}
// The private panel encodes “Sin vencimiento” as a date in year 9999.
function hasNoExpiry(status: LicenseStatusDto) {
  return !status.trial && !!status.paidThrough && new Date(status.paidThrough).getUTCFullYear() >= 9999;
}
function daysLeft(status: LicenseStatusDto) {
  if (hasNoExpiry(status)) return null;
  const end = Date.parse(status.trial?.endsAt ?? status.paidThrough ?? "");
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - Date.now()) / 86_400_000)) : null;
}
function transferOffer(status: LicenseStatusDto) {
  if (status.businessSession !== "SIGNED_IN" || status.verificationFailed || status.verificationOverdue ||
      hasNoExpiry(status) || !["ACTIVE", "GRACE", "EXPIRED"].includes(status.state)) return null;
  return status.transferSettings ?? null;
}
function contactText(status: LicenseStatusDto) {
  if (status.state === "SUSPENDED") return "Contactar a soporte";
  return status.trial ? "Contratar suscripción" : "Renovar suscripción";
}

function noticeFor(status: LicenseStatusDto, cashOpen: boolean) {
  switch (status.state) {
    case "EXPIRED":
      return {
        id: "expired", danger: true, title: status.trial ? "Terminó tu prueba gratuita." : "Tu suscripción venció.",
        detail: cashOpen
          ? "Podés cobrar y finalizar pedidos anteriores al vencimiento y cerrar la caja. No se permiten ventas nuevas."
          : "Podés consultar informes y hacer copias de seguridad. Para volver a vender, activá la suscripción.",
      };
    case "SUSPENDED":
      if (status.deviceTransferred) return { id: "transferred", danger: true, title: "La cuenta se trasladó a otra PC.",
        detail: "Este equipo ya no puede vender. Podés consultar los informes y hacer una copia de seguridad." };
      return { id: "suspended", danger: true, title: "La cuenta está suspendida.",
        detail: "Contactá a Delta Nube para reactivarla. Registrar un pago no levanta la suspensión." };
    case "GRACE":
      return { id: "grace", title: "Estás en período de gracia.",
        detail: "Podés seguir vendiendo hasta el " + date(status.graceUntil) + ". Renová antes de esa fecha." };
    case "ACTIVE": {
      const days = daysLeft(status);
      if (days !== null && [7, 3, 1].includes(days)) {
        const name = status.trial ? "Tu prueba gratuita" : "Tu suscripción";
        return { id: days, title: name + " vence en " + days + (days === 1 ? " día." : " días."),
          detail: status.trial ? "Contratá una suscripción para seguir vendiendo sin interrupciones." : "Renová para seguir vendiendo sin interrupciones." };
      }
      if (status.verificationOverdue)
        return { id: "info", title: "La verificación está demorada.", detail: "Se conserva la vigencia registrada. Actualizá el estado cuando vuelva la conexión." };
      return null;
    }
    default:
      return { id: "info", title: "Revisá tu cuenta.", detail: status.message };
  }
}

export function SubscriptionNotice({ status, cashOpen, onAccountPage }: {
  status: LicenseStatusDto; cashOpen: boolean; onAccountPage?: boolean;
}) {
  const notice = noticeFor(status, cashOpen);
  if (!notice) return null;
  return <aside className={`mi-cuenta-notice ${notice.danger ? "mi-cuenta-notice--danger" : ""}`}
    data-testid={`subscription-notice-${notice.id}`} role="status">
    <WarningCircle size={19} weight="bold" aria-hidden="true" />
    <p><strong>{notice.title}</strong>{" "}{notice.detail}</p>
    {!onAccountPage && notice.id !== "info" && (
      transferOffer(status)
        ? <a href="#/mi-cuenta">Ver precio y transferencia</a>
        : <a href={GASTRONOMY_SUBSCRIBE_URL} target="_blank" rel="noopener noreferrer">{contactText(status)}</a>
    )}
  </aside>;
}

export function MyAccountPage() {
  const queryClient = useQueryClient();
  const query = useLicenseStatus();
  // Never show a saved destination just because an offline license is still valid.
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  useEffect(() => {
    if (!confirmedAt) return;
    const timeout = window.setTimeout(() => setConfirmedAt(null), 5 * 60_000);
    return () => window.clearTimeout(timeout);
  }, [confirmedAt]);
  const refresh = useMutation({
    networkMode: "always",
    mutationFn: (_intent: "status" | "transfer") => window.gastronomy.refreshLicense(),
    onMutate: () => setConfirmedAt(null),
    onSuccess: async (status, intent) => {
      await queryClient.cancelQueries({ queryKey: licenseQueryKey });
      queryClient.setQueryData(licenseQueryKey, status);
      if (intent === "transfer" && transferOffer(status) && status.lastVerifiedAt !== query.data?.lastVerifiedAt)
        setConfirmedAt(status.lastVerifiedAt);
    },
  });
  const status = query.data;
  const offer = status && transferOffer(status);
  const showTransfer = offer && confirmedAt && confirmedAt === status?.lastVerifiedAt;
  const remaining = status ? daysLeft(status) : null;
  const unlimited = status && hasNoExpiry(status);
  const error = refresh.error || query.error;
  const refreshButton = (
    <Button variant="secondary" onClick={() => refresh.mutate("status")} disabled={refresh.isPending}>
      <ArrowClockwise size={16} weight="bold" aria-hidden="true" />
      {refresh.isPending ? "Actualizando…" : "Actualizar estado"}
    </Button>
  );
  return <section className="mi-cuenta" data-testid="mi-cuenta-page" aria-label="Mi cuenta">
    {status ? (
      <div className="mi-cuenta__card">
        <header className="mi-cuenta__header">
          <div className="mi-cuenta__icon"><Storefront size={24} aria-hidden="true" /></div>
          <div className="min-w-0">
            <h2>{status.businessName || status.enrollment?.businessName || "Tu negocio"}</h2>
            <p>{status.account?.email || "Sin correo asociado"}</p>
          </div>
          <a className="mi-cuenta__link" href={GASTRONOMY_RECOVER_URL} target="_blank" rel="noopener noreferrer">
            Recuperar contraseña <ArrowSquareOut aria-hidden="true" />
          </a>
        </header>
        <div className="mi-cuenta__body">
          <div className="mi-cuenta__plan">
            <h3>{status.trial ? "Prueba gratuita" : "Suscripción"}</h3>
            <span className={`mi-cuenta__badge mi-cuenta__badge--${status.state.toLowerCase()}`} data-testid="subscription-state">
              {status.deviceTransferred ? "Equipo desvinculado" : labels[status.state]}
            </span>
          </div>
          <dl className="mi-cuenta__details">
            <div>
              <dt><CalendarBlank size={16} aria-hidden="true" />{status.trial ? "Fin de la prueba" : unlimited ? "Vigencia" : "Vigencia abonada hasta"}</dt>
              <dd>{unlimited ? "Sin vencimiento" : date(status.trial?.endsAt ?? status.paidThrough)}</dd>
            </div>
            {status.state === "ACTIVE" && remaining !== null && <div>
              <dt>Tiempo disponible</dt>
              <dd>{remaining === 1 ? "1 día restante" : remaining + " días restantes"}</dd>
            </div>}
            {status.state === "GRACE" && <div><dt>Podés seguir operando hasta</dt><dd>{date(status.graceUntil)}</dd></div>}
            {offer && <div className="mi-cuenta__price">
              <dt>Precio mensual</dt><dd>{formatMonthlyPrice(offer.amountCents)}</dd>
            </div>}
          </dl>
          {offer && showTransfer ? (
            <SubscriptionTransfer key={confirmedAt} offer={offer} onHide={() => setConfirmedAt(null)} />
          ) : offer ? (
            <div className="mi-cuenta__actions">
              <button type="button" className="mi-cuenta__cta" disabled={refresh.isPending}
                onClick={() => refresh.mutate("transfer")}>
                <Bank size={18} aria-hidden />
                {refresh.isPending && refresh.variables === "transfer" ? "Verificando datos…" : "Ver datos para transferir"}
              </button>
              <p>El pago se confirma de forma manual. Si ya transferiste, actualizá el estado antes de volver a pagar.</p>
            </div>
          ) : (!unlimited || status.state === "SUSPENDED") && <div className="mi-cuenta__actions">
            <a className="mi-cuenta__cta" href={GASTRONOMY_SUBSCRIBE_URL} target="_blank" rel="noopener noreferrer">
              {contactText(status)} <ArrowSquareOut size={16} aria-hidden="true" />
            </a>
            <p>{status.deviceTransferred ? "Si no solicitaste el cambio de PC, contactá a soporte."
              : status.state === "SUSPENDED" ? "Si ya te reactivaron la cuenta, actualizá el estado."
              : "Consultá el precio y los datos de transferencia con Delta Nube. Si ya pagaste, actualizá el estado."}</p>
          </div>}
        </div>
        <footer className="mi-cuenta__footer">
          <div>
            <p>Última verificación: {date(status.lastVerifiedAt)}</p>
            {status.deviceSupportCode && (
              <details>
                <summary className="cursor-pointer font-semibold">Código de soporte de esta PC</summary>
                <strong className="select-all">{status.deviceSupportCode}</strong>
              </details>
            )}
            {!refresh.isPending && status.verificationFailed
              ? <p role="alert" className="mi-cuenta__error">No pudimos verificar los cambios. Mostramos el último estado guardado. Revisá la conexión y volvé a intentar.</p>
              : !refresh.isPending && refresh.isSuccess && !error && <p role="status">{showTransfer ? "Datos de transferencia verificados." : "Estado actualizado."}</p>}
          </div>
          {refreshButton}
        </footer>
      </div>
    ) : query.isPending ? <p role="status">Consultando el estado de tu cuenta…</p>
      : <div className="mi-cuenta__card mi-cuenta__body"><h2>No pudimos consultar tu cuenta</h2>{refreshButton}</div>}
    {error && <p className="mi-cuenta__error" role="alert">{humanError(error)}</p>}
  </section>;
}
