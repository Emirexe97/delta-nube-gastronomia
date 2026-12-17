import { validateWebSchedule, type WebStorePolicy } from "@gastronomy/contracts";

export const WEEKDAYS = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
];
export const MAX_POLICY_RULES = 50;
export const MAX_UPSELL_PRODUCTS = 6;
export const MAX_RADIUS_METERS = 100_000;

export function validateWebStorePolicy(policy: WebStorePolicy): string | null {
  const scheduleError = validateWebSchedule(policy);
  if (scheduleError) return scheduleError;
  if (policy.upsells.length > MAX_POLICY_RULES)
    return "Podés configurar hasta 50 sugerencias.";
  if (
    policy.upsells.some(
      (u) =>
        !u.category.trim() ||
        !u.productRefs.length ||
        u.productRefs.length > MAX_UPSELL_PRODUCTS,
    )
  )
    return "Cada sugerencia necesita una categoría y entre 1 y 6 artículos.";
  if (policy.delivery) {
    const d = policy.delivery;
    if (
      !Number.isFinite(d.latitude) ||
      d.latitude < -90 ||
      d.latitude > 90 ||
      !Number.isFinite(d.longitude) ||
      d.longitude < -180 ||
      d.longitude > 180
    )
      return "Ingresá coordenadas válidas para el punto de origen.";
    if (
      !Number.isFinite(d.radiusMeters) ||
      d.radiusMeters <= 0 ||
      d.radiusMeters > MAX_RADIUS_METERS
    )
      return "El radio debe ser mayor que 0 y no superar 100 km.";
    if (d.includedMeters > MAX_RADIUS_METERS)
      return "Los kilómetros incluidos no pueden superar 100 km.";
    if (
      [d.baseFeeMinor, d.includedMeters, d.perKmMinor, d.minimumMinor].some(
        (v) => !Number.isFinite(v) || v < 0,
      ) ||
      (d.freeFromMinor !== null &&
        (!Number.isFinite(d.freeFromMinor) || d.freeFromMinor < 0))
    )
      return "Los importes y distancias no pueden ser negativos.";
    if (d.includedMeters > d.radiusMeters)
      return "Los km incluidos no pueden superar el radio máximo.";
    if (d.freeFromMinor !== null && d.freeFromMinor <= 0)
      return "El envío gratis debe configurarse por encima de $ 0 o dejarse vacío.";
  }
  return null;
}
