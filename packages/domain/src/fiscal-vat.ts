import type {
  FiscalVatCode,
  FiscalVatPreview,
  OrderDto,
} from "@gastronomy/contracts";

const basisPoints = {
  IVA_0: 0,
  IVA_2_5: 250,
  IVA_5: 500,
  IVA_10_5: 1050,
  IVA_21: 2100,
  IVA_27: 2700,
  EXEMPT: null,
  NON_TAXED: null,
} satisfies Record<FiscalVatCode, number | null>;

export function isFiscalVatCode(code: unknown): code is FiscalVatCode {
  return typeof code === "string" && Object.hasOwn(basisPoints, code);
}

// Read only persisted snapshots. No current catalog data or renderer inputs.
export interface FiscalVatSnapshots {
  items: Map<string, string | null>;
  parts?: Map<string, FiscalPricePart[]>;
  modifiers: Map<string, string | null>;
  delivery: string | null;
}

export interface FiscalPricePart {
  name: string;
  code: FiscalVatCode;
  amountMinor: number;
}

const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
const sum = (values: number[]) => values.reduce((s, n) => s + n, 0);
function roundedShare(target: number, weight: number, total: number) {
  // The intermediate product can exceed MAX_SAFE_INTEGER even for valid amounts.
  return Number(
    (BigInt(target) * BigInt(weight) + BigInt(total) / 2n) / BigInt(total),
  );
}

// Differences between rounded cumulative shares retain all cents.
function distribute(target: number, weights: number[]) {
  const total = sum(weights);
  let cumulative = 0,
    allocated = 0;
  return weights.map((weight) => {
    cumulative += weight;
    const next = total ? roundedShare(target, cumulative, total) : 0;
    const amount = next - allocated;
    allocated = next;
    return amount;
  });
}

// A single mixed price is allocated once, using the relative standalone
// prices in the same price list at sale time. Extras retain their actual charge.
export function sharedPriceParts(
  baseMinor: number,
  components: { name: string; code: unknown; weight: number }[],
  extras: { name: string; code: unknown; amountMinor: number }[] = [],
): FiscalPricePart[] | null {
  if (
    !valid(baseMinor) ||
    !components.length ||
    components.some(
      (p) => !valid(p.weight) || p.weight === 0 || !isFiscalVatCode(p.code),
    ) ||
    extras.some((p) => !valid(p.amountMinor) || !isFiscalVatCode(p.code)) ||
    !valid(sum(components.map((p) => p.weight)))
  )
    return null;
  const shares = distribute(
    baseMinor,
    components.map((p) => p.weight),
  );
  return [
    ...components.map((p, i) => ({
      name: p.name,
      code: p.code as FiscalVatCode,
      amountMinor: shares[i]!,
    })),
    ...extras.map((p) => ({ ...p, code: p.code as FiscalVatCode })),
  ];
}

type Part = {
  name: string;
  code: FiscalVatCode;
  original: number;
  beforeGlobal: number;
};
const invalid = (): FiscalVatPreview => ({
  status: "INCOMPLETE",
  reasons: ["La composición de los importes no coincide con el pedido."],
});

export function previewVat(
  order: OrderDto,
  snapshots?: FiscalVatSnapshots,
): FiscalVatPreview {
  if (!snapshots)
    return {
      status: "INCOMPLETE",
      reasons: ["El pedido no tiene un detalle fiscal histórico."],
    };
  const reasons = new Set<string>();
  const parts: Part[] = [];
  function add(
    name: string,
    code: unknown,
    original: number,
    beforeGlobal: number,
  ) {
    // Keep a fully discounted component: it still explains part of the discount.
    if (!original) return;
    if (!isFiscalVatCode(code)) {
      reasons.add(
        code === "MIXED"
          ? name +
              ": hay tratamientos distintos y un único precio. Revisá cómo se reparte."
          : name + ": sin tratamiento de IVA al cargar la venta.",
      );
      return;
    }
    parts.push({ name, code, original, beforeGlobal });
  }

  if (
    ![
      order.totalMinor,
      order.subtotalMinor,
      order.deliveryFeeMinor,
      order.discountMinor,
    ].every(valid) ||
    !order.totalMinor ||
    order.depositMinor !== 0 ||
    (order.deliveryFeeMinor > 0 && order.deliveryFeeBelongsToDriver !== false)
  )
    return invalid();

  for (const item of order.items) {
    const code = snapshots.items.get(item.id);
    const split = code === "MIXED" ? snapshots.parts?.get(item.id) : undefined;
    if (
      split &&
      (!Array.isArray(split) ||
        !split.length ||
        split.some(
          (p) =>
            !p ||
            !isFiscalVatCode(p.code) ||
            typeof p.name !== "string" ||
            !valid(p.amountMinor),
        ) ||
        sum(split.map((p) => p.amountMinor)) !== item.unitPriceMinorSnapshot)
    )
      return invalid();
    const base = split ?? [
      {
        name: item.productNameSnapshot,
        code,
        amountMinor: item.unitPriceMinorSnapshot,
      },
    ];
    const units = [
      ...base.map((p) => p.amountMinor),
      ...item.modifiers.map((m) => m.unitPriceMinorSnapshot),
    ];
    if (
      !units.every(valid) ||
      !valid(item.quantity) ||
      !item.quantity ||
      !valid(item.discountMinorSnapshot) ||
      !valid(item.lineTotalMinor)
    )
      return invalid();
    const weights = units.map((value) => value * item.quantity);
    const gross = sum(weights);
    if (
      !valid(gross) ||
      gross - item.discountMinorSnapshot !== item.lineTotalMinor
    )
      return invalid();
    const afterLine = distribute(item.lineTotalMinor, weights);
    base.forEach((part, i) =>
      add(part.name, part.code, weights[i]!, afterLine[i]!),
    );
    item.modifiers.forEach((m, i) =>
      add(
        item.productNameSnapshot + " · " + m.nameSnapshot,
        snapshots.modifiers.get(m.id),
        weights[i + base.length]!,
        afterLine[i + base.length]!,
      ),
    );
  }
  add(
    "Envío del local",
    snapshots.delivery,
    order.deliveryFeeMinor,
    order.deliveryFeeMinor,
  );
  if (reasons.size) return { status: "INCOMPLETE", reasons: [...reasons] };
  const gross = sum(parts.map((p) => p.beforeGlobal));
  if (
    !valid(gross) ||
    gross !== order.subtotalMinor + order.deliveryFeeMinor ||
    gross - order.discountMinor !== order.totalMinor
  )
    return invalid();

  // Allocate to treatment groups first: splitting an item cannot shift tax cents
  // between rates. Within a rate only the line-level detail absorbs rounding.
  const groups = new Map<FiscalVatCode, Part[]>();
  for (const part of parts) {
    const list = groups.get(part.code) ?? [];
    list.push(part);
    groups.set(part.code, list);
  }
  const codes = [...groups.keys()].sort();
  const totals = distribute(
    order.totalMinor,
    codes.map((code) => sum(groups.get(code)!.map((p) => p.beforeGlobal))),
  );
  const result: Extract<FiscalVatPreview, { status: "CALCULATED" }> = {
    status: "CALCULATED",
    lines: [],
    rates: [],
    netMinor: 0,
    vatMinor: 0,
    exemptMinor: 0,
    nonTaxedMinor: 0,
    totalMinor: order.totalMinor,
    discountMinor: 0,
  };
  const amounts = new Map<Part, number>();
  for (const [i, code] of codes.entries()) {
    const group = groups.get(code)!;
    const amount = totals[i]!;
    const paid = distribute(
      amount,
      group.map((p) => p.beforeGlobal),
    );
    group.forEach((p, j) => amounts.set(p, paid[j]!));
    if (code === "EXEMPT") result.exemptMinor = amount;
    else if (code === "NON_TAXED") result.nonTaxedMinor = amount;
    else {
      const rateBps = basisPoints[code];
      const netMinor = roundedShare(amount, 10000, 10000 + rateBps);
      const vatMinor = amount - netMinor;
      result.rates.push({ rateBps, netMinor, vatMinor });
      result.netMinor += netMinor;
      result.vatMinor += vatMinor;
    }
  }
  result.rates.sort((a, b) => a.rateBps - b.rateBps);
  result.lines = parts.map((part) => {
    const grossMinor = amounts.get(part)!;
    const discountMinor = part.original - grossMinor;
    return { name: part.name, code: part.code, grossMinor, discountMinor };
  });
  result.discountMinor =
    order.discountMinor + sum(order.items.map((i) => i.discountMinorSnapshot));
  if (
    !valid(result.discountMinor) ||
    sum(result.lines.map((line) => line.discountMinor)) !==
      result.discountMinor ||
    result.netMinor +
      result.vatMinor +
      result.nonTaxedMinor +
      result.exemptMinor !==
      order.totalMinor ||
    sum(result.lines.map((l) => l.grossMinor)) !== order.totalMinor
  )
    return invalid();
  return result;
}

// A deposit is paid towards the discounted sale, not a second discount.
// Allocate gross per treatment first, then per line. The balance keeps the
// exact remainder of the original net and tax, including rounding cents.
export function vatPortion(
  vat: FiscalVatPreview,
  depositMinor: number,
  stage: "DEPOSIT" | "BALANCE",
): FiscalVatPreview {
  if (vat.status !== "CALCULATED") return vat;
  if (!valid(depositMinor) || !depositMinor || depositMinor >= vat.totalMinor)
    return invalid();
  const deposit = stage === "DEPOSIT";
  const part = (total: number, advance: number) =>
    deposit ? advance : total - advance;
  const codes = [...new Set(vat.lines.map((l) => l.code))].sort();
  const groups = codes.map((code) => vat.lines.filter((l) => l.code === code));
  const totals = groups.map((g) => sum(g.map((l) => l.grossMinor)));
  const shares = distribute(depositMinor, totals);
  const amounts = new Map<(typeof vat.lines)[number], number>();
  const result: typeof vat = {
    ...vat,
    lines: [],
    rates: [],
    netMinor: 0,
    vatMinor: 0,
    exemptMinor: 0,
    nonTaxedMinor: 0,
    totalMinor: part(vat.totalMinor, depositMinor),
    discountMinor: deposit ? 0 : vat.discountMinor,
  };
  for (const [i, code] of codes.entries()) {
    const group = groups[i]!,
      advance = shares[i]!,
      gross = part(totals[i]!, advance);
    const lines = distribute(
      advance,
      group.map((l) => l.grossMinor),
    );
    group.forEach((l, j) => amounts.set(l, part(l.grossMinor, lines[j]!)));
    if (code === "EXEMPT") result.exemptMinor = gross;
    else if (code === "NON_TAXED") result.nonTaxedMinor = gross;
    else {
      const rateBps = basisPoints[code];
      const original = vat.rates.find((r) => r.rateBps === rateBps)!;
      const netMinor = part(
        original.netMinor,
        roundedShare(advance, 10000, 10000 + rateBps),
      );
      const vatMinor = gross - netMinor;
      if (!valid(netMinor) || !valid(vatMinor)) return invalid();
      if (gross) result.rates.push({ rateBps, netMinor, vatMinor });
      result.netMinor += netMinor;
      result.vatMinor += vatMinor;
    }
  }
  result.rates.sort((a, b) => a.rateBps - b.rateBps);
  result.lines = vat.lines.map((l) => ({
    ...l,
    grossMinor: amounts.get(l)!,
    discountMinor: deposit ? 0 : l.discountMinor,
  }));
  return result;
}
