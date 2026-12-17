import { useEffect, useState } from "react";
import type {
  FiscalReviewInput,
  FiscalSimulation,
  FiscalScenario,
} from "@gastronomy/contracts";
import { Button, Field, Select } from "@gastronomy/ui";
import { formatMoney, humanError } from "../lib";

const scenarios: { value: FiscalScenario; label: string }[] = [
  { value: "APPROVE", label: "Aprobar" },
  { value: "REJECT", label: "Rechazar" },
  { value: "OFFLINE", label: "Corte antes de llegar al simulador" },
  { value: "TIMEOUT", label: "Corte tras aprobar" },
];
const stateText: Record<FiscalSimulation["state"], string> = {
  AUTHORIZED: "Autorizado en simulación",
  REJECTED: "Rechazado en simulación",
  PENDING: "Pendiente de consulta",
  NOT_FOUND: "No encontrado",
  MISMATCH: "Resultado inconsistente",
};
const nextStep: Record<FiscalSimulation["state"], string> = {
  AUTHORIZED: "",
  REJECTED: "Revisá los datos antes de reintentar.",
  PENDING: "Consultá el resultado antes de volver a enviar.",
  NOT_FOUND: "No se recibió el envío. Podés reintentar.",
  MISMATCH: "Los datos no coinciden. Pedí una revisión.",
};
function SimulationResult({ item }: { item: FiscalSimulation }) {
  return (
    <div
      className="grid gap-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm"
      aria-live="polite"
    >
      <div className="flex flex-wrap justify-between gap-1 font-semibold">
        <strong
          className={
            item.state === "AUTHORIZED" ? "text-emerald-800" : "text-amber-900"
          }
        >
          {stateText[item.state]}
        </strong>
        <span>{formatMoney(item.amountMinor)}</span>
      </div>
      <span>
        Factura {item.invoiceClass} ·{" "}
        {String(item.pointOfSaleNumber).padStart(5, "0")}-
        {String(item.serial).padStart(8, "0")}
      </span>
      {nextStep[item.state] && <span>{nextStep[item.state]}</span>}
    </div>
  );
}
export function FiscalSimulationPanel({
  input,
  previewKey,
  busy,
  setBusy,
}: {
  input?: FiscalReviewInput;
  previewKey?: string;
  busy: boolean;
  setBusy: (b: boolean) => void;
}) {
  const [scenario, setScenario] = useState<FiscalScenario>("APPROVE");
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const [item, setItem] = useState<FiscalSimulation>();
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    if (!input) return;
    setLoaded(false);
    setError("");
    window.gastronomy.fiscalSimulation!({
      action: "LIST",
      orderId: input.orderId,
      stage: input.depositMode === "DEPOSIT" ? "DEPOSIT" : "SALE",
    })
      .then((rows) => {
        if (live) {
          setItem(rows[0]);
          setLoaded(true);
        }
      })
      .catch((e) => {
        if (live) setError(humanError(e));
      });
    return () => {
      live = false;
    };
  }, [input, reload]);
  const blocked =
    busy ||
    !loaded ||
    !input ||
    !previewKey ||
    !!error ||
    ["PENDING", "AUTHORIZED", "MISMATCH"].includes(item?.state ?? "");
  async function run(action: "SUBMIT" | "CONSULT", retryOf?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const rows = await window.gastronomy.fiscalSimulation!(
        action === "CONSULT"
          ? { action, id: item!.id }
          : {
              action,
              input: input!,
              previewKey: previewKey!,
              scenario,
              retryOf,
            },
      );
      if (!rows[0])
        throw Error("Falta el resultado. Actualizá el estado del ensayo.");
      setItem(rows[0]);
    } catch (e) {
      setError(humanError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-3 text-sm">
      {loaded &&
        (!item || item.state === "REJECTED" || item.state === "NOT_FOUND") && (
          <Field label="Escenario de prueba">
            <Select
              value={scenario}
              onChange={(e) => setScenario(e.target.value as FiscalScenario)}
              disabled={blocked}
            >
              {scenarios.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
      {error && (
        <p role="alert" className="text-rose-700">
          {error}
        </p>
      )}
      {error && (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => setReload((n) => n + 1)}
        >
          Actualizar estado
        </Button>
      )}
      {item && <SimulationResult item={item} />}
      {item?.state === "PENDING" && (
        <Button
          type="button"
          disabled={busy}
          onClick={() => void run("CONSULT")}
        >
          Consultar resultado
        </Button>
      )}
      {loaded &&
        (!item || item.state === "REJECTED" || item.state === "NOT_FOUND") && (
          <Button
            type="button"
            disabled={blocked}
            onClick={() => void run("SUBMIT", item?.id)}
          >
            Simular envío{item ? " · Reintentar" : ""}
          </Button>
        )}
    </section>
  );
}
