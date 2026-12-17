import type { FiscalVatPreview } from "@gastronomy/contracts";
import { formatMoney } from "../lib";
import { codes } from "./fiscal-vat-settings";

export function FiscalVatDetail({ vat }: { vat: FiscalVatPreview }) {
  if (vat.status === "NOT_APPLICABLE") return null;
  if (vat.status === "INCOMPLETE")
    return (
      <div className="grid gap-1 text-amber-900">
        <strong>IVA pendiente de revisión</strong>
        <ul className="list-disc pl-5">
          {vat.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
        <p className="text-xs">
          No se estimó el IVA. Cambiar el catálogo no modifica esta venta.
        </p>
      </div>
    );
  return (
    <section
      aria-label="Desglose de IVA"
      className="grid gap-2 rounded-lg bg-white p-3 tabular-nums"
    >
      <div className="flex justify-between font-semibold">
        <span>IVA total</span> <span>{formatMoney(vat.vatMinor)}</span>
      </div>
      <details className="text-[13px]">
        <summary className="cursor-pointer font-semibold">
          Detalle por concepto
        </summary>
        <div className="mt-2 grid gap-2">
          {vat.rates.length > 0 && (
            <table className="w-full text-right text-[13px]">
              <thead className="text-slate-600">
                <tr>
                  <th scope="col" className="text-left">
                    Alícuota
                  </th>
                  <th scope="col">Neto gravado</th>
                  <th scope="col">IVA</th>
                </tr>
              </thead>
              <tbody>
                {vat.rates.map((rate) => (
                  <tr key={rate.rateBps}>
                    <th scope="row" className="text-left font-medium">
                      {(rate.rateBps / 100).toLocaleString("es-AR")}%
                    </th>
                    <td>{formatMoney(rate.netMinor)}</td>
                    <td>{formatMoney(rate.vatMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {vat.exemptMinor > 0 && (
            <p className="flex justify-between">
              Exento <span>{formatMoney(vat.exemptMinor)}</span>
            </p>
          )}
          {vat.nonTaxedMinor > 0 && (
            <p className="flex justify-between">
              No gravado <span>{formatMoney(vat.nonTaxedMinor)}</span>
            </p>
          )}
        </div>
        {vat.lines.map((line, index) => (
          <div
            key={index}
            className="flex justify-between gap-3 border-t border-slate-100 py-1.5"
          >
            <span className="min-w-0 break-words">
              {line.name} · {codes.find((c) => c.value === line.code)?.label}
              {line.discountMinor > 0 && (
                <span className="block text-xs text-slate-600">
                  Descuento: {formatMoney(line.discountMinor)}
                </span>
              )}
            </span>
            <span className="shrink-0">{formatMoney(line.grossMinor)}</span>
          </div>
        ))}
      </details>
    </section>
  );
}
