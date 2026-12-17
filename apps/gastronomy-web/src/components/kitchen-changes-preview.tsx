import type { KitchenChangesDto } from "@gastronomy/contracts";
import { kitchenChangeLabels } from "@gastronomy/domain";

const tones = {
  CANCELAR: "text-red-800 bg-red-50",
  CAMBIAR: "text-amber-900 bg-amber-50",
  AGREGAR: "text-emerald-800 bg-emerald-50",
  "NOTA GENERAL": "text-amber-900 bg-amber-50",
};

export function KitchenChangesPreview({ changes }: { changes: KitchenChangesDto }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 text-sm">
      <h3 className="bg-slate-50 px-3 py-2 font-semibold">
        Modificación n.º {changes.revision} · Solo cambios
      </h3>
      <ul
        className="max-h-60 divide-y overflow-y-auto"
        aria-label="Cambios para cocina"
        tabIndex={0}
      >
        {kitchenChangeLabels(changes).map(({ action, before, text }, index) => (
          <li key={index} className="flex flex-wrap items-start gap-2 px-3 py-2">
            <span className={`rounded px-2 py-1 text-xs font-bold ${tones[action]}`}>{action}</span>
            <div className="min-w-0 flex-1 basis-52 whitespace-pre-line break-words">
              {before && <p className="text-slate-600">Antes: {before}</p>}
              <p className="font-semibold">
                {before && "Ahora: "}
                {text}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
