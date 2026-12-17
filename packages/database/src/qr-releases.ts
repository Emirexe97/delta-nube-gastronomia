// Mercado Pago · Liquidaciones. Additional columns (including quoted, multiline
// METADATA) are allowed but never written to the ledger or returned to the UI.
function* rows(csv: string, delimiter: string) {
  let values: string[] = [],
    field = "",
    quoted = false,
    closed = false;
  const malformed = () =>
    Error("Revisá las comillas del CSV. Descargalo de nuevo sin editar.");
  for (let i = 0; i <= csv.length; i++) {
    const ch = csv[i];
    if (quoted) {
      if (ch === undefined) throw malformed();
      if (ch !== '"') field += ch;
      else if (csv[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (
      ch === delimiter ||
      ch === "\n" ||
      ch === "\r" ||
      ch === undefined
    ) {
      if (values.length >= 256)
        throw Error("Hay demasiadas columnas en el reporte.");
      values.push(field.trim());
      field = "";
      closed = false;
      if (ch === delimiter) continue;
      if (ch === "\r" && csv[i + 1] === "\n") i++;
      if (values.length > 1 || values[0]) yield values;
      values = [];
    } else if (closed) {
      if (ch !== " " && ch !== "\t") throw malformed();
    } else if (ch === '"') {
      if (field) throw malformed();
      quoted = true;
    } else field += ch;
  }
}

function cents(s: string) {
  const match = /^(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(s);
  if (!match)
    throw Error(
      "Importe inválido en Liquidaciones. Usá el archivo sin editar, sin separadores de miles.",
    );
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

type PaymentLine = {
  source: string;
  gross: string;
  credit: string;
  debit: string;
  date: string;
  ars: boolean;
};

const required = [
  "SOURCE_ID",
  "EXTERNAL_REFERENCE",
  "RECORD_TYPE",
  "DESCRIPTION",
  "GROSS_AMOUNT",
  "NET_CREDIT_AMOUNT",
  "DATE",
];

export function readReleases(csv: string) {
  if (typeof csv !== "string" || Buffer.byteLength(csv, "utf8") > 5_000_000)
    throw Error("Seleccioná un CSV de hasta 5 MB.");
  if (/[\0\uFFFD]/.test(csv)) throw Error("Descargá el CSV original en UTF-8.");
  const text = csv.replace(/^\uFEFF/, "").trimStart();
  const delimiter = /^[^\r\n]*;/.test(text) ? ";" : ",";
  const reader = rows(text, delimiter);
  const header = reader.next().value;
  if (!header)
    throw Error("El CSV está vacío. Elegí el reporte de Liquidaciones.");
  const keys = header.map((key) => key.toUpperCase());
  const columns = new Map(keys.map((key, i) => [key, i]));
  if (columns.size !== keys.length)
    throw Error(
      "Hay nombres de columna duplicados en el CSV de Liquidaciones.",
    );
  const missing = required.filter((key) => !columns.has(key));
  if (missing.length)
    throw Error(
      "Elegí el reporte Liquidaciones de Mercado Pago. Faltan columnas: " +
        missing.join(", ") +
        ".",
    );
  let skipped = 0,
    excluded = 0;
  const payments = new Map<string, PaymentLine[]>();
  for (const data of reader) {
    if (data.length !== keys.length)
      throw Error("Una fila del reporte tiene un formato inválido.");
    const value = (key: string) => data[columns.get(key) ?? -1] ?? "";
    if (
      value("RECORD_TYPE").toLowerCase() !== "release" ||
      value("DESCRIPTION").toLowerCase() !== "payment"
    ) {
      excluded++;
      continue;
    }
    const reference = value("EXTERNAL_REFERENCE");
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(reference)) {
      skipped++;
      continue;
    }
    const group = payments.get(reference) ?? [];
    group.push({
      source: value("SOURCE_ID"),
      gross: value("GROSS_AMOUNT"),
      credit: value("NET_CREDIT_AMOUNT"),
      debit: value("NET_DEBIT_AMOUNT"),
      date: value("DATE"),
      ars: ["CURRENCY", "CURRENCY_ID"].every(
        (key) => !columns.has(key) || value(key) === "ARS",
      ),
    });
    payments.set(reference, group);
  }
  return { payments, skipped, excluded };
}

// Only interpret amounts on rows linked to this POS. SOURCE_ID can contain
// letters for unrelated transactions. Never infer an ID from the amount.
export function releaseCredit(
  line: PaymentLine,
  paymentRef: unknown,
  amountMinor: unknown,
) {
  if (!line.source || line.source !== paymentRef)
    throw Error(
      "No coincide la operación de una liberación. No se importó el reporte.",
    );
  const { date, source } = line;
  const day = date.slice(0, 10);
  if (
    !line.ars ||
    !/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(
      date,
    ) ||
    !Number.isFinite(Date.parse(date)) ||
    !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    throw Error("Revisá fecha y moneda de las liquidaciones.");
  // A debit may share the same operation and description as the credit.
  // A zero/mixed movement is not proof of a positive settlement.
  if (line.debit && cents(line.debit) !== 0) return null;
  const net = cents(line.credit || "0");
  if (!net) return null;
  const gross = cents(line.gross);
  if (gross !== amountMinor || net > gross)
    throw Error(
      "No coincide el importe de una liberación. Revisá el bruto y el neto.",
    );
  return { source, gross, net, date };
}
