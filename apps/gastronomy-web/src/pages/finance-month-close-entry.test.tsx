import type { ComponentProps, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { formatMoney } from "../lib";
import { MonthCloseForm } from "./finance-count-close-entry";

// Only replace the desktop portal; exercise the real review, field names and facts.
vi.mock("../components/operation-dialog", () => ({
  OperationDialog: ({ children }: { children: ReactNode }) => <>{children}</>,
  OperationFooter: ({ children }: { children: ReactNode }) => <footer>{children}</footer>,
}));

type Props = ComponentProps<typeof MonthCloseForm>;
const initial: Props = {
  initialMonth: "2024-02", closures: [], title: "Cerrar mes", error: "", saving: false,
  onSubmit: () => {}, onClose: () => {}, onChange: () => {},
  report: { from: "2024-02-01", to: "2024-02-29", estimatedOperatingProfitMinor: 0 },
};
const render = (changes: Partial<Props>) => renderToStaticMarkup(<MonthCloseForm {...initial} {...changes} />);

describe("revisión de cierre mensual", () => {
  it("conserva el cero si el informe corresponde al mes calendario completo", () => {
    expect(render({})).toContain(`<dt>Resultado estimado del mes</dt><dd>${formatMoney(0)}</dd>`);
  });
  it.each(["2024-02-20", "2024-03-01"])("no confunde un período distinto con el cierre (%s)", to => {
    const html = render({report: {...initial.report, to, estimatedOperatingProfitMinor: 98765}});
    expect(html).toContain("Se calcula al confirmar");
    expect(html).not.toContain(formatMoney(98765));
  });
  it("muestra el resultado congelado aunque haya cambiado la estimación", () => {
    const html = render({closures: [{
      id:"cierre", month:"2024-02", closedAt:"2024-03-01", actorId:"admin", reason:"Cierre de febrero",
      adjustmentIds:["ajuste"], accountBalances:{}, status:"adjusted",
      pnlSnapshot: {salesMinor:0, costOfGoodsMinor:0, payrollMinor:0, operatingExpensesMinor:2500, netMinor:-2500},
    }]});
    expect(html).toContain(`<dt>Resultado guardado</dt><dd>${formatMoney(-2500)}</dd>`);
    expect(html).toContain("Ya cerrado");
  });
});
