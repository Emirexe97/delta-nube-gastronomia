import type {
  ShiftAuditInput,
  ShiftAuditOrder,
  ShiftOrderOptions,
} from "@gastronomy/contracts";
import { paymentStatusLabels, statusLabels, typeLabels } from "./list-labels";

function unique<T extends string>(values: (T | null)[]): T[] {
  return [...new Set(values.filter((v): v is T => Boolean(v)))].sort((a, b) =>
    a.localeCompare(b, "es-AR", { sensitivity: "base" }),
  );
}

const normalize = (value: string) =>
  value.toLocaleLowerCase("es").normalize("NFD").replace(/\p{M}/gu, "");

// Build choices before filtering and paging, so a selection never hides its alternatives.
export function queryShiftOrders(
  source: ShiftAuditOrder[],
  input: ShiftAuditInput,
) {
  const rows =
    input.section === "deliveries"
      ? source.filter((o) => o.type === "DELIVERY")
      : source;
  const options: ShiftOrderOptions = {
    types: unique(rows.map((o) => o.type)),
    drivers: unique(rows.map((o) => o.driverName)),
    waiters: unique(rows.map((o) => o.waiterName)),
    methods: unique(rows.flatMap((o) => o.methods)),
    statuses: unique(rows.map((o) => o.status)),
  };
  const f = input.filters;
  const raw = input.search?.trim() ?? "";
  const q = normalize(raw.replace(/^#/, ""));
  const phone = /^[+()\d .-]+$/.test(raw) ? raw.replace(/\D/g, "") : "";
  const orders = rows.filter((o) => {
    if (
      (f?.type && o.type !== f.type) ||
      (f?.status && o.status !== f.status) ||
      (f?.driverName && o.driverName !== f.driverName) ||
      (f?.waiterName && o.waiterName !== f.waiterName) ||
      (f?.method && !o.methods.includes(f.method))
    )
      return false;
    if (!q || (phone && o.customerPhone?.replace(/\D/g, "").includes(phone)))
      return true;
    if (raw.startsWith("#")) return String(o.number).includes(q);
    return [
      String(o.number),
      o.type,
      typeLabels[o.type],
      o.status,
      statusLabels[o.status as keyof typeof statusLabels],
      paymentStatusLabels[o.paymentStatus],
      o.customerName,
      o.driverName,
      o.waiterName,
      o.tableNumber == null ? null : "Mesa " + o.tableNumber,
      ...o.methods,
      ...o.reasons,
      o.settlementLabel,
    ].some((value) => value && normalize(value).includes(q));
  });
  return { orders, options };
}
