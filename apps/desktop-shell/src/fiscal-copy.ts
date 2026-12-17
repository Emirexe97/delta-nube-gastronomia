import type { FiscalCopyData, FiscalCreditReason } from "@gastronomy/contracts";

const reasons: Record<FiscalCreditReason, string> = {
  RETURN: "Devolución",
  PRICE: "Ajuste de precio",
  CANCEL: "Anulación",
};
function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
});
function line(name: string, amount: number) {
  return (
    '<div class="row"><span>' +
    escape(name) +
    "</span><span>" +
    currency.format(amount / 100) +
    "</span></div>"
  );
}

export function fiscalCopyHtml({ document: d, snapshot: s }: FiscalCopyData) {
  const credit = d.kind === "CREDIT";
  const number = (serial: number) =>
    String(d.point).padStart(5, "0") + "-" + String(serial).padStart(8, "0");
  const title = (credit ? "Nota de crédito " : "Factura ") + d.invoiceClass;
  const deposit = s?.deposit;
  const detail = credit
    ? "<p>Factura " +
      d.invoiceClass +
      " " +
      number(d.originalSerial!) +
      "<br>" +
      reasons[d.reason!] +
      "</p>"
    : !s
      ? "<p>Resumen guardado sin detalle.</p>"
      : deposit?.mode === "DEPOSIT"
        ? line("Seña del pedido", deposit.amountMinor)
        : s.items
            .map((i) => line(i.quantity + " × " + i.name, i.totalMinor))
            .join("") +
          (s.deliveryMinor ? line("Envío", s.deliveryMinor) : "") +
          (s.lineDiscountMinor
            ? line("Descuento ya incluido en productos", s.lineDiscountMinor)
            : "") +
          (s.discountMinor ? line("Descuento", -s.discountMinor) : "") +
          (deposit?.mode === "BALANCE"
            ? line(
                "Seña · Factura " + number(deposit.originalSerial!),
                -deposit.amountMinor,
              )
            : deposit?.mode === "INCLUDE"
              ? line("Seña incluida", deposit.amountMinor)
              : "");
  const breakdown =
    !credit && s && s.vatMinor !== null
      ? ((s.rates?.length ?? 0) +
          Number(!!s.exemptMinor) +
          Number(!!s.nonTaxedMinor) >
        1
          ? (s.rates ?? [])
              .map((r) =>
                line(
                  "IVA " + (r.rateBps / 100).toLocaleString("es-AR") + "%",
                  r.vatMinor,
                ),
              )
              .join("") +
            (s.exemptMinor ? line("Exento", s.exemptMinor) : "") +
            (s.nonTaxedMinor ? line("No gravado", s.nonTaxedMinor) : "")
          : "") + line("IVA incluido", s.vatMinor)
      : "";
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Copia de prueba</title>
 <style>body{margin:0;font:12px/1.45 system-ui,sans-serif;overflow-wrap:anywhere;color:#000}header{text-align:center}
 .row{display:flex;gap:5px;justify-content:space-between;break-inside:avoid}.row span:last-child{white-space:nowrap}
 hr{border:0;border-top:1px dashed}</style></head><body><header><strong>COPIA · SIN VALOR FISCAL</strong><br>Simulación<br>
 ${s ? escape(s.issuer) + "<br>" : ""}<b>${escape(title)}</b><br>${number(d.serial)}</header>
 <p>Pedido #${d.orderNumber}<br>${new Date(d.createdAt).toLocaleString("es-AR")}</p>
 <hr>${detail}<hr><strong>${line(credit ? "Acreditado" : "Total", d.amountMinor)}</strong>
 ${breakdown}
 </body></html>`;
}
