import "./catalog-workspace.css";
import "../components/onboarding-product-states.css";
import "./product-form.css";
import { CatalogOverview } from "./catalog-overview";
import { OperationDialog, OperationFooter, OperationGrid, OperationIdentity, OperationMetric, OperationNote, OperationSection } from "../components/operation-dialog";
import { ProductSummaryMetrics, ProductCostQuickAccess, InventoryLevelsScale } from "../components/product-form-summary";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type {
  AuditEntryDto,
  BootstrapDto,
  CategoryDto,
  HalfAndHalfAssignment,
  HalfAndHalfGroupDto,
  ProductDto,
  FinanceReportDto,
  PriceBookDto,
  PriceBooksDto,
} from "@gastronomy/contracts";
import {
  BookOpen,
  Leaf,
  Stack,
  Storefront,
  SquaresFour,
  UploadSimple,
  CaretDown,
  ClockCounterClockwise,
  Copy,
  Eye,
  EyeSlash,
  MagnifyingGlass,
  Package,
  PencilSimple,
  Plus,
  Trash,
  SelectionAll,
  SlidersHorizontal,
  X,
} from "@phosphor-icons/react";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  Select,
  cn,
  confirmPosAction,
} from "@gastronomy/ui";
import { useApiMutation } from "../api";
import { catalogOffsets, catalogWindow } from "./catalog-window";
import { ComboConfigModal } from "../components/combo-config-modal";
import { ProductKitchenFields } from "../components/product-kitchen-fields";
import { OperationReview } from "../components/operation-review";
import { CombosTable } from "../components/combos-table";
import { IngredientsPanel } from "../components/ingredients-panel";
import { ProductCostEditor } from "../components/product-cost-editor";
import { CatalogImportModal } from "../components/catalog-import-modal";
import { PriceBooksPanel } from "../components/price-books-panel";
import {
  hasInvalidCalculatedBookPrice,
  PriceBookPricingEditor,
} from "../components/price-book-pricing-editor";
import { applyBookAdjustment, calculateBookPrice } from "@gastronomy/domain";
import { convertProductImageToWebp } from "../product-image";
import {
  auditActionLabel,
  formatMoney,
  humanError,
  humanErrorMessage,
  moneyInputValue,
  parseMoneyInput,
  parsePriceInput,
  parseStockInput,
} from "../lib";
import {
  buildFilteredCatalogGroups,
  type CatalogFilters,
  type ProductCost,
} from "./catalog-filters";
import { SortHeader, useTableSort } from "../components/table-sort";

function moneyInput(amountMinor: number) {
  const [pesos, cents] = moneyInputValue(amountMinor).split(",");
  const grouped = pesos!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return cents ? `${grouped},${cents.replace(/0$/, "")}` : grouped;
}

function productDraftSnapshot(values: unknown[]) {
  return JSON.stringify(values);
}

export interface CatalogProductGroup {
  parent: ProductDto;
  variants: ProductDto[];
  hasMatchingVariant: boolean;
}

export function matchesProductQuery(
  product: ProductDto,
  query: string,
): boolean {
  if (!query.trim()) return true;
  const term = query.trim().toLocaleLowerCase();
  return `${product.code ?? ""} ${product.name} ${product.categoryName}`
    .toLocaleLowerCase()
    .includes(term);
}

export function buildCatalogProductGroups(
  products: ProductDto[],
  query = "",
): CatalogProductGroup[] {
  const allProductIds = new Set(products.map((p) => p.id));
  const variantsByParentId = new Map<string, ProductDto[]>();
  const baseProducts: ProductDto[] = [];

  for (const product of products) {
    if (product.parentProductId && allProductIds.has(product.parentProductId)) {
      const list = variantsByParentId.get(product.parentProductId) ?? [];
      list.push(product);
      variantsByParentId.set(product.parentProductId, list);
    } else {
      baseProducts.push(product);
    }
  }

  const q = query.trim().toLocaleLowerCase();
  const groups: CatalogProductGroup[] = [];

  for (const parent of baseProducts) {
    const allVariants = variantsByParentId.get(parent.id) ?? [];
    const parentMatches = matchesProductQuery(parent, q);
    const matchingVariants = q
      ? allVariants.filter((v) => matchesProductQuery(v, q))
      : allVariants;
    const hasMatchingVariant = Boolean(q) && matchingVariants.length > 0;

    if (!q || parentMatches || hasMatchingVariant) {
      const variantsToShow =
        !q || parentMatches ? allVariants : matchingVariants;
      groups.push({
        parent,
        variants: variantsToShow,
        hasMatchingVariant,
      });
    }
  }

  return groups;
}

function EditProductButton({ product, onEdit }: { product: ProductDto; onEdit(product: ProductDto): void }) {
  return (
    <button
      type="button"
      aria-label={`Editar ${product.name}`}
      onClick={() => onEdit(product)}
      className="focus-ring group relative inline-flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 focus-visible:border-brand-300 focus-visible:text-brand-700"
    >
      <PencilSimple size={17} aria-hidden="true" />
      <span aria-hidden="true" className="pointer-events-none invisible absolute right-full top-1/2 z-10 mr-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs font-semibold text-white shadow-sm group-hover:visible group-focus-visible:visible">
        {product.parentProductId ? "Editar variante" : "Editar producto"}
      </span>
    </button>
  );
}

export function CatalogPage({ data }: { data: BootstrapDto }) {
  const productSort = useTableSort();
  const modifierSort = useTableSort();
  const sortedModifiers = useMemo(
    () => modifierSort.rows(data.modifiers, {
      group: (row) => row.groupName,
      name: (row) => row.name,
      price: (row) => row.priceMinor,
      status: (row) => !row.active,
    }),
    [data.modifiers, modifierSort.rows],
  );
  const [query, setQuery] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<CatalogFilters["status"]>("all");
  const [stockFilter, setStockFilter] =
    useState<CatalogFilters["stock"]>("all");
  const canViewCosts =
    data.currentUser.permissions.includes("finance.view") ||
    data.currentUser.permissions.includes("*");
  const canManageCosts =
    data.currentUser.permissions.includes("finance.manage") ||
    data.currentUser.permissions.includes("*");
  const [productCosts, setProductCosts] = useState<
    FinanceReportDto["productCosts"]
  >([]);
  const [costLoading, setCostLoading] = useState(canViewCosts);
  const [costError, setCostError] = useState<string | null>(null);
  const [costReload, setCostReload] = useState(0);
  const costParam = searchParams.get("costo");
  const costFilterExtended: "all" | "with" | "without" =
    costParam === "sin" ? "without" : costParam === "con" ? "with" : "all";
  const costCatalogKey = useMemo(
    () => data.products.map((product) => product.id).join("\0"),
    [data.products],
  );
  useEffect(() => {
    if (!canViewCosts) return;
    let current = true;
    setCostLoading(true);
    window.gastronomy
      .getFinanceProductCosts()
      .then((costs) => {
        if (current) {
          setProductCosts(costs);
          setCostError(null);
        }
      })
      .catch((error) => {
        if (current) setCostError(humanError(error));
      })
      .finally(() => {
        if (current) setCostLoading(false);
      });
    return () => {
      current = false;
    };
  }, [canViewCosts, costReload, costCatalogKey, data.currentUser.id]);
  const [categoryQuery, setCategoryQuery] = useState("");
  const [comboQuery, setComboQuery] = useState("");
  const [tab, setTab] = useState<
    "PRODUCTS" | "CATEGORIES" | "MODIFIERS" | "COMBOS" | "INGREDIENTS" | "PRICE_BOOKS"
  >("PRODUCTS");
  const [priceBooks, setPriceBooks] = useState<PriceBooksDto | null>(null);
  const [priceBookDraftState, setPriceBookDraftState] = useState<"saving" | "dirty" | null>(null);
  const [priceBooksError, setPriceBooksError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    window.gastronomy.getPriceBooks().then((books) => { if (live) { setPriceBooks(books); setPriceBooksError(null); } }).catch((error) => { if (live) { setPriceBooks(null); setPriceBooksError(humanError(error)); } });
    return () => { live = false; };
  }, [data.currentUser.id]);
  useEffect(() => {
    if (costParam === "sin" || costParam === "con") setTab("PRODUCTS");
  }, [costParam]);
  const [productOpen, setProductOpen] = useState(false);
  const [catalogImportOpen, setCatalogImportOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryDto | null>(
    null,
  );
  const [deletingCategory, setDeletingCategory] = useState<CategoryDto | null>(
    null,
  );
  const [editingProduct, setEditingProduct] = useState<ProductDto | null>(null);
  const [duplicateSource, setDuplicateSource] = useState<ProductDto | null>(null);
  const [deletingProduct, setDeletingProduct] = useState<ProductDto | null>(
    null,
  );
  const [newProductCategoryId, setNewProductCategoryId] = useState<
    string | null
  >(null);
  const [modifierOpen, setModifierOpen] = useState(false);
  const [stockProduct, setStockProduct] = useState<ProductDto | null>(null);
  const [comboProduct, setComboProduct] = useState<ProductDto | null>(null);
  const [comboOpen, setComboOpen] = useState(false);
  const [ingredientOpen, setIngredientOpen] = useState(false);
  const [costProduct, setCostProduct] = useState<ProductDto | null>(null);
  const [costSaving, setCostSaving] = useState(false);
  const queryClient = useQueryClient();
  const [webSync, setWebSync] = useState<{ state: string; lastSyncedAt: string | null; message: string } | null>(null);
  const [webSyncError, setWebSyncError] = useState<string | null>(null);
  const [publicationBusy, setPublicationBusy] = useState<string | null>(null);
  const [webSnoozes, setWebSnoozes] = useState<string[]>([]);
  const [webRetryBusy, setWebRetryBusy] = useState(false);
  const canManageWebCatalog = data.currentUser.permissions.includes("*") || data.currentUser.permissions.includes("prices.bulk_update");
  useEffect(() => {
    if (!canManageWebCatalog || !window.gastronomy.getWebSnoozes) return;
    let live = true;
    const refresh = () => void window.gastronomy.getWebSnoozes().then(ids => {
      if (live) setWebSnoozes(ids);
    }).catch(error => { if (live) setWebSyncError(humanError(error)); });
    refresh();
    const timer = window.setInterval(refresh, 60000);
    return () => { live = false; window.clearInterval(timer); };
  }, [canManageWebCatalog]);
  const snoozeWebProduct = async (productId: string, paused: boolean) => {
    if (publicationBusy || !canManageWebCatalog) return;
    setPublicationBusy(productId);
    try {
      await window.gastronomy.setWebSnooze({ productId, paused });
      setWebSnoozes(await window.gastronomy.getWebSnoozes());
      setWebSyncError(null);
    } catch (error) { setWebSyncError(humanError(error)); }
    finally { setPublicationBusy(null); }
  };
  useEffect(() => {
    let live = true;
    window.gastronomy.getWebSyncStatus().then((status) => { if (live) setWebSync(status); }).catch((error) => { if (live) setWebSyncError(humanError(error)); });
    const timer = window.setInterval(() => {
      window.gastronomy.getWebSyncStatus().then((status) => { if (live) setWebSync(status); }).catch((error) => { if (live) setWebSyncError(humanError(error)); });
    }, 15_000);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  const toggleWebPublication = async (product: ProductDto) => {
    if (!canManageWebCatalog || publicationBusy) return;
    setPublicationBusy(product.id);
    try {
      await window.gastronomy.setWebPublication({ productId: product.id, enabled: !product.webPublished });
      await queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      setWebSync(await window.gastronomy.getWebSyncStatus());
      setWebSyncError(null);
    } catch (error) { setWebSyncError(humanError(error)); }
    finally { setPublicationBusy(null); }
  };
  const webPublicationControl = (product: ProductDto) => {
    const VisibilityIcon = product.webPublished ? Eye : EyeSlash;
    const paused = webSnoozes.includes(product.id);
    return (
      <div className="inline-flex flex-col items-start">
      <button type="button" disabled={!canManageWebCatalog || publicationBusy !== null}
        aria-label={`${product.webPublished ? "Ocultar" : "Mostrar"} ${product.name} en la web`}
        aria-pressed={Boolean(product.webPublished)}
        title={product.comboDefinition ? "Cada grupo del combo necesita al menos una opción publicada y disponible." : "La carta muestra productos habilitados, activos, disponibles y sincronizados."}
        onClick={() => void toggleWebPublication(product)}
        className={cn(
          "focus-ring inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold transition-colors enabled:hover:bg-slate-100 disabled:cursor-default",
          product.webPublished ? "text-brand-800" : "text-slate-600",
        )}>
        <VisibilityIcon size={15} aria-hidden="true" />
        {product.webPublished ? paused ? "Pausado" : "Habilitado" : "Oculto"}
      </button>
      {product.webPublished && canManageWebCatalog && webSync?.state !== "UNCONFIGURED" && (
        <button type="button" className="focus-ring px-2 py-1 text-xs font-semibold text-brand-800 underline underline-offset-2"
          disabled={publicationBusy !== null}
          title="Pausa solo en la web hasta las 06:00. No modifica el stock."
          aria-label={`${paused ? "Reactivar" : "Agotado por hoy:"} ${product.name} en la web`}
          onClick={() => void snoozeWebProduct(product.id, !paused)}>
          {paused ? "Reactivar · hasta las 06:00" : "Agotado por hoy"}
        </button>
      )}
      </div>
    );
  };
  useEffect(() => {
    if (
      searchParams.get("tab") === "ingredients" &&
      (canViewCosts || canManageCosts)
    ) {
      setTab("INGREDIENTS");
      setCostProduct(null);
    }
  }, [searchParams.get("tab"), canViewCosts, canManageCosts]);
  const canManageCombos =
    data.currentUser.permissions.includes("prices.bulk_update") ||
    data.currentUser.permissions.includes("*");
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(
    new Set(),
  );
  const [bulkOpen, setBulkOpen] = useState(false);
  const [variantBaseProduct, setVariantBaseProduct] =
    useState<ProductDto | null>(null);
  const [expansionOverrides, setExpansionOverrides] = useState<
    Map<string, boolean>
  >(new Map());
  useEffect(() => {
    setExpansionOverrides(new Map());
  }, [query, categoryFilter, statusFilter, stockFilter, costFilterExtended, productSort.request]);

  const costs = useMemo(
    () =>
      new Map(
        productCosts.map((cost) => [cost.productId, cost as ProductCost]),
      ),
    [productCosts],
  );
  const costReference = costProduct ? costs.get(costProduct.id) : undefined;
  const shareCostReference = Boolean(
    canViewCosts && !costLoading && !costError && costReference &&
    costReference.unitCostMinor != null && costReference.source !== "UNKNOWN",
  );
  const costUnavailable =
    canViewCosts &&
    costFilterExtended !== "all" &&
    (costLoading || Boolean(costError));
  const filters: CatalogFilters = {
    categoryId: categoryFilter,
    status: statusFilter,
    cost:
      canViewCosts && !costLoading && !costError ? costFilterExtended : "all",
    stock: stockFilter,
  };
  const productGroups = useMemo(
    () =>
      costUnavailable
        ? []
        : buildFilteredCatalogGroups(data.products, query, filters, costs),
    [
      data.products,
      query,
      categoryFilter,
      statusFilter,
      costFilterExtended,
      stockFilter,
      costs,
      costUnavailable,
      canViewCosts,
      filters.cost,
    ],
  );
  const sortedProductGroups = useMemo(
    () => productSort.rows(productGroups, {
      name: (group) => group.parent.name,
      category: (group) => group.parent.categoryName,
      code: (group) => group.parent.code ?? "",
      price: (group) => group.parent.priceBook?.baseMinor ?? group.parent.prices.find((price) => price.priceListCode === "SALON")?.amountMinor ?? 0,
      stock: (group) => group.parent.stockMinor,
      status: (group) => !group.parent.active,
      web: (group) => group.parent.webPublished ?? false,
    }),
    [productGroups, productSort.rows],
  );
  const matchedIds = useMemo(
    () => new Set(sortedProductGroups.flatMap((group) => group.matchingIds)),
    [sortedProductGroups],
  );

  const totalVariantsCount = useMemo(
    () => data.products.filter((p) => Boolean(p.parentProductId)).length,
    [data.products],
  );

  const baseProductsWithVariants = useMemo(
    () =>
      sortedProductGroups.filter((g) => g.variants.length > 0).map((g) => g.parent),
    [sortedProductGroups],
  );

  const isGroupExpanded = (group: CatalogProductGroup) => {
    return expansionOverrides.get(group.parent.id) ?? group.hasMatchingVariant;
  };

  const toggleExpand = (group: CatalogProductGroup) => {
    setExpansionOverrides((current) => {
      const next = new Map(current);
      next.set(
        group.parent.id,
        !(current.get(group.parent.id) ?? group.hasMatchingVariant),
      );
      return next;
    });
  };
  const anyVariantsExpanded = productGroups.some(
    (group) => group.variants.length > 0 && isGroupExpanded(group),
  );

  const visibleProducts = useMemo(() => {
    const list: ProductDto[] = [];
    for (const group of sortedProductGroups) {
      list.push(group.parent);
      if (isGroupExpanded(group)) {
        for (const variant of group.variants) {
          list.push(variant);
        }
      }
    }
    return list;
  }, [sortedProductGroups, expansionOverrides]);

  // Keep the DOM bounded for large catalogs while retaining a normal table for accessibility.
  const catalogScrollRef = useRef<HTMLDivElement>(null);
  const [catalogScrollTop, setCatalogScrollTop] = useState(0);
  const [virtualViewportHeight, setVirtualViewportHeight] = useState(620);
  const heightsRef = useRef(new Map<string, number>());
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const observedContainerRef = useRef<HTMLElement | null>(null);
  const observedRowsRef = useRef<Set<Element>>(new Set());
  const [measurement, setMeasurement] = useState(0);
  const atBottom = useRef(false);
  useEffect(() => {
    const heights = heightsRef.current;
    if (heights.size <= data.products.length * 2 + 200) return;
    const liveIds = new Set(data.products.map((product) => product.id));
    for (const id of heights.keys()) {
      if (!liveIds.has(id)) heights.delete(id);
    }
  }, [data.products]);
  const virtualRows = useMemo(() => {
    const rows: Array<{ product: ProductDto; group: CatalogProductGroup; isVariant: boolean }> = [];
    for (const group of sortedProductGroups) {
      rows.push({ product: group.parent, group, isVariant: false });
      if (isGroupExpanded(group)) {
        for (const variant of group.variants) rows.push({ product: variant, group, isVariant: true });
      }
    }
    return rows;
  }, [sortedProductGroups, expansionOverrides]);
  // Only measured rows depart from the default estimate. Changing the height of one
  // wrapped row must not rescale thousands of unseen rows (or move the scrollbar).
  const offsets = useMemo(() => catalogOffsets(virtualRows, heightsRef.current), [virtualRows, measurement]);
  const { start: virtualStart, end: virtualEnd, top: virtualTop, bottom: virtualBottom } =
    catalogWindow(offsets, catalogScrollTop, virtualViewportHeight);
  useLayoutEffect(() => {
    if (tab !== "PRODUCTS" || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const el = catalogScrollRef.current;
      const heights = heightsRef.current;
      let changed = false;
      for (const entry of entries) {
        if (entry.target === el) {
          const nextViewport = Math.max(1, el.clientHeight);
          setVirtualViewportHeight((prev) => (prev === nextViewport ? prev : nextViewport));
        } else {
          const row = entry.target as HTMLTableRowElement;
          const id = row.dataset.productId;
          if (!id) continue;
          const boxHeight = entry.borderBoxSize?.[0]?.blockSize;
          const nextHeight =
            boxHeight && boxHeight > 0
              ? boxHeight
              : entry.contentRect.height > 0
                ? entry.contentRect.height
                : row.getBoundingClientRect().height;
          if (nextHeight > 0 && Math.abs((heights.get(id) ?? 0) - nextHeight) >= 1) {
            heights.set(id, nextHeight);
            changed = true;
          }
        }
      }
      if (changed) setMeasurement((n) => n + 1);
    });
    resizeObserverRef.current = observer;
    return () => {
      observer.disconnect();
      resizeObserverRef.current = null;
      observedContainerRef.current = null;
      observedRowsRef.current.clear();
    };
  }, [tab]);
  useLayoutEffect(() => {
    if (tab !== "PRODUCTS") return;
    const observer = resizeObserverRef.current;
    if (!observer) return;
    const el = catalogScrollRef.current;
    if (observedContainerRef.current && observedContainerRef.current !== el) {
      observer.unobserve(observedContainerRef.current);
      observedContainerRef.current = null;
    }
    if (el && observedContainerRef.current !== el) {
      observer.observe(el);
      observedContainerRef.current = el;
      const nextViewport = Math.max(1, el.clientHeight);
      setVirtualViewportHeight((prev) => (prev === nextViewport ? prev : nextViewport));
    }
    const observedRows = observedRowsRef.current;
    if (!el) {
      for (const row of observedRows) observer.unobserve(row);
      observedRows.clear();
      return;
    }
    const mountedRows = new Set(el.querySelectorAll("tr[data-virtual-row]"));
    for (const row of observedRows) {
      if (!mountedRows.has(row)) {
        observer.unobserve(row);
        observedRows.delete(row);
      }
    }
    for (const row of mountedRows) {
      if (!observedRows.has(row)) {
        observer.observe(row);
        observedRows.add(row);
      }
    }
  }, [tab, virtualRows, virtualStart, virtualEnd]);
  useLayoutEffect(() => {
    const el = catalogScrollRef.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [offsets]);
  const controls = "button:not(:disabled), input:not(:disabled), [tabindex='0']";
  const pendingVirtualFocus = useRef<{id: string; backwards: boolean} | null>(null);
  useLayoutEffect(() => {
    const pending = pendingVirtualFocus.current;
    if (!pending) return;
    const row = catalogScrollRef.current?.querySelector<HTMLElement>(`[data-product-id="${CSS.escape(pending.id)}"]`);
    const choices = row?.querySelectorAll<HTMLElement>(controls);
    if (choices?.length) {
      pendingVirtualFocus.current = null;
      choices[pending.backwards ? choices.length - 1 : 0]?.focus();
    }
  }, [virtualStart, virtualEnd]);
  const handleVirtualKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || !catalogScrollRef.current) return;
    const row = (event.target as HTMLElement).closest<HTMLElement>("[data-virtual-row]");
    if (!row) return;
    const rowIndex = Number(row.getAttribute("aria-rowindex")) - 2;
    const nextIndex = rowIndex + (event.shiftKey ? -1 : 1);
    if (nextIndex < 0 || nextIndex >= virtualRows.length) return;
    if (nextIndex >= virtualStart && nextIndex < virtualEnd) return;
    const choices = row.querySelectorAll(controls);
    if (event.target !== choices[event.shiftKey ? 0 : choices.length - 1]) return;
    event.preventDefault();
    pendingVirtualFocus.current = {id: virtualRows[nextIndex]!.product.id, backwards: event.shiftKey};
    catalogScrollRef.current.scrollTop = Math.max(0, offsets[Math.max(0, nextIndex - 3)]!);
    setCatalogScrollTop(catalogScrollRef.current.scrollTop);
  };
  useLayoutEffect(() => {
    atBottom.current = false;
    setCatalogScrollTop(0);
    if (catalogScrollRef.current) catalogScrollRef.current.scrollTop = 0;
  }, [query, categoryFilter, statusFilter, stockFilter, costFilterExtended]);
  const selectedProducts = useMemo(
    () => data.products.filter((product) => selectedProductIds.has(product.id)),
    [data.products, selectedProductIds],
  );
  const closeProduct = () => {
    setProductOpen(false);
    setEditingProduct(null);
    setDuplicateSource(null);
    setNewProductCategoryId(null);
  };
  const openNewProduct = (categoryId?: string) => {
    setEditingProduct(null);
    setNewProductCategoryId(categoryId ?? null);
    setProductOpen(true);
  };
  useEffect(() => {
    const available = new Set(data.products.map((product) => product.id));
    setSelectedProductIds(
      (current) => new Set([...current].filter((id) => available.has(id))),
    );
  }, [data.products]);
  const selectableVisibleIds = useMemo(
    () => visibleProducts.filter((product) => matchedIds.has(product.id)).map((product) => product.id),
    [visibleProducts, matchedIds],
  );
  const allVisibleSelected = useMemo(
    () => selectableVisibleIds.length > 0 && selectableVisibleIds.every((id) => selectedProductIds.has(id)),
    [selectableVisibleIds, selectedProductIds],
  );
  const visibleProductIds = useMemo(() => new Set(visibleProducts.map((product) => product.id)), [visibleProducts]);
  const hiddenSelectedCount = useMemo(
    () => selectedProducts.filter((product) => !visibleProductIds.has(product.id)).length,
    [selectedProducts, visibleProductIds],
  );
  const setCostFilter = (value: "all" | "with" | "without") => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === "without") next.set("costo", "sin");
        else if (value === "with") next.set("costo", "con");
        else next.delete("costo");
        return next;
      },
      { replace: true },
    );
  };

  return (
    <div className="panel-enter catalog-page">
      <div className="catalog-head">
        <div>
          <p className="catalog-kicker">Gestión &nbsp;/&nbsp; Carta del local</p>
          <h2 className="text-lg font-extrabold">
            Catálogo, modificadores y stock
          </h2>
          <p className="text-xs text-slate-600">
            Administrá los artículos, precios y existencias de la carta.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {tab === "INGREDIENTS" && canManageCosts ? (
            <Button onClick={() => setIngredientOpen(true)}>
              <Plus size={17} /> Nuevo ingrediente
            </Button>
          ) : null}
          {tab === "CATEGORIES" ? (
            <Button variant="secondary" onClick={() => setCategoryOpen(true)}>
              <Plus size={17} /> Nueva categoría
            </Button>
          ) : null}
          {tab === "COMBOS" && canManageCombos ? (
            <Button
              onClick={() => {
                setComboProduct(null);
                setComboOpen(true);
              }}
            >
              <Plus size={17} /> Nuevo combo
            </Button>
          ) : null}
          {tab === "PRODUCTS" || tab === "MODIFIERS" ? (
            <Button
              onClick={() =>
                tab === "PRODUCTS" ? openNewProduct() : setModifierOpen(true)
              }
            >
              <Plus size={17} />{" "}
              {tab === "PRODUCTS" ? "Nuevo producto" : "Nuevo modificador"}
            </Button>
          ) : null}
          {tab === "PRODUCTS" && (data.currentUser.permissions.includes("*") || data.currentUser.permissions.includes("prices.bulk_update")) ? (
            <Button variant="secondary" onClick={() => setCatalogImportOpen(true)}><UploadSimple size={16} aria-hidden="true" /> Importar CSV</Button>
          ) : null}
        </div>
      </div>

      <div
        className="catalog-tabs"
        role="tablist"
        aria-label="Secciones del catálogo"
      >
        {(
          [
            ["PRODUCTS", "Productos", Package],
            ["CATEGORIES", "Categorías", SquaresFour],
            ["MODIFIERS", "Modificadores", SlidersHorizontal],
            ["COMBOS", "Combos", Stack],
            ["INGREDIENTS", "Ingredientes", Leaf],
            ["PRICE_BOOKS", "Listas de precios", BookOpen],
          ] as const
        )
          .filter(
            ([value]) =>
              value !== "INGREDIENTS" || canViewCosts || canManageCosts,
          )
          .map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              disabled={tab === "PRICE_BOOKS" && priceBookDraftState === "saving" && value !== tab}
              onClick={async () => {
                if (
                  tab === "PRICE_BOOKS" &&
                  value !== tab &&
                  priceBookDraftState === "dirty" &&
                  !(await confirmPosAction({
                    title: "¿Descartar los cambios de listas de precios?",
                    description:
                      "Los cambios sin guardar se perderán al cambiar de pestaña.",
                    confirmLabel: "Descartar cambios",
                    cancelLabel: "Seguir editando",
                    destructive: true,
                    context: "Productos / Listas de precios",
                  }))
                )
                  return;
                setTab(value);
              }}
              className="transition"
            >
              <Icon size={16} aria-hidden="true" />
              {label}
              {value === "PRODUCTS" && selectedProductIds.size
                ? ` · ${selectedProductIds.size}`
                : ""}
            </button>
          ))}
      </div>

      {tab === "MODIFIERS" && selectedProducts.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-bold text-brand-800">
          <span>
            Hay {selectedProducts.length} producto
            {selectedProducts.length === 1 ? "" : "s"} seleccionado
            {selectedProducts.length === 1 ? "" : "s"} para una operación
            masiva.
          </span>
          <div className="flex gap-2">
            <Button
              className="h-8 px-3 text-xs"
              onClick={() => {
                setTab("PRODUCTS");
                setBulkOpen(true);
              }}
            >
              Continuar operación
            </Button>
            <Button
              variant="secondary"
              className="h-8 px-3 text-xs"
              onClick={() => setSelectedProductIds(new Set())}
            >
              Descartar selección
            </Button>
          </div>
        </div>
      ) : null}

      {tab === "PRICE_BOOKS" ? (
        <PriceBooksPanel products={data.products} permissions={data.currentUser.permissions} onUpdated={setPriceBooks} onDraftStateChange={setPriceBookDraftState} />
      ) : tab === "PRODUCTS" ? (
        <>
        <CatalogOverview products={data.products}>
          <section className="catalog-presence" aria-label="Sincronización de catálogo web">
            <div className="catalog-presence-head"><Storefront size={17} /><strong>Tienda web</strong></div>
            <span className="catalog-sync-state" role="status" aria-live="polite">{webSyncError || (!webSync || webSync.state === "UNCONFIGURED" ? "Sin configurar" : webSync.state === "ERROR" ? humanErrorMessage(webSync.message, "No se pudo actualizar la carta.") : webSync.state === "SYNCED" ? "Sincronizado" : "Sincronización pendiente")}</span>
            {webSync && webSync.state !== "UNCONFIGURED" && webSync.state !== "SYNCED" ? <Button variant="secondary" className="h-8 px-3 text-xs" disabled={webRetryBusy} onClick={() => { setWebRetryBusy(true); void window.gastronomy.retryWebSync().then((status) => { setWebSync(status); setWebSyncError(null); }).catch((error) => setWebSyncError(humanError(error))).finally(() => setWebRetryBusy(false)); }}>{webRetryBusy ? "Reintentando…" : "Reintentar sincronización"}</Button> : null}
          </section>
        </CatalogOverview>
        <Card className="catalog-list overflow-hidden">
          <header className="catalog-list-head"><div><span className="catalog-kicker">Inventario</span><h3>Listado de productos</h3></div>
          <div className="catalog-list-meta">
            <div className="catalog-result" aria-live="polite">
              {!costUnavailable
                ? `${matchedIds.size} coincidencia${matchedIds.size === 1 ? "" : "s"}`
                : costLoading
                  ? "Esperando datos de costo; filtros suspendidos…"
                  : "Resultados de costo no disponibles."}
            </div>
            <Button
              variant="secondary"
              disabled={!selectedProductIds.size}
              onClick={() => setBulkOpen(true)}
            >
              <SelectionAll size={16} />
              Operación masiva
              {selectedProductIds.size ? ` · ${selectedProductIds.size}` : ""}
            </Button>
          </div>
          </header>
          <div className="catalog-tools">
          <div className="catalog-filters">
            <label className="catalog-search"><span>Buscar producto</span><span className="relative block">
              <MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                aria-label="Buscar productos"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Nombre, código o categoría"
                className="pl-9"
              />
            </span></label>
            <div className="catalog-selectors">
              <Field label="Categoría">
                <Select
                  aria-label="Filtrar por categoría"
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs"
                >
                  <option value="">Todas</option>
                  {data.categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Estado">
                <Select
                  aria-label="Filtrar por estado"
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(
                      event.target.value as CatalogFilters["status"],
                    )
                  }
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs"
                >
                  <option value="all">Todos</option>
                  <option value="active">Activos</option>
                  <option value="inactive">Inactivos</option>
                </Select>
              </Field>
              <Field label="Costo">
                <Select
                  aria-label="Filtrar por costo"
                  value={
                    canViewCosts
                      ? costFilterExtended === "without"
                        ? "sin"
                        : costFilterExtended
                      : "all"
                  }
                  disabled={!canViewCosts || costLoading || Boolean(costError)}
                  onChange={(event) =>
                    setCostFilter(
                      event.target.value === "sin"
                        ? "without"
                        : (event.target.value as "all" | "with"),
                    )
                  }
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs disabled:opacity-50"
                >
                  <option value="all">Todos</option>
                  <option value="with">Con costo</option>
                  <option value="sin">Sin costo</option>
                </Select>
              </Field>
              <Field label="Stock">
                <Select
                  aria-label="Filtrar por stock"
                  value={stockFilter}
                  onChange={(event) =>
                    setStockFilter(
                      event.target.value as CatalogFilters["stock"],
                    )
                  }
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs"
                >
                  <option value="all">Todo</option>
                  <option value="out">Sin existencias</option>
                  <option value="low">Bajo mínimo</option>
                  <option value="untracked">Sin control</option>
                </Select>
              </Field>
            </div>
          </div>
          <div className="catalog-actions">
            {!canViewCosts ? (
              <span className="w-full text-xs text-slate-500">
                Requiere permiso para consultar costos.
              </span>
            ) : null}
            {categoryFilter ||
            statusFilter !== "all" ||
            stockFilter !== "all" ||
            costFilterExtended !== "all" ||
            query ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setCategoryFilter("");
                  setStatusFilter("all");
                  setStockFilter("all");
                  setCostFilter("all");
                  setQuery("");
                }}
              >
                Limpiar filtros
              </Button>
            ) : null}
            {canViewCosts && costLoading ? (
              <span className="w-full text-xs text-slate-500">
                Cargando costos…
              </span>
            ) : null}
            {canViewCosts &&
            costFilterExtended !== "all" &&
            !costLoading &&
            !costError ? (
              <span className="w-full text-xs text-slate-500">
                Este filtro usa los costos actuales. No cambia ventas
                anteriores.
              </span>
            ) : null}
            {canViewCosts && costError ? (
              <p role="alert" className="w-full text-xs text-rose-700">
                No se pudieron cargar los costos: {costError}{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => setCostReload((n) => n + 1)}
                >
                  Reintentar
                </button>
              </p>
            ) : null}
            {hiddenSelectedCount > 0 ? (
              <p className="w-full text-xs text-amber-700">
                Hay {hiddenSelectedCount} producto
                {hiddenSelectedCount === 1
                  ? " seleccionado"
                  : "s seleccionados"}{" "}
                oculto{hiddenSelectedCount === 1 ? "" : "s"} por los filtros
                actuales; la selección se conserva.
              </p>
            ) : null}
            {totalVariantsCount > 0 ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setExpansionOverrides(
                    new Map(
                      baseProductsWithVariants.map((p) => [
                        p.id,
                        !anyVariantsExpanded,
                      ]),
                    ),
                  );
                }}
                className="text-xs"
                title={
                  anyVariantsExpanded
                    ? "Colapsar todas las variantes desplegadas"
                    : "Desplegar todas las variantes en la tabla"
                }
              >
                {anyVariantsExpanded
                  ? "Colapsar variantes"
                  : "Expandir variantes"}
              </Button>
            ) : null}

          </div>
          </div>
          {selectedProducts.length ? (
            <section
              aria-label="Productos seleccionados"
              className="flex flex-wrap items-center gap-2 border-b border-brand-100 bg-brand-50/50 px-3 py-2.5"
            >
              <span className="text-xs font-extrabold text-brand-800">
                Seleccionados · {selectedProducts.length}
              </span>
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {selectedProducts.slice(0, 12).map((product) => (
                  <button
                    key={product.id}
                    type="button"
                    aria-label={`Quitar ${product.name} de la selección`}
                    title="Quitar de la operación masiva"
                    onClick={() =>
                      setSelectedProductIds((current) => {
                        const next = new Set(current);
                        next.delete(product.id);
                        return next;
                      })
                    }
                    className="focus-ring inline-flex items-center gap-1 rounded-full border border-brand-200 bg-white px-2 py-1 text-xs font-bold text-brand-800 hover:bg-brand-100"
                  >
                    <span className="max-w-44 truncate">{product.name}</span>
                    <X size={12} aria-hidden="true" />
                  </button>
                ))}
                {selectedProducts.length > 12 ? (
                  <span className="inline-flex items-center rounded-full bg-brand-100 px-2 py-1 text-xs font-extrabold text-brand-800">
                    + {selectedProducts.length - 12} adicionales
                  </span>
                ) : null}
              </div>
              <Button
                variant="secondary"
                className="h-8 px-2.5 text-xs"
                onClick={() => setSelectedProductIds(new Set())}
              >
                Limpiar selección
              </Button>
            </section>
          ) : null}
          {productGroups.length ? (
            <div
              ref={catalogScrollRef}
              onKeyDown={handleVirtualKeyDown}
              onScroll={(event) => {
                const el = event.currentTarget;
                atBottom.current = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
                setCatalogScrollTop(Math.floor(el.scrollTop / 4) * 4);
              }}
              className="max-h-[calc(100vh-260px)] overflow-auto"
            >
              <table
                className="dn-table min-w-[800px]"
                aria-rowcount={virtualRows.length + 1}
              >
                <thead>
                  <tr aria-rowindex={1}>
                    <th className="w-10">
                      <input
                        type="checkbox"
                        aria-label="Seleccionar productos visibles"
                        checked={allVisibleSelected}
                        onChange={(event) => {
                          setSelectedProductIds((current) => {
                            const next = new Set(current);
                            for (const id of selectableVisibleIds) {
                              if (event.target.checked) next.add(id);
                              else next.delete(id);
                            }
                            return next;
                          });
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
                      />
                    </th>
                    <SortHeader sort={productSort} column="name">Producto</SortHeader>
                    <SortHeader sort={productSort} column="category">Categoría</SortHeader>
                    <SortHeader sort={productSort} column="code">Código</SortHeader>
                    <SortHeader sort={productSort} column="price" className="text-right">Precio Principal</SortHeader>
                    <SortHeader sort={productSort} column="stock">Stock</SortHeader>
                    <SortHeader sort={productSort} column="status">Estado</SortHeader>
                    <SortHeader sort={productSort} column="web">Web</SortHeader>
                    <th className="w-16 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {virtualRows.length ? (
                    <>
                      {virtualTop > 0 ? (
                        <tr aria-hidden="true">
                          <td
                            colSpan={9}
                            style={{ height: virtualTop, border: 0, padding: 0 }}
                          />
                        </tr>
                      ) : null}
                      {virtualRows
                        .slice(virtualStart, virtualEnd)
                        .map((row, renderedIndex) => {
                          const { product, group, isVariant } = row;
                          const principal = formatMoney(
                            product.priceBook?.baseMinor ??
                              product.prices.find(
                                (price) => price.priceListCode === "SALON",
                              )?.amountMinor ??
                              0,
                          );
                          const stock =
                            product.stockMinor == null
                              ? "Sin control"
                              : `${(product.stockMinor / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 })} u.`;
                          const stockState = product.stockMinor == null ? "untracked"
                            : product.stockMinor <= 0 ? "out"
                            : product.stockMinMinor != null && product.stockMinor < product.stockMinMinor ? "low"
                            : "tracked";
                          const expanded = isGroupExpanded(group);
                          const hasVariants = group.variants.length > 0;
                          return (
                            <tr
                              key={product.id}
                              data-virtual-row
                              data-product-id={product.id}
                              data-inactive={!product.active}
                              aria-rowindex={virtualStart + renderedIndex + 2}
                              className={cn(
                                isVariant
                                  ? "bg-slate-50/70 hover:bg-slate-100/80 transition-colors border-l-2 border-l-indigo-400"
                                  : hasVariants &&
                                      expanded &&
                                      "border-b-0 bg-slate-50/40",
                              )}
                            >
                              <td>
                                <input
                                  type="checkbox"
                                  aria-label={`Seleccionar ${product.name}`}
                                  disabled={!isVariant && !matchedIds.has(product.id)}
                                  title={
                                    !isVariant && !matchedIds.has(product.id)
                                      ? "Producto principal mostrado para agrupar las variantes"
                                      : undefined
                                  }
                                  checked={selectedProductIds.has(product.id)}
                                  onChange={(event) =>
                                    setSelectedProductIds((current) => {
                                      const next = new Set(current);
                                      if (event.target.checked) next.add(product.id);
                                      else next.delete(product.id);
                                      return next;
                                    })
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
                                />
                              </td>
                              <td
                                className={
                                  isVariant
                                    ? "font-medium text-slate-800"
                                    : "font-bold text-slate-900"
                                }
                              >
                                <div
                                  className={cn(
                                    "flex items-center gap-2",
                                    isVariant && "pl-3 sm:pl-5",
                                  )}
                                >
                                  {isVariant ? (
                                    <>
                                      <span className="text-slate-400 font-mono text-xs select-none">
                                        ↳
                                      </span>
                                      <span className="font-bold text-slate-800 text-xs">
                                        {product.name}
                                      </span>
                                      <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 text-xs font-semibold text-amber-700">
                                        Variante
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      {hasVariants ? (
                                        <button
                                          type="button"
                                          aria-label={
                                            expanded
                                              ? `Ocultar variantes de ${product.name}`
                                              : `Mostrar ${group.variants.length} variantes de ${product.name}`
                                          }
                                          title={
                                            expanded
                                              ? "Ocultar variantes"
                                              : "Desplegar variantes"
                                          }
                                          aria-expanded={expanded}
                                          onClick={() => toggleExpand(group)}
                                          className="focus-ring flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 shadow-2xs transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
                                        >
                                          <CaretDown
                                            size={13}
                                            className={cn(
                                              "transition-transform duration-200",
                                              !expanded && "-rotate-90",
                                            )}
                                          />
                                        </button>
                                      ) : (
                                        <span className="catalog-marker" aria-hidden="true"><Package size={16} /></span>
                                      )}
                                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                        <span>{product.name}</span>
                                        {hasVariants ? (
                                          <button
                                            type="button"
                                            aria-expanded={expanded}
                                            onClick={() => toggleExpand(group)}
                                            title={
                                              expanded
                                                ? "Ocultar variantes"
                                                : "Ver variantes"
                                            }
                                            className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition cursor-pointer"
                                          >
                                            {group.variants.length} variante
                                            {group.variants.length > 1 ? "s" : ""}
                                          </button>
                                        ) : null}
                                      </div>
                                    </>
                                  )}
                                </div>
                              </td>
                              <td
                                className={
                                  isVariant ? "text-xs text-slate-600" : undefined
                                }
                              >
                                {product.categoryName}
                              </td>
                              <td
                                className={cn(
                                  "font-mono text-xs",
                                  isVariant && "text-slate-600",
                                )}
                              >
                                {product.code || "—"}
                              </td>
                              <td
                                className={cn(
                                  "text-right font-semibold tabular-nums",
                                  isVariant && "text-xs text-slate-700",
                                )}
                              >
                                {principal}
                                {Object.keys(product.priceBook?.overrides ?? {}).length >
                                0 ? (
                                  <span
                                    className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800"
                                    title="Tiene precios propios fijos en listas derivadas"
                                  >
                                    Fijos
                                  </span>
                                ) : null}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  data-stock={stockState}
                                  aria-description={stockState === "out" ? `${stock} · Agotado` : stockState === "low" ? `${stock} · Bajo` : stock}
                                  aria-label={`Stock actual de ${product.name}; seleccionar para ajustar`}
                                  onClick={() => setStockProduct(product)}
                                  className={cn(
                                    "focus-ring whitespace-nowrap rounded font-bold tabular-nums text-brand-700 hover:underline",
                                    isVariant && "text-xs",
                                  )}
                                >
                                  {stock}{stockState === "out" ? " · Agotado" : stockState === "low" ? " · Bajo" : ""}
                                </button>
                              </td>
                              <td>
                                <Badge tone={product.active ? "green" : "slate"}>
                                  {product.active ? "Activo" : "Inactivo"}
                                </Badge>
                              </td>
                              <td>{webPublicationControl(product)}</td>
                              <td className="text-right">
                                <EditProductButton
                                  product={product}
                                  onEdit={setEditingProduct}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      {virtualBottom > 0 ? (
                        <tr aria-hidden="true">
                          <td
                            colSpan={9}
                            style={{ height: virtualBottom, border: 0, padding: 0 }}
                          />
                        </tr>
                      ) : null}
                    </>
                  ) : null}
                </tbody>
              </table>
            </div>
          ) : costUnavailable ? (
            <p className="p-6 text-center text-sm text-slate-500">
              {costLoading
                ? "Esperando datos de costo…"
                : "No se pudieron evaluar los filtros de costo."}
            </p>
          ) : categoryFilter ||
            statusFilter !== "all" ||
            stockFilter !== "all" ||
            costFilterExtended !== "all" ||
            query.trim() ? (
            <p className="p-6 text-center text-sm text-slate-500">
              No hay productos que coincidan con los filtros actuales.
            </p>
          ) : (
            <EmptyProducts onCreate={() => openNewProduct()} />
          )}
        </Card>
        </>
      ) : tab === "INGREDIENTS" ? (
        <IngredientsPanel
          canManage={canManageCosts}
          createOpen={ingredientOpen}
          onCloseCreate={() => setIngredientOpen(false)}
          onSaved={() => setCostReload((value) => value + 1)}
        />
      ) : tab === "COMBOS" ? (
        <CombosTable
          products={data.products}
          query={comboQuery}
          onQueryChange={setComboQuery}
          canManage={canManageCombos}
          onCreate={() => {
            setComboProduct(null);
            setComboOpen(true);
          }}
          onEditOptions={(product) => {
            setComboProduct(product);
            setComboOpen(true);
          }}
          onEditProduct={setEditingProduct}
          onDelete={setDeletingProduct}
        />
      ) : tab === "CATEGORIES" ? (
        <CategoryTable
          categories={data.categories}
          products={data.products}
          query={categoryQuery}
          setQuery={setCategoryQuery}
          onEdit={setEditingCategory}
          onDelete={setDeletingCategory}
          onCreate={() => setCategoryOpen(true)}
          onCreateProduct={(category) => openNewProduct(category.id)}
        />
      ) : tab === "MODIFIERS" ? (
        <Card className="overflow-x-auto">
          {data.modifiers.length ? (
            <table className="dn-table min-w-[640px]">
              <thead>
                <tr>
                  <SortHeader sort={modifierSort} column="group">Grupo</SortHeader>
                  <SortHeader sort={modifierSort} column="name">Modificador</SortHeader>
                  <SortHeader sort={modifierSort} column="price" className="text-right">Precio</SortHeader>
                  <SortHeader sort={modifierSort} column="status">Estado</SortHeader>
                </tr>
              </thead>
              <tbody>
                {sortedModifiers.map((modifier) => (
                  <tr key={modifier.id}>
                    <td>
                      <Badge tone="orange">{modifier.groupName}</Badge>
                    </td>
                    <td className="font-bold text-slate-900">
                      {modifier.name}
                    </td>
                    <td className="text-right font-extrabold">
                      {formatMoney(modifier.priceMinor)}
                    </td>
                    <td>
                      <Badge tone={modifier.active ? "green" : "slate"}>
                        {modifier.active ? "Activo" : "Inactivo"}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="grid h-64 place-items-center text-center">
              <div>
                <SlidersHorizontal
                  size={38}
                  className="mx-auto text-slate-300"
                />
                <p className="mt-2 text-sm font-semibold text-slate-500">
                  Creá modificadores, como queso extra o sin salsa
                </p>
                <Button className="mt-3" onClick={() => setModifierOpen(true)}>
                  <Plus />
                  Nuevo modificador
                </Button>
              </div>
            </div>
          )}
        </Card>
      ) : null}

      <ProductModal
        key={editingProduct?.id ?? duplicateSource?.id ?? "new-product"}
        open={productOpen || Boolean(editingProduct)}
        product={editingProduct}
        duplicateSource={duplicateSource}
        categories={data.categories}
        allProducts={data.products}
        priceBooks={priceBooks?.books ?? []}
        priceBooksLoaded={Boolean(priceBooks)}
        priceBooksError={priceBooksError}
        costStatus={!canViewCosts ? "hidden" : costLoading ? "loading" : costError ? "error" : "ready"}
        productCost={canViewCosts && !costLoading && !costError && editingProduct ? costs.get(editingProduct.id) : undefined}
        initialCategoryId={newProductCategoryId}
        onClose={closeProduct}
        onDuplicate={(source) => {
          setEditingProduct(null);
          setDuplicateSource(source);
          setNewProductCategoryId(source.categoryId);
          setProductOpen(true);
        }}
        onManageCost={canManageCosts && editingProduct && !editingProduct.comboDefinition
          ? (product) => { closeProduct(); setCostSaving(false); setCostProduct(product); }
          : undefined}
        onDeleteProduct={(product) => { closeProduct(); setDeletingProduct(product); }}
        onRequestVariant={(product) => {
          closeProduct();
          setVariantBaseProduct(product);
        }}
        onEditVariant={(variant) => {
          setEditingProduct(variant);
        }}
        onAdjustStock={(product) => {
          closeProduct();
          setStockProduct(product);
        }}
        onOpenParent={(parentProduct) => {
          setEditingProduct(parentProduct);
        }}
      />
      <CatalogImportModal open={catalogImportOpen} onClose={() => setCatalogImportOpen(false)} categories={data.categories} products={data.products} />
      <CreateVariantModal
        baseProduct={variantBaseProduct}
        categories={data.categories}
        priceBooks={priceBooks?.books ?? []}
        priceBooksLoaded={Boolean(priceBooks)}
        priceBooksError={priceBooksError}
        onClose={() => setVariantBaseProduct(null)}
      />
      <CategoryModal
        open={categoryOpen || Boolean(editingCategory)}
        category={editingCategory}
        onClose={() => {
          setCategoryOpen(false);
          setEditingCategory(null);
        }}
      />
      <DeleteCategoryModal
        category={deletingCategory}
        onClose={() => setDeletingCategory(null)}
      />
      <DeleteProductModal
        product={deletingProduct}
        onClose={() => setDeletingProduct(null)}
      />
      <ModifierModal
        open={modifierOpen}
        onClose={() => setModifierOpen(false)}
      />
      <StockModal
        product={stockProduct}
        onClose={() => setStockProduct(null)}
      />
      <ComboConfigModal
        open={comboOpen}
        product={comboProduct}
        products={data.products}
        categories={data.categories}
        priceBooks={priceBooks}
        onClose={() => {
          setComboOpen(false);
          setComboProduct(null);
        }}
      />
      <OperationDialog
        open={Boolean(costProduct)}
        onClose={() => { if (!costSaving) setCostProduct(null); }}
        closeDisabled={costSaving}
        title={`Costo · ${costProduct?.name ?? ""}`}
        headingText="Gestionar costo"
        description={costProduct ? [costProduct.name, costProduct.code].filter(Boolean).join(" · ") : ""}
        area="Productos"
        crumb="Costo por unidad"
        width={920}
      >
        {costProduct && (
          <ProductCostEditor
            key={costProduct.id}
            product={costProduct}
            onClose={() => { if (!costSaving) setCostProduct(null); }}
            onBusyChange={setCostSaving}
            {...(shareCostReference && costReference
              ? { effectiveCost: costReference.unitCostMinor, effectiveSource: costReference.source }
              : {})}
            onSaved={() => {
              setCostSaving(false);
              setCostProduct(null);
              setCostReload((value) => value + 1);
            }}
          />
        )}
      </OperationDialog>
      {bulkOpen ? <BulkProductsModal
        priceBooks={priceBooks}
        open={bulkOpen}
        products={selectedProducts}
        categories={data.categories}
        onRemoveProduct={(productId) =>
          setSelectedProductIds((current) => {
            const next = new Set(current);
            next.delete(productId);
            return next;
          })
        }
        onClose={() => setBulkOpen(false)}
        onApplied={() => {
          setBulkOpen(false);
          setSelectedProductIds(new Set());
        }}
      /> : null}
    </div>
  );
}

function CategoryModal({
  open,
  category,
  onClose,
}: {
  open: boolean;
  category: CategoryDto | null;
  onClose(): void;
}) {
  const [name, setName] = useState("");
  const [active, setActive] = useState(true);
  const [stockControlEnabled, setStockControlEnabled] = useState(true);
  const [sortOrder, setSortOrder] = useState(0);
  const [halfGroups, setHalfGroups] = useState<HalfAndHalfGroupDto[]>([]);
  const [defaultHalfGroupId, setDefaultHalfGroupId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setName(category?.name ?? "");
    setActive(category?.active ?? true);
    setStockControlEnabled(category?.stockControlEnabled ?? true);
    setSortOrder(category?.sortOrder ?? 0);
    setHalfGroups(category?.halfAndHalfGroups ?? []);
    setDefaultHalfGroupId(category?.defaultHalfAndHalfGroupId ?? null);
    setReason("");
    setPin("");
    setError(null);
  }, [category, open]);
  const mutation = useApiMutation(
    () =>
      category
        ? window.gastronomy.updateCategory({
            categoryId: category.id,
            name: name.trim(),
            active,
            sortOrder,
            reason: reason.trim(),
            authorizerPin: pin,
            stockControlEnabled,
            halfAndHalfGroups: halfGroups,
            defaultHalfAndHalfGroupId: defaultHalfGroupId,
          })
        : window.gastronomy.createCategory({
            name: name.trim(),
            stockControlEnabled,
            halfAndHalfGroups: halfGroups,
            defaultHalfAndHalfGroupId: defaultHalfGroupId,
          }),
    {
      onSuccess: onClose,
      onError: (value) => setError(humanError(value)),
    },
  );
  return (
    <OperationDialog
      area="Productos"
      crumb="Catálogo"
      open={open}
      onClose={onClose}
      closeDisabled={mutation.isPending}
      title={category ? `Editar · ${category.name}` : "Nueva categoría"}
      headingText={category ? "Editar categoría" : "Nueva categoría"}
      headingBadge={category ? "Edición" : "Alta"}
      width={820}
      description={
        category
          ? "Renombrá, ordená o desactivá la categoría con trazabilidad."
          : "Quedará disponible inmediatamente al crear o editar productos."
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate();
        }}
      >
        <OperationReview id={category ? "categoria-editar" : "categoria-nueva"} facts={category ? [{ label: "Categoría", value: category.name }, { label: "Estado", value: active ? "Activa" : "Inactiva" }] : []}
          authorization={category ? <>
              <Field label="Motivo del cambio">
                <Input
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Ej.: reorganización del menú"
                  required
                />
              </Field>
              <Field label="PIN de autorización">
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={pin}
                  onChange={(event) =>
                    setPin(event.target.value.replace(/\D/g, ""))
                  }
                  required
                />
              </Field>
          </> : null}>
        <Field label="Nombre de la categoría">
          <Input
            autoFocus
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (error) setError(null);
            }}
            placeholder="Ej.: Postres"
            maxLength={80}
            required
          />
        </Field>
        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-xs text-slate-700 bg-slate-50/50 cursor-pointer">
          <input
            type="checkbox"
            checked={stockControlEnabled}
            onChange={(event) => setStockControlEnabled(event.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
          />
          <div>
            <span className="font-semibold text-slate-800 block">
              Controlar stock en productos de esta categoría
            </span>
            <span className="text-slate-500 text-xs block mt-0.5">
              {category
                ? stockControlEnabled
                  ? "Al activar, los productos sin control de stock de esta categoría pasarán a tener control activo."
                  : "Al desactivar, todos los productos de esta categoría pasarán a estar sin control de stock."
                : "Define si los productos nuevos de esta categoría tendrán el control de stock activado por defecto."}
            </span>
          </div>
        </label>
        <section className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/40 p-3" aria-label="Grupos mitad y mitad">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Grupos mitad y mitad</h3>
            <p className="text-xs text-slate-600">Los productos pueden heredar el grupo predeterminado o elegir otro.</p>
          </div>
          <div className="space-y-2">
            {halfGroups.map((group, index) => (
              <div key={group.id} className="grid gap-2 sm:grid-cols-[1fr_230px_auto]">
                <Input aria-label={`Nombre del grupo ${index + 1}`} value={group.name} onChange={(event) => setHalfGroups((current) => current.map((item) => item.id === group.id ? { ...item, name: event.target.value } : item))} placeholder="Ej.: Pizzas clásicas" />
                <Select aria-label={`Precio del grupo ${index + 1}`} value={group.pricingMode ?? "GENERAL"} onChange={(event) => setHalfGroups((current) => current.map((item) => item.id === group.id ? { ...item, pricingMode: event.target.value === "GENERAL" ? undefined : event.target.value as HalfAndHalfGroupDto["pricingMode"] } : item))}>
                  <option value="GENERAL">Usar configuración general</option>
                  <option value="HALF_PLUS_HALF">Mitad del precio de cada variedad</option>
                  <option value="MOST_EXPENSIVE">Precio de la variedad más cara</option>
                </Select>
                <Button type="button" variant="secondary" onClick={() => { setHalfGroups((current) => current.filter((item) => item.id !== group.id)); if (defaultHalfGroupId === group.id) setDefaultHalfGroupId(null); }}>Quitar</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" onClick={() => setHalfGroups((current) => [...current, { id: crypto.randomUUID(), name: "" }])}><Plus size={15} /> Agregar grupo</Button>
          </div>
          {halfGroups.length ? <Field label="Grupo predeterminado (opcional)"><Select value={defaultHalfGroupId ?? ""} onChange={(event) => setDefaultHalfGroupId(event.target.value || null)}><option value="">Sin predeterminado</option>{halfGroups.filter((group) => group.name.trim()).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</Select></Field> : null}
        </section>
        {category ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Orden">
                <Input
                  type="number"
                  min={0}
                  value={sortOrder}
                  onChange={(event) => setSortOrder(Number(event.target.value))}
                />
              </Field>
              <label className="flex items-center gap-2 self-end rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(event) => setActive(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
                />
                Categoría activa
              </label>
            </div>
            {!active ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
                Para desactivarla, primero reasigná o desactivá todos sus
                productos activos.
              </p>
            ) : null}
          </>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700"
          >
            {error}
          </p>
        ) : null}
        </OperationReview>
        <OperationFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={
              !name.trim() ||
              (Boolean(category) &&
                (!Number.isInteger(sortOrder) ||
                  sortOrder < 0 ||
                  !reason.trim() ||
                  pin.length < 4)) ||
              mutation.isPending
            }
          >
            {mutation.isPending
              ? "Guardando…"
              : category
                ? "Guardar categoría"
                : "Crear categoría"}
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

function BulkProductsModal({
  open,
  products,
  priceBooks,
  categories,
  onRemoveProduct,
  onClose,
  onApplied,
}: {
  open: boolean;
  products: ProductDto[];
  priceBooks: PriceBooksDto | null;
  categories: CategoryDto[];
  onRemoveProduct(productId: string): void;
  onClose(): void;
  onApplied(): void;
}) {
  const [categoryId, setCategoryId] = useState("");
  const [active, setActive] = useState<"" | "ACTIVE" | "INACTIVE">("");
  const [adjustPrices, setAdjustPrices] = useState(false);
  // Preview one block; validation and writes always use the entire selection.
  const [previewPage, setPreviewPage] = useState(0);
  const previewSort = useTableSort(() => setPreviewPage(0));
  const pageSize = 50;
  const pageCount = Math.max(1, Math.ceil(products.length / pageSize));
  const effectivePage = Math.min(previewPage, pageCount - 1);
  const [mode, setMode] = useState<"PERCENTAGE" | "FIXED">("PERCENTAGE");
  const [value, setValue] = useState("");
  const [lists, setLists] = useState<Set<string>>(new Set());
  const books = priceBooks?.books ?? [];
  const baseId = books.find(book => book.isBase)?.id;
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setCategoryId("");
    setActive("");
    setAdjustPrices(false);
    setMode("PERCENTAGE");
    setValue("");
    setLists(new Set(baseId ? [baseId] : []));
    setReason("");
    setPin("");
    setError(null);
  }, [open, baseId]);
  const productIds = useMemo(() => products.map((product) => product.id), [products]);
  const parsedValue = (() => {
    const raw = value.trim();
    if (mode === "PERCENTAGE")
      return /^[+-]?\d+(?:[.,]\d{1,2})?$/.test(raw) ? Number(raw.replace(",", ".")) : null;
    const cents = parsePriceInput(raw.replace(/^[+-]/, ""));
    return cents === null ? null : raw.startsWith("-") ? -cents : cents;
  })();
  const {nextBooks, adjustmentError} = useMemo(() => {
    const nextBooks = new Map<string, NonNullable<ProductDto["priceBook"]>>();
    let adjustmentError = "";
    if (open && adjustPrices) {
      try {
        if (parsedValue == null) throw new Error("Ingresá una variación válida.");
        const selectedLists = [...lists];
        for (const product of products) {
          if (!product.priceBook) throw new Error("No se pudieron cargar todos los precios.");
          nextBooks.set(product.id, applyBookAdjustment(product.priceBook, books, selectedLists, mode, parsedValue));
        }
      } catch (err) { adjustmentError = humanError(err); }
    }
    return { nextBooks, adjustmentError };
  }, [open, adjustPrices, products, books, lists, mode, parsedValue]);
  const sortedProducts = previewSort.rows(products, {
    name: (row) => row.name,
    category: (row) => categories.find((category) => category.id === categoryId)?.name ?? row.categoryName,
    status: (row) => active === "" ? !row.active : active !== "ACTIVE",
    ...Object.fromEntries(books.map((book) => [book.id, (row: ProductDto) => {
      const config = nextBooks.get(row.id) ?? row.priceBook;
      return config ? (book.isBase ? config.baseMinor : calculateBookPrice(config.baseMinor, book.adjustmentBps, config.overrides[book.id], book.roundingIncrementMinor)) : null;
    }])),
  });
  const invalidPriceAdjustment = adjustPrices && (!books.length || !!adjustmentError);
  const hasChange = Boolean(categoryId || active || adjustPrices);
  const mutation = useApiMutation(
    (input: Parameters<typeof window.gastronomy.bulkUpdateProducts>[0]) =>
      window.gastronomy.bulkUpdateProducts(input),
    {
      onSuccess: onApplied,
      onError: (value) => setError(humanError(value)),
    },
  );
  return (
    <OperationDialog
      open={open}
      onClose={onClose}
      width={855}
      title={`Operación masiva · ${productIds.length} producto${productIds.length === 1 ? "" : "s"}`}
      description="Ingresá el PIN para autorizar los cambios."
      area="Productos"
      crumb="Catálogo / Edición por lote"
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (
            !productIds.length ||
            !hasChange ||
            invalidPriceAdjustment ||
            !reason.trim() ||
            pin.length < 4 ||
            mutation.isPending
          )
            return;
          mutation.mutate({
            productIds,
            categoryId: categoryId || null,
            active: active === "" ? null : active === "ACTIVE",
            priceAdjustment: adjustPrices
              ? {
                  mode,
                  value: parsedValue!,
                  priceListCodes: [],
                  bookIds: [...lists],
                }
              : null,
            reason,
            authorizerPin: pin,
          });
        }}
      >
        <OperationSection title="Qué se modifica">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Cambiar categoría">
              <Select
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">No cambiar</option>
                {categories
                  .filter((category) => category.active)
                  .map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Cambiar estado">
              <Select
                value={active}
                onChange={(event) => setActive(event.target.value as typeof active)}
              >
                <option value="">No cambiar</option>
                <option value="ACTIVE">Activar productos</option>
                <option value="INACTIVE">Desactivar productos</option>
              </Select>
            </Field>
          </div>
        </OperationSection>

        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <input
              type="checkbox"
              checked={adjustPrices}
              onChange={(event) => setAdjustPrices(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
            />
            Ajustar precios
          </label>
          {adjustPrices ? (
            <div className="mt-3 grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Tipo de ajuste">
                  <Select
                    value={mode}
                    onChange={(event) => setMode(event.target.value as typeof mode)}
                  >
                    <option value="PERCENTAGE">Porcentaje</option>
                    <option value="FIXED">Importe fijo por producto</option>
                  </Select>
                </Field>
                <Field
                  label={mode === "PERCENTAGE" ? "Variación (%)" : "Variación ($)"}
                  hint="Admite valores negativos para reducir."
                >
                  <Input
                    inputMode="decimal"
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    placeholder={
                      mode === "PERCENTAGE" ? "Ej.: 10 o -5" : "Ej.: 500 o -100"
                    }
                  />
                </Field>
              </div>
              <div>
                <p className="mb-2 text-xs font-bold text-slate-600">
                  Listas a modificar
                </p>
                <p className="mb-2 text-xs text-slate-600">
                  Ajustar la Principal actualiza los precios heredados. Si elegís otra
                  lista, el resultado queda como precio propio.
                </p>
                <div className="flex flex-wrap gap-3">
                  {books.map(({ id: code, name }) => (
                    <label
                      key={code}
                      className="flex items-center gap-2 text-xs font-semibold text-slate-600"
                    >
                      <input
                        type="checkbox"
                        checked={lists.has(code)}
                        onChange={(event) => {
                          setLists((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(code);
                            else next.delete(code);
                            return next;
                          });
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
                      />
                      {name}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </section>

        <OperationSection
          title="Vista previa del lote"
          aside={`${products.length} seleccionados`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
            <div>
              <h3 className="text-xs font-extrabold text-slate-800">
                Vista previa antes de aplicar
              </h3>
              <p className="text-xs text-slate-500">
                Revisá cada fila; podés quitar productos sin cerrar esta ventana.
              </p>
            </div>
            <Badge tone="orange">{products.length} seleccionados</Badge>
            {pageCount > 1 && (
              <nav
                aria-label="Páginas de la vista previa"
                className="flex items-center gap-2 text-xs"
              >
                <Button
                  variant="secondary"
                  type="button"
                  disabled={!effectivePage}
                  onClick={() => setPreviewPage(effectivePage - 1)}
                >
                  Anterior
                </Button>
                <span aria-live="polite">
                  {effectivePage + 1} de {pageCount}
                </span>
                <Button
                  variant="secondary"
                  type="button"
                  disabled={effectivePage + 1 >= pageCount}
                  onClick={() => setPreviewPage(effectivePage + 1)}
                >
                  Siguiente
                </Button>
              </nav>
            )}
          </div>
          {products.length ? (
            <div className="max-h-64 overflow-auto">
              <table className="dn-table min-w-[640px]">
                <thead>
                  <tr>
                    <SortHeader sort={previewSort} column="name">Producto</SortHeader>
                    <SortHeader sort={previewSort} column="category">Categoría</SortHeader>
                    <SortHeader sort={previewSort} column="status">Estado</SortHeader>
                    {books.map((book) => (
                      <SortHeader key={book.id} sort={previewSort} column={book.id} className="text-right">
                        {book.name}
                      </SortHeader>
                    ))}
                    <th className="w-20 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedProducts
                    .slice(effectivePage * pageSize, (effectivePage + 1) * pageSize)
                    .map((product) => {
                      const nextCategory = categoryId
                        ? (categories.find((category) => category.id === categoryId)
                            ?.name ?? product.categoryName)
                        : product.categoryName;
                      const nextActive =
                        active === "" ? product.active : active === "ACTIVE";
                      return (
                        <tr key={product.id}>
                          <td className="font-bold text-slate-900">{product.name}</td>
                          <td>
                            <PreviewChange
                              before={product.categoryName}
                              after={nextCategory}
                            />
                          </td>
                          <td>
                            <PreviewChange
                              before={product.active ? "Activo" : "Inactivo"}
                              after={nextActive ? "Activo" : "Inactivo"}
                            />
                          </td>
                          {books.map((book) => {
                            const before = product.priceBook;
                            const after = nextBooks.get(product.id) ?? before;
                            const amount = (cfg: NonNullable<typeof before>) =>
                              formatMoney(
                                book.isBase
                                  ? cfg.baseMinor
                                  : calculateBookPrice(
                                      cfg.baseMinor,
                                      book.adjustmentBps,
                                      cfg.overrides[book.id],
                                      book.roundingIncrementMinor,
                                    ),
                              );
                            return (
                              <td key={book.id} className="text-right">
                                <PreviewChange
                                  before={before ? amount(before) : "—"}
                                  after={after ? amount(after) : "—"}
                                />
                              </td>
                            );
                          })}
                          <td className="text-right">
                            <button
                              type="button"
                              aria-label={`Quitar ${product.name} del lote`}
                              title="Quitar del lote"
                              onClick={() => onRemoveProduct(product.id)}
                              className="focus-ring inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2 text-xs font-bold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <X size={13} aria-hidden="true" />
                              Quitar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          ) : (
            <p role="alert" className="px-3 py-4 text-xs text-rose-700">
              No quedan productos en este lote. Volvé y elegí al menos uno.
            </p>
          )}
        </OperationSection>

        {adjustmentError && (
          <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">
            {adjustmentError}
          </p>
        )}

        <OperationSection title="Autorización">
          <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
            <Field label="Motivo">
              <Input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Ej.: actualización de lista de septiembre"
              />
            </Field>
            <Field label="PIN de autorización">
              <Input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
                placeholder="••••"
              />
            </Field>
          </div>
        </OperationSection>
        <OperationNote tone="warning">
          El PIN autoriza los cambios seleccionados. Revisá la vista previa antes de
          aplicar.
        </OperationNote>
        {error ? (
          <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">
            {error}
          </p>
        ) : null}
        <OperationFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={
              !productIds.length ||
              !hasChange ||
              invalidPriceAdjustment ||
              !reason.trim() ||
              pin.length < 4 ||
              mutation.isPending
            }
          >
            {mutation.isPending ? "Aplicando…" : "Aplicar a seleccionados"}
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

function PreviewChange({
  before,
  after,
  invalid = false,
}: {
  before: string;
  after: string;
  invalid?: boolean;
}) {
  if (before === after)
    return <span className="text-xs text-slate-600">{before}</span>;
  return (
    <span className="inline-flex flex-col text-xs leading-4">
      <span className="text-slate-600 line-through">{before}</span>
      <span
        className={
          invalid ? "font-bold text-rose-700" : "font-bold text-brand-700"
        }
      >
        → {after}
      </span>
    </span>
  );
}

function CategoryTable({
  categories,
  products,
  query,
  setQuery,
  onEdit,
  onDelete,
  onCreate,
  onCreateProduct,
}: {
  categories: CategoryDto[];
  products: ProductDto[];
  query: string;
  setQuery(value: string): void;
  onEdit(category: CategoryDto): void;
  onDelete(category: CategoryDto): void;
  onCreate(): void;
  onCreateProduct(category: CategoryDto): void;
}) {
  const sort = useTableSort();
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, { active: number; total: number }>();
    for (const product of products) {
      const entry = counts.get(product.categoryId);
      if (entry) {
        entry.total += 1;
        if (product.active) entry.active += 1;
      } else {
        counts.set(product.categoryId, {
          active: product.active ? 1 : 0,
          total: 1,
        });
      }
    }
    return counts;
  }, [products]);
  const rows = categories
    .filter((category) =>
      category.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    )
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const sortedRows = sort.rows(rows, {
    order: (row) => row.sortOrder, name: (row) => row.name,
    active: (row) => categoryCounts.get(row.id)?.active ?? 0,
    stock: (row) => row.stockControlEnabled !== false,
    status: (row) => !row.active,
  });
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-slate-100 p-3">
        <div className="relative max-w-xl">
          <MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            aria-label="Buscar categorías"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar categoría"
            className="pl-9"
          />
        </div>
      </div>
      {rows.length ? (
        <div className="max-h-[calc(100vh-260px)] overflow-auto">
          <table className="dn-table min-w-[760px]">
            <thead>
              <tr>
                <SortHeader sort={sort} column="order">Orden</SortHeader>
                <SortHeader sort={sort} column="name">Categoría</SortHeader>
                <SortHeader sort={sort} column="active" className="text-right">Productos activos</SortHeader>
                <SortHeader sort={sort} column="stock">Control stock</SortHeader>
                <SortHeader sort={sort} column="status">Estado</SortHeader>
                <th className="text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((category) => {
                const counts = categoryCounts.get(category.id);
                return (
                  <tr key={category.id}>
                    <td>{category.sortOrder}</td>
                    <td className="font-bold text-slate-900">
                      {category.name}
                    </td>
                    <td className="text-right tabular-nums">
                      {counts?.active ?? 0} de {counts?.total ?? 0}
                    </td>
                    <td>
                      <Badge
                        tone={
                          category.stockControlEnabled !== false
                            ? "blue"
                            : "slate"
                        }
                      >
                        {category.stockControlEnabled !== false
                          ? "Habilitado"
                          : "Deshabilitado"}
                      </Badge>
                    </td>
                    <td>
                      <Badge tone={category.active ? "green" : "slate"}>
                        {category.active ? "Activo" : "Inactivo"}
                      </Badge>
                    </td>
                    <td className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="secondary"
                          className="h-8 px-2.5 text-xs"
                          disabled={!category.active}
                          onClick={() => onCreateProduct(category)}
                        >
                          <Plus size={14} /> Producto
                        </Button>
                        <Button
                          variant="secondary"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => onEdit(category)}
                        >
                          <PencilSimple size={14} /> Editar
                        </Button>
                        <button
                          type="button"
                          title={`Eliminar categoría ${category.name}`}
                          aria-label={`Eliminar categoría ${category.name}`}
                          onClick={() => onDelete(category)}
                          className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 text-rose-700 transition hover:bg-rose-50"
                        >
                          <Trash size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid h-64 place-items-center text-center">
          <div>
            <Package size={38} className="mx-auto text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-500">
              {query
                ? "No encontramos categorías con esa búsqueda."
                : "Todavía no hay categorías."}
            </p>
            <Button className="mt-3" onClick={onCreate}>
              <Plus /> Crear categoría
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function DeleteCategoryModal({
  category,
  onClose,
}: {
  category: CategoryDto | null;
  onClose(): void;
}) {
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (category) {
      setReason("");
      setPin("");
      setError(null);
    }
  }, [category]);
  const mutation = useApiMutation(
    () =>
      window.gastronomy.deleteCategory({
        categoryId: category!.id,
        reason: reason.trim(),
        authorizerPin: pin,
      }),
    { onSuccess: onClose, onError: (value) => setError(humanError(value)) },
  );
  return (
    <OperationDialog
      area="Productos"
      crumb="Catálogo"
      open={Boolean(category)}
      onClose={onClose}
      closeDisabled={mutation.isPending}
      title={`Eliminar categoría · ${category?.name ?? ""}`}
      headingText="Eliminar categoría"
      headingBadge="Irreversible"
      width={760}
      description="Esta acción es irreversible y no elimina productos ni historial."
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!category || !reason.trim() || pin.length < 4) return;
          mutation.mutate();
        }}
      >
        <OperationReview id="categoria-eliminar" facts={[{ label: "Categoría", value: category?.name }]} authorization={<>
        <Field label="Motivo">
          <Input
            autoFocus
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            required
          />
        </Field>
        <Field label="PIN de autorización">
          <Input
            type="password"
            inputMode="numeric"
            maxLength={8}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
            required
          />
        </Field>
        </>}>
        <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          Sólo se puede eliminar una categoría sin productos ni referencias
          históricas. Si tiene relaciones, desactivala desde Editar.
        </p>
        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700"
          >
            {error}
          </p>
        ) : null}
        </OperationReview>
        <OperationFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Volver
          </Button>
          <Button
            type="submit"
            disabled={!reason.trim() || pin.length < 4 || mutation.isPending}
          >
            Eliminar categoría
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

function DeleteProductModal({
  product,
  onClose,
}: {
  product: ProductDto | null;
  onClose(): void;
}) {
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (product) {
      setReason("");
      setPin("");
      setError(null);
    }
  }, [product]);
  const mutation = useApiMutation(
    () =>
      window.gastronomy.deleteProduct({
        productId: product!.id,
        reason: reason.trim(),
        authorizerPin: pin,
      }),
    { onSuccess: onClose, onError: (value) => setError(humanError(value)) },
  );
  return (
    <OperationDialog
      area="Productos"
      crumb="Catálogo"
      open={Boolean(product)}
      onClose={onClose}
      closeDisabled={mutation.isPending}
      title={`Eliminar producto · ${product?.name ?? ""}`}
      headingText="Eliminar producto"
      headingBadge="Irreversible"
      width={760}
      description="Esta acción es irreversible y no elimina ventas ni compras históricas."
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!product || !reason.trim() || pin.length < 4) return;
          mutation.mutate();
        }}
      >
        <OperationReview id="producto-eliminar" facts={[{ label: "Producto", value: product?.name }]} authorization={<>
        <Field label="Motivo">
          <Input
            autoFocus
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            required
          />
        </Field>
        <Field label="PIN de autorización">
          <Input
            type="password"
            inputMode="numeric"
            maxLength={8}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
            required
          />
        </Field>
        </>}>
        <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          Sólo se puede eliminar un producto sin ventas, compras ni variantes
          asociadas. Si tiene relaciones, desactivalo desde Editar.
        </p>
        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700"
          >
            {error}
          </p>
        ) : null}
        </OperationReview>
        <OperationFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Volver
          </Button>
          <Button
            type="submit"
            disabled={!reason.trim() || pin.length < 4 || mutation.isPending}
          >
            Eliminar producto
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

function EmptyProducts({ onCreate }: { onCreate(): void }) {
  return (
    <div className="grid h-64 place-items-center text-center">
      <div>
        <Package size={38} className="mx-auto text-slate-300" />
        <p className="mt-2 text-sm font-semibold text-slate-500">
          Todavía no hay productos
        </p>
        <Button className="mt-3" onClick={onCreate}>
          <Plus />
          Crear el primero
        </Button>
      </div>
    </div>
  );
}

const productSections = [
  ["general", "General"],
  ["prices", "Precios"],
  ["inventory", "Inventario"],
  ["variants", "Variantes"],
  ["history", "Historial"],
] as const;
type ProductTab = (typeof productSections)[number][0];

// Hydrate only the open record. Do not initialize an editable/duplicable form
// with a placeholder photo or overwrite a newer form with an old IPC result.
function ProductModal(props: Parameters<typeof ProductFormModal>[0]) {
  const source = props.product ?? props.duplicateSource;
  const id =
    props.open && source?.hasImage && !source.imageDataUrl ? source.id : null;
  const [photo, setPhoto] = useState<{ id: string; url: string | null } | null>(
    null,
  );
  const [failure, setFailure] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id) return;
    let live = true;
    window.gastronomy.getProductImage({ productId: id })
      .then((url) => {
        if (live) setPhoto({ id, url });
      })
      .catch((error) => {
        if (live) setFailure({ id, message: humanError(error) });
      });
    return () => {
      live = false;
    };
  }, [id, attempt]);
  const hydrated = useMemo(
    () =>
      id && photo?.id === id && source
        ? { ...source, hasImage: Boolean(photo.url), imageDataUrl: photo.url }
        : source,
    [id, photo, source],
  );
  if (id && photo?.id !== id)
    return (
      <OperationDialog
        open
        onClose={props.onClose}
        area="Productos"
        crumb="Ficha de producto"
        title={`Abrir ficha · ${source?.name ?? ""}`}
        headingText={`Abrir ficha · ${source?.name ?? ""}`}
        width={760}
      >
        {failure?.id === id ? (
          <div role="alert" className="dn-product-state dn-product-state--error">
            <div>
            <p>No se pudo cargar la foto. {failure.message}</p>
            <Button
              onClick={() => {
                setFailure(null);
                setAttempt((a) => a + 1);
              }}
            >
              Reintentar
            </Button>
            </div>
          </div>
        ) : (
          <div className="dn-product-state" role="status" aria-busy="true"><div className="dn-state-spinner" aria-hidden="true" /><p>Cargando la ficha del producto…</p></div>
        )}
      </OperationDialog>
    );
  return (
    <ProductFormModal
      {...props}
      product={props.product ? hydrated : null}
      duplicateSource={props.duplicateSource ? hydrated : null}
    />
  );
}

function HalfAndHalfAssignmentField({
  categories,
  categoryId,
  value,
  onChange,
  compact = false,
}: {
  categories: CategoryDto[];
  categoryId: string;
  value: HalfAndHalfAssignment;
  onChange(value: HalfAndHalfAssignment): void;
  compact?: boolean;
}) {
  const category = categories.find(({ id }) => id === categoryId);
  const groups = category?.halfAndHalfGroups ?? [];
  const defaultId = category?.defaultHalfAndHalfGroupId;
  return (
    <section className="pf-half-config space-y-2 rounded-xl border border-violet-200 bg-violet-50/40 p-3" aria-label="Configuración mitad y mitad">
      {!compact ? <div>
        <h3 className="text-sm font-bold text-slate-900">Mitad y mitad</h3>
        <p className="text-xs text-slate-600">Define qué grupos de esta categoría puede usar este producto.</p>
      </div> : <p className="text-xs text-slate-600">Define qué grupos puede usar este producto.</p>}
      <Select aria-label="Asignación mitad y mitad" value={value.mode === "GROUP" ? `GROUP:${value.groupId}` : value.mode} onChange={(event) => {
        const next = event.target.value;
        onChange(next === "DISABLED" ? { mode: "DISABLED" } : next.startsWith("GROUP:") ? { mode: "GROUP", groupId: next.slice(6) } : { mode: "INHERIT" });
      }}>
        <option value="INHERIT">Heredar{defaultId ? " (predeterminado)" : ""}</option>
        <option value="DISABLED">Desactivar</option>
        {groups.filter((group) => group.name.trim()).map((group) => <option key={group.id} value={`GROUP:${group.id}`}>{group.name}</option>)}
      </Select>
      {!groups.length ? <p className="text-xs text-slate-500">Esta categoría no tiene grupos configurados.</p> : null}
    </section>
  );
}

function ProductFormModal({
  open,
  product,
  duplicateSource,
  categories,
  allProducts,
  initialCategoryId,
  onClose,
  onDuplicate,
  onRequestVariant,
  onEditVariant,
  onAdjustStock,
  onOpenParent,
  onManageCost,
  onDeleteProduct,
  priceBooks,
  priceBooksLoaded,
  priceBooksError,
  costStatus,
  productCost,
}: {
  open: boolean;
  product: ProductDto | null;
  duplicateSource: ProductDto | null;
  priceBooks: PriceBookDto[];
  priceBooksLoaded: boolean;
  priceBooksError: string | null;
  costStatus: "hidden" | "loading" | "error" | "ready";
  productCost?: ProductCost;
  categories: CategoryDto[];
  allProducts?: ProductDto[];
  initialCategoryId: string | null;
  onClose(): void;
  onDuplicate?(product: ProductDto): void;
  onRequestVariant?: (product: ProductDto) => void;
  onEditVariant?: (variant: ProductDto) => void;
  onAdjustStock?: (product: ProductDto) => void;
  onOpenParent?: (parentProduct: ProductDto) => void;
  onManageCost?: (product: ProductDto) => void;
  onDeleteProduct?: (product: ProductDto) => void;
}) {
  const editing = Boolean(product);
  const isVariant = Boolean(product?.parentProductId);

  const parentProduct = useMemo(() => {
    if (!product?.parentProductId || !allProducts) return null;
    return allProducts.find((p) => p.id === product.parentProductId) ?? null;
  }, [allProducts, product?.parentProductId]);

  const variants = useMemo(() => {
    if (!product || product.parentProductId || !allProducts) return [];
    return allProducts.filter((p) => p.parentProductId === product.id);
  }, [allProducts, product]);
  const variantSort = useTableSort();
  const sortedVariants = variantSort.rows(variants, {
    name: (row) => row.name,
    price: (row) => row.priceBook?.baseMinor ?? row.prices.find((price) => price.priceListCode === "SALON")?.amountMinor ?? 0,
    stock: (row) => row.stockMinor,
    status: (row) => !row.active,
  });
  const [categoryId, setCategoryId] = useState("");
  const currentCategoryName = categories.find((item) => item.id === categoryId)?.name ?? product?.categoryName ?? "";
  const [halfAndHalf, setHalfAndHalf] = useState<HalfAndHalfAssignment>({ mode: "INHERIT" });
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [trackStock, setTrackStock] = useState(true);
  const [stock, setStock] = useState("");
  const [stockTarget, setStockTarget] = useState("");
  const [stockMin, setStockMin] = useState("");
  const [stockCritical, setStockCritical] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageProcessing, setImageProcessing] = useState(false);
  const [active, setActive] = useState(true);
  const [printInKitchen, setPrintInKitchen] = useState(true);
  const [kitchenName, setKitchenName] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [bookOverrides, setBookOverrides] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AuditEntryDto[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProductTab>("general");
  const nameInputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const initializedFormKeyRef = useRef("");
  const cleanDraftRef = useRef("");
  const submitLockRef = useRef(false);
  const [showDuplicateNotice, setShowDuplicateNotice] = useState(false);

  // Populate an opened record before its focused fields and dirty guard become interactive.
  useLayoutEffect(() => {
    if (!open) {
      initializedFormKeyRef.current = "";
      return;
    }
    const formKey = product
      ? `edit:${product.id}`
      : duplicateSource ? `duplicate:${duplicateSource.id}` : `new:${initialCategoryId ?? "default"}`;
    if (initializedFormKeyRef.current === formKey) return;
    initializedFormKeyRef.current = formKey;
    const initialCatId =
      duplicateSource?.categoryId ??
      product?.categoryId ??
      initialCategoryId ??
      categories.find((item) => item.active)?.id ??
      "";
    setCategoryId(initialCatId);
    setHalfAndHalf((duplicateSource ?? product)?.halfAndHalf ?? { mode: "INHERIT" });
    const selectedCategory = categories.find(
      (item) => item.id === initialCatId,
    );
    const initialTrackStock = duplicateSource
      ? duplicateSource.stockMinor != null
      : product
      ? product.stockMinor != null
      : (selectedCategory?.stockControlEnabled ?? true);
    const initialName = duplicateSource ? `${duplicateSource.name} (copia)` : product?.name ?? "";
    const initialCode = duplicateSource ? "" : product?.code ?? "";
    const initialStock = duplicateSource ? (duplicateSource.stockMinor == null ? "" : "0") : product?.stockMinor == null ? "" : String(product.stockMinor / 1000);
    const stockSource = duplicateSource ?? product;
    const initialTarget = stockSource?.stockTargetMinor == null ? "" : String(stockSource.stockTargetMinor / 1000);
    const initialMin = stockSource?.stockMinMinor == null ? "" : String(stockSource.stockMinMinor / 1000);
    const initialCritical = stockSource?.stockCriticalMinor == null ? "" : String(stockSource.stockCriticalMinor / 1000);
    const initialImage = stockSource?.imageDataUrl ?? null;
    const priceSource = duplicateSource ?? product;
    const initialPrice = priceSource ? moneyInput(priceSource.priceBook?.baseMinor ?? priceSource.prices.find((p) => p.priceListCode === "SALON")?.amountMinor ?? 0) : "";
    const initialOverrides = Object.fromEntries(Object.entries(priceSource?.priceBook?.overrides ?? {}).map(([id, amount]) => [id, moneyInput(amount)]));
    setTrackStock(initialTrackStock);
    setName(initialName);
    setCode(initialCode);
    setStock(initialStock);
    setActive(duplicateSource ? true : product?.active ?? true);
    const initialPrintInKitchen = stockSource?.printInKitchen ?? true;
    const initialKitchenName = stockSource?.kitchenName ?? "";
    setPrintInKitchen(initialPrintInKitchen);
    setKitchenName(initialKitchenName);
    setStockTarget(initialTarget);
    setStockMin(initialMin);
    setStockCritical(initialCritical);
    setImageDataUrl(initialImage);
    setImageProcessing(false);
    setBasePrice(initialPrice);
    setBookOverrides(initialOverrides);
    setReason("");
    setPin("");
    setError(null);
    cleanDraftRef.current = productDraftSnapshot([initialCatId, initialName, initialCode, initialTrackStock, initialStock, initialTarget, initialMin, initialCritical, initialImage, duplicateSource ? true : product?.active ?? true, initialPrice, initialOverrides, (duplicateSource ?? product)?.halfAndHalf ?? { mode: "INHERIT" }, initialPrintInKitchen, initialKitchenName]);
    setShowDuplicateNotice(Boolean(duplicateSource));
  }, [categories, initialCategoryId, open, product, duplicateSource]);

  const handleCategoryChange = (newCategoryId: string) => {
    setCategoryId(newCategoryId);
    setHalfAndHalf({ mode: "INHERIT" });
    if (!product) {
      const selectedCategory = categories.find(
        (item) => item.id === newCategoryId,
      );
      const enabled = selectedCategory?.stockControlEnabled ?? true;
      setTrackStock(enabled);
      if (!enabled) {
        setStock("");
        setStockTarget("");
        setStockMin("");
        setStockCritical("");
      }
    }
  };

  useEffect(() => {
    if (!open || !product || activeTab !== "history") {
      setHistory([]);
      setHistoryError(null);
      setHistoryLoading(false);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(null);
    Promise.all([
      window.gastronomy.getAuditLog({
        action: "PRODUCT_UPDATED",
        search: product.id,
        limit: 5,
      }),
      window.gastronomy.getAuditLog({
        action: "STOCK_ADJUSTED",
        search: product.id,
        limit: 5,
      }),
    ])
      .then((groups) => {
        const entries = groups
          .flat()
          .sort(
            (a, b) =>
              b.timestamp.localeCompare(a.timestamp) ||
              b.id.localeCompare(a.id),
          );
        if (!cancelled)
          setHistory(
            entries
              .filter((entry) => entry.entityId === product.id)
              .slice(0, 5),
          );
      })
      .catch(() => {
        if (!cancelled) {
          setHistory([]);
          setHistoryError(
            "No se pudo cargar el historial. Volvé a entrar a esta pestaña para reintentar.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, product, activeTab]);

  const hasDraftChanges = Boolean(
    (!product && cleanDraftRef.current && cleanDraftRef.current !== productDraftSnapshot([categoryId,name,code,trackStock,stock,stockTarget,stockMin,stockCritical,imageDataUrl,active,basePrice,bookOverrides,halfAndHalf,printInKitchen,kitchenName])) ||
    product &&
    (categoryId !== product.categoryId ||
      name !== product.name ||
      code !== (product.code ?? "") ||
      active !== product.active ||
      printInKitchen !== (product.printInKitchen ?? true) ||
      kitchenName !== (product.kitchenName ?? "") ||
      imageDataUrl !== (product.imageDataUrl ?? null) ||
      basePrice !== moneyInput(product.priceBook?.baseMinor ?? product.prices.find((p) => p.priceListCode === "SALON")?.amountMinor ?? 0) ||
      JSON.stringify(bookOverrides) !== JSON.stringify(Object.fromEntries(Object.entries(product.priceBook?.overrides ?? {}).map(([id, amount]) => [id, moneyInput(amount)]))) ||
      JSON.stringify(halfAndHalf) !== JSON.stringify(product.halfAndHalf ?? { mode: "INHERIT" }) ||
      trackStock !== (product.stockMinor != null) ||
      stock !==
        (product.stockMinor == null ? "" : String(product.stockMinor / 1000)) ||
      stockTarget !==
        (product.stockTargetMinor == null
          ? ""
          : String(product.stockTargetMinor / 1000)) ||
      stockMin !==
        (product.stockMinMinor == null
          ? ""
          : String(product.stockMinMinor / 1000)) ||
      stockCritical !==
        (product.stockCriticalMinor == null
          ? ""
          : String(product.stockCriticalMinor / 1000))),
  );
  const externalActionPending = useRef(false);
  const runExternalAction = async (action: () => void) => {
    if (externalActionPending.current) return;
    if (imageProcessing || mutation.isPending || submitLockRef.current) return;
    if (hasDraftChanges) {
      externalActionPending.current = true;
      try {
        if (
          !(await confirmPosAction({
            title: "¿Descartar los cambios del producto?",
            description: "Tenés cambios sin guardar. Si continuás, se perderán.",
            confirmLabel: "Descartar cambios",
            cancelLabel: "Seguir editando",
            destructive: true,
            context: "Productos / Producto",
          }))
        )
          return;
      } finally { externalActionPending.current = false; }
    }
    action();
  };
  const requestClose = () => runExternalAction(onClose);
  const tabs = isVariant
    ? productSections.filter(([id]) => id !== "variants")
    : productSections;
  const panelProps = (id: ProductTab) => ({
    "data-panel": id,
    ...(editing
      ? {
          role: "tabpanel" as const,
          id: `product-panel-${id}`,
          "aria-labelledby": `product-tab-${id}`,
          hidden: activeTab !== id,
        }
      : { id: `product-panel-${id}` }),
  });

  const parsedStockMinor = trackStock
    ? stock.trim()
      ? parseStockInput(stock)
      : 0
    : null;
  const invalidPrices = parsePriceInput(basePrice) == null || hasInvalidCalculatedBookPrice(basePrice, priceBooks, bookOverrides) || priceBooks.some((book) => !book.isBase && bookOverrides[book.id] !== undefined && parsePriceInput(bookOverrides[book.id] ?? "") == null);
  const parsedBaseMinor = parsePriceInput(basePrice);
  const invalidStock =
    trackStock && Boolean(stock.trim()) && parseStockInput(stock) == null;
  const parsedTarget =
    trackStock && stockTarget.trim() ? parseStockInput(stockTarget) : null;
  const parsedMin =
    trackStock && stockMin.trim() ? parseStockInput(stockMin) : null;
  const parsedCritical =
    trackStock && stockCritical.trim() ? parseStockInput(stockCritical) : null;
  const invalidInventory =
    trackStock &&
    (invalidStock ||
      (Boolean(stockTarget.trim()) && parsedTarget == null) ||
      (Boolean(stockMin.trim()) && parsedMin == null) ||
      (Boolean(stockCritical.trim()) && parsedCritical == null) ||
      (parsedCritical != null &&
        parsedMin != null &&
        parsedCritical > parsedMin) ||
      (parsedMin != null && parsedTarget != null && parsedMin > parsedTarget) ||
      (parsedCritical != null &&
        parsedTarget != null &&
        parsedCritical > parsedTarget));

  const mutation = useApiMutation(
    async (variables: { intent: "close" | "another"; isEditing: boolean; categoryId: string; run: () => Promise<unknown> }) => variables.run(),
    { onSuccess: (_result, variables) => {
      if (variables.intent === "another" && !variables.isEditing) {
        const stockEnabled = categories.find((item) => item.id === variables.categoryId)?.stockControlEnabled ?? true;
        const empty = productDraftSnapshot([variables.categoryId, "", "", stockEnabled, "", "", "", "", null, true, "", {}, { mode: "INHERIT" }, true, ""]);
        setTrackStock(stockEnabled); setName(""); setCode(""); setStock("");
        setStockTarget(""); setStockMin(""); setStockCritical(""); setImageDataUrl(null);
        setActive(true); setPrintInKitchen(true); setKitchenName(""); setBasePrice(""); setBookOverrides({}); setHalfAndHalf({ mode: "INHERIT" }); setError(null); setReason(""); setPin("");
        cleanDraftRef.current = empty; setShowDuplicateNotice(false);
        requestAnimationFrame(() => nameInputRef.current?.focus());
      } else onCloseRef.current();
    }, onError: (value) => setError(humanError(value)), onSettled: () => { submitLockRef.current = false; } },
  );

  const submit = (intent: "close" | "another") => {
    if (submitLockRef.current || mutation.isPending || imageProcessing) return;
    if (!name.trim()) { setError("Completá el nombre del producto."); return; }
    if (!categoryId) { setError("Seleccioná una categoría."); return; }
    if (!priceBooksLoaded) { setError("Esperá a que se carguen las listas de precios."); return; }
    if (parsePriceInput(basePrice) == null || hasInvalidCalculatedBookPrice(basePrice, priceBooks, bookOverrides) || priceBooks.some((book) => !book.isBase && bookOverrides[book.id] !== undefined && parsePriceInput(bookOverrides[book.id] ?? "") == null)) {
      setError("Completá precios válidos.");
      return;
    }
    if (invalidInventory) {
      setError(
        "Revisá el inventario: usá valores positivos de hasta tres decimales y respetá Crítico ≤ Mínimo ≤ Objetivo.",
      );
      return;
    }
    if (editing && !reason.trim()) {
      setError("Indicá el motivo del cambio.");
      return;
    }
    submitLockRef.current = true;
    const baseMinor = parsePriceInput(basePrice)!;
    const overrides = Object.fromEntries(Object.entries(bookOverrides).flatMap(([id, value]) => {
      const amount = parsePriceInput(value);
      return value.trim() && amount != null ? [[id, amount]] : [];
    }));
    const normalizedPrices: Array<{ priceListCode: "SALON" | "TAKEAWAY" | "DELIVERY"; amountMinor: number }> = [];
    const isEditing = Boolean(product);
    const run = () => product ? window.gastronomy.updateProduct({
      productId: product.id, categoryId, name, code: code || null,
      parentProductId: product.parentProductId ?? null, active,
      stockMinor: parsedStockMinor, stockTargetMinor: parsedTarget, stockMinMinor: parsedMin,
      stockCriticalMinor: parsedCritical, ...(imageDataUrl !== product.imageDataUrl ? { imageDataUrl } : {}), prices: normalizedPrices,
      priceBook: { baseMinor, overrides }, reason, authorizerPin: pin,
      halfAndHalf, printInKitchen, kitchenName: kitchenName.trim() || null,
    }) : window.gastronomy.createProduct({
      categoryId, name, code: code || null, stockMinor: parsedStockMinor,
      stockTargetMinor: parsedTarget, stockMinMinor: parsedMin,
      stockCriticalMinor: parsedCritical, imageDataUrl, prices: normalizedPrices,
      priceBook: { baseMinor, overrides },
      halfAndHalf, printInKitchen, kitchenName: kitchenName.trim() || null,
    });
    mutation.mutate({ intent, isEditing, categoryId, run });
  };

  return (
    <OperationDialog
      open={open}
      onClose={requestClose}
      closeDisabled={mutation.isPending}
      area="Productos"
      crumb={editing ? "Editar ficha" : "Alta de catálogo"}
      headingText={editing ? name || product?.name || "Producto" : "Nuevo producto"}
      headingBadge={editing ? active ? "Activo" : "Inactivo" : "Alta"}
      description={editing ? [currentCategoryName, code].filter(Boolean).join(" · ") : "Definí cómo se identifica, se vende y se controla el producto."}
      width={980}
      title={
        editing
          ? isVariant
            ? `Editar variante · ${product?.name ?? "variante"}`
            : `Editar · ${product?.name ?? "producto"}`
          : "Nuevo producto"
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit("close");
        }}
        className="pf-form grid gap-4"
        data-mode={editing ? "edit" : "create"}
      >
        <fieldset className="contents" disabled={mutation.isPending}>
        {editing ? (
          <div
            role="tablist"
            aria-label="Secciones de edición"
            className="pf-tablist flex flex-wrap gap-1 border-b border-slate-200 pb-2"
          >
            {tabs.map(([id, label]) => (
              <button
                key={id}
                id={`product-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                aria-controls={`product-panel-${id}`}
                tabIndex={activeTab === id ? 0 : -1}
                onClick={() => setActiveTab(id)}
                onKeyDown={(event) => {
                  if (
                    !["ArrowRight", "ArrowLeft", "Home", "End"].includes(
                      event.key,
                    )
                  )
                    return;
                  event.preventDefault();
                  const index = tabs.findIndex(([tab]) => tab === activeTab);
                  const next =
                    event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? tabs.length - 1
                        : (index +
                            (event.key === "ArrowRight"
                              ? 1
                              : tabs.length - 1)) %
                          tabs.length;
                  const nextId = tabs[next]?.[0];
                  if (!nextId) return;
                  setActiveTab(nextId);
                  document.getElementById(`product-tab-${nextId}`)?.focus();
                }}
                className={`pf-tab focus-ring rounded-lg px-3 py-2 text-xs font-bold ${activeTab === id ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-50"}`}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
        {isVariant ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <Copy size={16} className="shrink-0 text-amber-700" />
              <div>
                <span className="font-extrabold">
                  Este producto es una variante
                </span>
                {parentProduct ? (
                  <span className="text-amber-800">
                    {" "}
                    de «{parentProduct.name}».
                  </span>
                ) : (
                  <span className="text-amber-800">
                    {" "}
                    derivada de otro producto base.
                  </span>
                )}
              </div>
            </div>
            {parentProduct && onOpenParent ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  runExternalAction(() => onOpenParent(parentProduct))
                }
                className="h-7 border-amber-300 px-2.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                Ir a producto base
              </Button>
            ) : null}
          </div>
        ) : null}
        {showDuplicateNotice ? <div role="note" className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">Plantilla para revisar: se copian categoría, precios, imagen y niveles de stock. La existencia queda en cero (o sin control); no se copian código, identificadores, combos, recetas, costos ni historial. No se guardará hasta que confirmes.</div> : null}
        <div className="pf-panels">
        <div
          {...panelProps("general")}
          className="pf-panel grid gap-4 [&[hidden]]:hidden"
        >
          {editing && product ? <div className="pf-summary"><ProductSummaryMetrics priceMinor={parsedBaseMinor} stockMinor={parsedStockMinor} costStatus={costStatus} cost={costStatus === "ready" ? productCost : undefined} stockTracked={trackStock} /></div> : null}
          <div className="pf-general-identity"><OperationSection title="Identidad del producto" aside={editing ? "Ficha general" : "Alta nueva"}>
          <div className="pf-identity-fields">
            <Field label="Nombre" className="pf-name-field">
              <Input
                aria-label="Nombre"
                ref={nameInputRef}
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
                required={!editing || activeTab === "general"}
              />
            </Field>
            <div className="pf-identity-secondary">
              <Field label="Categoría">
                <Select
                  aria-label="Categoría"
                  value={categoryId}
                  onChange={(event) => handleCategoryChange(event.target.value)}
                >
                  {categories
                    .filter((item) => item.active)
                    .map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label="Código">
                <Input value={code} onChange={(event) => setCode(event.target.value)} placeholder="MUZG" />
              </Field>
            </div>
            <ProductKitchenFields printInKitchen={printInKitchen} kitchenName={kitchenName} onPrintChange={setPrintInKitchen} onNameChange={setKitchenName} />
          </div>
          </OperationSection></div>
          <div className="pf-general-photo"><OperationSection title="Foto del producto">
          <section
            className="pf-photo flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3"
            aria-label="Imagen del producto"
          >
            {imageDataUrl ? (
              <img
                src={imageDataUrl}
                alt="Vista previa del producto"
                className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 object-cover"
              />
            ) : null}
            <Field
              label="Foto del producto"
              hint="JPG, PNG o WebP hasta 10 MiB. Se optimiza automáticamente."
              className="min-w-[240px] flex-1"
            >
              <Input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs file:font-semibold file:text-slate-700"
                disabled={imageProcessing}
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setImageProcessing(true);
                  setError(null);
                  try {
                    setImageDataUrl(
                      (await convertProductImageToWebp(file)).dataUrl,
                    );
                  } catch (value) {
                    setError(humanError(value));
                  } finally {
                    setImageProcessing(false);
                    event.target.value = "";
                  }
                }}
              />
            </Field>
            {imageDataUrl ? (
              <Button
                type="button"
                variant="secondary"
                disabled={imageProcessing}
                onClick={() => setImageDataUrl(null)}
              >
                Quitar
              </Button>
            ) : null}
          </section>
          </OperationSection></div>
          <div className="pf-general-half"><OperationSection title="Mitad y mitad">
            <HalfAndHalfAssignmentField categories={categories} categoryId={categoryId} value={halfAndHalf} onChange={setHalfAndHalf} compact />
          </OperationSection></div>
          {editing ? <div className="pf-general-availability"><OperationSection title="Disponibilidad" aside={active ? "Activo" : "Inactivo"}>
              <label className="pf-availability-toggle flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(event) => setActive(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
                />
                Producto activo y disponible para nuevos pedidos
              </label>
              {!hasDraftChanges && <p className="text-xs text-slate-600">Para guardar cambios se pedirán el motivo y el PIN de autorización.</p>}
          </OperationSection></div> : null}
        </div>
        <div
          {...panelProps("prices")}
          className="pf-panel grid gap-3 [&[hidden]]:hidden"
        >
          <div className="pf-price-content">
          <PriceBookPricingEditor
            books={priceBooks}
            basePrice={basePrice}
            onBasePriceChange={setBasePrice}
            overrides={bookOverrides}
            onOverridesChange={setBookOverrides}
            variant="product-ficha"
            quickCost={editing && product ? <ProductCostQuickAccess cost={costStatus === "ready" ? productCost : undefined} costStatus={costStatus} onManage={onManageCost ? () => runExternalAction(() => onManageCost(product)) : undefined} /> : undefined}
          />
          {!priceBooksLoaded ? <p role="alert" className="rounded-md bg-rose-50 p-2 text-xs text-rose-700">No se pudieron cargar las listas de precios ({priceBooksError ?? "carga pendiente"}). No guardes precios hasta reintentar desde la pestaña Listas de precios.</p> : null}
          </div>
        </div>
        <div
          {...panelProps("inventory")}
          className="pf-panel grid gap-3 [&[hidden]]:hidden"
        >
          <div className="pf-inventory-grid">
            <OperationSection title="Existencias" aside={trackStock ? "Con control de stock" : "Sin control de stock"}>
              <label className="pf-stock-toggle flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={trackStock}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setTrackStock(checked);
                    if (!checked) {
                      setStock("");
                      setStockTarget("");
                      setStockMin("");
                      setStockCritical("");
                    } else if (!stock.trim()) {
                      setStock("0");
                    }
                    if (error) setError(null);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
                />
                Controlar stock de este producto
              </label>
              {trackStock ? (
                <Field label="Stock actual" hint="Existencia disponible al momento del alta o edición.">
                  <Input inputMode="decimal" value={stock} aria-invalid={invalidInventory} placeholder="0" onChange={(event) => { setStock(event.target.value); if (error) setError(null); }} />
                </Field>
              ) : (
                <p className="pf-untracked-note text-xs text-slate-500">Este producto se venderá sin descontar inventario ni alertar por existencias mínimas.</p>
              )}
              {editing && onAdjustStock && product ? (
                <Button type="button" className="justify-self-start" variant="secondary" onClick={() => runExternalAction(() => onAdjustStock(product))}>
                  <Package size={15} aria-hidden="true" /> Ajustar inventario
                </Button>
              ) : null}
            </OperationSection>
            <OperationSection title="Niveles de stock" aside="Crítico · Mínimo · Objetivo">
              {trackStock ? <>
                <div className="pf-stock-level-fields">
                  {(
                    [["Crítico", stockCritical, setStockCritical], ["Mínimo", stockMin, setStockMin], ["Objetivo", stockTarget, setStockTarget]] as const
                  ).map(([label, value, setter]) => (
                    <Field key={label} label={label}>
                      <Input inputMode="decimal" value={value} aria-invalid={invalidInventory} placeholder="0" onChange={(event) => { setter(event.target.value); if (error) setError(null); }} />
                    </Field>
                  ))}
                </div>
                <p className="pf-stock-level-hint text-xs text-slate-600">Admite hasta tres decimales. Los niveles deben respetar Crítico ≤ Mínimo ≤ Objetivo.</p>
                {editing && !invalidInventory ? <InventoryLevelsScale stockMinor={parsedStockMinor} criticalMinor={parsedCritical} minMinor={parsedMin} targetMinor={parsedTarget} /> : null}
              </> : <p className="pf-untracked-note text-xs text-slate-500">Activá el control de stock para configurar alertas y objetivo.</p>}
            </OperationSection>
          </div>
        </div>

        {editing && !isVariant ? (
          <div {...panelProps("variants")} className="pf-panel pf-variant-list [&[hidden]]:hidden">
            <OperationSection title="Variantes del producto" aside={`${variants.length} ${variants.length === 1 ? "variante" : "variantes"}`}>
              <div className="pf-variant-content space-y-3" aria-label="Variantes del producto">
              <div className="pf-variant-toolbar flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500">Cada variante tiene su propio precio y stock.</p>
                {onRequestVariant && product && variants.length > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      runExternalAction(() => onRequestVariant(product))
                    }
                    className="h-8 gap-1 border-indigo-200 px-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
                  >
                    <Plus size={14} /> Nueva variante
                  </Button>
                ) : null}
              </div>

              {variants.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold uppercase tracking-wider text-slate-500">
                      <tr>
                        <SortHeader sort={variantSort} column="name" className="px-3 py-2">Variante y código</SortHeader>
                        <SortHeader sort={variantSort} column="price" className="px-3 py-2 text-right">Precio Principal</SortHeader>
                        <SortHeader sort={variantSort} column="stock" className="px-3 py-2">Stock</SortHeader>
                        <SortHeader sort={variantSort} column="status" className="px-3 py-2">Estado</SortHeader>
                        <th className="px-3 py-2 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sortedVariants.map((variant) => {
                        const principalPrice = variant.priceBook?.baseMinor ?? variant.prices.find((p) => p.priceListCode === "SALON")?.amountMinor ?? 0;
                        return (
                          <tr key={variant.id} className="hover:bg-slate-50/60">
                            <td className="px-3 py-2.5 font-bold text-slate-800">
                              {variant.name}
                              <small className="block font-normal text-slate-600">{variant.code || "Sin código"}</small>
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-slate-700">
                              {formatMoney(principalPrice)}{Object.keys(variant.priceBook?.overrides ?? {}).length ? <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800" title="Tiene precios propios fijos en listas derivadas">Fijos</span> : null}
                            </td>
                            <td className="px-3 py-2.5">
                              {onAdjustStock ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    runExternalAction(() =>
                                      onAdjustStock(variant),
                                    )
                                  }
                                  className="font-bold text-brand-700 hover:underline"
                                  title="Ajustar inventario de esta variante"
                                >
                                  {variant.stockMinor == null
                                    ? "Sin control"
                                    : `${(variant.stockMinor / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 })} u.`}
                                </button>
                              ) : (
                                <span>
                                  {variant.stockMinor == null
                                    ? "Sin control"
                                    : `${(variant.stockMinor / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 })} u.`}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <Badge tone={variant.active ? "green" : "slate"}>
                                {variant.active ? "Activo" : "Inactivo"}
                              </Badge>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <div className="flex justify-end gap-1">
                                {onEditVariant ? (
                                  <Button type="button" variant="secondary" aria-label={`Editar ${variant.name}`}
                                    onClick={() => runExternalAction(() => onEditVariant(variant))}>
                                    <PencilSimple size={15} aria-hidden="true" /> Editar
                                  </Button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-indigo-200 bg-white/70 p-3 text-center">
                  <p className="text-xs text-slate-500">
                    Este producto todavía no tiene variantes cargadas.
                  </p>
                  {onRequestVariant && product ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        runExternalAction(() => onRequestVariant(product))
                      }
                      className="mt-2 h-7 px-2.5 text-xs font-bold"
                    >
                      <Plus size={13} /> Crear primera variante
                    </Button>
                  ) : null}
                </div>
              )}
              </div>
            </OperationSection>
          </div>
        ) : null}

        {editing ? (
          <div {...panelProps("history")} className="pf-panel pf-history [&[hidden]]:hidden">
            <OperationSection title="Historial reciente de cambios">
              <div className="pf-history-content">
              {historyLoading ? (
                <p className="px-3 py-3 text-xs text-slate-600">
                  Cargando cambios…
                </p>
              ) : historyError ? (
                <p role="alert" className="px-3 py-3 text-xs text-rose-700">
                  {historyError}
                </p>
              ) : history.length ? (
                <ul className="divide-y divide-slate-100">
                  {history.map((entry) => (
                    <li key={entry.id} className="pf-history-entry flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div className="pf-history-event">
                        <strong className="block">{auditActionLabel(entry.action)}</strong>
                        <span>{entry.reason || "Sin detalle"}</span>
                      </div>
                      <div className="pf-history-meta text-slate-600">
                        <span>{new Date(entry.timestamp).toLocaleDateString("es-AR")} · {new Date(entry.timestamp).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
                        <span>Operador: {entry.operatorName || entry.authorizerName || "Sistema"}{entry.authorizerName && entry.authorizerName !== entry.operatorName ? ` · Autorizó ${entry.authorizerName}` : ""}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-3 py-3 text-xs text-slate-600">
                  No hay ediciones ni ajustes de stock registrados.
                </p>
              )}
              </div>
            </OperationSection>
          </div>
        ) : null}
        </div>

        {editing && hasDraftChanges ? (
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-[1fr_150px]">
            <Field label="Motivo del cambio">
              <Input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Ej.: actualización de lista"
                required
              />
            </Field>
            <Field label="PIN de autorización">
              <Input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={pin}
                onChange={(event) =>
                  setPin(event.target.value.replace(/\D/g, ""))
                }
                required
              />
            </Field>
          </div>
        ) : null}

        {editing &&
        hasDraftChanges &&
        (!name.trim() || invalidPrices || invalidInventory) ? (
          <p role="status" className="text-xs font-medium text-amber-800">
            {!name.trim()
              ? "Completá el nombre en General."
              : invalidPrices
                ? "Revisá los importes en Precios."
                : "Revisá las cantidades y los niveles en Inventario."}
          </p>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700"
          >
            {error}
          </p>
        ) : null}
        <OperationFooter>
        <div className="pf-actionbar flex flex-wrap items-center justify-between gap-2">
          {editing && activeTab === "general" && product && onDeleteProduct ? (
            <button
              type="button"
              title={isVariant ? "Eliminar variante" : "Eliminar producto"}
              className="focus-ring inline-flex items-center gap-1.5 rounded-md px-2 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              disabled={mutation.isPending || imageProcessing}
              onClick={() => runExternalAction(() => onDeleteProduct(product))}
            >
              <Trash size={16} aria-hidden="true" />{" "}
              {isVariant ? "Eliminar variante" : "Eliminar producto"}
            </button>
          ) : null}
          {editing && activeTab === "general" && product && !isVariant && !product.comboDefinition && variants.length === 0 && onDuplicate ? <Button type="button" variant="secondary" disabled={mutation.isPending || imageProcessing} onClick={() => runExternalAction(() => onDuplicate(product))}>Duplicar producto</Button> : null}
          <div className="ml-auto flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={requestClose}
              disabled={mutation.isPending}
            >
              Cancelar
            </Button>
            {!editing ? <Button type="button" variant="secondary" disabled={!name.trim() || !categoryId || invalidPrices || !priceBooksLoaded || invalidInventory || imageProcessing || mutation.isPending} onClick={() => submit("another")}>Guardar y crear otro</Button> : null}
            <Button
              type="submit"
              disabled={
                !name.trim() ||
                !categoryId ||
                invalidPrices ||
                !priceBooksLoaded ||
                invalidInventory ||
                (editing &&
                  (!hasDraftChanges || pin.length < 4 || !reason.trim())) ||
                imageProcessing ||
                mutation.isPending
              }
            >
              {mutation.isPending
                ? "Guardando…"
                : editing
                  ? "Guardar cambios"
                  : "Guardar producto"}
            </Button>
          </div>
        </div>
        </OperationFooter>
        </fieldset>
      </form>
    </OperationDialog>
  );
}

const commonVariantAttributes = [
  "Chica",
  "Mediana",
  "Grande",
  "Porción",
  "Simple",
  "Doble",
  "Triple",
  "500 cc",
  "1 Litro",
  "Lata",
  "Docena",
  "Media docena",
] as const;

const variantPriceShortcuts = [
  { label: "Mismo precio", multiplier: 1 },
  { label: "+10%", multiplier: 1.1 },
  { label: "+20%", multiplier: 1.2 },
  { label: "+30%", multiplier: 1.3 },
  { label: "+50%", multiplier: 1.5 },
  { label: "-10%", multiplier: 0.9 },
  { label: "-20%", multiplier: 0.8 },
] as const;

function CreateVariantModal({
  baseProduct,
  categories,
  priceBooks,
  priceBooksLoaded,
  priceBooksError,
  onClose,
}: {
  baseProduct: ProductDto | null;
  categories: CategoryDto[];
  priceBooks: PriceBookDto[];
  priceBooksLoaded: boolean;
  priceBooksError: string | null;
  onClose(): void;
}) {
  const open = Boolean(baseProduct);
  const [categoryId, setCategoryId] = useState("");
  const [halfAndHalf, setHalfAndHalf] = useState<HalfAndHalfAssignment>({ mode: "INHERIT" });
  const [name, setName] = useState("");
  const [selectedAttribute, setSelectedAttribute] = useState("");
  const [printInKitchen, setPrintInKitchen] = useState(true);
  const [kitchenName, setKitchenName] = useState("");
  const [code, setCode] = useState("");
  const [trackStock, setTrackStock] = useState(false);
  const [stock, setStock] = useState("");
  const [stockTarget, setStockTarget] = useState("");
  const [stockMin, setStockMin] = useState("");
  const [stockCritical, setStockCritical] = useState("");
  const [copyImage, setCopyImage] = useState(true);
  const [customImageDataUrl, setCustomImageDataUrl] = useState<string | null>(
    null,
  );
  const [imageProcessing, setImageProcessing] = useState(false);
  const [basePrice, setBasePrice] = useState("");
  const [bookOverrides, setBookOverrides] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const initializedKeyRef = useRef("");

  const baseSalonPriceMinor = useMemo(() => {
    if (!baseProduct) return 0;
    return (
      baseProduct.prices.find((p) => p.priceListCode === "SALON")
        ?.amountMinor ?? 0
    );
  }, [baseProduct]);

  // Prefill before the variant is interactive, so initialization never overwrites the first edit.
  useLayoutEffect(() => {
    if (!baseProduct || !open) {
      initializedKeyRef.current = "";
      return;
    }
    if (initializedKeyRef.current === baseProduct.id) return;
    initializedKeyRef.current = baseProduct.id;

    const initialCatId =
      baseProduct.categoryId ||
      categories.find((category) => category.active)?.id ||
      "";
    setCategoryId(initialCatId);
    setHalfAndHalf({ mode: "INHERIT" });
    setName(`${baseProduct.name} `);
    setSelectedAttribute("");
    setPrintInKitchen(true);
    setKitchenName("");
    setCode(baseProduct.code ? `${baseProduct.code}-` : "");
    const initialTrack = baseProduct.stockMinor != null;
    setTrackStock(initialTrack);
    setStock("");
    setStockTarget(
      baseProduct.stockTargetMinor != null
        ? String(baseProduct.stockTargetMinor / 1000)
        : "",
    );
    setStockMin(
      baseProduct.stockMinMinor != null
        ? String(baseProduct.stockMinMinor / 1000)
        : "",
    );
    setStockCritical(
      baseProduct.stockCriticalMinor != null
        ? String(baseProduct.stockCriticalMinor / 1000)
        : "",
    );
    setCopyImage(Boolean(baseProduct.imageDataUrl));
    setCustomImageDataUrl(null);
    setImageProcessing(false);
    const initialPrice = baseProduct.priceBook?.baseMinor ?? baseSalonPriceMinor;
    setBasePrice(moneyInput(initialPrice));
    setBookOverrides({});
    setError(null);
  }, [
    baseProduct,
    open,
    categories,
    baseSalonPriceMinor,
  ]);

  const handleSelectAttribute = (attr: string) => {
    setSelectedAttribute(attr);
    if (baseProduct) {
      setName(`${baseProduct.name} ${attr}`.trim());
      if (baseProduct.code) {
        const cleanAttr = attr
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-zA-Z0-9]/g, "")
          .toUpperCase()
          .slice(0, 4);
        setCode(`${baseProduct.code}-${cleanAttr}`);
      }
    }
  };

  const applyPriceMultiplier = (multiplier: number) => {
    if (!baseProduct) return;
    if (multiplier === 1) {
      setBasePrice(moneyInput(baseProduct.priceBook?.baseMinor ?? baseSalonPriceMinor));
      return;
    }
    const newSalonMinor =
      Math.round(((baseProduct.priceBook?.baseMinor ?? baseSalonPriceMinor) * multiplier) / 100) * 100;
    setBasePrice(moneyInput(newSalonMinor));
  };

  const activeImageDataUrl = copyImage
    ? (baseProduct?.imageDataUrl ?? null)
    : customImageDataUrl;

  const parsedStockMinor = trackStock
    ? stock.trim()
      ? parseStockInput(stock)
      : 0
    : null;

  const invalidPrices = parsePriceInput(basePrice) == null || hasInvalidCalculatedBookPrice(basePrice, priceBooks, bookOverrides) || priceBooks.some((book) => !book.isBase && bookOverrides[book.id] !== undefined && parsePriceInput(bookOverrides[book.id] ?? "") == null);
  const invalidStock =
    trackStock && Boolean(stock.trim()) && parseStockInput(stock) == null;
  const parsedTarget =
    trackStock && stockTarget.trim() ? parseStockInput(stockTarget) : null;
  const parsedMin =
    trackStock && stockMin.trim() ? parseStockInput(stockMin) : null;
  const parsedCritical =
    trackStock && stockCritical.trim() ? parseStockInput(stockCritical) : null;
  const invalidInventory =
    trackStock &&
    (invalidStock ||
      (Boolean(stockTarget.trim()) && parsedTarget == null) ||
      (Boolean(stockMin.trim()) && parsedMin == null) ||
      (Boolean(stockCritical.trim()) && parsedCritical == null) ||
      (parsedCritical != null &&
        parsedMin != null &&
        parsedCritical > parsedMin) ||
      (parsedMin != null && parsedTarget != null && parsedMin > parsedTarget) ||
      (parsedCritical != null &&
        parsedTarget != null &&
        parsedCritical > parsedTarget));

  const mutation = useApiMutation(
    async (_unused: void) => {
      if (!baseProduct) throw new Error("Producto base requerido");
      if (baseProduct.parentProductId) {
        throw new Error("Una variante no puede tener variantes.");
      }
      const baseMinor = parsePriceInput(basePrice);
      if (baseMinor == null) throw new Error("Completá un precio Principal válido.");
      const overrides = Object.fromEntries(Object.entries(bookOverrides).flatMap(([id, value]) => {
        const amount = parsePriceInput(value);
        return value.trim() && amount != null ? [[id, amount]] : [];
      }));
      const normalizedPrices: Array<{ priceListCode: "SALON" | "TAKEAWAY" | "DELIVERY"; amountMinor: number }> = [];
      return window.gastronomy.createProduct({
        categoryId,
        halfAndHalf,
        name: name.trim(),
        code: code.trim() || null,
        parentProductId: baseProduct.id,
        printInKitchen, kitchenName: kitchenName.trim() || null,
        stockMinor: parsedStockMinor,
        stockTargetMinor: parsedTarget,
        stockMinMinor: parsedMin,
        stockCriticalMinor: parsedCritical,
        imageDataUrl: activeImageDataUrl,
        prices: normalizedPrices,
        priceBook: { baseMinor, overrides },
      });
    },
    { onSuccess: onClose, onError: (value) => setError(humanError(value)) },
  );

  const submit = () => {
    if (!baseProduct || baseProduct.parentProductId) {
      setError("Una variante no puede tener variantes.");
      return;
    }
    if (!name.trim()) {
      setError("Indicá el nombre de la variante.");
      return;
    }
    if (parsePriceInput(basePrice) == null || hasInvalidCalculatedBookPrice(basePrice, priceBooks, bookOverrides) || priceBooks.some((book) => !book.isBase && bookOverrides[book.id] !== undefined && parsePriceInput(bookOverrides[book.id] ?? "") == null)) {
      setError("Completá precios válidos.");
      return;
    }
    if (invalidInventory) {
      setError(
        "Revisá el inventario: usá valores positivos de hasta tres decimales y respetá Crítico ≤ Mínimo ≤ Objetivo.",
      );
      return;
    }
    const baseMinor = parsePriceInput(basePrice)!;
    mutation.mutate(undefined);
  };

  if (!baseProduct || baseProduct.parentProductId) return null;

  return (
    <OperationDialog
      area="Productos"
      crumb="Catálogo"
      open={open}
      onClose={onClose}
      closeDisabled={mutation.isPending}
      title={`Generar variante · ${baseProduct.name}`}
      headingText="Generar variante"
      headingBadge="Variante"
      width={1040}
      description="Creá una nueva presentación o tamaño derivado manteniendo la categoría y definiendo sus propios precios e inventario."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="grid gap-4"
      >
        <OperationReview id="variante-generar" facts={[{ label: "Producto base", value: baseProduct.name }, { label: "Categoría", value: baseProduct.categoryName }]}>
        <section
          aria-label="Información del producto base"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50/50 p-3"
        >
          <div className="flex items-center gap-3">
            {baseProduct.imageDataUrl ? (
              <img
                src={baseProduct.imageDataUrl}
                alt={baseProduct.name}
                className="h-11 w-11 shrink-0 rounded-lg border border-brand-200 object-cover"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-brand-200 bg-white text-brand-600">
                <Package size={22} />
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-brand-700">
                  Producto base
                </span>
                <Badge tone="blue">{baseProduct.categoryName}</Badge>
                {baseProduct.code ? (
                  <span className="font-mono text-xs text-slate-500">
                    {baseProduct.code}
                  </span>
                ) : null}
              </div>
              <p className="text-sm font-bold text-slate-900">
                {baseProduct.name}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="rounded-lg border border-brand-100 bg-white/80 px-2.5 py-1">
              <span className="text-slate-500">Precio Principal: </span>
              <strong className="text-slate-800">
                {formatMoney(baseProduct.priceBook?.baseMinor ?? baseSalonPriceMinor)}
              </strong>
            </div>
          </div>
        </section>

        <Field
          label="Categoría"
          hint="Por defecto se conserva la misma categoría del producto base"
        >
          <Select
            value={categoryId}
            onChange={(event) => { setCategoryId(event.target.value); setHalfAndHalf({ mode: "INHERIT" }); }}
          >
            {categories
              .filter((item) => item.active)
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
          </Select>
        </Field>
        <HalfAndHalfAssignmentField categories={categories} categoryId={categoryId} value={halfAndHalf} onChange={setHalfAndHalf} />

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-700">
            Presentación / Tamaño rápido sugerido:
          </label>
          <div className="flex flex-wrap gap-1.5">
            {commonVariantAttributes.map((attr) => (
              <button
                key={attr}
                type="button"
                onClick={() => handleSelectAttribute(attr)}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-xs font-medium transition",
                  selectedAttribute === attr
                    ? "border-brand-500 bg-brand-50 font-bold text-brand-700 ring-1 ring-brand-400"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50",
                )}
              >
                {attr}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_170px]">
          <Field
            label="Nombre de la nueva variante"
            hint="Nombre completo con el que aparecerá en pedidos y tickets"
          >
            <Input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={`Ej.: ${baseProduct.name} Grande`}
              required
            />
          </Field>
          <Field label="Código SKU / PLU" hint="Identificador opcional">
            <Input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="Ej.: MUZ-G"
            />
          </Field>
        </div>

        <ProductKitchenFields printInKitchen={printInKitchen} kitchenName={kitchenName} onPrintChange={setPrintInKitchen} onNameChange={setKitchenName} />

        <section
          className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
          aria-label="Precios propios de la variante"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Precios propios de la variante
              </h4>
              <p className="text-xs text-slate-500">
                Definí el precio independiente para cada lista de precios de
                esta variante.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-xs font-semibold text-slate-500">
                Ajuste rápido:
              </span>
              {variantPriceShortcuts.map(({ label, multiplier }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => applyPriceMultiplier(multiplier)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <PriceBookPricingEditor
            books={priceBooks}
            basePrice={basePrice}
            onBasePriceChange={setBasePrice}
            overrides={bookOverrides}
            onOverridesChange={setBookOverrides}
          />
          {!priceBooksLoaded ? <p role="alert" className="rounded-md bg-rose-50 p-2 text-xs text-rose-700">No se pudieron cargar las listas de precios ({priceBooksError ?? "carga pendiente"}). No es posible guardar la variante.</p> : null}
        </section>

        <section
          className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
          aria-label="Inventario"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={trackStock}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setTrackStock(checked);
                  if (!checked) {
                    setStock("");
                    setStockTarget("");
                    setStockMin("");
                    setStockCritical("");
                  } else if (!stock.trim()) {
                    setStock("0");
                  }
                  if (error) setError(null);
                }}
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
              />
              Controlar stock de esta variante
            </label>
            <Badge tone={trackStock ? "blue" : "slate"}>
              {trackStock ? "Con control de stock" : "Sin control de stock"}
            </Badge>
          </div>

          {trackStock ? (
            <div className="grid gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ["Stock actual", stock, setStock],
                  ["Objetivo", stockTarget, setStockTarget],
                  ["Mínimo", stockMin, setStockMin],
                  ["Crítico", stockCritical, setStockCritical],
                ] as const
              ).map(([label, value, setter]) => (
                <Field key={label} label={label}>
                  <Input
                    inputMode="decimal"
                    value={value}
                    aria-invalid={invalidInventory}
                    placeholder="0"
                    onChange={(event) => {
                      setter(event.target.value);
                      if (error) setError(null);
                    }}
                  />
                </Field>
              ))}
              <p className="text-xs text-slate-600 sm:col-span-2 lg:col-span-4">
                Admite hasta tres decimales. Los niveles deben respetar Crítico
                ≤ Mínimo ≤ Objetivo.
              </p>
            </div>
          ) : (
            <p className="py-1 text-xs italic text-slate-500">
              Esta variante se venderá sin descontar inventario.
            </p>
          )}
        </section>

        <section
          className="space-y-3 rounded-xl border border-slate-200 p-3"
          aria-label="Fotografía del producto"
        >
          {baseProduct.imageDataUrl ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={copyImage}
                onChange={(event) => {
                  setCopyImage(event.target.checked);
                  if (!event.target.checked) setCustomImageDataUrl(null);
                }}
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
              />
              Copiar foto del producto base
            </label>
          ) : null}

          {baseProduct.imageDataUrl && copyImage ? (
            <div className="flex items-center gap-3">
              <img
                src={baseProduct.imageDataUrl}
                alt="Foto heredada"
                className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover"
              />
              <p className="text-xs text-slate-500">
                Se utilizará la foto del producto base ({baseProduct.name}). Si
                querés asignar una foto distinta, desmarcá la casilla arriba.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              {customImageDataUrl ? (
                <img
                  src={customImageDataUrl}
                  alt="Vista previa de la variante"
                  className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 object-cover"
                />
              ) : null}
              <Field
                label="Foto propia de la variante (opcional)"
                hint="JPG, PNG o WebP hasta 10 MiB. Se optimiza automáticamente."
                className="min-w-[240px] flex-1"
              >
                <Input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={imageProcessing}
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    setImageProcessing(true);
                    setError(null);
                    try {
                      setCustomImageDataUrl(
                        (await convertProductImageToWebp(file)).dataUrl,
                      );
                    } catch (value) {
                      setError(humanError(value));
                    } finally {
                      setImageProcessing(false);
                      event.target.value = "";
                    }
                  }}
                />
              </Field>
              {customImageDataUrl ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={imageProcessing}
                  onClick={() => setCustomImageDataUrl(null)}
                >
                  Quitar
                </Button>
              ) : null}
            </div>
          )}
        </section>

        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700"
          >
            {error}
          </p>
        ) : null}

        </OperationReview>
        <OperationFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={
              !name.trim() ||
              !categoryId ||
              invalidPrices ||
              !priceBooksLoaded ||
              invalidInventory ||
              imageProcessing ||
              mutation.isPending
            }
          >
            {mutation.isPending ? "Creando variante…" : "Crear variante"}
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

function ModifierModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const [groupName, setGroupName] = useState("Extras");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mutation = useApiMutation(
    (input: Parameters<typeof window.gastronomy.createModifier>[0]) =>
      window.gastronomy.createModifier(input),
    {
      onSuccess: () => {
        setName("");
        setPrice("");
        onClose();
      },
      onError: (value) => setError(humanError(value)),
    },
  );
  return (
    <OperationDialog
      area="Productos"
      crumb="Catálogo"
      open={open}
      onClose={onClose}
      title="Nuevo modificador"
      headingBadge="Alta"
      width={735}
      description="Se podrá aplicar completo o a una mitad"
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const priceMinor = parseMoneyInput(price);
          if (
            !groupName.trim() ||
            !name.trim() ||
            priceMinor == null ||
            mutation.isPending
          )
            return;
          mutation.mutate({ groupName, name, priceMinor });
        }}
      >
        <OperationReview id="modificador-nuevo" facts={groupName.trim() ? [{ label: "Grupo", value: groupName.trim() }] : []}>
        <Field label="Grupo">
          <Input
            value={groupName}
            onChange={(event) => setGroupName(event.target.value)}
          />
        </Field>
        <Field label="Nombre">
          <Input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Extra queso"
          />
        </Field>
        <Field label="Precio">
          <Input
            inputMode="decimal"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            placeholder="0"
          />
        </Field>
        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700"
          >
            {error}
          </p>
        ) : null}
        </OperationReview>
        <OperationFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={
              !groupName.trim() ||
              !name.trim() ||
              parseMoneyInput(price) == null ||
              mutation.isPending
            }
          >
            Crear modificador
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

function StockModal({
  product,
  onClose,
}: {
  product: ProductDto | null;
  onClose(): void;
}) {
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("Inventario manual");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!product) return;
    setQuantity("");
    setReason("Inventario manual");
    setPin("");
    setError(null);
  }, [product]);
  const parsedQuantity = quantity.trim() ? parseStockInput(quantity) : null;
  const stockDifference = product?.stockMinor == null || parsedQuantity == null
    ? null
    : parsedQuantity - product.stockMinor;
  const invalidQuantity = Boolean(quantity.trim()) && parsedQuantity == null;
  const mutation = useApiMutation(
    (input: Parameters<typeof window.gastronomy.adjustStock>[0]) =>
      window.gastronomy.adjustStock(input),
    {
      onSuccess: () => {
        setQuantity("");
        setPin("");
        onClose();
      },
      onError: (value) => setError(humanError(value)),
    },
  );
  return (
    <OperationDialog
      open={Boolean(product)}
      onClose={onClose}
      title={`Ajustar stock · ${product?.name ?? ""}`}
      description="Ingresá la existencia final contada; se registrará la diferencia."
      area="Productos"
      crumb="Inventario / Recuento"
      width={740}
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (
            !product ||
            !quantity.trim() ||
            parsedQuantity == null ||
            invalidQuantity ||
            !reason.trim() ||
            pin.length < 4 ||
            mutation.isPending
          )
            return;
          mutation.mutate({
            productId: product.id,
            newStockMinor: parsedQuantity,
            reason,
            authorizerPin: pin,
          });
        }}
      >
        <OperationSection title="Producto">
          <OperationIdentity
            name={product?.name ?? ""}
            detail={
              product
                ? [product.code, product.categoryName].filter(Boolean).join(" · ")
                : ""
            }
            badge={product?.stockMinor == null ? "Stock sin control" : "Stock controlado"}
          />
        </OperationSection>
        <OperationSection title="Recuento de unidades">
          <OperationGrid columns={3}>
            <OperationMetric
              label="Existencia actual"
              value={
                product?.stockMinor == null
                  ? "Sin control"
                  : (product.stockMinor / 1000).toLocaleString("es-AR", {
                      maximumFractionDigits: 3,
                    })
              }
              hint="Antes de ajustar"
            />
            <Field
              label="Nueva existencia"
              hintMode={invalidQuantity ? "inline" : "help"}
              hint={
                invalidQuantity
                  ? "Ingresá un número mayor o igual a cero con hasta tres decimales."
                  : "Admite hasta tres decimales."
              }
            >
              <Input
                autoFocus
                inputMode="decimal"
                value={quantity}
                aria-invalid={invalidQuantity}
                onChange={(event) => {
                  setQuantity(event.target.value);
                  if (error) setError(null);
                }}
                className={invalidQuantity ? "border-rose-300" : ""}
                placeholder={
                  product?.stockMinor == null ? "0" : String(product.stockMinor / 1000)
                }
              />
            </Field>
            <OperationMetric
              label="Diferencia"
              value={
                stockDifference == null
                  ? "—"
                  : `${stockDifference > 0 ? "+" : stockDifference < 0 ? "−" : ""}${Math.abs(stockDifference / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 })}`
              }
              hint={
                product?.stockMinor == null
                  ? "No aplica sin control de stock"
                  : "Unidades a registrar"
              }
              tone={
                stockDifference != null && stockDifference < 0 ? "warning" : "neutral"
              }
            />
          </OperationGrid>
          <OperationNote>
            Ingresá la existencia final, no la cantidad que querés descontar. Se permiten
            cantidades decimales de hasta tres posiciones.
          </OperationNote>
        </OperationSection>
        <OperationSection title="Autorización">
          <OperationGrid>
            <Field label="Motivo">
              <Input value={reason} onChange={(event) => setReason(event.target.value)} />
            </Field>
            <Field label="PIN de autorización">
              <Input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
              />
            </Field>
          </OperationGrid>
        </OperationSection>
        {error ? (
          <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">
            {error}
          </p>
        ) : null}
        <OperationFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Volver
          </Button>
          <Button
            type="submit"
            disabled={
              !product ||
              !quantity.trim() ||
              invalidQuantity ||
              parsedQuantity == null ||
              !reason.trim() ||
              pin.length < 4 ||
              mutation.isPending
            }
          >
            Guardar stock
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}
