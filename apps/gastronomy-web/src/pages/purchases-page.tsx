import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useSearchParams } from "react-router-dom";
import type {
  BootstrapDto,
  ProductDto,
  PurchaseDto,
} from "@gastronomy/contracts";
import { PurchaseWorkspace } from "./purchase-workspace";
import { filterPurchases, summarizePurchases, type PurchaseStatusFilter } from "./purchase-history";
import { Plus, Trash } from "@phosphor-icons/react";
import {
  Button,
  Field,
  Input,
  Select,
} from "@gastronomy/ui";
import { useApiMutation } from "../api";
import {
  OperationDialog,
  OperationFooter,
  OperationGrid,
  OperationIdentity,
  OperationMetric,
  OperationNote,
  OperationSection,
} from "../components/operation-dialog";
import {
  formatMoney,
  humanError,
  normalizeSearch,
  parseMoneyInput,
  parseStockInput,
} from "../lib";

const PRODUCT_OPTION_LIMIT = 100;
const HISTORY_PAGE_SIZE = 50;
const purchaseDateFormatter = new Intl.DateTimeFormat("es-AR");

type IndexedProduct = {
  product: ProductDto;
  searchText: string;
};

type PurchaseDraftLine = {
  productId: string;
  quantity: string;
  cost: string;
};

function buildSelectProducts(
  filtered: readonly IndexedProduct[],
  filteredIds: ReadonlySet<string>,
  byId: ReadonlyMap<string, IndexedProduct>,
  selectedId: string,
): readonly IndexedProduct[] {
  if (!selectedId || filteredIds.has(selectedId)) return filtered;
  const selected = byId.get(selectedId);
  return selected ? [selected, ...filtered] : filtered;
}

const PurchaseLineRow = memo(function PurchaseLineRow({
  index,
  line,
  canRemove,
  filteredProducts,
  filteredProductIds,
  eligibleProductsById,
  onUpdate,
  onRemove,
}: {
  index: number;
  line: PurchaseDraftLine;
  canRemove: boolean;
  filteredProducts: readonly IndexedProduct[];
  filteredProductIds: ReadonlySet<string>;
  eligibleProductsById: ReadonlyMap<string, IndexedProduct>;
  onUpdate: (
    index: number,
    field: keyof PurchaseDraftLine,
    value: string,
  ) => void;
  onRemove: (index: number) => void;
}) {
  const selectOptions = useMemo(
    () =>
      buildSelectProducts(
        filteredProducts,
        filteredProductIds,
        eligibleProductsById,
        line.productId,
      ).map(({ product }) => (
        <option key={product.id} value={product.id}>
          {product.name}
        </option>
      )),
    [filteredProducts, filteredProductIds, eligibleProductsById, line.productId],
  );

  return (
    <div className="grid items-end gap-2 sm:grid-cols-[minmax(180px,1fr)_120px_130px_40px]">
      <Field label={index === 0 ? "Producto" : ""}>
        <Select
          value={line.productId}
          onChange={(e) => onUpdate(index, "productId", e.target.value)}
        >
          <option value="">Seleccionar…</option>
          {selectOptions}
        </Select>
      </Field>
      <Field label={index === 0 ? "Cantidad" : ""}>
        <Input
          inputMode="decimal"
          value={line.quantity}
          onChange={(e) => onUpdate(index, "quantity", e.target.value)}
          placeholder="0"
        />
      </Field>
      <Field label={index === 0 ? "Costo unit." : ""}>
        <Input
          inputMode="decimal"
          value={line.cost}
          onChange={(e) => onUpdate(index, "cost", e.target.value)}
          placeholder="$0"
        />
      </Field>
      <button
        type="button"
        className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
        onClick={() => onRemove(index)}
        disabled={!canRemove}
        aria-label="Quitar línea"
      >
        <Trash size={16} />
      </button>
    </div>
  );
});

export function PurchasesPage({ data }: { data: BootstrapDto }) {
  const canCorrectPurchases =
    data.currentUser.permissions.includes("purchases.manage") ||
    data.currentUser.permissions.includes("*");
  const [open, setOpen] = useState(false);
  const [costing, setCosting] = useState<PurchaseDto | null>(null);
  const [costItemId, setCostItemId] = useState("");
  const [costValue, setCostValue] = useState("");
  const [costReason, setCostReason] = useState("");
  const [costPin, setCostPin] = useState("");
  const [costError, setCostError] = useState<string | null>(null);
  const [costSource, setCostSource] = useState<string | null>(null);
  const costReceipt = useRef<{ fingerprint: string; key: string } | null>(null);
  const [quantityCorrection, setQuantityCorrection] =
    useState<PurchaseDto | null>(null);
  const [quantityItemId, setQuantityItemId] = useState("");
  const [quantityValue, setQuantityValue] = useState("");
  const [quantityReason, setQuantityReason] = useState("");
  const [quantityPin, setQuantityPin] = useState("");
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const quantityReceipt = useRef<{ fingerprint: string; key: string } | null>(
    null,
  );
  const [correcting, setCorrecting] = useState<PurchaseDto | null>(null);
  const [correctionSupplier, setCorrectionSupplier] = useState("");
  const [correctionInvoice, setCorrectionInvoice] = useState("");
  const [correctionNotes, setCorrectionNotes] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionPin, setCorrectionPin] = useState("");
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const correctionReceipt = useRef<{ fingerprint: string; key: string } | null>(
    null,
  );
  const [supplier, setSupplier] = useState("");
  const [invoice, setInvoice] = useState("");
  const [notes, setNotes] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<PurchaseDraftLine[]>([
    { productId: "", quantity: "", cost: "" },
  ]);
  const [productFilter, setProductFilter] = useState("");
  const [history, setHistory] = useState<PurchaseDto[]>([]);
  const [visibleHistoryLimit, setVisibleHistoryLimit] =
    useState(HISTORY_PAGE_SIZE);
  const [params, setParams] = useSearchParams();
  const selectPurchase = (id: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("ver", id);
        return next;
      },
      { replace: true },
    );
  const linkedPurchase = params.get("ver");
  const [supplierSearch, setSupplierSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<PurchaseStatusFilter>("");
  const matches = useMemo(
    () => filterPurchases(history, supplierSearch, statusFilter),
    [history, supplierSearch, statusFilter],
  );
  const linkedIndex = linkedPurchase
    ? matches.findIndex((p) => p.id === linkedPurchase)
    : -1;
  const effectiveHistoryLimit =
    linkedIndex >= visibleHistoryLimit ? linkedIndex + 1 : visibleHistoryLimit;
  const visibleHistory = useMemo(
    () => matches.slice(0, effectiveHistoryLimit),
    [matches, effectiveHistoryLimit],
  );
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [documentAction, setDocumentAction] = useState<{ purchase: PurchaseDto; itemId?: string } | null>(null);
  const [documentActionProductId, setDocumentActionProductId] = useState("");
  const [documentActionProductFilter, setDocumentActionProductFilter] = useState("");
  const [documentActionReason, setDocumentActionReason] = useState("");
  const [documentActionPin, setDocumentActionPin] = useState("");
  const [documentActionError, setDocumentActionError] = useState<string | null>(null);
  const [documentActionPending, setDocumentActionPending] = useState(false);
  const documentActionReceipt = useRef<{ fingerprint: string; key: string } | null>(null);
  const openDocumentAction = (purchase: PurchaseDto, itemId?: string) => {
    setDocumentAction({ purchase, itemId }); setDocumentActionProductId("");
    setDocumentActionProductFilter("");
    setDocumentActionReason(""); setDocumentActionPin(""); setDocumentActionError(null); documentActionReceipt.current = null;
  };
  const submitDocumentAction = async (event: FormEvent) => {
    event.preventDefault();
    if (!documentAction) return;
    const { purchase, itemId } = documentAction;
    const reason = documentActionReason.trim();
    if (!reason || !documentActionPin.trim() || (itemId && !documentActionProductId)) {
      setDocumentActionError("Completá el motivo, el PIN y el producto corregido si corresponde."); return;
    }
    const payload = itemId
      ? { purchaseId: purchase.id, purchaseItemId: itemId, expectedRevision: purchase.revision ?? 0, productId: documentActionProductId, reason, authorizerPin: documentActionPin }
      : { purchaseId: purchase.id, expectedRevision: purchase.revision ?? 0, reason, authorizerPin: documentActionPin };
    const fingerprint = JSON.stringify({ kind: itemId ? "product" : "cancel", payload });
    if (documentActionReceipt.current?.fingerprint !== fingerprint)
      documentActionReceipt.current = { fingerprint, key: crypto.randomUUID() };
    setDocumentActionPending(true);
    try {
      if (itemId)
        await window.gastronomy.correctPurchaseItemProduct({ ...payload, purchaseItemId: itemId, productId: documentActionProductId, idempotencyKey: documentActionReceipt.current.key });
      else await window.gastronomy.cancelPurchase({ ...payload, idempotencyKey: documentActionReceipt.current.key });
      setHistory(await window.gastronomy.listPurchases()); setHistoryError(null);
      setDocumentAction(null); documentActionReceipt.current = null;
    } catch (value) {
      setDocumentActionError(humanError(value));
      try { setHistory(await window.gastronomy.listPurchases()); } catch { /* Keep the entered fields and original error. */ }
    } finally { setDocumentActionPending(false); }
  };

  useEffect(() => {
    let cancelled = false;
    setLoadingHistory(true);
    window.gastronomy
      .listPurchases()
      .then((purchases) => {
        if (!cancelled) setHistory(purchases);
      })
      .catch((value) => {
        if (!cancelled) setHistoryError(humanError(value));
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeProducts = useMemo<IndexedProduct[]>(
    () =>
      data.products
        .filter((p) => p.active)
        .map((product) => ({
          product,
          searchText: normalizeSearch(`${product.name} ${product.code ?? ""}`),
        })),
    [data.products],
  );
  const activeProductsById = useMemo(
    () => new Map(activeProducts.map((entry) => [entry.product.id, entry])),
    [activeProducts],
  );
  const eligibleProducts = useMemo(
    () => activeProducts.filter((entry) => !entry.product.comboDefinition),
    [activeProducts],
  );
  const eligibleProductsById = useMemo(
    () => new Map(eligibleProducts.map((entry) => [entry.product.id, entry])),
    [eligibleProducts],
  );
  const needsProductFilter = eligibleProducts.length > PRODUCT_OPTION_LIMIT;
  const filteredEligibleProducts = useMemo(() => {
    if (!needsProductFilter) return eligibleProducts;
    const query = normalizeSearch(productFilter);
    const matching = query
      ? eligibleProducts.filter((entry) => entry.searchText.includes(query))
      : eligibleProducts;
    return matching.slice(0, PRODUCT_OPTION_LIMIT);
  }, [eligibleProducts, needsProductFilter, productFilter]);
  const filteredEligibleProductIds = useMemo(
    () => new Set(filteredEligibleProducts.map((entry) => entry.product.id)),
    [filteredEligibleProducts],
  );

  const needsDocumentActionFilter =
    activeProducts.length > PRODUCT_OPTION_LIMIT;
  const filteredDocumentActionProducts = useMemo(() => {
    if (!needsDocumentActionFilter) return activeProducts;
    const query = normalizeSearch(documentActionProductFilter);
    const matching = query
      ? activeProducts.filter((entry) => entry.searchText.includes(query))
      : activeProducts;
    return matching.slice(0, PRODUCT_OPTION_LIMIT);
  }, [activeProducts, needsDocumentActionFilter, documentActionProductFilter]);
  const filteredDocumentActionProductIds = useMemo(
    () =>
      new Set(filteredDocumentActionProducts.map((entry) => entry.product.id)),
    [filteredDocumentActionProducts],
  );
  const documentActionSelectProducts = useMemo(
    () =>
      buildSelectProducts(
        filteredDocumentActionProducts,
        filteredDocumentActionProductIds,
        activeProductsById,
        documentActionProductId,
      ),
    [
      filteredDocumentActionProducts,
      filteredDocumentActionProductIds,
      activeProductsById,
      documentActionProductId,
    ],
  );

  const mutation = useApiMutation(
    (input: Parameters<typeof window.gastronomy.createPurchase>[0]) =>
      window.gastronomy.createPurchase(input),
    {
      onSuccess: (purchase) => {
        // Keep matching filters; don't hide the receipt we just registered.
        if (!filterPurchases([purchase], supplierSearch, statusFilter).length) {
          setSupplierSearch("");
          setStatusFilter("");
          setVisibleHistoryLimit(HISTORY_PAGE_SIZE);
        }
        selectPurchase(purchase.id);
        setOpen(false);
        setSupplier("");
        setInvoice("");
        setNotes("");
        setLines([{ productId: "", quantity: "", cost: "" }]);
        setProductFilter("");
        setPin("");
        setHistory((current) => [
          purchase,
          ...current.filter((item) => item.id !== purchase.id),
        ]);
      },
      onError: (value) => setError(humanError(value)),
    },
  );

  const total = lines.reduce(
    (sum, l) =>
      sum +
      Math.round(
        ((parseStockInput(l.quantity) || 0) * (parseMoneyInput(l.cost) || 0)) /
          1000,
      ),
    0,
  );

  const updateLine = useCallback(
    (i: number, k: keyof PurchaseDraftLine, v: string) =>
      setLines((ls) => ls.map((l, n) => (n === i ? { ...l, [k]: v } : l))),
    [],
  );
  const removeLine = useCallback(
    (i: number) =>
      setLines((ls) => (ls.length > 1 ? ls.filter((_, n) => n !== i) : ls)),
    [],
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (
      !supplier.trim() ||
      !pin.trim() ||
      lines.some(
        (l) =>
          !l.productId ||
          (parseStockInput(l.quantity) ?? 0) <= 0 ||
          parseMoneyInput(l.cost) == null,
      )
    ) {
      setError("Completá proveedor, PIN y todas las líneas.");
      return;
    }
    mutation.mutate({
      supplierName: supplier.trim(),
      invoiceNumber: invoice.trim() || null,
      notes: notes.trim() || null,
      authorizerPin: pin,
      items: lines.map((l) => ({
        productId: l.productId,
        quantityMinor: parseStockInput(l.quantity)!,
        unitCostMinor: parseMoneyInput(l.cost)!,
      })),
    });
  };

  const correction = useApiMutation(
    (input: Parameters<typeof window.gastronomy.correctPurchaseMetadata>[0]) =>
      window.gastronomy.correctPurchaseMetadata(input),
    {
      onSuccess: async (purchase) => {
        try {
          setHistory(await window.gastronomy.listPurchases());
          setHistoryError(null);
        } catch (value) {
          setHistory((current) =>
            current.map((item) =>
              item.id === purchase.id &&
              (item.revision ?? 0) <= (purchase.revision ?? 0)
                ? purchase
                : item,
            ),
          );
          setHistoryError(humanError(value));
        }
        setCorrecting(null);
        setCorrectionPin("");
        correctionReceipt.current = null;
      },
      onError: async (value) => {
        setCorrectionError(humanError(value));
        try {
          setHistory(await window.gastronomy.listPurchases());
        } catch {
          /* Keep entered fields and the original error. */
        }
      },
    },
  );
  const beginCorrection = (purchase: PurchaseDto) => {
    setCorrecting(purchase);
    setCorrectionSupplier(purchase.supplierName);
    setCorrectionInvoice(purchase.invoiceNumber ?? "");
    setCorrectionNotes(purchase.notes ?? "");
    setCorrectionReason("");
    setCorrectionPin("");
    setCorrectionError(null);
    correctionReceipt.current = null;
  };
  const submitCorrection = (event: FormEvent) => {
    event.preventDefault();
    if (!correcting || correction.isPending) return;
    setCorrectionError(null);
    if (
      !correctionSupplier.trim() ||
      !correctionReason.trim() ||
      !correctionPin.trim()
    ) {
      setCorrectionError("Completá proveedor, motivo y PIN autorizador.");
      return;
    }
    const input = {
      purchaseId: correcting.id,
      expectedRevision: correcting.revision ?? 0,
      supplierName: correctionSupplier.trim(),
      invoiceNumber: correctionInvoice.trim() || null,
      notes: correctionNotes.trim() || null,
      reason: correctionReason.trim(),
      authorizerPin: correctionPin,
    };
    const fingerprint = JSON.stringify(input);
    if (correctionReceipt.current?.fingerprint !== fingerprint)
      correctionReceipt.current = { fingerprint, key: crypto.randomUUID() };
    correction.mutate({
      ...input,
      idempotencyKey: correctionReceipt.current.key,
    });
  };

  const costItem = costing?.items.find((item) => item.id === costItemId);
  useEffect(() => {
    setCostSource(null);
    if (!costItem) return;
    let cancelled = false;
    window.gastronomy
      .getFinanceProductCosts()
      .then((rows) => {
        if (!cancelled)
          setCostSource(
            rows.find((row) => row.productId === costItem.productId)?.source ??
              null,
          );
      })
      .catch(() => {
        /* Reference context is optional; purchase permission alone can correct. */
      });
    return () => {
      cancelled = true;
    };
  }, [costItem?.productId, costing?.id]);
  const costMutation = useApiMutation(
    (input: Parameters<typeof window.gastronomy.correctPurchaseItemCost>[0]) =>
      window.gastronomy.correctPurchaseItemCost(input),
    {
      onSuccess: async () => {
        try {
          setHistory(await window.gastronomy.listPurchases());
          setHistoryError(null);
        } catch (value) {
          setHistoryError(humanError(value));
        }
        setCosting(null);
        setCostPin("");
        costReceipt.current = null;
      },
      onError: async (value) => {
        setCostError(humanError(value));
        try {
          setHistory(await window.gastronomy.listPurchases());
        } catch {
          /* Keep fields and original error. */
        }
      },
    },
  );
  const chooseCostItem = (purchase: PurchaseDto, id: string) => {
    setCostItemId(id);
    const item = purchase.items.find((row) => row.id === id);
    setCostValue(
      item
        ? String((item.effectiveUnitCostMinor ?? item.unitCostMinor) / 100)
        : "",
    );
    setCostError(null);
  };
  const beginCostCorrection = (purchase: PurchaseDto) => {
    setCosting(purchase);
    chooseCostItem(purchase, purchase.items[0]?.id ?? "");
    setCostReason("");
    setCostPin("");
    setCostError(null);
    costReceipt.current = null;
  };
  const parsedCost = parseMoneyInput(costValue);
  let proposedLine: number | null = null,
    proposedTotal: number | null = null;
  if (
    costItem &&
    costing &&
    parsedCost != null &&
    Number.isSafeInteger(parsedCost) &&
    parsedCost >= 0 &&
    Number.isSafeInteger(costItem.effectiveQuantityMinor ?? costItem.quantityMinor) &&
    (costItem.effectiveQuantityMinor ?? costItem.quantityMinor) > 0
  ) {
    const quantity = costItem.effectiveQuantityMinor ?? costItem.quantityMinor;
    const line = (BigInt(quantity) * BigInt(parsedCost) + 500n) / 1000n;
    const sum =
      BigInt(costing.effectiveTotalMinor ?? costing.totalMinor) -
      BigInt(costItem.effectiveLineTotalMinor ?? costItem.lineTotalMinor) +
      line;
    if (
      line <= BigInt(Number.MAX_SAFE_INTEGER) &&
      sum <= BigInt(Number.MAX_SAFE_INTEGER)
    ) {
      proposedLine = Number(line);
      proposedTotal = Number(sum);
    }
  }
  const submitCost = (event: FormEvent) => {
    event.preventDefault();
    if (!costing || !costItem || costMutation.isPending) return;
    setCostError(null);
    if (
      parsedCost == null ||
      proposedLine == null ||
      proposedTotal == null ||
      !costReason.trim() ||
      !costPin.trim()
    ) {
      setCostError("Completá un costo válido, motivo y PIN autorizador.");
      return;
    }
    if (
      parsedCost === (costItem.effectiveUnitCostMinor ?? costItem.unitCostMinor)
    ) {
      setCostError("El costo ya tiene ese valor.");
      return;
    }
    const input = {
      purchaseId: costing.id,
      purchaseItemId: costItem.id,
      expectedRevision: costing.revision ?? 0,
      unitCostMinor: parsedCost,
      reason: costReason.trim(),
      authorizerPin: costPin,
    };
    const fingerprint = JSON.stringify(input);
    if (costReceipt.current?.fingerprint !== fingerprint)
      costReceipt.current = { fingerprint, key: crypto.randomUUID() };
    costMutation.mutate({ ...input, idempotencyKey: costReceipt.current.key });
  };
  const newerPurchase =
    costItem &&
    costing &&
    history.some(
      (p) =>
        p.id !== costing.id &&
        p.createdAt > costing.createdAt &&
        p.items.some((i) => i.productId === costItem.productId),
    );
  const { historicCost, cancelled } = useMemo(() => summarizePurchases(history), [history]);

  const quantityItem = quantityCorrection?.items.find(
    (item) => item.id === quantityItemId,
  );
  const chooseQuantityItem = (purchase: PurchaseDto, id: string) => {
    const item = purchase.items.find((row) => row.id === id);
    setQuantityItemId(id);
    setQuantityValue(
      item
        ? String((item.effectiveQuantityMinor ?? item.quantityMinor) / 1000)
        : "",
    );
    setQuantityError(null);
  };
  const beginQuantityCorrection = (purchase: PurchaseDto) => {
    setQuantityCorrection(purchase);
    chooseQuantityItem(purchase, purchase.items[0]?.id ?? "");
    setQuantityReason("");
    setQuantityPin("");
    setQuantityError(null);
    quantityReceipt.current = null;
  };
  const parsedQuantity = parseStockInput(quantityValue);
  let proposedQuantityLine: number | null = null,
    proposedQuantityTotal: number | null = null;
  if (
    quantityItem &&
    quantityCorrection &&
    parsedQuantity != null &&
    Number.isSafeInteger(parsedQuantity) &&
    parsedQuantity > 0 &&
    Number.isSafeInteger(
      quantityItem.effectiveUnitCostMinor ?? quantityItem.unitCostMinor,
    )
  ) {
    const line =
      (BigInt(parsedQuantity) *
        BigInt(
          quantityItem.effectiveUnitCostMinor ?? quantityItem.unitCostMinor,
        ) +
        500n) /
      1000n;
    const sum =
      BigInt(quantityCorrection.effectiveTotalMinor ?? quantityCorrection.totalMinor) -
      BigInt(
        quantityItem.effectiveLineTotalMinor ?? quantityItem.lineTotalMinor,
      ) +
      line;
    if (
      line <= BigInt(Number.MAX_SAFE_INTEGER) &&
      sum >= 0n &&
      sum <= BigInt(Number.MAX_SAFE_INTEGER)
    ) {
      proposedQuantityLine = Number(line);
      proposedQuantityTotal = Number(sum);
    }
  }
  const quantityMutation = useApiMutation(
    (input: Parameters<typeof window.gastronomy.correctPurchaseItemQuantity>[0]) =>
      window.gastronomy.correctPurchaseItemQuantity(input),
    {
      onSuccess: async (purchase) => {
        try {
          setHistory(await window.gastronomy.listPurchases());
          setHistoryError(null);
        } catch (value) {
          setHistory((current) =>
            current.map((item) => (item.id === purchase.id && (item.revision ?? 0) <= (purchase.revision ?? 0) ? purchase : item)),
          );
          setHistoryError(humanError(value));
        }
        setQuantityCorrection(null);
        setQuantityPin("");
        quantityReceipt.current = null;
      },
      onError: async (value) => {
        setQuantityError(humanError(value));
        try {
          setHistory(await window.gastronomy.listPurchases());
        } catch {
          /* Keep fields and the original error. */
        }
      },
    },
  );
  const submitQuantityCorrection = (event: FormEvent) => {
    event.preventDefault();
    if (!quantityCorrection || !quantityItem || quantityMutation.isPending) return;
    setQuantityError(null);
    if (
      parsedQuantity == null ||
      parsedQuantity <= 0 ||
      proposedQuantityLine == null ||
      proposedQuantityTotal == null ||
      !quantityReason.trim() ||
      !quantityPin.trim()
    ) {
      setQuantityError("Completá una cantidad positiva válida, motivo y PIN autorizador.");
      return;
    }
    if (
      parsedQuantity ===
      (quantityItem.effectiveQuantityMinor ?? quantityItem.quantityMinor)
    ) {
      setQuantityError("La cantidad ya tiene ese valor.");
      return;
    }
    const input = {
      purchaseId: quantityCorrection.id,
      purchaseItemId: quantityItem.id,
      expectedRevision: quantityCorrection.revision ?? 0,
      quantityMinor: parsedQuantity,
      reason: quantityReason.trim(),
      authorizerPin: quantityPin,
    };
    const fingerprint = JSON.stringify(input);
    if (quantityReceipt.current?.fingerprint !== fingerprint)
      quantityReceipt.current = { fingerprint, key: crypto.randomUUID() };
    quantityMutation.mutate({
      ...input,
      idempotencyKey: quantityReceipt.current.key,
    });
  };

  return (
    <div className="panel-enter pur-page">
      <PurchaseWorkspace
        docs={visibleHistory}
        count={history.length}
        matched={matches.length}
        cancelled={cancelled}
        search={supplierSearch}
        statusFilter={statusFilter}
        changeSearch={(q) => {
          setSupplierSearch(q);
          setVisibleHistoryLimit(HISTORY_PAGE_SIZE);
        }}
        changeStatus={(s) => {
          setStatusFilter(s);
          setVisibleHistoryLimit(HISTORY_PAGE_SIZE);
        }}
        products={data.products.length}
        historicCost={historicCost}
        loading={loadingHistory}
        error={historyError}
        linked={linkedPurchase}
        select={selectPurchase}
        more={() =>
          setVisibleHistoryLimit(
            (current) =>
              Math.max(current, effectiveHistoryLimit) + HISTORY_PAGE_SIZE,
          )
        }
        create={() => setOpen(true)}
        canCorrect={canCorrectPurchases}
        correctData={beginCorrection}
        correctCost={beginCostCorrection}
        correctQuantity={beginQuantityCorrection}
        documentAction={openDocumentAction}
      />
      <OperationDialog
        open={costing !== null}
        onClose={() => setCosting(null)}
        closeDisabled={costMutation.isPending}
        title="Corregir costo de compra"
        description="Los costos ya registrados en ventas se mantienen."
        width={780}
        area="Compras"
        crumb="Correcciones · Costo"
      >
        <form
          className="op-form grid gap-4"
          onSubmit={submitCost}
          aria-busy={costMutation.isPending}
        >
          <OperationSection title="Ingreso seleccionado">
            {costing && (
              <OperationIdentity
                name={costing.supplierName}
                detail={`${costing.invoiceNumber || "Sin comprobante"} · ${purchaseDateFormatter.format(new Date(costing.createdAt))} · Registrado por ${costing.createdByUserName}`}
                badge={
                  costing.items.length === 1
                    ? "1 artículo"
                    : `${costing.items.length} artículos`
                }
              />
            )}
            <OperationGrid columns={2}>
              <Field label="Producto de la compra">
                <Select
                  value={costItemId}
                  disabled={costMutation.isPending}
                  onChange={(e) => costing && chooseCostItem(costing, e.target.value)}
                >
                  {costing?.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.productName}
                    </option>
                  ))}
                </Select>
              </Field>
              {costItem && (
                <OperationMetric
                  label="Cantidad registrada"
                  value={`${((costItem.effectiveQuantityMinor ?? costItem.quantityMinor) / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 })} unidades`}
                  hint={
                    costItem.effectiveQuantityMinor !== undefined
                      ? `Original: ${(costItem.quantityMinor / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 })}`
                      : undefined
                  }
                />
              )}
            </OperationGrid>
          </OperationSection>
          <OperationSection title="Costo y efecto en el ingreso">
            <OperationGrid columns={3}>
              {costItem && (
                <OperationMetric
                  label="Costo vigente por unidad"
                  value={formatMoney(
                    costItem.effectiveUnitCostMinor ?? costItem.unitCostMinor,
                  )}
                  hint={`Costo original: ${formatMoney(costItem.unitCostMinor)}`}
                />
              )}
              <Field label="Costo unitario correcto">
                <Input
                  inputMode="decimal"
                  disabled={costMutation.isPending}
                  value={costValue}
                  onChange={(e) => setCostValue(e.target.value)}
                />
              </Field>
              <OperationMetric
                label="Importe corregido del ingreso"
                value={proposedTotal == null ? "—" : formatMoney(proposedTotal)}
                hint={`Importe de la línea: ${proposedLine == null ? "—" : formatMoney(proposedLine)}`}
                tone="positive"
              />
            </OperationGrid>
            <OperationNote>
              {costSource === "MANUAL"
                ? "El producto tiene un costo manual; no se cambiará."
                : costSource === "RECIPE"
                  ? "El costo del producto se calcula con su receta de ingredientes."
                  : newerPurchase
                    ? "Hay una compra más nueva: el costo vigente del producto se conserva."
                    : "El costo vigente respeta las compras más recientes y cualquier costo manual."}
            </OperationNote>
          </OperationSection>
          <OperationSection title="Autorización">
            <OperationGrid columns={2}>
              <Field label="Motivo">
                <Input
                  maxLength={500}
                  disabled={costMutation.isPending}
                  value={costReason}
                  onChange={(e) => setCostReason(e.target.value)}
                />
              </Field>
              <Field
                label="PIN autorizador"
                hint="Código de usuario autorizado para gestionar compras."
              >
                <Input
                  aria-label="PIN autorizador"
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  disabled={costMutation.isPending}
                  value={costPin}
                  onChange={(e) => setCostPin(e.target.value.replace(/\D/g, ""))}
                />
              </Field>
            </OperationGrid>
          </OperationSection>
          {costError && (
            <p role="alert" className="text-sm font-semibold text-rose-700">
              {costError}
            </p>
          )}
          <OperationFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={costMutation.isPending}
              onClick={() => setCosting(null)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={costMutation.isPending}>
              {costMutation.isPending ? "Guardando…" : "Guardar costo"}
            </Button>
          </OperationFooter>
        </form>
      </OperationDialog>

      <OperationDialog
        open={quantityCorrection !== null}
        onClose={() => setQuantityCorrection(null)}
        closeDisabled={quantityMutation.isPending}
        title="Corregir cantidad de compra"
        description="Corrige la compra registrada. Las existencias actuales no se modifican."
        width={780}
        area="Compras"
        crumb="Correcciones · Cantidad"
      >
        <form
          className="op-form grid gap-4"
          onSubmit={submitQuantityCorrection}
          aria-busy={quantityMutation.isPending}
        >
          <OperationSection title="Ingreso seleccionado">
            {quantityCorrection && (
              <OperationIdentity
                name={quantityCorrection.supplierName}
                detail={`${quantityCorrection.invoiceNumber || "Sin comprobante"} · ${purchaseDateFormatter.format(new Date(quantityCorrection.createdAt))} · Registrado por ${quantityCorrection.createdByUserName}`}
                badge={
                  quantityCorrection.items.length === 1
                    ? "1 artículo"
                    : `${quantityCorrection.items.length} artículos`
                }
              />
            )}
            <OperationGrid columns={2}>
              <Field label="Producto de la compra">
                <Select
                  aria-label="Producto de la compra"
                  value={quantityItemId}
                  disabled={quantityMutation.isPending}
                  onChange={(event) =>
                    quantityCorrection &&
                    chooseQuantityItem(quantityCorrection, event.target.value)
                  }
                >
                  {quantityCorrection?.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.productName}
                    </option>
                  ))}
                </Select>
              </Field>
              {quantityItem && (
                <OperationMetric
                  label="Costo unitario efectivo"
                  value={formatMoney(
                    quantityItem.effectiveUnitCostMinor ?? quantityItem.unitCostMinor,
                  )}
                />
              )}
            </OperationGrid>
          </OperationSection>
          <OperationSection title="Cantidad y total efectivo">
            <OperationGrid columns={3}>
              {quantityItem && (
                <OperationMetric
                  label="Cantidad vigente"
                  value={`${((quantityItem.effectiveQuantityMinor ?? quantityItem.quantityMinor) / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 })} unidades`}
                  hint={`Cantidad original: ${(quantityItem.quantityMinor / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 })}`}
                />
              )}
              <Field label="Cantidad correcta">
                <Input
                  inputMode="decimal"
                  disabled={quantityMutation.isPending}
                  value={quantityValue}
                  onChange={(event) => setQuantityValue(event.target.value)}
                />
              </Field>
              <OperationMetric
                label="Importe efectivo del ingreso"
                value={
                  proposedQuantityTotal == null ? "—" : formatMoney(proposedQuantityTotal)
                }
                hint={`Importe efectivo de la línea: ${proposedQuantityLine == null ? "—" : formatMoney(proposedQuantityLine)}`}
                tone="positive"
              />
            </OperationGrid>
          </OperationSection>
          <OperationNote>
            La corrección actualiza la cantidad documental de la compra; no mueve las
            existencias actuales ni reescribe ventas anteriores.
          </OperationNote>
          <OperationSection title="Autorización">
            <OperationGrid columns={2}>
              <Field label="Motivo">
                <Input
                  maxLength={500}
                  disabled={quantityMutation.isPending}
                  value={quantityReason}
                  onChange={(event) => setQuantityReason(event.target.value)}
                />
              </Field>
              <Field
                label="PIN autorizador"
                hint="Código de usuario autorizado para gestionar compras."
              >
                <Input
                  aria-label="PIN autorizador"
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  disabled={quantityMutation.isPending}
                  value={quantityPin}
                  onChange={(event) =>
                    setQuantityPin(event.target.value.replace(/\D/g, ""))
                  }
                />
              </Field>
            </OperationGrid>
          </OperationSection>
          {quantityError && (
            <p role="alert" className="text-sm font-semibold text-rose-700">
              {quantityError}
            </p>
          )}
          <OperationFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={quantityMutation.isPending}
              onClick={() => setQuantityCorrection(null)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={quantityMutation.isPending}>
              {quantityMutation.isPending ? "Guardando…" : "Guardar cantidad"}
            </Button>
          </OperationFooter>
        </form>
      </OperationDialog>

      <OperationDialog
        open={correcting !== null}
        onClose={() => setCorrecting(null)}
        closeDisabled={correction.isPending}
        title="Corregir datos de compra"
        description="No cambia cantidades, costos ni stock."
        width={780}
        area="Compras"
        crumb="Correcciones · Datos del comprobante"
      >
        <form
          className="op-form grid gap-4"
          onSubmit={submitCorrection}
          aria-busy={correction.isPending}
        >
          {correcting && (
            <OperationIdentity
              name={correcting.supplierName}
              detail={`${correcting.invoiceNumber || "Sin comprobante"} · ${purchaseDateFormatter.format(new Date(correcting.createdAt))} · Registrado por ${correcting.createdByUserName}`}
              badge="Ingreso original"
            />
          )}
          {correcting && (
            <OperationSection title="Ingreso original">
              <OperationGrid columns={2}>
                <OperationMetric
                  label="Total original"
                  value={formatMoney(correcting.totalMinor)}
                  hint={`${correcting.items.length} ${correcting.items.length === 1 ? "artículo" : "artículos"}`}
                />
                <OperationNote>
                  {correcting.items.map((item) => (
                    <span key={item.id} className="block">
                      {(item.quantityMinor / 1000).toLocaleString("es-AR", {
                        maximumFractionDigits: 3,
                      })}{" "}
                      × {item.productName} · {formatMoney(item.unitCostMinor)} por unidad
                    </span>
                  ))}
                </OperationNote>
              </OperationGrid>
            </OperationSection>
          )}
          <OperationSection title="Datos del comprobante">
            <OperationGrid columns={2}>
              <Field label="Proveedor">
                <Input
                  disabled={correction.isPending}
                  maxLength={160}
                  value={correctionSupplier}
                  onChange={(e) => setCorrectionSupplier(e.target.value)}
                />
              </Field>
              <Field label="Comprobante">
                <Input
                  disabled={correction.isPending}
                  maxLength={160}
                  value={correctionInvoice}
                  onChange={(e) => setCorrectionInvoice(e.target.value)}
                />
              </Field>
              <Field label="Notas">
                <Input
                  disabled={correction.isPending}
                  maxLength={1000}
                  value={correctionNotes}
                  onChange={(e) => setCorrectionNotes(e.target.value)}
                />
              </Field>
            </OperationGrid>
          </OperationSection>
          <OperationNote>
            Esta corrección solo actualiza los datos del documento; no cambia cantidades,
            costos ni existencias.
          </OperationNote>
          <OperationSection title="Autorización">
            <OperationGrid columns={2}>
              <Field label="Motivo">
                <Input
                  disabled={correction.isPending}
                  maxLength={500}
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                />
              </Field>
              <Field
                label="PIN autorizador"
                hint="Código de usuario autorizado para gestionar compras."
              >
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  disabled={correction.isPending}
                  aria-label="PIN autorizador"
                  value={correctionPin}
                  onChange={(e) => setCorrectionPin(e.target.value.replace(/\D/g, ""))}
                />
              </Field>
            </OperationGrid>
          </OperationSection>
          {correctionError && (
            <p role="alert" className="text-sm font-semibold text-rose-700">
              {correctionError}
            </p>
          )}
          <OperationFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={correction.isPending}
              onClick={() => setCorrecting(null)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={correction.isPending}>
              {correction.isPending ? "Guardando…" : "Guardar cambios"}
            </Button>
          </OperationFooter>
        </form>
      </OperationDialog>

      <OperationDialog
        open={open}
        onClose={() => setOpen(false)}
        closeDisabled={mutation.isPending}
        width={860}
        title="Registrar ingreso"
        description="El stock y costo de los artículos se actualizarán al confirmar el ingreso."
        area="Compras"
        crumb="Recepción de mercadería"
      >
        <form
          className="op-form grid gap-4"
          onSubmit={submit}
          aria-busy={mutation.isPending}
        >
          <OperationSection title="Datos de recepción">
            <OperationGrid columns={2}>
              <Field label="Proveedor">
                <Input
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  autoFocus
                  placeholder="Nombre o razón social"
                />
              </Field>
              <Field label="Comprobante">
                <Input
                  value={invoice}
                  onChange={(e) => setInvoice(e.target.value)}
                  placeholder="Ej. Factura A-0001-00001234"
                />
              </Field>
              <Field label="Notas">
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Observaciones o detalle adicional (opcional)"
                />
              </Field>
            </OperationGrid>
          </OperationSection>

          <OperationSection
            title="Líneas del ingreso"
            aside={`${lines.length} ${lines.length === 1 ? "línea" : "líneas"}`}
          >
            <div className="space-y-2">
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/50 p-3">
                {needsProductFilter && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Input
                      aria-label="Filtrar producto del ingreso"
                      placeholder="Buscar producto por nombre o código…"
                      value={productFilter}
                      onChange={(e) => setProductFilter(e.target.value)}
                      className="h-9 max-w-sm"
                    />
                    <span className="text-xs text-slate-600">
                      Mostrando hasta {PRODUCT_OPTION_LIMIT} de {eligibleProducts.length}{" "}
                      productos
                    </span>
                  </div>
                )}
                {lines.map((l, i) => (
                  <PurchaseLineRow
                    key={i}
                    index={i}
                    line={l}
                    canRemove={lines.length > 1}
                    filteredProducts={filteredEligibleProducts}
                    filteredProductIds={filteredEligibleProductIds}
                    eligibleProductsById={eligibleProductsById}
                    onUpdate={updateLine}
                    onRemove={removeLine}
                  />
                ))}
                <div className="pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    className="gap-1.5"
                    onClick={() =>
                      setLines((ls) => [...ls, { productId: "", quantity: "", cost: "" }])
                    }
                  >
                    <Plus size={15} weight="bold" /> Agregar línea
                  </Button>
                </div>
              </div>
            </div>
          </OperationSection>

          <OperationSection title="Resumen">
            <OperationGrid columns={2}>
              <OperationMetric
                label="Artículos"
                value={`${lines.length} ${lines.length === 1 ? "línea" : "líneas"}`}
                hint={`${lines.reduce((sum, line) => sum + (parseStockInput(line.quantity) || 0), 0) / 1000} unidades`}
              />
              <OperationMetric
                label="Total del ingreso"
                value={formatMoney(total)}
                hint="Según cantidades y costos"
                tone="positive"
              />
            </OperationGrid>
          </OperationSection>

          <OperationSection title="Autorización">
            <OperationGrid columns={2}>
              <Field
                label="PIN autorizador"
                hint="Código numérico de usuario autorizado para registrar compras."
              >
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  placeholder="••••"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                />
              </Field>
            </OperationGrid>
          </OperationSection>

          {error && (
            <p role="alert" className="text-xs font-semibold text-rose-600">
              {error}
            </p>
          )}

          <OperationFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setOpen(false)}
              disabled={mutation.isPending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Guardando…" : "Confirmar ingreso"}
            </Button>
          </OperationFooter>
        </form>
      </OperationDialog>
      <OperationDialog
        open={documentAction !== null}
        onClose={() => {
          if (!documentActionPending) setDocumentAction(null);
        }}
        closeDisabled={documentActionPending}
        title={documentAction?.itemId ? "Corregir producto de compra" : "Anular compra"}
        description={
          documentAction?.itemId
            ? "Sólo cambia la referencia documental futura; no mueve existencias ni revalúa ventas anteriores."
            : "Se excluye del total de compras y de costos de referencia nuevos. No modifica stock ni caja."
        }
        width={760}
        area="Compras"
        crumb={
          documentAction?.itemId
            ? "Correcciones · Referencia documental"
            : "Correcciones · Confirmación"
        }
      >
        {documentAction && (
          <form
            className="op-form grid gap-4"
            onSubmit={submitDocumentAction}
            aria-busy={documentActionPending}
          >
            <OperationIdentity
              name={documentAction.purchase.supplierName}
              detail={`${documentAction.purchase.invoiceNumber || "Sin comprobante"} · ${purchaseDateFormatter.format(new Date(documentAction.purchase.createdAt))} · ${documentAction.purchase.items.length} ${documentAction.purchase.items.length === 1 ? "artículo" : "artículos"}`}
              badge={documentAction.itemId ? "Referencia original" : "Vigente"}
            />
            <OperationSection
              title={documentAction.itemId ? "Línea del ingreso" : "Ingreso que se anulará"}
            >
              <OperationGrid columns={2}>
                {documentAction.itemId ? (
                  <>
                    <OperationMetric
                      label="Producto original"
                      value={
                        documentAction.purchase.items.find(
                          (item) => item.id === documentAction.itemId,
                        )?.productName ?? "—"
                      }
                    />
                    <OperationMetric
                      label="Producto vigente"
                      value={
                        documentActionProductId
                          ? (activeProductsById.get(documentActionProductId)?.product
                              .name ?? "—")
                          : "Elegí el producto corregido"
                      }
                    />
                  </>
                ) : (
                  <>
                    <OperationMetric
                      label="Importe vigente"
                      value={formatMoney(
                        documentAction.purchase.effectiveTotalMinor ??
                          documentAction.purchase.totalMinor,
                      )}
                      hint="Se excluye del total de compras"
                      tone="warning"
                    />
                    <OperationMetric label="Estado" value="Vigente" />
                  </>
                )}
              </OperationGrid>
            </OperationSection>
            {documentAction.itemId && (
              <>
                <OperationSection title="Referencia documental corregida">
                  {needsDocumentActionFilter && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Input
                        aria-label="Buscar producto vigente"
                        placeholder="Buscar producto por nombre o código…"
                        value={documentActionProductFilter}
                        onChange={(event) =>
                          setDocumentActionProductFilter(event.target.value)
                        }
                        className="h-9 max-w-sm"
                      />
                      <span className="text-xs text-slate-600">
                        Mostrando hasta {PRODUCT_OPTION_LIMIT} de {activeProducts.length}{" "}
                        productos
                      </span>
                    </div>
                  )}
                  <Field label="Producto vigente">
                    <Select
                      value={documentActionProductId}
                      onChange={(event) => setDocumentActionProductId(event.target.value)}
                    >
                      <option value="">Elegir producto…</option>
                      {documentActionSelectProducts.map(({ product }) => (
                        <option key={product.id} value={product.id}>
                          {product.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </OperationSection>
              </>
            )}
            {!documentAction.itemId && (
              <OperationSection title="Qué cambia al anular">
                <OperationGrid columns={2}>
                  <OperationMetric
                    label="Total de compras"
                    value={`Se excluyen ${formatMoney(documentAction.purchase.effectiveTotalMinor ?? documentAction.purchase.totalMinor)}`}
                  />
                  <OperationMetric
                    label="Costo de referencia futuro"
                    value="Esta compra deja de contar"
                  />
                  <OperationMetric
                    label="Stock, ventas previas y caja"
                    value="Sin cambios"
                  />
                </OperationGrid>
              </OperationSection>
            )}
            <OperationNote tone={documentAction.itemId ? "info" : "warning"}>
              {documentAction.itemId
                ? "La línea original permanece intacta para auditoría. El producto vigente se usará únicamente como referencia documental futura."
                : "La compra original y su historial se conservan para auditoría. Existencias, ventas, costo de ventas y caja permanecen intactos."}
            </OperationNote>
            <OperationSection title="Autorización">
              <OperationGrid columns={2}>
                <Field
                  label="Motivo"
                  hint="Quedará registrado en el historial de auditoría."
                >
                  <Input
                    value={documentActionReason}
                    maxLength={500}
                    onChange={(event) => setDocumentActionReason(event.target.value)}
                  />
                </Field>
                <Field label="PIN autorizador">
                  <Input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={documentActionPin}
                    onChange={(event) =>
                      setDocumentActionPin(event.target.value.replace(/\D/g, ""))
                    }
                  />
                </Field>
              </OperationGrid>
            </OperationSection>
            {documentActionError && (
              <p role="alert" className="text-sm font-semibold text-rose-700">
                {documentActionError}
              </p>
            )}
            <OperationFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={documentActionPending}
                onClick={() => setDocumentAction(null)}
              >
                Volver
              </Button>
              <Button type="submit" disabled={documentActionPending}>
                {documentActionPending
                  ? "Guardando…"
                  : documentAction.itemId
                    ? "Guardar corrección"
                    : "Anular compra"}
              </Button>
            </OperationFooter>
          </form>
        )}
      </OperationDialog>
    </div>
  );
}
