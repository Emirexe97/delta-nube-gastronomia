import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatMoney } from "../lib";
import { InventoryLevelsScale, ProductCostQuickAccess, ProductSummaryMetrics } from "./product-form-summary";

describe("resumen operativo del producto", () => {
  it("distingue el costo manual cero del costo desconocido y del precio de venta", () => {
    const props = { priceMinor: 450000, stockMinor: 24000, costStatus: "ready" as const };
    const free = render(<ProductSummaryMetrics {...props} cost={{ unitCostMinor: 0, source: "MANUAL" }} />);
    expect(free).toContain(formatMoney(450000));
    expect(free).toContain(formatMoney(0));
    expect(free).toContain("Costo manual registrado");
    expect(free).toContain("24 u.");
    expect(render(<ProductSummaryMetrics {...props} cost={{ source: "UNKNOWN", unitCostMinor: null }} />)).toContain("Sin costo registrado");
  });
  it.each(["hidden", "loading", "error"] as const)("no expone valores previos cuando el costo está en estado %s", status => {
    const props = { cost: { unitCostMinor: 127751, source: "PURCHASE" as const }, costStatus: status };
    for (const content of [render(<ProductSummaryMetrics priceMinor={200000} stockMinor={1000} {...props} />), render(<ProductCostQuickAccess {...props} />)])
      expect(content).not.toContain(formatMoney(127751));
    if (status === "hidden") expect(render(<ProductCostQuickAccess {...props} />)).toBe("");
  });
  it("distingue el stock fraccionario, cero y sin control", () => {
    const show = (stockMinor: number | null) => render(<ProductSummaryMetrics priceMinor={0} stockMinor={stockMinor} costStatus="hidden" />);
    expect(show(24025)).toContain("24,025 u.");
    expect(show(0)).toContain("0 u.");
    expect(show(null)).toContain("Sin control");
    expect(show(0)).not.toContain("Costo unitario");
  });
  it("identifica el origen sin confundir compras y receta", () => {
    expect(render(<ProductCostQuickAccess costStatus="ready" cost={{ source:"PURCHASE", unitCostMinor:500 }} />)).toContain("Según compras vigentes");
    expect(render(<ProductCostQuickAccess costStatus="ready" cost={{ source:"RECIPE", unitCostMinor:500 }} />)).toContain("Según ingredientes");
  });
});

describe("referencia visual de inventario", () => {
  const scale = { stockMinor: 24000, criticalMinor: 5000, minMinor: 10000, targetMinor: 30000 };
  it("refleja con texto y escala los valores del formulario, también si superan el objetivo", () => {
    const normal = render(<InventoryLevelsScale {...scale} />);
    expect(normal).toContain("Existencias: 24 unidades. Crítico: 5. Mínimo: 10. Objetivo: 30.");
    expect(normal).toContain("left:80%");
    const over = render(<InventoryLevelsScale {...scale} stockMinor={45000} />);
    expect(over).toContain("left:100%");
    expect(over).toContain("Objetivo: 30");
  });
  it("no inventa una escala para niveles ausentes, inválidos o sin objetivo", () => {
    for (const changes of [{ minMinor:null },{ stockMinor:null },{ minMinor:3000 },{ targetMinor:0 },{ stockMinor:-1 },{ stockMinor:NaN }])
      expect(render(<InventoryLevelsScale {...scale} {...changes} />)).toBe("");
  });
});
