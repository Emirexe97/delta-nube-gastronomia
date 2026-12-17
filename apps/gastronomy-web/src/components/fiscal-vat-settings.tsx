import { useEffect, useMemo, useState } from "react";
import { Button, Field, Input, Modal, Select } from "@gastronomy/ui";
import type {
  FiscalVatRule,
  FiscalVatCode,
  FiscalVatChange,
} from "@gastronomy/contracts";
import { humanError, normalizeSearch } from "../lib";

export const codes: { value: FiscalVatCode; label: string }[] = [
  { value: "IVA_0", label: "IVA 0%" },
  { value: "IVA_2_5", label: "IVA 2,5%" },
  { value: "IVA_5", label: "IVA 5%" },
  { value: "IVA_10_5", label: "IVA 10,5%" },
  { value: "IVA_21", label: "IVA 21%" },
  { value: "IVA_27", label: "IVA 27%" },
  { value: "EXEMPT", label: "Exento" },
  { value: "NON_TAXED", label: "No gravado" },
];

export function FiscalVatSettings({ onClose }: { onClose: () => void }) {
  const [rules, setRules] = useState<FiscalVatRule[]>([]);
  const [values, setValues] = useState<Record<string, FiscalVatCode | null>>(
    {},
  );
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(40);
  const [unassigned, setUnassigned] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    window.gastronomy.getFiscalVatRules!()
      .then((loaded) => {
        setRules(loaded);
        setValues(
          Object.fromEntries(loaded.map((r) => [`${r.kind}:${r.id}`, r.code])),
        );
      })
      .catch((e) => setError(humanError(e)))
      .finally(() => setBusy(false));
  }, []);
  const filtered = useMemo(
    () =>
      rules.filter((r) => {
        const key = `${r.kind}:${r.id}`;
        return (
          (!unassigned || !values[key]) &&
          normalizeSearch(r.name + " " + r.group).includes(
            normalizeSearch(search.trim()),
          )
        );
      }),
    [rules, values, unassigned, search],
  );
  const changes: FiscalVatChange[] = rules.flatMap((r) => {
    const code = values[`${r.kind}:${r.id}`];
    return code !== r.code
      ? [{ kind: r.kind, id: r.id, code: code ?? null, previous: r.code }]
      : [];
  });
  async function save() {
    setBusy(true);
    setError("");
    try {
      await window.gastronomy.saveFiscalVatRules!(changes);
      onClose();
    } catch (e) {
      setError(humanError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title="IVA por producto"
      width="max-w-2xl"
      onClose={onClose}
      closeDisabled={busy}
    >
      <div className="grid gap-4 text-sm">
        <p className="rounded-xl bg-slate-50 p-3 text-slate-700">
          Usá precios finales con IVA incluido cuando corresponda. Los cambios
          solo afectan nuevas líneas y nuevos importes de envío. No modifican
          ventas anteriores ni emiten comprobantes. En combos y mitades deben
          coincidir los tratamientos de sus componentes.
        </p>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <Field label="Buscar producto o grupo">
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(40);
              }}
              placeholder="Buscar…"
            />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2">
            <input
              type="checkbox"
              checked={unassigned}
              onChange={(e) => setUnassigned(e.target.checked)}
            />
            Solo sin asignar
          </label>
        </div>
        {busy && rules.length === 0 && <p role="status">Cargando catálogo…</p>}
        <div
          className="max-h-80 overflow-y-auto rounded-xl border border-slate-200"
          aria-label="Catálogo de productos"
        >
          {filtered.slice(0, limit).map((r) => (
            <div
              key={`${r.kind}:${r.id}`}
              className="grid grid-cols-[minmax(0,1fr)_minmax(8rem,35%)] items-center gap-3 border-b border-slate-100 p-3 last:border-0"
            >
              <div className="min-w-0">
                <div className="truncate font-semibold">{r.name}</div>
                <div className="text-xs text-slate-600">{r.group}</div>
              </div>
              <Select
                disabled={busy}
                aria-label={"IVA de " + r.name}
                value={values[`${r.kind}:${r.id}`] ?? ""}
                onChange={(e) => {
                  const code = e.target.value || null;
                  setValues((v) => ({
                    ...v,
                    [`${r.kind}:${r.id}`]: code as FiscalVatCode | null,
                  }));
                }}
              >
                <option value="">Sin asignar</option>
                {codes.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>
          ))}
          {filtered.length > limit && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setLimit((n) => n + 40)}
            >
              Mostrar más ({filtered.length - limit} restantes)
            </Button>
          )}
          {!busy && filtered.length === 0 && (
            <p className="p-4 text-slate-600">No hay conceptos para mostrar.</p>
          )}
        </div>
        {error && (
          <p role="alert" className="text-rose-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={busy || !changes.length}
            onClick={() => void save()}
          >
            {busy && rules.length
              ? "Guardando…"
              : `Guardar cambios${changes.length ? ` (${changes.length})` : ""}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
