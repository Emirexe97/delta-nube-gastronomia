import { useEffect, useState } from "react";
import { ArrowSquareOut, Bank, Check, Copy } from "@phosphor-icons/react";
import { GASTRONOMY_SUBSCRIBE_URL, type SubscriptionTransferDto } from "@gastronomy/contracts";
// Match the exact two-decimal ARS amount on the superadmin payment form.
const monthlyPrice = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", currencyDisplay: "code" });
export function formatMonthlyPrice(amountCents: number) {
  return monthlyPrice.format(amountCents / 100);
}

function CopyValue({ label, value }: { label: string; value: string }) {
  const [feedback, setFeedback] = useState<"copied" | "manual" | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("copied");
    } catch {
      setFeedback("manual");
    }
  }
  return <div className="dn-transfer__destination">
    <div><dt>{label}</dt><dd>{value}</dd></div>
    <button type="button" onClick={copy} aria-label={"Copiar " + label}>
      {feedback === "copied" ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
      <span aria-live="polite">{feedback === "copied" ? "Copiado" : "Copiar"}</span>
    </button>
    {feedback === "manual" && <p role="status">Seleccioná el dato y copialo manualmente.</p>}
  </div>;
}

export function SubscriptionTransfer({ offer, onHide }: {
  offer: SubscriptionTransferDto;
  onHide: () => void;
}) {
  return <section className="dn-transfer" aria-labelledby="dn-transfer-title">
    <div className="dn-transfer__heading">
      <h3 id="dn-transfer-title"><Bank size={20} aria-hidden /> Transferencia bancaria</h3>
      <button type="button" className="mi-cuenta__link" onClick={onHide}>Ocultar datos</button>
    </div>
    <dl className="dn-transfer__data">
      <div><dt>Titular</dt><dd>{offer.holder}</dd></div>
      <div><dt>Banco o billetera</dt><dd>{offer.bank}</dd></div>
      {offer.alias && <CopyValue label="Alias" value={offer.alias} />}
      {offer.accountNumber && <CopyValue label="CBU/CVU" value={offer.accountNumber} />}
    </dl>
    <p>Antes de transferir <strong>{formatMonthlyPrice(offer.amountCents)}</strong>, verificá que el titular coincida.
      {" "}Enviá el comprobante y el correo de tu cuenta a Delta Nube. Cuando confirmemos el pago, actualizá el estado.</p>
    <a className="mi-cuenta__link" href={GASTRONOMY_SUBSCRIBE_URL} target="_blank" rel="noopener noreferrer">
      Contactar a Delta Nube <ArrowSquareOut size={15} aria-hidden />
    </a>
  </section>;
}
