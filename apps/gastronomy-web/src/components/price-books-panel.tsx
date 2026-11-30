import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type {
  AssignPriceBooksInput,
  ProductDto,
  PriceBookDto,
  PriceBookRoundingIncrementMinor,
  PriceBooksDto,
  PriceChannel,
} from "@gastronomy/contracts";
import { Button, confirmPosAction } from "@gastronomy/ui";
import { humanError, parsePriceInput } from "../lib";
import { PriceBookEditorLayout } from "./price-book-editor-layout";
import { PriceBookProductsEditor } from "./price-book-products-editor";
import { PriceBooksOverview, priceBookChannels } from "./price-books-overview";

const adjustmentBpsFromInput = (input: string): number | null => {
  const match = /^([+-]?)(\d+)(?:[.,](\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const [, sign, whole, fraction = ""] = match;
  const scaled = `${sign}${whole}${fraction.padEnd(2, "0")}`;
  const value = Number(scaled);
  return Number.isSafeInteger(value) ? value : null;
};
const percentErrorFor = (input: string): string | null => {
  if (!input.trim()) return "Ingresá un porcentaje.";
  const value = adjustmentBpsFromInput(input);
  if (value == null)
    return "Ingresá un porcentaje con hasta dos decimales, sin separadores de miles.";
  if (value < -10_000 || value > 100_000)
    return "El porcentaje debe estar entre -100% y 1000%.";
  return null;
};

export function PriceBooksPanel({
  permissions,
  products,
  onUpdated,
  onDraftStateChange,
}: {
  permissions: string[];
  products: ProductDto[];
  onUpdated?(books: PriceBooksDto): void;
  onDraftStateChange?(state: "dirty" | "saving" | null): void;
}) {
  const canEdit =
    permissions.includes("prices.bulk_update") || permissions.includes("*");
  const queryClient = useQueryClient();
  const [data, setData] = useState<PriceBooksDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const savingBook = useRef(false);
  const savingAssignments = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [percent, setPercent] = useState("0");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [viewOnly, setViewOnly] = useState(false);
  const [assignments, setAssignments] = useState<Record<PriceChannel, string>>({
    SALON: "",
    TAKEAWAY: "",
    DELIVERY: "",
  });
  const [bookReason, setBookReason] = useState("");
  const [bookPin, setBookPin] = useState("");
  const [success, setSuccess] = useState<string | null>(null);
  const [percentError, setPercentError] = useState<string | null>(null);
  const [roundingIncrementMinor, setRoundingIncrementMinor] =
    useState<PriceBookRoundingIncrementMinor>(1);
  const [productOverrides, setProductOverrides] = useState<
    Record<string, string | null>
  >({});

  const load = async () => {
    setLoading(true);
    try {
      const result = await window.gastronomy.getPriceBooks();
      setData(result);
      setAssignments(result.assignments);
      onUpdated?.(result);
      setError(null);
    } catch (value) {
      setError(humanError(value));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const beginEdit = (book: PriceBookDto, editable = true) => {
    if (editorOpen) return;
    if (hasAssignmentChanges) {
      setError(
        "Guardá o descartá primero los cambios de asignación para no perderlos.",
      );
      return;
    }
    setEditingId(book.id);
    setEditorOpen(true);
    setViewOnly(!editable || !canEdit || book.isBase);
    setName(book.name);
    setPercent(
      (book.adjustmentBps > 0 ? "+" : "") +
        String(book.adjustmentBps / 100).replace(".", ","),
    );
    setPercentError(null);
    setRoundingIncrementMinor(book.roundingIncrementMinor ?? 1);
    setProductOverrides({});
    setBookReason("");
    setBookPin("");
    setSuccess(null);
    setError(null);
  };
  const beginNew = () => {
    if (!canEdit || editorOpen || hasAssignmentChanges) return;
    setEditingId(null);
    setEditorOpen(true);
    setViewOnly(false);
    setName("");
    setPercent("0");
    setPercentError(null);
    setRoundingIncrementMinor(1);
    setProductOverrides({});
    setBookReason("");
    setBookPin("");
    setSuccess(null);
    setError(null);
  };
  const reset = () => {
    setEditingId(null);
    setEditorOpen(false);
    setViewOnly(false);
    setName("");
    setPercent("0");
    setPercentError(null);
    setProductOverrides({});
    setRoundingIncrementMinor(1);
    setBookReason("");
    setBookPin("");
    setError(null);
    setSuccess(null);
  };
  const submitBook = async () => {
    const validationError = percentErrorFor(percent);
    const parsedBps = adjustmentBpsFromInput(percent);
    if (validationError || parsedBps == null) {
      setPercentError(validationError ?? "Ingresá un porcentaje válido.");
      return;
    }
    if (hasAssignmentChanges) {
      setError(
        "Guardá o descartá primero los cambios de asignación para no perderlos.",
      );
      return;
    }
    if (!canSaveBook || savingBook.current) return;
    savingBook.current = true;
    setBusy(true);
    setBookPin("");
    setError(null);
    setSuccess(null);
    setPercentError(null);
    try {
      const result = await window.gastronomy.savePriceBook({
        id: editingId ?? undefined,
        name: name.trim(),
        adjustmentBps: parsedBps,
        roundingIncrementMinor,
        productOverrides: parsedPatch,
        reason: bookReason.trim(),
        authorizerPin: bookPin,
      });
      setData(result);
      setAssignments(result.assignments);
      reset();
      onUpdated?.(result);
      await queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      setSuccess("Lista de precios guardada.");
    } catch (value) {
      setError(humanError(value));
    } finally {
      savingBook.current = false;
      setBusy(false);
    }
  };
  const saveAssignments = async ({
    reason,
    authorizerPin,
  }: Pick<AssignPriceBooksInput, "reason" | "authorizerPin">) => {
    if (
      busy ||
      !hasAssignmentChanges ||
      savingAssignments.current ||
      !canEdit ||
      !reason.trim() ||
      !/^\d{4,8}$/.test(authorizerPin)
    )
      return;
    savingAssignments.current = true;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await window.gastronomy.assignPriceBooks({
        assignments,
        reason: reason.trim(),
        authorizerPin,
      });
      setData(result);
      setAssignments(result.assignments);
      onUpdated?.(result);
      await queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      setSuccess("Asignaciones de listas guardadas.");
    } catch (value) {
      setError(humanError(value));
    } finally {
      savingAssignments.current = false;
      setBusy(false);
    }
  };
  const hasAssignmentChanges = Boolean(
    data &&
    priceBookChannels.some(
      ({ code }) => assignments[code] !== data.assignments[code],
    ),
  );
  const editingBook = data?.books.find((book) => book.id === editingId);
  const effectiveBook: PriceBookDto = editingBook ?? {
    id: "__new__",
    name,
    adjustmentBps: adjustmentBpsFromInput(percent) ?? 0,
    isBase: false,
    roundingIncrementMinor,
  };
  const parsedPatch: Record<string, number | null> = {};
  let invalidOverrides = false;
  for (const [id, raw] of Object.entries(productOverrides)) {
    if (raw === null) parsedPatch[id] = null;
    else {
      const parsed = parsePriceInput(raw);
      if (parsed === null) invalidOverrides = true;
      else parsedPatch[id] = parsed;
    }
  }
  const validatedBps = adjustmentBpsFromInput(percent);
  const editingAllowed =
    editorOpen && canEdit && !viewOnly && !effectiveBook.isBase;
  const canSaveBook =
    editingAllowed &&
    !busy &&
    !hasAssignmentChanges &&
    Boolean(name.trim() && bookReason.trim()) &&
    /^\d{4,8}$/.test(bookPin) &&
    !percentErrorFor(percent) &&
    !invalidOverrides;
  const dirty =
    hasAssignmentChanges ||
    (editorOpen &&
      !viewOnly &&
      (name !== (editingBook?.name ?? "") ||
        validatedBps !== (editingBook?.adjustmentBps ?? 0) ||
        roundingIncrementMinor !== (editingBook?.roundingIncrementMinor ?? 1) ||
        Object.keys(productOverrides).length > 0 ||
        Boolean(bookReason || bookPin)));
  useEffect(() => {
    onDraftStateChange?.(busy ? "saving" : dirty ? "dirty" : null);
    return () => onDraftStateChange?.(null);
  }, [busy, dirty, onDraftStateChange]);

  if (loading)
    return (
      <div
        role="status"
        className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600"
      >
        Cargando listas de precios…
      </div>
    );
  if (!data)
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        <p role="alert">
          No se pudieron cargar las listas de precios:{" "}
          {error ?? "Error desconocido"}
        </p>
        <Button
          className="mt-3"
          variant="secondary"
          onClick={() => void load()}
        >
          Reintentar
        </Button>
      </div>
    );

  return (
    <div
      className="grid min-w-0 grid-cols-1 gap-4"
      data-navigation-dirty={dirty || undefined}
    >
      {editorOpen ? (
        <PriceBookEditorLayout
          mode={!editingAllowed ? "view" : editingId ? "edit" : "new"}
          isBase={effectiveBook.isBase}
          name={name}
          percent={percent}
          rounding={roundingIncrementMinor}
          percentError={percentError}
          reason={bookReason}
          pin={bookPin}
          busy={busy}
          canSave={canSaveBook}
          error={error}
          onName={setName}
          onPercent={(value) => {
            setPercent(value);
            setPercentError(percentErrorFor(value));
          }}
          onRounding={setRoundingIncrementMinor}
          onReason={setBookReason}
          onPin={setBookPin}
          onBack={async () => {
            if (busy) return;
            if (
              dirty &&
              !(await confirmPosAction({
                title: "¿Descartar los cambios de esta lista?",
                description: "Los cambios sin guardar se perderán.",
                confirmLabel: "Descartar cambios",
                cancelLabel: "Seguir editando",
                destructive: true,
                context: "Productos / Listas de precios",
              }))
            )
              return;
            reset();
          }}
          onDiscard={reset}
          onSave={submitBook}
        >
          <PriceBookProductsEditor
            products={products}
            book={
              effectiveBook.name === name
                ? effectiveBook
                : { ...effectiveBook, name }
            }
            adjustmentBps={
              validatedBps !== null && !percentErrorFor(percent)
                ? validatedBps
                : null
            }
            roundingIncrementMinor={roundingIncrementMinor}
            overrides={productOverrides}
            onOverridesChange={setProductOverrides}
            editable={editingAllowed}
            busy={busy}
          />
        </PriceBookEditorLayout>
      ) : (
        <PriceBooksOverview
          data={data}
          assignments={assignments}
          canEdit={canEdit}
          busy={busy}
          dirty={hasAssignmentChanges}
          onOpen={beginEdit}
          onNew={beginNew}
          onAssign={(code, id) => {
            setError(null);
            setSuccess(null);
            setAssignments((current) => ({ ...current, [code]: id }));
          }}
          onSave={saveAssignments}
          onDiscard={() => {
            setAssignments(data.assignments);
            setError(null);
            setSuccess(null);
          }}
        />
      )}
      {error && !editingAllowed ? (
        <p
          role="alert"
          className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}
        </p>
      ) : null}
      {success ? (
        <p
          role="status"
          aria-live="polite"
          className="rounded-lg bg-emerald-50 p-3 text-sm font-medium text-emerald-800"
        >
          {success}
        </p>
      ) : null}
    </div>
  );
}
