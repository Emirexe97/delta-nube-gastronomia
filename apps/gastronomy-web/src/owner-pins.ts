import { useState, useSyncExternalStore } from "react";
import { canAskPosQuestion, POS_ASSISTANT_QUESTIONS } from "./pos-assistant";

const changed = "gastronomy:summary-pins";
export const pinLimit = 3;
function subscribe(notify: () => void) {
  window.addEventListener(changed, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(changed, notify);
    window.removeEventListener("storage", notify);
  };
}

export function availablePins(permissions: readonly string[]) {
  return POS_ASSISTANT_QUESTIONS.filter(
    (q) => q.category !== "guia" && canAskPosQuestion(permissions, q),
  );
}

export function readPins(
  raw: string | null,
  permissions: readonly string[],
): string[] {
  const options = availablePins(permissions);
  try {
    const saved: unknown = JSON.parse(raw ?? "[]");
    if (Array.isArray(saved)) {
      return Array.from(
        new Set(
          saved.filter(
            (id): id is string =>
              typeof id === "string" && options.some((q) => q.id === id),
          ),
        ),
      ).slice(0, pinLimit);
    }
  } catch {
    /* Ignore damaged preferences, never use unverified question IDs. */
  }
  return [];
}

/** Persist identifiers only. Resolve their answers anew using current permissions. */
export function useOwnerPins(scope: string, permissions: readonly string[]) {
  const key = "gastronomy.summary.pins:" + scope;
  const read = () => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const ids = readPins(raw, permissions);
  const [error, setError] = useState("");
  function toggle(id: string) {
    if (!availablePins(permissions).some((q) => q.id === id)) return;
    const current = readPins(read(), permissions);
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id];
    if (next.length > pinLimit) {
      setError(
        "Ya tenés tres favoritos. Quitá uno en Resumen → Vista general.",
      );
      return;
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
      window.dispatchEvent(new Event(changed));
      setError("");
    } catch {
      setError("No se pudo guardar el cambio en este equipo.");
    }
  }
  return { ids, toggle, error };
}
