import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OperationReview } from "./operation-review";
import { operationReviewCopy } from "./operation-review-copy";

describe("operaciones secundarias", () => {
  it("cubre las operaciones aprobadas de tesorería, gastos y control de gestión", () => {
    const ids = Object.keys(operationReviewCopy);
    expect(ids).toHaveLength(41);
    expect(ids).toEqual(expect.arrayContaining(["fin-crear-cuenta", "fin-crear-lote", "fin-registrar-acreditacion",
      "fin-vincular-compra", "fin-clasificar-egreso", "fin-cambiar-importe-mensual",
      "fin-conteo-fisico", "fin-cerrar-mes", "fin-registrar-ajuste", "fin-revertir-movimiento"]));
    expect(ids.filter(id => id.startsWith("fin-"))).toHaveLength(20);
    expect(ids.filter(id => id.startsWith("plano-"))).toHaveLength(6);
    expect(Object.values(operationReviewCopy).filter(x => x.layout === "report")).toHaveLength(3);
    expect(operationReviewCopy["fin-pago-caja-cerrada"].note).toMatch(/sin reabrir/);
  });
  it("distingue cero de valor ausente y no añade otro formulario al de la operación", () => {
    const html = renderToStaticMarkup(<form><OperationReview id="fin-pago-proveedor"
      facts={[{label:"Saldo si se confirma",value:0},{label:"Dato sin permiso",value:null}]}
      authorization={<input name="pin" type="password" />}>
      <input name="amount" />
    </OperationReview></form>);
    expect(html).toContain("<dd>0</dd>");
    expect(html).not.toContain("Dato sin permiso");
    expect(html).toContain("Autorización y registro");
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html.match(/name="pin"/g)).toHaveLength(1);
    expect(html.indexOf('name="amount"')).toBeLessThan(html.indexOf('name="pin"'));
  });
  it("las consecuencias de baja se explican aunque no haya importes ni autorización adicional", () => {
    const html=renderToStaticMarkup(<OperationReview id="plano-eliminar-sector">Sector Patio</OperationReview>);
    expect(html).toContain("Antes de confirmar");
    expect(html).toContain("primer sector disponible");
    expect(html).not.toContain("Autorización y registro");
    expect(html).not.toContain("<dl");
  });
});
