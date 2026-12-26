import { SortHeader, useTableSort } from "../components/table-sort";
import { StockAlternatives } from "../components/stock-alternatives";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import type {
  BootstrapDto,
  ProductDto,
  WebInboxEntry,
  WebOrderDraft,
} from "@gastronomy/contracts";
import { ArrowRight, Trash } from "@phosphor-icons/react";
import { kitchenItems } from "@gastronomy/domain";
import { useQueryClient } from "@tanstack/react-query";
import { bootstrapKey } from "../api";
import { orderPrintCoordinator } from "../order-print";
import { formatMoney as money, humanError, normalizeSearch } from "../lib";
import { InboxQueue, ReviewHeader, paymentLabel } from "./web-inbox-headings";
import type { WebInbox } from "./use-web-inbox";
import "./web-orders-inbox.css";
import {
  currentPosUnitPrice as itemPrice,
  hasCurrentPosPrice,
  originalRowIndices,
  reviewableWebItemUnitPrice,
  reviewableWebTotal,
  type ComplexWebOrderItem,
} from "./web-order-ui";

const WEB_ORDER_PRODUCT_OPTION_LIMIT = 100;
const signedMoney = (value: number) =>
  (value > 0 ? "+ " : value < 0 ? "− " : "") + money(Math.abs(value));
function draftFrom(entry: WebInboxEntry): WebOrderDraft {
  return {
    ...entry.draft,
    items: entry.draft.items.map((item) => ({ ...item })),
  };
}

type IndexedWebProduct = {
  product: ProductDto;
  searchText: string;
};

type WebDraftItem = WebOrderDraft["items"][number];
type WebOriginalItem = WebInboxEntry["original"]["submission"]["items"][number];

const WebOrderDraftItemRow = memo(function WebOrderDraftItemRow({
  index,
  item,
  data,
  originalItem,
  type,
  filteredProducts,
  filteredProductIds,
  activeProductsById,
  onUpdateItem,
  onRemoveItem,
}: {
  index: number;
  item: WebDraftItem;
  data: BootstrapDto;
  originalItem: WebOriginalItem | undefined;
  type: WebOrderDraft["type"];
  filteredProducts: readonly IndexedWebProduct[];
  filteredProductIds: ReadonlySet<string>;
  activeProductsById: ReadonlyMap<string, IndexedWebProduct>;
  onUpdateItem: (index: number, patch: Partial<WebDraftItem>) => void;
  onRemoveItem: (index: number) => void;
}) {
  const selectOptions = useMemo(() => {
    const selected =
      item.productRef && !filteredProductIds.has(item.productRef)
        ? activeProductsById.get(item.productRef)
        : undefined;
    const list = selected ? [selected, ...filteredProducts] : filteredProducts;
    return list.map(({ product }) => (
      <option key={product.id} value={product.id}>
        {product.name}
      </option>
    ));
  }, [
    filteredProducts,
    filteredProductIds,
    activeProductsById,
    item.productRef,
  ]);

  const product = data.products.find((candidate) => candidate.id === item.productRef);
  const isComplexItem = Boolean(
    item.secondHalfRef || item.selections !== undefined || product?.comboDefinition,
  );
  return (
    <tr>
      <td data-label="Recibido en la web">
        <div className="wb-iname">
          {originalItem?.name ?? "Sin referencia web"}
        </div>
        <small className="wb-quiet">
          {originalItem
            ? money(originalItem.unitPriceMinor) + " web / u."
            : "Ver solicitud original"}
        </small>
        {item.secondHalfRef ? (
          <div className="wb-complex-selection">
            <small>Mitad y mitad: {product?.name ?? item.productRef} + {data.products.find((candidate) => candidate.id === item.secondHalfRef)?.name ?? item.secondHalfRef}</small>
          </div>
        ) : null}
        {item.selections?.map((selection) => {
          const slot = product?.comboDefinition?.slots.find((value) => value.id === selection.slotId);
          const selected = data.products.find((candidate) => candidate.id === selection.productId);
          return <div className="wb-complex-selection" key={selection.slotId}><small>{slot?.name ?? selection.slotId} × {slot?.quantity ?? 1}: {selected?.name ?? selection.productId}</small></div>;
        })}
        {product?.comboDefinition && !item.selections?.length ? (
          <div className="wb-complex-selection"><small>El pedido no incluye las opciones del combo.</small></div>
        ) : null}
      </td>
      <td data-label="Cantidad">
        <input
          className="wb-field"
          aria-label={`Cantidad artículo ${index + 1}`}
          type="number"
          min="1"
          max="99"
          value={item.quantity}
          onChange={(e) =>
            onUpdateItem(index, {
              quantity: Math.min(99, Math.max(1, Math.floor(Number(e.target.value) || 1))),
            })
          }
        />
      </td>
      <td data-label="Producto POS">
        {isComplexItem ? (
          <div className="wb-select-price">
            <strong>{product?.name ?? item.productRef}</strong>
            <small>Selección del cliente · producto base bloqueado</small>
            <small className="wb-cprice">
              {reviewableWebItemUnitPrice(data, item as ComplexWebOrderItem, type) === null
                ? "Selección o precio no válido"
                : `${money(reviewableWebItemUnitPrice(data, item as ComplexWebOrderItem, type)!)} / u.`}
            </small>
          </div>
        ) : (
        <div className="wb-select-price">
          <select
            aria-label={`Producto POS para artículo ${index + 1}`}
            className="wb-field"
            value={product ? item.productRef : ""}
            onChange={(e) =>
              onUpdateItem(index, { productRef: e.target.value })
            }
          >
            <option value="">Seleccionar producto…</option>
            {selectOptions}
          </select>
          <small className="wb-cprice">
            {hasCurrentPosPrice(product, type)
              ? money(itemPrice(product, type)) + " / u."
              : "Sin precio POS"}
          </small>
        </div>
        )}
      </td>
      <td data-label="Nota">
        <input
          className="wb-field"
          aria-label={`Nota artículo ${index + 1}`}
          placeholder="Sin nota"
          value={item.notes}
          onChange={(e) => onUpdateItem(index, { notes: e.target.value })}
        />
      </td>
      <td data-label="Acción">
        <button
          type="button"
          className="wb-del"
          aria-label={`Quitar artículo ${index + 1}`}
          onClick={() => onRemoveItem(index)}
        >
          <Trash className="wb-icon" aria-hidden="true" />
        </button>
      </td>
    </tr>
  );
});

export function WebOrdersInbox({
  data,
  inbox,
  initialEntryId,
}: {
  data: BootstrapDto;
  inbox: WebInbox;
  initialEntryId?: string | null;
}) {
  // Keep the revision being edited, even if a poll replaces or prunes the row.
  const [selected, setSelected] = useState<WebInboxEntry | null>(null);
  const selectedId = selected?.original.id ?? null;
  const entries = useMemo(() => {
    const fresh = inbox.snapshot?.entries ?? [];
    if (!selected) return fresh;
    return fresh.some((entry) => entry.original.id === selected.original.id)
      ? fresh.map((entry) => entry.original.id === selected.original.id ? selected : entry)
      : [selected, ...fresh];
  }, [inbox.snapshot?.entries, selected]);
  const [draft, setDraft] = useState<WebOrderDraft | null>(null);
  const [sourceRows, setSourceRows] = useState<(number | null)[]>([]);
  const [productFilter, setProductFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [targetId, setTargetId] = useState(initialEntryId);
  useEffect(() => {
    // Open the fresh entry, never a counter snapshot or an already processed request.
    if (!targetId || !inbox.snapshot?.entries) return;
    const target = inbox.snapshot.entries.find((row) => row.original.id === targetId);
    if (target?.status === "PENDING") setSelected(target);
    else setNotice("La solicitud ya no está pendiente. Revisá la bandeja actualizada.");
    setTargetId(null);
  }, [targetId, inbox.snapshot?.entries]);
  const [printOrderId, setPrintOrderId] = useState<string | null>(null);
  const [printOrderNumber, setPrintOrderNumber] = useState<number | null>(null);
  const [printJobId, setPrintJobId] = useState<string | null>(null);
  const itemSort = useTableSort();
  const [rejectReason, setRejectReason] = useState("");
  const canEdit =
    data.currentUser.permissions.includes("*") ||
    data.currentUser.permissions.includes("orders.edit");
  const canConfirm =
    (data.currentUser.permissions.includes("*") ||
      data.currentUser.permissions.includes("orders.create")) &&
    data.cashSession?.status === "OPEN";
  const queryClient = useQueryClient();
  useEffect(() => {
    setDraft(selected ? draftFrom(selected) : null);
    setSourceRows(selected ? originalRowIndices(selected) : []);
    setRejectReason("");
    setProductFilter("");
  }, [selectedId]);
  const activeProducts = useMemo<IndexedWebProduct[]>(
    () =>
      data.products
        .filter((product) => product.active)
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
  const selectableProducts = useMemo(
    () => activeProducts.filter(({ product }) => !product.comboDefinition),
    [activeProducts],
  );
  const needsProductFilter =
    selectableProducts.length > WEB_ORDER_PRODUCT_OPTION_LIMIT;
  const filteredActiveProducts = useMemo(() => {
    if (!needsProductFilter) return selectableProducts;
    const query = normalizeSearch(productFilter);
    const matching = query
      ? selectableProducts.filter((entry) => entry.searchText.includes(query))
      : selectableProducts;
    return matching.slice(0, WEB_ORDER_PRODUCT_OPTION_LIMIT);
  }, [selectableProducts, needsProductFilter, productFilter]);
  const filteredActiveProductIds = useMemo(
    () => new Set(filteredActiveProducts.map((entry) => entry.product.id)),
    [filteredActiveProducts],
  );
  const addProductOptions = useMemo(
    () =>
      filteredActiveProducts.map(({ product }) => (
        <option key={product.id} value={product.id}>
          {product.name}
        </option>
      )),
    [filteredActiveProducts],
  );
  const updateDraftItem = useCallback(
    (index: number, patch: Partial<WebDraftItem>) =>
      setDraft((current) =>
        current
          ? {
              ...current,
              items: current.items.map((row, i) =>
                i === index ? { ...row, ...patch } : row,
              ),
            }
          : current,
      ),
    [],
  );
  const removeDraftItem = useCallback((index: number) => {
    setSourceRows((rows) => rows.filter((_, i) => i !== index));
    setDraft((current) =>
      current
        ? {
            ...current,
            items: current.items.filter((_, i) => i !== index),
          }
        : current,
    );
  }, []);
  const estimatedTotal = useMemo(
    () => (draft ? reviewableWebTotal(data, draft) : null),
    [data.products, draft],
  );
  const savedTotal = useMemo(
    () => (selected ? reviewableWebTotal(data, selected.draft) : null),
    [data.products, selected],
  );
  const originalTotal = selected?.original.quotedTotalMinor ?? 0;
  const deltaOriginal =
    estimatedTotal === null ? null : estimatedTotal - originalTotal;
  const deltaSaved =
    estimatedTotal === null || savedTotal === null
      ? null
      : estimatedTotal - savedTotal;
  const draftChanged = Boolean(
    selected &&
    draft &&
    JSON.stringify(draft) !== JSON.stringify(selected.draft),
  );
  const reportDraftError = (error: unknown) => {
    const message = humanError(error);
    setError(message);
    // Another channel may have confirmed since the inbox opened. Refresh
    // inventory, not the edited draft, and never repeat the rejected write.
    if (/stock insuficiente/i.test(message))
      void queryClient.invalidateQueries({ queryKey: bootstrapKey });
  };
  const saveDraft = async () => {
    if (
      !selected ||
      !draft ||
      busy ||
      !canEdit ||
      selected.status !== "PENDING"
    )
      return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await window.gastronomy.saveWebOrderDraft({
        id: selected.original.id,
        revision: selected.revision,
        draft,
      });
      setSelected(updated);
      inbox.updateEntry(updated);
      setNotice("Borrador guardado. El pedido todavía no está confirmado.");
    } catch (e) {
      reportDraftError(e);
    } finally {
      setBusy(false);
    }
  };
  const printKitchen = async (orderId: string, orderNumber: number) => {
    setPrintOrderId(orderId);
    setPrintOrderNumber(orderNumber);
    setBusy(true);
    setError(null);
    try {
      const result = await orderPrintCoordinator.run({
        orderId,
        orderNumber,
        kind: "KITCHEN_ORDER",
      });
      setPrintOrderId(
        result.status === "SKIPPED" || result.status === "PRINTED"
          ? null
          : orderId,
      );
      setNotice(
        result.status === "SKIPPED"
          ? "Pedido creado. Impresión omitida por configuración."
          : "Pedido creado y enviado a impresión.",
      );
    } catch (e) {
      setError(
        `El pedido ya existe; falló la impresión. Reintentá sin volver a confirmar. ${humanError(e)}`,
      );
    } finally {
      setBusy(false);
      try {
        const latest = await queryClient.fetchQuery({
          queryKey: bootstrapKey,
          queryFn: () =>
            window.gastronomy.bootstrap({ deliveryScope: "OPERATIONAL" }),
        });
        const failedJob = latest.printJobs.find(
          (job) =>
            job.orderId === orderId &&
            job.kind === "KITCHEN_ORDER" &&
            ["FAILED", "QUEUED", "RECOVERING"].includes(job.status),
        );
        setPrintJobId(failedJob?.id ?? null);
      } catch {
        /* Keep the already-created order; the global print status remains available. */
      }
    }
  };
  const confirm = async () => {
    if (
      !selected ||
      !draft ||
      busy ||
      !canConfirm ||
      estimatedTotal === null ||
      selected.status !== "PENDING"
    )
      return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      // Persist explicitly before confirm; a revision conflict must never duplicate a POS order.
      const saved = draftChanged
        ? await window.gastronomy.saveWebOrderDraft({
            id: selected.original.id,
            revision: selected.revision,
            draft,
          })
        : selected;
      if (draftChanged) {
        setSelected(saved);
        inbox.updateEntry(saved);
      }
      const result = await window.gastronomy.confirmWebOrder({
        id: saved.original.id,
        revision: saved.revision,
        expectedTotalMinor: estimatedTotal,
      });
      const confirmed = { ...saved, status: "CONFIRMED" as const, orderId: result.order.id };
      setSelected(confirmed);
      inbox.updateEntry(confirmed);
      if (result.created) {
        await queryClient.invalidateQueries({ queryKey: bootstrapKey });
        if (kitchenItems(result.order.items).length) await printKitchen(result.order.id, result.order.number);
        else setNotice("Pedido creado sin productos para imprimir en cocina.");
      } else setNotice("El pedido POS ya estaba creado; no se duplicó.");
    } catch (e) {
      reportDraftError(e);
    } finally {
      setBusy(false);
    }
  };
  const reject = async () => {
    if (
      !selected ||
      busy ||
      !canEdit ||
      selected.status !== "PENDING" ||
      !rejectReason.trim()
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await window.gastronomy.rejectWebOrder({
        id: selected.original.id,
        revision: selected.revision,
        reason: rejectReason.trim(),
      });
      inbox.updateEntry({ ...selected, status: "REJECTED" });
      setSelected(null);
      setRejectReason("");
      setNotice("Pedido rechazado.");
    } catch (e) {
      setError(humanError(e));
    } finally {
      setBusy(false);
    }
  };
  const pending = selected?.status === "PENDING";
  const delivery = draft?.type === "DELIVERY";
  const closed = data.cashSession?.status !== "OPEN";
  const messages = (
    <>
      {error && (
        <p role="alert" className="wb-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="wb-notice">
          {notice}
        </p>
      )}
    </>
  );
  return (
    <div className="wb">
      {!selected && messages}
      <div className="wb-board">
        <InboxQueue
          entries={entries}
          selectedId={selectedId}
          busy={busy}
          status={inbox.status}
          loading={inbox.retrying || (!inbox.snapshot?.entries && inbox.status.current)}
          onReload={() => void inbox.retry()}
          onSelect={(id) => {
            if (busy || id === selectedId) return;
            setTargetId(null);
            setSelected(entries.find((entry) => entry.original.id === id) ?? null);
            setError(null);
            setNotice(null);
          }}
        />
        {selected && draft ? (
          <article className="wb-box" key={selected.original.id}>
            <ReviewHeader entry={selected} customerName={draft.customerName} />
            <fieldset disabled={busy || !pending || !canEdit}>
              <legend className="sr-only">Edición del pedido web</legend>
              <section className="wb-chapter">
                <h4 className="wb-band">
                  <span className="wb-num">01</span>Cliente y{" "}
                  {delivery ? "entrega" : "retiro"}
                </h4>
                <div className="wb-fields">
                  <label>
                    <span className="wb-lab">Cliente</span>
                    <input
                      className="wb-field"
                      aria-label="Cliente del pedido web"
                      value={draft.customerName}
                      onChange={(e) =>
                        setDraft({ ...draft, customerName: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    <span className="wb-lab">Teléfono</span>
                    <input
                      className="wb-field"
                      type="tel"
                      aria-label="Teléfono del pedido web"
                      value={draft.customerPhone}
                      onChange={(e) =>
                        setDraft({ ...draft, customerPhone: e.target.value })
                      }
                    />
                  </label>
                  {delivery ? (
                    <label>
                      <span className="wb-lab">Dirección</span>
                      <textarea
                        className="wb-field"
                        rows={1}
                        aria-label="Dirección de entrega"
                        value={draft.deliveryAddress}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            deliveryAddress: e.target.value,
                          })
                        }
                      />
                    </label>
                  ) : (
                    <div>
                      <span className="wb-lab">Modalidad</span>
                      <span className="wb-field">Retiro en el local</span>
                    </div>
                  )}
                </div>
                <p className="wb-fine">
                  <b>Pago informado:</b>{" "}
                  {delivery && selected.original.submission.fulfillment.location && (
                    <span className="block">
                      Punto indicado por el cliente: {selected.original.submission.fulfillment.location.latitude.toFixed(6)}, {selected.original.submission.fulfillment.location.longitude.toFixed(6)}
                      {draft.deliveryAddress !== selected.original.submission.fulfillment.address && " · Dirección modificada: revisá el punto y el envío."}
                    </span>
                  )}
                  {paymentLabel(selected.original.submission.paymentMethod)} ·
                  No verificado
                </p>
              </section>
              <section className="wb-chapter">
                <h4 className="wb-band">
                  <span className="wb-num">02</span>Revisión de productos
                </h4>
                {selected.status === "PENDING" && canEdit && data.settings.stockEnabled && (
                  <StockAlternatives mode="web" data={data} draft={draft} busy={busy}
                    onChange={(index, product) => {
                      updateDraftItem(index, { productRef: product.id });
                      setError(null);
                      setNotice("Cambio en el borrador. Revisá el precio y la nota antes de confirmar.");
                    }} />
                )}
                {needsProductFilter && (
                  <label>
                    <span className="wb-lab">
                      Buscar producto POS · Hasta{" "}
                      {WEB_ORDER_PRODUCT_OPTION_LIMIT} de{" "}
                      {selectableProducts.length} productos simples activos
                    </span>
                    <input
                      className="wb-field"
                      aria-label="Buscar producto POS"
                      placeholder="Buscar por nombre o código…"
                      value={productFilter}
                      onChange={(e) => setProductFilter(e.target.value)}
                    />
                  </label>
                )}
                <table
                  className="wb-items"
                  aria-label="Comparación de artículos web y POS"
                >
                  <thead>
                    <tr>
                      <SortHeader sort={itemSort} column="original">Recibido en la web</SortHeader>
                      <SortHeader sort={itemSort} column="quantity">Cant.</SortHeader>
                      <SortHeader sort={itemSort} column="product">Producto POS</SortHeader>
                      <SortHeader sort={itemSort} column="note">Nota</SortHeader>
                      <th scope="col">
                        <span className="sr-only">Acción</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {itemSort.rows(
                      draft.items.map((item, index) => ({ item, index })),
                      {
                        original: ({ index }) => selected.original.submission.items[sourceRows[index] ?? -1]?.name,
                        quantity: ({ item }) => item.quantity,
                        product: ({ item }) => activeProductsById.get(item.productRef ?? "")?.product.name,
                        note: ({ item }) => item.notes,
                      },
                    ).map(({ item, index }) => (
                      <WebOrderDraftItemRow
                        key={index}
                        index={index}
                        item={item}
                        data={data}
                        type={draft.type}
                        originalItem={
                          selected.original.submission.items[
                            sourceRows[index] ?? -1
                          ]
                        }
                        filteredProducts={filteredActiveProducts}
                        filteredProductIds={filteredActiveProductIds}
                        activeProductsById={activeProductsById}
                        onUpdateItem={updateDraftItem}
                        onRemoveItem={removeDraftItem}
                      />
                    ))}
                  </tbody>
                </table>
                {!draft.items.length && (
                  <p className="wb-empty">
                    Agregá un producto POS para poder confirmar.
                  </p>
                )}
                <div className="wb-extras">
                  <label>
                    <span className="wb-lab">Agregar producto POS</span>
                    <select
                      className="wb-field"
                      aria-label="Agregar producto POS"
                      value=""
                      onChange={(e) => {
                        const productRef = e.target.value;
                        if (!productRef) return;
                        setDraft({
                          ...draft,
                          items: [
                            ...draft.items,
                            { productRef, quantity: 1, notes: "" },
                          ],
                        });
                        setSourceRows((rows) => [...rows, null]);
                      }}
                    >
                      <option value="">Seleccionar…</option>
                      {addProductOptions}
                    </select>
                  </label>
                  <label>
                    <span className="wb-lab">Notas del pedido</span>
                    <textarea
                      className="wb-field"
                      rows={1}
                      aria-label="Notas del pedido"
                      placeholder="Sin notas"
                      value={draft.notes}
                      onChange={(e) =>
                        setDraft({ ...draft, notes: e.target.value })
                      }
                    />
                  </label>
                  {delivery && (
                    <label>
                      <span className="wb-lab">Costo de envío ($)</span>
                      <input
                        className="wb-field"
                        aria-label="Costo de envío en pesos"
                        type="number"
                        step="0.01"
                        min="0"
                        value={draft.deliveryFeeMinor / 100}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            deliveryFeeMinor: Math.max(
                              0,
                              Math.round((Number(e.target.value) || 0) * 100),
                            ),
                          })
                        }
                      />
                    </label>
                  )}
                </div>
              </section>
            </fieldset>
            <section
              className="wb-prices"
              aria-label="Control de importes"
              aria-live="polite"
              aria-atomic="true"
            >
              <div className="wb-metric">
                <span>Original web</span>
                <strong>{money(originalTotal)}</strong>
              </div>
              <div className="wb-metric">
                <span>Total con precios POS</span>
                <strong>
                  {estimatedTotal === null
                    ? "A revisar"
                    : money(estimatedTotal)}
                </strong>
              </div>
              <div className={"wb-metric" + (deltaOriginal ? " wb-delta" : "")}>
                <span>Diferencia con la web</span>
                <strong>
                  {deltaOriginal === null
                    ? "Sin calcular"
                    : signedMoney(deltaOriginal)}
                </strong>
              </div>
            </section>
            {pending && (
              <div className="wb-since">
                <span>
                  Diferencia con el borrador guardado:{" "}
                  {deltaSaved === null
                    ? "Sin calcular"
                    : signedMoney(deltaSaved)}
                </span>
                {closed ? (
                  <span className="wb-lock">
                    Caja cerrada · Abrí caja para confirmar
                  </span>
                ) : !canConfirm ? (
                  <span className="wb-lock">Sin permiso para confirmar</span>
                ) : null}
              </div>
            )}
            {pending && estimatedTotal === null && (
              <p className="wb-notice">
                Para calcular el total y confirmar, revisá que cada artículo
                tenga un producto POS válido, cantidad entera y precio vigente.
              </p>
            )}
            {messages}
            {pending && (
              <footer className="wb-fbar">
                {canEdit && (
                  <details className="wb-reject">
                    <summary className="wb-ru">Rechazar con motivo…</summary>
                    <div className="wb-rejectbody">
                      <label>
                        <span className="wb-lab">Motivo de rechazo</span>
                        <input
                          className="wb-field"
                          aria-label="Motivo de rechazo"
                          disabled={busy}
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                        />
                      </label>
                      <button
                        type="button"
                        className="wb-bt"
                        disabled={busy || !rejectReason.trim()}
                        onClick={() => void reject()}
                      >
                        Rechazar
                      </button>
                    </div>
                  </details>
                )}
                <div className="wb-buttons">
                  {canEdit && (
                    <button
                      type="button"
                      className="wb-bt"
                      disabled={busy}
                      onClick={() => void saveDraft()}
                    >
                      Guardar borrador
                    </button>
                  )}
                  <button
                    type="button"
                    className="wb-bt primary"
                    disabled={busy || !canConfirm || estimatedTotal === null}
                    onClick={() => void confirm()}
                  >
                    Confirmar y crear pedido POS{" "}
                    <ArrowRight className="wb-icon" aria-hidden="true" />
                  </button>
                </div>
              </footer>
            )}
            {printOrderId &&
            selected.orderId === printOrderId &&
            printJobId &&
            printOrderNumber ? (
              <button
                type="button"
                className="wb-bt"

                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    await orderPrintCoordinator.run({
                      orderId: printOrderId,
                      orderNumber: printOrderNumber,
                      kind: "KITCHEN_ORDER",
                      retryJobId: printJobId,
                    });
                    setPrintJobId(null);
                    setPrintOrderId(null);
                    setNotice("Impresión reintentada.");
                  } catch (e) {
                    setError(humanError(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Reintentar impresión de comanda
              </button>
            ) : null}
          </article>
        ) : (
          <div className="wb-empty">
            {entries.length
              ? "Elegí una solicitud para revisar."
              : inbox.status.warning
                ? "Si esperás un pedido, reintentá antes de cargarlo a mano."
                : "Las solicitudes recibidas se muestran acá."}
          </div>
        )}
      </div>
    </div>
  );
}
