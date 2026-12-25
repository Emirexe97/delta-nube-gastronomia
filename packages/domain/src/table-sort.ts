import type {
  ShiftAuditEvent,
  ShiftAuditOrder,
  TableSortRequest,
} from "@gastronomy/contracts";

export type SortValue = string | number | boolean | Date | null | undefined;
export type SortKeys<T> =
  | Record<string, (row: T) => SortValue>
  | ((row: T, column: string) => SortValue);

const collator = new Intl.Collator("es-AR", {
  sensitivity: "base",
  numeric: true,
});

function normalize(value: SortValue) {
  if (value instanceof Date) value = value.getTime();
  if (typeof value === "boolean") return Number(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  return value?.trim() || null;
}

// Compute each key once. Equal values retain the original order, even descending.
export function sortTableRows<T>(
  rows: readonly T[],
  sort: TableSortRequest | undefined,
  keys: SortKeys<T>,
): T[] {
  if (!sort) return rows.slice();
  const { column, direction } = sort;
  const getValue =
    typeof keys === "function"
      ? keys
      : Object.hasOwn(keys, column)
        ? keys[column]
        : undefined;
  if (!getValue) return rows.slice();
  const sign = direction === "descending" ? -1 : 1;
  return rows
    .map((row) => ({ row, value: normalize(getValue(row, column)) }))
    .sort(({ value: a }, { value: b }) => {
      if (a == null) return b == null ? 0 : 1;
      if (b == null) return -1;
      return (
        sign *
        (typeof a === "number" && typeof b === "number"
          ? a - b
          : collator.compare(String(a), String(b)))
      );
    })
    .map(({ row }) => row);
}

export function sortShiftOrders(
  rows: ShiftAuditOrder[],
  sort?: TableSortRequest,
) {
  return sortTableRows(rows, sort, {
    number: (row) => row.number,
    customerName: (row) => row.customerName,
    driverName: (row) => row.driverName,
    status: (row) => row.status,
    methods: (row) => row.methods.join(" · "),
    totalMinor: (row) => row.totalMinor,
    deliveryFeeMinor: (row) => row.deliveryFeeMinor,
    collectedMinor: (row) => row.collectedMinor,
    driverPayMinor: (row) => row.driverPayMinor,
    settlementLabel: (row) => row.settlementLabel,
    reasons: (row) => row.reasons.join(" · "),
  });
}

export function sortShiftMovements(
  rows: ShiftAuditEvent[],
  sort?: TableSortRequest,
) {
  return sortTableRows(rows, sort, {
    occurredAt: (row) => row.occurredAt,
    label: (row) => row.label,
    amountMinor: (row) => row.amountMinor,
    cashEffectMinor: (row) => row.cashEffectMinor,
    operator: (row) => row.operator,
  });
}
