import type { FiscalAccess } from "@gastronomy/contracts";

const labels: Record<FiscalAccess, string> = {
  "fiscal.history": "Ver historial",
  "fiscal.simulate": "Simular facturas",
  "fiscal.reprint": "Reimprimir",
  "fiscal.credit": "Hacer notas de crédito",
};

export function defaultFiscalAccess(role: string): FiscalAccess[] {
  return role === "MANAGER"
    ? ["fiscal.history", "fiscal.simulate", "fiscal.reprint", "fiscal.credit"]
    : [];
}

export function FiscalAccessFields({
  role,
  value,
  onChange,
}: {
  role: string;
  value: FiscalAccess[];
  onChange(value: FiscalAccess[]): void;
}) {
  const options: FiscalAccess[] =
    role === "WAITER"
      ? ["fiscal.history", "fiscal.reprint"]
      : [
          "fiscal.history",
          "fiscal.simulate",
          "fiscal.reprint",
          "fiscal.credit",
        ];
  return (
    <details className="rounded-lg border border-slate-200">
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">
        Facturación
      </summary>
      <div className="grid gap-2 border-t border-slate-200 p-3 sm:grid-cols-2">
        {options.map((permission) => {
          const checked = value.includes(permission);
          const history = permission === "fiscal.history";
          return (
            <label
              key={permission}
              className="flex items-center gap-2 text-xs font-medium"
            >
              <input
                type="checkbox"
                checked={checked}
                className="accent-brand-600"
                onChange={(event) => {
                  if (history) {
                    onChange(
                      event.target.checked
                        ? [...new Set([...value, permission])]
                        : [],
                    );
                    return;
                  }
                  onChange(
                    event.target.checked
                      ? [
                          ...new Set<FiscalAccess>([
                            ...value,
                            "fiscal.history",
                            permission,
                          ]),
                        ]
                      : value.filter((item) => item !== permission),
                  );
                }}
              />
              {labels[permission]}
            </label>
          );
        })}
      </div>
    </details>
  );
}
