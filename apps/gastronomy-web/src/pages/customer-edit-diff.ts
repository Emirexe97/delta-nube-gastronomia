import type { EditableAddress } from "./customer-form-model";

export type CustomerEditSnapshot = {
  name: string;
  phone: string;
  notes: string;
  preferences: string;
  tags: string;
  preferredPaymentMethodCode: string;
  addresses: EditableAddress[];
};

export type CustomerEditDifference = {
  key: string;
  label: string;
  draft: string;
  saved: string;
};

const empty = "—";
// Preserve what was typed, including invalid fees and otherwise invisible edits.
function display(value: string) {
  if (!value) return empty;
  if (value === empty) return "«—»";
  return value.replace(/^\s+|\s+$/gu, (edge) =>
    edge.replace(/ /g, "␠").replace(/\t/g, "⇥").replace(/\r?\n/g, "↵"),
  );
}

function addressTitle(row: EditableAddress) {
  return (
    [row.label, row.address].filter(Boolean).map(display).join(" · ") ||
    "Dirección sin completar"
  );
}

function describeAddress(row: EditableAddress, index: number) {
  return [
    (index === 0 ? "Principal: " : "") + addressTitle(row),
    row.notes && `Referencia: ${display(row.notes)}`,
    `Tarifa (ARS): ${display(row.deliveryFee)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

// Match the same saved/local rows before considering positions. Adding a first
// address must not turn all the remaining (unchanged) addresses into edits.
function pairAddresses(draft: EditableAddress[], saved: EditableAddress[]) {
  const matches = draft.map(() => -1);
  const free = new Set(saved.keys());
  const pass = (same: (a: EditableAddress, b: EditableAddress) => boolean) => {
    draft.forEach((a, i) => {
      if (matches[i] !== -1) return;
      for (const j of free) {
        if (same(a, saved[j]!)) {
          matches[i] = j;
          free.delete(j);
          break;
        }
      }
    });
  };
  pass((a, b) => Boolean(a.id && a.id === b.id));
  pass((a, b) => Boolean(a.key && a.key === b.key));
  pass(
    (a, b) =>
      a.address === b.address &&
      a.label === b.label &&
      (a.notes ?? "") === (b.notes ?? "") &&
      a.deliveryFee === b.deliveryFee,
  );
  pass((a, b) => Boolean(a.address && a.address === b.address));
  // Old or not-yet-saved rows may lack a stable ID. Pair remaining unkeyed
  // versions by position rather than reporting every text edit as add + remove.
  pass((a, b) => !a.id && !b.id);
  return { matches, free };
}

export function diffCustomerEdits(
  draft: CustomerEditSnapshot,
  saved: CustomerEditSnapshot,
  paymentMethods: ReadonlyArray<{ code: string; name: string }>,
): CustomerEditDifference[] {
  const changes: CustomerEditDifference[] = [];
  const add = (key: string, label: string, a: string, b: string) => {
    if (a !== b)
      changes.push({ key, label, draft: display(a), saved: display(b) });
  };
  add("name", "Nombre", draft.name, saved.name);
  add("phone", "Teléfono", draft.phone, saved.phone);
  add("notes", "Notas", draft.notes, saved.notes);
  add("preferences", "Preferencias", draft.preferences, saved.preferences);
  add("tags", "Etiquetas", draft.tags, saved.tags);
  const payment = (code: string) =>
    paymentMethods.find((method) => method.code === code)?.name || code;
  const aCode = draft.preferredPaymentMethodCode,
    bCode = saved.preferredPaymentMethodCode;
  if (aCode !== bCode) {
    const label = (code: string) =>
      payment(aCode) === payment(bCode)
        ? `${payment(code)} (${code})`
        : payment(code);
    add(
      "preferredPaymentMethodCode",
      "Medio de pago preferido",
      label(aCode),
      label(bCode),
    );
  }

  const a = draft.addresses,
    b = saved.addresses;
  const { matches, free } = pairAddresses(a, b);
  const pairs = matches.flatMap((j, i) => (j < 0 ? [] : [{ i, j }]));
  if (pairs.some(({ j }, index) => index > 0 && pairs[index - 1]!.j > j)) {
    const order = (rows: EditableAddress[]) =>
      rows
        .map(
          (row, i) => `${i === 0 ? "Principal" : i + 1} · ${addressTitle(row)}`,
        )
        .join("\n");
    add("addresses.order", "Orden / dirección principal", order(a), order(b));
  }
  for (const { i, j } of pairs) {
    const x = a[i]!,
      y = b[j]!,
      base = `addresses.${i + 1}`,
      label = `Dirección ${i + 1}`;
    add(base + ".label", label + " · Etiqueta", x.label, y.label);
    add(base + ".address", label + " · Texto", x.address, y.address);
    add(base + ".notes", label + " · Referencia", x.notes ?? "", y.notes ?? "");
    add(
      base + ".deliveryFee",
      label + " · Tarifa (ARS)",
      x.deliveryFee,
      y.deliveryFee,
    );
  }
  const added = matches.flatMap((j, i) =>
    j < 0 ? [describeAddress(a[i]!, i)] : [],
  );
  if (added.length)
    add("addresses.added", "Direcciones agregadas", added.join("\n\n"), "");
  if (free.size)
    add(
      "addresses.removed",
      "Direcciones eliminadas",
      "",
      [...free].map((i) => describeAddress(b[i]!, i)).join("\n\n"),
    );
  return changes;
}
