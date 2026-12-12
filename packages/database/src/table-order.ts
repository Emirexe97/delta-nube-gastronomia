import type { TableSortRequest } from "@gastronomy/contracts";
import {
  auditActionLabel,
  paymentStatusLabels,
  statusLabels,
  typeLabels,
} from "@gastronomy/domain";

// SQLite's NOCASE only folds ASCII. Use the same captions the operator sees,
// keeping ñ after n and comparing numeric parts naturally (Mesa 2 < Mesa 10).
export function tableSortKey(kind: unknown, source: unknown) {
  if (source == null) return null;
  const code = String(source);
  let text = code;
  switch (kind) {
    case "audit":
      text = auditActionLabel(code);
      break;
    case "status":
      text = statusLabels[code as keyof typeof statusLabels] ?? code;
      break;
    case "payment":
      text =
        paymentStatusLabels[code as keyof typeof paymentStatusLabels] ?? code;
      break;
    case "channel":
      text = typeLabels[code as keyof typeof typeLabels] ?? code;
      break;
  }
  return (
    text
      .trim()
      .toLocaleLowerCase("es-AR")
      .normalize("NFC")
      .replaceAll("ñ", "n~")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\d+/g, (part) => part.padStart(20, "0")) || null
  );
}

// Only trusted SQL expressions belong here. Never interpolate the request's
// column or direction. Keep the original order as a stable pagination tie-breaker.
export function tableOrderBy(
  sort: TableSortRequest | undefined,
  expressions: Record<string, string>,
  fallback: string,
) {
  if (!sort || !Object.hasOwn(expressions, sort.column)) return fallback;
  const direction = sort.direction === "descending" ? "DESC" : "ASC";
  return `${expressions[sort.column]} ${direction} NULLS LAST, ${fallback}`;
}
