import { describe, expect, it } from "vitest";
import type {
  BootstrapDto,
  DetailedReportDto,
  FinanceReportDto,
} from "@gastronomy/contracts";
import { getProductPairs, getStockAlerts } from "./owner-products";
import { rankProductSales } from "../product-ranking";

describe("owner products helpers", () => {
  it("uses the same alphabetical tie break as the POS assistant, regardless of price", () => {
    const rows = [
      { name: "Té", quantity: 4, amountMinor: 2000 },
      { name: "Agua", quantity: 4, amountMinor: 1000 },
    ];
    expect(rankProductSales(rows, 1)[0]?.name).toBe("Agua");
    expect(rankProductSales(rows, 1, "amount")[0]?.name).toBe("Té");
  });
  it("ranks by actual quantity, not billed amount", () => {
    const rows: DetailedReportDto["byProduct"] = [
      { name: "Premium", quantity: 1, amountMinor: 90000 },
      { name: "Popular", quantity: 8, amountMinor: 10000 },
      { name: "Zero", quantity: 0, amountMinor: 50000 },
    ];
    expect(rankProductSales(rows).map((row) => row.name)).toEqual([
      "Popular",
      "Premium",
    ]);
    expect(rankProductSales(rows, 8, "amount").map((row) => row.name)).toEqual([
      "Premium",
      "Popular",
    ]);
  });

  it("counts distinct co-occurrence once per order from product sales", () => {
    const finance = {
      orderMoneyDetails: [
        {
          orderId: "1",
          orderNumber: 1,
          businessDate: "2026-01-01",
          type: "DINE_IN",
          totalMinor: 1,
          depositMinor: 0,
          discountMinor: 0,
          collectedMinor: 1,
          refundedMinor: 0,
          recoveredMinor: 0,
          netCollectedMinor: 1,
          netSalesMinor: 1,
          movements: [],
          productSales: [
            { productId: "a", productName: "Café", salesMinor: 1 },
            { productId: "a", productName: "Café", salesMinor: 1 },
            { productId: "b", productName: "Tostado", salesMinor: 1 },
          ],
        },
        {
          orderId: "2",
          orderNumber: 2,
          businessDate: "2026-01-01",
          type: "DINE_IN",
          totalMinor: 1,
          depositMinor: 0,
          discountMinor: 0,
          collectedMinor: 1,
          refundedMinor: 0,
          recoveredMinor: 0,
          netCollectedMinor: 1,
          netSalesMinor: 1,
          movements: [],
          productSales: [
            { productId: "a", productName: "Café", salesMinor: 1 },
            { productId: "b", productName: "Tostado", salesMinor: 1 },
          ],
        },
      ],
    } as unknown as FinanceReportDto;
    expect(getProductPairs(finance)).toEqual([
      { first: "Café", second: "Tostado", orders: 2 },
    ]);
  });

  it("includes zero stock without a threshold, but not uncontrolled stock", () => {
    const data = {
      settings: { stockEnabled: true },
      categories: [
        {
          id: "c",
          name: "Comida",
          sortOrder: 0,
          active: true,
          stockControlEnabled: true,
        },
      ],
      products: [
        {
          id: "low",
          categoryId: "c",
          categoryName: "Comida",
          name: "Popular",
          code: null,
          sortOrder: 0,
          active: true,
          stockMinor: 1000,
          stockTargetMinor: null,
          stockMinMinor: null,
          stockCriticalMinor: 1000,
          imageDataUrl: null,
          prices: [],
        },
        {
          id: "unknown",
          categoryId: "c",
          categoryName: "Comida",
          name: "Sin umbral",
          code: null,
          sortOrder: 1,
          active: true,
          stockMinor: 0,
          stockTargetMinor: null,
          stockMinMinor: null,
          stockCriticalMinor: null,
          imageDataUrl: null,
          prices: [],
        },
      ],
    } as unknown as BootstrapDto;
    const alerts = getStockAlerts(data, [
      { name: "Popular", quantity: 4, amountMinor: 100 },
    ]);
    expect(alerts[1]?.status).toBe("Agotado");
    expect(
      getStockAlerts(
        { ...data, settings: { ...data.settings, stockEnabled: false } },
        [],
      ),
    ).toEqual([]);
    expect(alerts.map((alert) => [alert.product.id, alert.popular])).toEqual([
      ["low", true],
      ["unknown", false],
    ]);
  });
});
