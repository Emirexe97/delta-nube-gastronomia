import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DetailedReportDto } from "@gastronomy/contracts";
import { formatMoney } from "../lib";
import { ReportsOverview } from "./reports-overview";

const report: DetailedReportDto = {
  filters: { dateFrom: "2026-11-21", dateTo: "2026-11-27" },
  salesTotalMinor: 192600,
  orderCount: 7,
  averageTicketMinor: 27514,
  byType: [
    { type: "DINE_IN", amountMinor: 67200, orderCount: 2 },
    { type: "DELIVERY", amountMinor: 42600, orderCount: 2 },
    { type: "TAKEAWAY", amountMinor: 82800, orderCount: 3 },
  ],
  byPaymentMethod: [
    { code: "CASH", name: "Efectivo", amountMinor: 76200 },
    { code: "TRANSFER", name: "Transferencia", amountMinor: 116400 },
  ],
  byProduct: [
    { name: "Empanada", quantity: 12, amountMinor: 21600 },
    { name: "Muzzarella", quantity: 5, amountMinor: 75000 },
    { name: "Gaseosa", quantity: 4.5, amountMinor: 18000 },
    { name: "Napolitana", quantity: 3, amountMinor: 54000 },
    { name: "Especial", quantity: 1, amountMinor: 20000 },
    { name: "No debe aparecer", quantity: 0.5, amountMinor: 5000 },
  ],
  byCategory: [{ name: "Comidas", quantity: 25.5, amountMinor: 188600 }],
  byHour: [{ hour: 19, orderCount: 7, amountMinor: 192600 }],
  byWaiter: [{ name: "Ana", orderCount: 7, amountMinor: 192600 }],
  cash: {
    openingMinor: 34700,
    incomeMinor: 192600,
    expenseMinor: 0,
    withdrawalMinor: 0,
    refundMinor: 0,
    differencesMinor: 0,
    sessions: [
      {
        id: "open",
        number: 2,
        businessDate: "2026-11-27",
        openedAt: "2026-11-27T18:19:00.000Z",
        closedAt: null,
        status: "OPEN",
        expectedAmountMinor: 34700,
        countedAmountMinor: null,
        differenceMinor: null,
      },
      {
        id: "closed",
        number: 1,
        businessDate: "2026-11-27",
        openedAt: "2026-11-27T10:00:00.000Z",
        closedAt: "2026-11-27T18:19:00.000Z",
        status: "CLOSED",
        expectedAmountMinor: 66500,
        countedAmountMinor: 66500,
        differenceMinor: 0,
      },
    ],
  },
  delivery: {
    orderCount: 2,
    feesMinor: 4000,
    pendingDriverOwesMinor: 0,
    pendingBusinessOwesMinor: 0,
  },
};

function render(data: DetailedReportDto = report) {
  return renderToStaticMarkup(
    <ReportsOverview
      report={data}
      cashTable={
        <section aria-label="Caja suministrada">Tabla de caja</section>
      }
    />,
  );
}

describe("overview de informes", () => {
  it("renderiza importes y cantidades reportadas, conserva el slot de caja y limita productos al top cinco", () => {
    const html = render();
    expect(html).toContain(formatMoney(report.salesTotalMinor));
    expect(html).toContain(formatMoney(report.averageTicketMinor));
    expect(html).toContain(formatMoney(report.delivery.feesMinor));
    expect(html).toContain("4,5");
    expect(html).toContain("Tabla de caja");
    expect(html).not.toContain("Total registrado");
    expect(html).toContain("Empanada");
    expect(html).toContain("Especial");
    expect(html).not.toContain("No debe aparecer");
    expect(html).toContain('aria-label="Productos más vendidos"');
    expect(html).toContain(
      'role="img" aria-label="Distribución de 2 medios de pago"',
    );
  });

  it("usa participación verdadera para canales y proporción real de cobros", () => {
    const html = render();
    expect(html).toContain(">43%</span>");
    expect(html).toContain(">34,9%</span>");
    expect(html).toContain(">22,1%</span>");
    expect(html).toMatch(/style="width:42\.990\d+%"/);
    expect(html).toMatch(/style="width:34\.890\d+%"/);
    expect(html).toMatch(/style="width:22\.118\d+%"/);
    expect(html).toMatch(/style="width:39\.563\d+%"/);
    expect(html).toMatch(/style="width:60\.436\d+%"/);
    expect(html).toContain(
      'role="img" aria-label="Distribución de 2 medios de pago"',
    );
  });

  it("no inventa porcentajes con base cero o valores negativos y conserva sus signos", () => {
    const noSales: DetailedReportDto = {
      ...report,
      salesTotalMinor: 0,
      byType: [{ type: "TAKEAWAY", amountMinor: 0, orderCount: 0 }],
      byPaymentMethod: [{ code: "CASH", name: "Efectivo", amountMinor: -2500 }],
    };
    const noSalesHtml = render(noSales);
    expect(noSalesHtml).toContain("Sin base porcentual");
    expect(noSalesHtml).toContain(formatMoney(-2500));
    expect(noSalesHtml).not.toContain("reports-overview__bar-fill");
    expect(noSalesHtml).not.toContain("reports-overview__payment-bar");

    const negativeSale: DetailedReportDto = {
      ...report,
      salesTotalMinor: -1000,
      byType: [{ type: "DELIVERY", amountMinor: -1000, orderCount: 1 }],
    };
    const negativeHtml = render(negativeSale);
    expect(negativeHtml).toContain("Sin base porcentual");
    expect(negativeHtml).toContain(formatMoney(-1000));
    expect(negativeHtml).not.toContain("reports-overview__bar-fill");
  });

  it("muestra total de cobros solo cuando difiere de las ventas netas", () => {
    const html = render({
      ...report,
      byPaymentMethod: [
        { code: "CASH", name: "Efectivo", amountMinor: 180000 },
      ],
    });
    expect(html).toContain("Total registrado");
    expect(html).toContain(formatMoney(180000));
  });
});
