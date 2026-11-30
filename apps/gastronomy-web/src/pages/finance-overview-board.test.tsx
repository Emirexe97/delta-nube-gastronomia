import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import { describe, expect, it } from "vitest";
import type { FinanceReportDto } from "@gastronomy/contracts";
import { FinanceOverviewBoard } from "./finance-overview-board";
import { formatMoney } from "../lib";

const empty: FinanceReportDto = {
  from: "2026-11-01",
  to: "2026-11-27",
  salesMinor: 0,
  refundsMinor: 0,
  cogsMinor: 0,
  deliveryCostsMinor: 0,
  unknownCostItems: 0,
  costedItems: 0,
  expensesMinor: 0,
  payrollMinor: 0,
  fixedMinor: 0,
  unpaidMinor: 0,
  purchasesMinor: 0,
  grossProfitMinor: 0,
  estimatedOperatingProfitMinor: 0,
  unknownCostSalesMinor: 0,
  expenses: [],
  recurring: [],
  productCosts: [],
  monthly: [],
  orderMoneyDetails: [],
  productMargins: [],
  channelMargins: [],
  unknownCostOrders: [],
  dueAgenda: [],
  paidAgenda: [],
};
function render(data: Partial<FinanceReportDto>) {
  return renderToStaticMarkup(
    <StaticRouter location="/finanzas">
      <FinanceOverviewBoard
        report={{ ...empty, ...data }}
        previousReport={null}
        comparisonLabel=""
        agenda={null}
      />
    </StaticRouter>,
  );
}
describe("Resumen financiero", () => {
  it("un costo cero registrado es conocido; el resultado viene del informe", () => {
    const html = render({
      salesMinor: 210000,
      costedItems: 2,
      cogsMinor: 0,
      estimatedOperatingProfitMinor: 125000,
    });
    expect(html).toContain(formatMoney(125000));
    expect(html).toContain("Todas las líneas vendidas tienen costo conocido");
    expect(html).not.toContain("Costo parcial");
    expect(html).not.toContain("/catalogo?costo=sin");
  });
  it("no inventa porcentajes para un período sin ventas", () => {
    const html = render({});
    expect(html).toContain("Sin base");
    expect(html).not.toContain('role="meter"');
    expect(html).not.toContain("Costo parcial");
  });
  it("un reintegro mayor que los gastos contribuye en positivo, sin mostrar menos cero", () => {
    const html = render({
      netExpensesMinor: -15000,
      expenseReturnsMinor: 15000,
      estimatedOperatingProfitMinor: 15000,
    });
    expect(html).toContain("+ " + formatMoney(15000));
    expect(html).not.toContain("− " + formatMoney(0));
  });
});
