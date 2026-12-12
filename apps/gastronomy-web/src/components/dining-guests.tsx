import { useState } from "react";
import { Button, Field, Input } from "@gastronomy/ui";
import { useQueryClient } from "@tanstack/react-query";
import type { BootstrapDto } from "@gastronomy/contracts";
import { bootstrapKey } from "../api";
import { humanError } from "../lib";

export function parseDiningGuests(value: string): number | null | undefined {
  if (!value.trim()) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 999 ? n : undefined;
}

export function DiningGuestsInput({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange(value: string): void;
  disabled?: boolean;
}) {
  return (
    <Field
      label="Comensales (opcional)"
      hint="Cantidad de personas; podés completarla o cambiarla después."
    >
      <Input
        type="number"
        min={1}
        max={999}
        step={1}
        inputMode="numeric"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-label="Comensales (opcional)"
        placeholder="Sin especificar"
      />
    </Field>
  );
}

export function DiningGuestsEditor({
  orderId,
  guests,
  disabled = false,
}: {
  orderId: string;
  guests: number | null | undefined;
  disabled?: boolean;
}) {
  const client = useQueryClient();
  const [value, setValue] = useState(guests == null ? "" : String(guests));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <section
      className="w-full"
      aria-label="Comensales del pedido"
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1">
          <DiningGuestsInput
            value={value}
            onChange={(next) => {
              setValue(next);
              setError(null);
              setSaved(false);
            }}
            disabled={disabled || pending}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={disabled || pending}
          onClick={async () => {
            const parsed = parseDiningGuests(value);
            if (parsed === undefined) {
              setError(
                "Ingresá un número entero entre 1 y 999, o dejalo vacío.",
              );
              return;
            }
            setPending(true);
            setError(null);
            setSaved(false);
            try {
              const updated = await window.gastronomy.setDiningGuests({
                orderId,
                guests: parsed,
              });
              client.setQueryData<BootstrapDto>(bootstrapKey, (current) =>
                current
                  ? {
                      ...current,
                      orders: current.orders.map((order) =>
                        order.id === updated.id ? updated : order,
                      ),
                    }
                  : current,
              );
              setValue(
                updated.diningGuests == null
                  ? ""
                  : String(updated.diningGuests),
              );
              setSaved(true);
            } catch (reason) {
              setError(humanError(reason, "No se pudo guardar la cantidad de comensales."));
            } finally {
              setPending(false);
            }
          }}
        >
          {pending ? "Guardando…" : "Guardar"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
      {saved && (
        <p
          role="status"
          className="mt-2 text-xs font-semibold text-emerald-700"
        >
          Cantidad de comensales guardada.
        </p>
      )}
    </section>
  );
}
