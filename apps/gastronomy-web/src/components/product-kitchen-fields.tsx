import { useId } from "react";
import { Field, Input } from "@gastronomy/ui";

export function ProductKitchenFields({
  printInKitchen,
  kitchenName,
  onPrintChange,
  onNameChange,
  disabled = false,
}: {
  printInKitchen: boolean;
  kitchenName: string;
  onPrintChange(value: boolean): void;
  onNameChange(value: string): void;
  disabled?: boolean;
}) {
  const hintId = useId();
  return (
    <div className="grid gap-3">
      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 accent-brand-600"
          checked={printInKitchen}
          disabled={disabled}
          onChange={(event) => onPrintChange(event.target.checked)}
        />
        Imprimir en cocina
      </label>
      <Field label="Nombre para cocina">
        <Input
          maxLength={120}
          aria-describedby={hintId}
          disabled={disabled}
          value={kitchenName}
          onChange={(event) => onNameChange(event.target.value)}
          placeholder="Usar nombre original"
        />
      </Field>
      <p id={hintId} className="text-xs text-slate-600">
        Opcional. Si lo dejás vacío, se usa el nombre original. Solo cambia en la comanda; la cuenta no cambia.
      </p>
    </div>
  );
}
