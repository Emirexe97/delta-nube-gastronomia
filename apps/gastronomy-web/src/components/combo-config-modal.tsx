import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  CategoryDto,
  ComboDefinitionDto,
  ConfigureProductComboInput,
  CreateComboInput,
  ProductDto,
  PriceBookDto,
  PriceBooksDto,
} from "@gastronomy/contracts";
import { assertComboDefinition, calculateBookPrice } from "@gastronomy/domain";
import { Button, Field, Input, Select } from "@gastronomy/ui";
import { OperationDialog, OperationFooter } from "./operation-dialog";
import { OperationReview } from "./operation-review";
import { ProductKitchenFields } from "./product-kitchen-fields";
import { useApiMutation } from "../api";
import { formatMoney, humanError, normalizeSearch, parsePriceInput } from "../lib";

const SLOT_SEARCH_THRESHOLD = 30;
const SLOT_VISIBLE_LIMIT = 80;

type ComboCandidate = {
  product: ProductDto;
  searchText: string;
};

const ComboSlotSection = memo(function ComboSlotSection({
  slot,
  index,
  candidates,
  disabled,
  onRename,
  onChangeQuantity,
  onRemove,
  onToggleProduct,
}: {
  slot: ComboDefinitionDto["slots"][number];
  index: number;
  candidates: readonly ComboCandidate[];
  disabled: boolean;
  onRename: (slotId: string, name: string) => void;
  onChangeQuantity: (slotId: string, quantity: number) => void;
  onRemove: (slotId: string) => void;
  onToggleProduct: (slotId: string, productId: string, checked: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [unselectedLimit, setUnselectedLimit] = useState(SLOT_VISIBLE_LIMIT);
  const selectedIds = useMemo(() => new Set(slot.productIds), [slot.productIds]);
  const normalizedQuery = normalizeSearch(query);

  const { visibleItems, shownMatchingCount, totalMatchingCount, hasMore } = useMemo(() => {
    if (!normalizedQuery && candidates.length <= SLOT_VISIBLE_LIMIT) {
      return {
        visibleItems: candidates,
        shownMatchingCount: candidates.length,
        totalMatchingCount: candidates.length,
        hasMore: false,
      };
    }
    const selected: ComboCandidate[] = [];
    const matchingUnselected: ComboCandidate[] = [];
    let selectedMatchingCount = 0;
    for (const entry of candidates) {
      const isSelected = selectedIds.has(entry.product.id);
      const matches = !normalizedQuery || entry.searchText.includes(normalizedQuery);
      if (isSelected) {
        selected.push(entry);
        if (matches) selectedMatchingCount += 1;
      } else if (matches) {
        matchingUnselected.push(entry);
      }
    }
    const shownUnselected = matchingUnselected.slice(0, unselectedLimit);
    return {
      visibleItems: [...selected, ...shownUnselected],
      shownMatchingCount: selectedMatchingCount + shownUnselected.length,
      totalMatchingCount: selectedMatchingCount + matchingUnselected.length,
      hasMore: matchingUnselected.length > shownUnselected.length,
    };
  }, [candidates, normalizedQuery, selectedIds, unselectedLimit]);

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="grid grid-cols-[1fr_90px_auto] items-end gap-2">
        <Field label={`Opción ${index + 1}`}>
          <Input
            disabled={disabled}
            aria-label={`Nombre de opción ${index + 1}`}
            maxLength={80}
            value={slot.name}
            onChange={(event) => onRename(slot.id, event.target.value)}
          />
        </Field>
        <Field label="Cantidad">
          <Input
            disabled={disabled}
            aria-label={`Cantidad de opción ${index + 1}`}
            type="number"
            min={1}
            max={99}
            step={1}
            value={slot.quantity}
            onChange={(event) => onChangeQuantity(slot.id, Number(event.target.value))}
          />
        </Field>
        <Button
          variant="secondary"
          disabled={disabled}
          onClick={() => onRemove(slot.id)}
        >
          Quitar
        </Button>
      </div>
      {candidates.length > SLOT_SEARCH_THRESHOLD && (
        <Input
          disabled={disabled}
          aria-label={`Buscar producto para opción ${index + 1}`}
          placeholder="Buscar producto para esta opción…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setUnselectedLimit(SLOT_VISIBLE_LIMIT);
          }}
        />
      )}
      <div className="grid grid-cols-2 gap-1">
        {visibleItems.map((candidate) => (
          <label
            key={candidate.product.id}
            className={`flex items-center gap-2 rounded-lg bg-white px-2 py-1.5 text-xs ${disabled ? "opacity-60" : ""}`}
          >
            <input
              disabled={disabled}
              type="checkbox"
              checked={selectedIds.has(candidate.product.id)}
              onChange={(event) =>
                onToggleProduct(slot.id, candidate.product.id, event.target.checked)
              }
            />
            {candidate.product.name}
          </label>
        ))}
      </div>
      {hasMore && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            Mostrando {shownMatchingCount} de {totalMatchingCount} coincidencias — filtrá para buscar otros
          </span>
          <Button
            type="button"
            variant="secondary"
            className="h-7 px-2 text-xs"
            disabled={disabled}
            onClick={() => setUnselectedLimit((limit) => limit + SLOT_VISIBLE_LIMIT)}
          >
            Ver más
          </Button>
        </div>
      )}
      {normalizedQuery && totalMatchingCount === 0 && (
        <p className="text-xs text-slate-500">
          Sin coincidencias para esa búsqueda.
        </p>
      )}
    </section>
  );
});

export function ComboConfigModal({
  open,
  product,
  products,
  categories,
  priceBooks,
  onClose,
}: {
  open: boolean;
  product: ProductDto | null;
  products: ProductDto[];
  categories: CategoryDto[];
  priceBooks: PriceBooksDto | null;
  onClose(): void;
}) {
  const booksDto = priceBooks ?? {
    books: [],
    assignments: { SALON: "", TAKEAWAY: "", DELIVERY: "" },
  };
  const [slots, setSlots] = useState<ComboDefinitionDto["slots"]>([]);
  const [name, setName] = useState("");
  const [printInKitchen, setPrintInKitchen] = useState(true);
  const [kitchenName, setKitchenName] = useState("");
  const [code, setCode] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [priceOverrides, setPriceOverrides] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submissionRef = useRef<{
    fingerprint: string;
    idempotencyKey: string;
  } | null>(null);
  const mutation = useApiMutation(
    (
      request:
        | { mode: "create"; input: CreateComboInput }
        | { mode: "edit"; input: ConfigureProductComboInput },
    ) =>
      request.mode === "create"
        ? window.gastronomy.createCombo(request.input)
        : window.gastronomy.configureProductCombo(request.input),
    {
      onSuccess: () => {
        setError(null);
        onClose();
      },
      onError: (value) => setError(humanError(value)),
    },
  );
  const productId = product?.id;
  // Reset the new record before its inputs can receive focus. A passive effect
  // could otherwise wipe the first edits when reopening a recently saved combo.
  useLayoutEffect(() => {
    if (!open) return;
    setName("");
    setPrintInKitchen(true);
    setKitchenName("");
    setCode("");
    setCategoryId(categories.find((category) => category.active)?.id ?? "");
    setBasePrice("");
    setPriceOverrides({});
    setSlots(
      product?.comboDefinition?.slots.map((slot) => ({
        ...slot,
        productIds: [...slot.productIds],
      })) ?? [
        {
          id: crypto.randomUUID(),
          name: "Opción 1",
          quantity: 1,
          productIds: [],
        },
      ],
    );
    setReason("");
    setPin("");
    setError(null);
    submissionRef.current = null;
  }, [open, productId]);

  const activeCategoryIds = useMemo(
    () => new Set(categories.filter((category) => category.active).map((category) => category.id)),
    [categories],
  );
  const candidates = useMemo<ComboCandidate[]>(() => {
    if (!open) return [];
    const list: ComboCandidate[] = [];
    for (const candidate of products) {
      if (
        candidate.id !== productId &&
        !candidate.comboDefinition &&
        candidate.active &&
        activeCategoryIds.has(candidate.categoryId)
      ) {
        list.push({
          product: candidate,
          searchText: normalizeSearch(`${candidate.name} ${candidate.code ?? ""}`),
        });
      }
    }
    return list;
  }, [open, products, productId, activeCategoryIds]);
  const eligibleIds = useMemo(
    () => new Set(candidates.map((candidate) => candidate.product.id)),
    [candidates],
  );
  const edit = useCallback(
    (
      update: (
        current: ComboDefinitionDto["slots"],
      ) => ComboDefinitionDto["slots"],
    ) => {
      setSlots((current) => update(current));
      setError(null);
    },
    [],
  );
  const renameSlot = useCallback(
    (slotId: string, slotName: string) =>
      edit((old) =>
        old.map((entry) =>
          entry.id === slotId ? { ...entry, name: slotName } : entry,
        ),
      ),
    [edit],
  );
  const changeSlotQuantity = useCallback(
    (slotId: string, quantity: number) =>
      edit((old) =>
        old.map((entry) =>
          entry.id === slotId ? { ...entry, quantity } : entry,
        ),
      ),
    [edit],
  );
  const removeSlot = useCallback(
    (slotId: string) =>
      edit((old) => old.filter((entry) => entry.id !== slotId)),
    [edit],
  );
  const toggleSlotProduct = useCallback(
    (slotId: string, targetProductId: string, checked: boolean) =>
      edit((old) =>
        old.map((entry) =>
          entry.id === slotId
            ? {
                ...entry,
                productIds: checked
                  ? entry.productIds.includes(targetProductId)
                    ? entry.productIds
                    : [...entry.productIds, targetProductId]
                  : entry.productIds.filter((id) => id !== targetProductId),
              }
            : entry,
        ),
      ),
    [edit],
  );

  if (!open) return null;
  const derivedPricePreview = (amountText: string, book: PriceBookDto) => {
    if (!amountText.trim()) return "—";
    const amount = parsePriceInput(amountText);
    if (amount == null) return "Precio fuera de rango";
    try {
      return formatMoney(calculateBookPrice(amount, book.adjustmentBps, undefined, book.roundingIncrementMinor));
    } catch {
      return "Precio fuera de rango";
    }
  };
  const creationPriceError = (() => {
    if (product) return null;
    const base = parsePriceInput(basePrice);
    if (base == null) return "Completá un precio Principal válido.";
    if (!booksDto.books.some((book) => book.isBase)) return "No se pudo cargar la lista Principal.";
    const overrides: Record<string, number> = {};
    for (const [bookId, value] of Object.entries(priceOverrides)) {
      if (!value.trim()) continue;
      const amount = parsePriceInput(value);
      if (amount == null) return "Completá precios propios válidos y dentro del rango permitido.";
      if (!booksDto.books.some((book) => book.id === bookId)) return "Una lista de precios ya no está disponible. Volvé a abrir el combo.";
      overrides[bookId] = amount;
    }
    try {
      for (const book of booksDto.books) calculateBookPrice(base, book.adjustmentBps, overrides[book.id], book.roundingIncrementMinor);
    } catch (value) {
      return humanError(value);
    }
    return null;
  })();

  const submit = (definition: ComboDefinitionDto | null) => {
    if (mutation.isPending) return;
    if (!reason.trim()) {
      setError("Indicá el motivo del cambio.");
      return;
    }
    if (!/^\d{4,8}$/.test(pin)) {
      setError("Ingresá un PIN de autorización válido.");
      return;
    }
    if (definition) {
      try {
        assertComboDefinition(definition, product?.id, products);
      } catch (validationError) {
        setError(humanError(validationError));
        return;
      }
      if (
        definition.slots.some((slot) =>
          slot.productIds.some((id) => !eligibleIds.has(id)),
        )
      ) {
        setError(
          "Quitá de las opciones los productos inactivos o que ya no están disponibles.",
        );
        return;
      }
      if (product?.stockMinor != null) {
        setError(
          "Desactivá el control de stock de este producto antes de configurarlo como combo. No se quitará stock automáticamente.",
        );
        return;
      }
    }
    const common = { reason: reason.trim(), authorizerPin: pin };
    let request:
      | { mode: "create"; input: CreateComboInput }
      | { mode: "edit"; input: ConfigureProductComboInput };
    if (product) {
      request = {
        mode: "edit",
        input: { ...common, productId: product.id, definition },
      };
    } else {
      const base = parsePriceInput(basePrice);
      const baseBook = booksDto.books.find((book) => book.isBase);
      if (creationPriceError) {
        setError(creationPriceError);
        return;
      }
      const overrides: Record<string, number> = {};
      for (const [bookId, value] of Object.entries(priceOverrides)) {
        if (!value.trim()) continue;
        const amount = parsePriceInput(value);
        if (amount == null) {
          setError("Completá precios propios válidos y dentro del rango permitido.");
          return;
        }
        if (!booksDto.books.some((book) => book.id === bookId)) {
          setError("Una lista de precios ya no está disponible. Volvé a abrir el combo.");
          return;
        }
        overrides[bookId] = amount;
      }
      if (
        !name.trim() ||
        !categoryId ||
        base == null ||
        !baseBook ||
        !definition
      ) {
        setError("Completá nombre, categoría y precios válidos del combo.");
        return;
      }
      request = {
        mode: "create",
        input: {
          ...common,
          name: name.trim(),
          printInKitchen,
          kitchenName: kitchenName.trim() || null,
          code: code.trim() || null,
          categoryId,
          definition,
          priceBook: {
            baseMinor: base!,
            overrides,
          },
          prices: [],
        },
      };
    }
    const fingerprint = JSON.stringify(request);
    if (submissionRef.current?.fingerprint !== fingerprint)
      submissionRef.current = {
        fingerprint,
        idempotencyKey: crypto.randomUUID(),
      };
    request.input.idempotencyKey = submissionRef.current.idempotencyKey;
    mutation.mutate(request);
  };
  const authorized = Boolean(reason.trim() && /^\d{4,8}$/.test(pin));
  const createFieldsIncomplete =
    !product &&
    (!name.trim() || !categoryId || Boolean(creationPriceError));

  return (
    <OperationDialog
      open={open}
      onClose={() => {
        if (!mutation.isPending) onClose();
      }}
      closeDisabled={mutation.isPending}
      title={product ? `Editar opciones · ${product.name}` : "Nuevo combo"}
      description="El combo tiene precio propio; los componentes no suman su precio de venta."
      area="Productos"
      crumb="Catálogo / Combos"
      headingText={product ? "Editar combo" : "Nuevo combo"}
      headingBadge={product ? "Edición" : "Alta"}
      width={1020}
    >
      <OperationReview
        id={product ? "combo-editar" : "combo-nuevo"}
        facts={[
          { label: "Combo", value: product?.name ?? name.trim() },
          { label: "Opciones configuradas", value: slots.length },
        ]}
        authorization={<>
          <Field label="Motivo">
          <Input
            disabled={mutation.isPending}
            aria-label="Motivo"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setError(null);
            }}
            maxLength={200}
          />
        </Field>
        <Field label="PIN de autorización">
          <Input
            disabled={mutation.isPending}
            aria-label="PIN de autorización"
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(event) => {
              setPin(event.target.value.replace(/\D/g, ""));
              setError(null);
            }}
            maxLength={8}
          />
        </Field>
        </>}
      >
        {!product && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre del combo">
              <Input
                aria-label="Nombre del combo"
                disabled={mutation.isPending}
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label="Categoría">
              <Select
                aria-label="Categoría del combo"
                disabled={mutation.isPending}
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">Seleccioná una categoría</option>
                {categories
                  .filter((category) => category.active)
                  .map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Código (opcional)">
              <Input
                aria-label="Código del combo"
                disabled={mutation.isPending}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
            <div className="sm:col-span-2">
              <ProductKitchenFields printInKitchen={printInKitchen} kitchenName={kitchenName} onPrintChange={setPrintInKitchen} onNameChange={setKitchenName} disabled={mutation.isPending} />
            </div>
            <Field label="Precio base · Principal">
              <Input
                aria-label="Precio base del combo"
                inputMode="decimal"
                disabled={mutation.isPending}
                value={basePrice}
                onChange={(event) => {
                  setBasePrice(event.target.value);
                  setError(null);
                }}
              />
            </Field>
            <div />
            {booksDto.books.filter((book) => !book.isBase).map((book) => (
              <Field key={book.id} label={`Precio propio · ${book.name}`} hint={`Derivado: ${derivedPricePreview(basePrice, book)}`}>
                <Input aria-label={`Precio propio ${book.name}`} inputMode="decimal" disabled={mutation.isPending} placeholder="Heredar derivado" value={priceOverrides[book.id] ?? ""} onChange={(event) => { setPriceOverrides((current) => ({ ...current, [book.id]: event.target.value })); setError(null); }} />
              </Field>
            ))}
            {!priceBooks?.books.length && <p role="alert" className="text-xs text-amber-800 sm:col-span-2">No se pudieron cargar las listas de precios. Reintentá antes de crear el combo.</p>}
            <p className="text-xs text-slate-500 sm:col-span-2">
              El stock se controla en los componentes, según las opciones
              elegidas al vender.
            </p>
          </div>
        )}
        {product?.stockMinor != null && (
          <p
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900"
          >
            Este producto tiene stock controlado. Desactiva el control antes de
            configurarlo como combo; no se quitará inventario automáticamente.
          </p>
        )}
        {slots.map((slot, index) => (
          <ComboSlotSection
            key={slot.id}
            slot={slot}
            index={index}
            candidates={candidates}
            disabled={mutation.isPending}
            onRename={renameSlot}
            onChangeQuantity={changeSlotQuantity}
            onRemove={removeSlot}
            onToggleProduct={toggleSlotProduct}
          />
        ))}
        {slots.length < 12 && (
          <Button
            variant="secondary"
            disabled={mutation.isPending}
            onClick={() =>
              edit((old) => [
                ...old,
                {
                  id: crypto.randomUUID(),
                  name: `Opción ${old.length + 1}`,
                  quantity: 1,
                  productIds: [],
                },
              ])
            }
          >
            ＋ Agregar opción
          </Button>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800"
          >
            {error}
          </p>
        )}
      </OperationReview>
      <OperationFooter>
        {product?.comboDefinition && (
          <Button
            variant="secondary"
            disabled={mutation.isPending || !authorized}
            onClick={() => submit(null)}
          >
            {mutation.isPending ? "Guardando…" : "Quitar configuración"}
          </Button>
        )}

          <Button
            variant="secondary"
            disabled={mutation.isPending}
            onClick={() => onClose()}
          >
            Cancelar
          </Button>
          <Button
            disabled={
              mutation.isPending ||
              !authorized ||
              product?.stockMinor != null ||
              createFieldsIncomplete
            }
            onClick={() => submit({ slots })}
          >
            {mutation.isPending
              ? "Guardando…"
              : product
                ? "Guardar combo"
                : "Crear combo"}
          </Button>
      </OperationFooter>
    </OperationDialog>
  );
}
