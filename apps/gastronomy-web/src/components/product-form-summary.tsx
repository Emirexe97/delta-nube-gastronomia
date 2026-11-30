import { Package, SlidersHorizontal } from "@phosphor-icons/react";
import { Button } from "@gastronomy/ui";
import { formatMoney } from "../lib";
import type { ProductCost } from "../pages/catalog-filters";
import { OperationMetric, OperationSection } from "./operation-dialog";

export type ProductCostStatus = "hidden" | "loading" | "error" | "ready";
interface CostProps {
  cost?: ProductCost | null;
  costStatus: ProductCostStatus;
}

const quantity = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });
const units = (minor: number) => quantity.format(minor / 1000);
const bySource = {
  MANUAL: "Costo manual registrado",
  PURCHASE: "Según compras vigentes",
  RECIPE: "Según ingredientes de la receta",
};

function costDisplay({ cost, costStatus }: CostProps) {
  if (costStatus === "loading") return { value: "Cargando…", hint: "Consultando el costo" };
  if (costStatus === "error") return { value: "No disponible", hint: "No se pudo consultar el costo" };
  if (costStatus !== "ready" || cost?.unitCostMinor == null || cost.source === "UNKNOWN")
    return { value: "Sin costo", hint: "Sin costo registrado" };
  return { value: formatMoney(cost.unitCostMinor), hint: bySource[cost.source] };
}

export function ProductSummaryMetrics({
  priceMinor, stockMinor, stockTracked = stockMinor != null, ...costProps
}: CostProps & { priceMinor: number | null; stockMinor: number | null; stockTracked?: boolean }) {
  const showCost = costProps.costStatus !== "hidden";
  const cost = costDisplay(costProps);
  return (
    <div className={`pf-metrics${showCost ? "" : " pf-metrics-two"}`}>
      <OperationMetric label="Precio Principal" value={priceMinor == null ? "—" : formatMoney(priceMinor)} hint="Precio de venta" />
      {showCost && <OperationMetric label="Costo unitario" value={cost.value} hint={cost.hint} />}
      <OperationMetric label="Stock actual" value={stockTracked ? stockMinor == null ? "—" : `${units(stockMinor)} u.` : "Sin control"}
        hint={stockTracked ? "Inventario controlado" : "No se descuentan existencias"} tone={stockTracked ? "positive" : "neutral"} />
    </div>
  );
}

export function ProductCostQuickAccess({ onManage, ...costProps }: CostProps & { onManage?: () => void }) {
  const canView = costProps.costStatus !== "hidden";
  if (!canView && !onManage) return null;
  const cost = costDisplay(costProps);
  return (
    <OperationSection title="Costo del producto">
      <div className="pf-cost-quick">
        {canView && <div><small>Costo unitario vigente</small><strong>{cost.value}</strong><span>{cost.hint}</span></div>}
        {onManage && <Button type="button" variant="secondary" onClick={onManage}><SlidersHorizontal size={16} /> Gestionar costo</Button>}
      </div>
    </OperationSection>
  );
}

export function InventoryLevelsScale({ stockMinor, criticalMinor, minMinor, targetMinor }: {
  stockMinor: number | null; criticalMinor: number | null; minMinor: number | null; targetMinor: number | null;
}) {
  if (stockMinor == null || criticalMinor == null || minMinor == null || targetMinor == null ||
      ![stockMinor, criticalMinor, minMinor, targetMinor].every(v => Number.isSafeInteger(v) && v >= 0) ||
      targetMinor === 0 || criticalMinor > minMinor || minMinor > targetMinor) return null;
  const max = Math.max(targetMinor, stockMinor);
  const percent = (v: number) => `${v / max * 100}%`;
  return (
    <div className="pf-scale" role="img" aria-label={`Existencias: ${units(stockMinor)} unidades. Crítico: ${units(criticalMinor)}. Mínimo: ${units(minMinor)}. Objetivo: ${units(targetMinor)}.`}>
      <span className="pf-scale-title"><Package size={14} aria-hidden="true" /> Stock frente al objetivo</span>
      <div className="pf-scale-track" aria-hidden="true">
        <i className="pf-scale-crit" style={{ width: percent(criticalMinor) }} />
        <i className="pf-scale-min" style={{ width: percent(minMinor - criticalMinor) }} />
        <i className="pf-scale-goal" style={{ width: percent(targetMinor - minMinor) }} />
        <i className="pf-scale-target" style={{ left: percent(targetMinor) }} />
        <span className="pf-scale-marker" style={{ left: percent(stockMinor) }} />
        <b style={{ left: `clamp(30px, ${percent(stockMinor)}, calc(100% - 30px))` }}>{units(stockMinor)} u.</b>
      </div>
      <div className="pf-scale-caption" aria-hidden="true"><span>0 u.</span><span>Objetivo: {units(targetMinor)} u.</span></div>
    </div>
  );
}
