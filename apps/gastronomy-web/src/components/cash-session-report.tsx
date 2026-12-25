import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  cashClosingTotals,
  cashReportBreakdown,
  cashTicketMetrics,
} from "@gastronomy/domain";
import type {
  CashSessionHistoryRowDto,
  CashSessionReportFilters,
  CashSessionReportDto,
  CashSessionReportPrintSections,
} from "@gastronomy/contracts";
import { getPrinterPaperPreset, type PrinterPaperPreset } from "@gastronomy/contracts";
import { cashSessionReportHtml } from "@gastronomy/domain/cash-session-ticket";
import { Printer, Eye, Funnel, X, Check, Receipt } from "@phosphor-icons/react";
import { Badge, Button, Card, Field, Input, Select } from "@gastronomy/ui";
import { formatMoney, humanError, statusLabels, typeLabels } from "../lib";
import { useApiMutation, useBootstrap } from "../api";
import { OperationDialog, OperationFooter } from "./operation-dialog";
import { OperationReview } from "./operation-review";
import { SortHeader, useTableSort } from "./table-sort";

export function CashSessionHistory({
  onReport,
  onAudit,
}: {
  onReport: (id: string) => void;
  onAudit?: (id: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const sort = useTableSort(() => setPage(1));
  const pageSize = 20;
  const history = useQuery({
    queryKey: ["cash-session-history", page, pageSize, search, sort.request],
    queryFn: () => window.gastronomy.listCashSessionHistoryPage({ page, pageSize, search: search.trim() || undefined, sort: sort.request }),
  });
  useEffect(() => {
    if (history.data && history.data.page !== page) setPage(history.data.page);
  }, [history.data, page]);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-bold">Historial de cajas</h2>
          <p className="text-xs text-slate-600">
            Consultá los pedidos y movimientos de cada cierre.
          </p>
        </div>
        <Button variant="secondary" onClick={() => history.refetch()}>
          Actualizar
        </Button>
      </div>
      <div className="border-b border-slate-100 px-4 py-3">
        <Field label="Buscar por caja, fecha o responsable">
          <Input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Número, fecha o responsable" />
        </Field>
      </div>
      {history.isLoading ? (
        <p className="p-6 text-center text-xs text-slate-600">
          Cargando historial…
        </p>
      ) : history.isError ? (
        <p className="p-4 text-xs text-rose-600">
          No se pudo cargar el historial.
        </p>
      ) : !history.data?.items.length ? (
        <p className="p-6 text-center text-xs text-slate-600">
          {search.trim() ? "No se encontraron cajas con esos datos." : "Todavía no hay cajas cerradas."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="dn-table min-w-[720px]">
            <thead>
              <tr>
                <SortHeader sort={sort} column="number">Caja</SortHeader>
                <SortHeader sort={sort} column="businessDate">Día comercial</SortHeader>
                <SortHeader sort={sort} column="openedAt">Apertura</SortHeader>
                <SortHeader sort={sort} column="closedAt">Cierre</SortHeader>
                <SortHeader sort={sort} column="salesTotalMinor">Total ventas</SortHeader>
                <th />
              </tr>
            </thead>
            <tbody>
              {history.data.items.map((row: CashSessionHistoryRowDto) => (
                <tr key={row.id}>
                  <td className="font-bold">#{row.number}</td>
                  <td>{row.businessDate}</td>
                  <td>
                    {new Date(row.openedAt).toLocaleString("es-AR", {
                      timeZone: "America/Buenos_Aires",
                      hourCycle: "h23",
                    })}
                  </td>
                  <td>
                    {row.closedAt
                      ? new Date(row.closedAt).toLocaleString("es-AR", {
                          timeZone: "America/Buenos_Aires",
                          hourCycle: "h23",
                        })
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap">
                    {formatMoney(row.salesTotalMinor)}
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <div className="flex justify-end gap-2">
                      <Button variant="secondary" onClick={() => onReport(row.id)}><Eye /> {row.detailAvailable ? "Ver informe" : "Ver resumen"}</Button>
                      {onAudit ? <Button variant="ghost" onClick={() => onAudit(row.id)}>Auditar turno</Button> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
            <span>Página {history.data.page} · {history.data.totalCount} cierres</span>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={page <= 1 || history.isFetching} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
              <Button variant="secondary" disabled={!history.data.hasNextPage || history.isFetching} onClick={() => setPage((p) => p + 1)}>Siguiente</Button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

/** Compact, paginated turn audit. It is intentionally read-only and keeps the selected section while loading. */
export { ShiftAuditModal } from "./shift-audit-modal";

type FilterState = {
  tableId: string;
  waiterUserId: string;
  productId: string;
  categoryName: string;
  orderType: string;
  paymentMethodCode: string;
  operationalStatus: string;
};
const empty: FilterState = {
  tableId: "",
  waiterUserId: "",
  productId: "",
  categoryName: "",
  orderType: "",
  paymentMethodCode: "",
  operationalStatus: "",
};
export function CashSessionReportModal({
  open,
  sessionId,
  onClose,
}: {
  open: boolean;
  sessionId: string | null;
  onClose: () => void;
}) {
  const [filters, setFilters] = useState<FilterState>(empty);
  const [applied, setApplied] = useState<FilterState>(empty);
  const [ordersLimit, setOrdersLimit] = useState(100);
  const [movementsLimit, setMovementsLimit] = useState(100);
  const ordersSort = useTableSort(() => setOrdersLimit(100));
  const movementsSort = useTableSort(() => setMovementsLimit(100));
  const [printMessage, setPrintMessage] = useState<string | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  useEffect(() => {
    setFilters(empty);
    setApplied(empty);
    setOrdersLimit(100);
    setMovementsLimit(100);
    setPrintMessage(null);
    setPrintModalOpen(false);
  }, [sessionId, open]);
  useEffect(() => {
    setOrdersLimit(100);
    setMovementsLimit(100);
  }, [applied]);
  const report = useQuery({
    queryKey: ["cash-session-report", sessionId, applied],
    enabled: open && Boolean(sessionId),
    queryFn: () =>
      window.gastronomy.getCashSessionReport({
        cashSessionId: sessionId!,
        ...Object.fromEntries(Object.entries(applied).filter(([, v]) => v)),
      } as CashSessionReportFilters),
  });
  const print = useApiMutation(
    (sections?: CashSessionReportPrintSections) =>
      window.gastronomy.printCashSessionReport({
        filters: {
          cashSessionId: sessionId!,
          ...Object.fromEntries(Object.entries(applied).filter(([, v]) => v)),
        } as CashSessionReportFilters,
        sections,
      }),
    {
      onMutate: () => setPrintMessage(null),
      onSuccess: (result) => {
        setPrintMessage(
          result.printed
            ? result.message || "Informe enviado a imprimir."
            : result.message || "Impresión cancelada.",
        );
        setPrintModalOpen(false);
      },
      onError: (error) => setPrintMessage(humanError(error).replace(/^Error:\s*/, "")),
    },
  );
  const data = report.data as CashSessionReportDto | undefined;
  const closingTotals = data ? cashClosingTotals(data.session) : null;
  const closingReason = data?.detailAvailable
    ? data.session.movements
        ?.find((movement) => movement.type === "CLOSING")
        ?.reason?.trim()
    : undefined;
  const change = (key: keyof FilterState, value: string) =>
    setFilters((prev) => ({ ...prev, [key]: value }));
  const nonProductOptions = useMemo(() => {
    if (!data) {
      return {
        tableId: [],
        waiterUserId: [],
        categoryName: [],
        orderType: [],
        paymentMethodCode: [],
        operationalStatus: [],
      };
    }
    return {
      tableId: data.byTable.map((x) => ({
        value: x.tableId ?? "",
        label: x.name,
      })),
      waiterUserId: data.byWaiter.map((x) => ({
        value: x.waiterUserId ?? "",
        label: x.name,
      })),
      categoryName: data.byCategory.map((x) => ({
        value: x.name,
        label: x.name,
      })),
      orderType: data.byType.map((x) => ({
        value: x.type,
        label: typeLabels[x.type],
      })),
      paymentMethodCode: data.byPaymentMethod.map((x) => ({
        value: x.code,
        label: x.name,
      })),
      operationalStatus: [],
    };
  }, [data]);
  const productOptions = useMemo(() => {
    if (!data) return [];
    const allProductOptions = data.byProduct.map((x) => ({
      value: x.productId ?? "",
      label: x.name,
    }));
    if (allProductOptions.length <= 150) return allProductOptions;
    const orderProductIds = new Set<string>();
    for (const order of data.orders) {
      for (const item of order.items) {
        if (item.productId) orderProductIds.add(item.productId);
      }
    }
    const inOrders = allProductOptions.filter(
      (option) => option.value && orderProductIds.has(option.value),
    );
    const source = inOrders.length > 0 ? inOrders : allProductOptions;
    const capped = source.slice(0, 120);
    if (
      filters.productId &&
      !capped.some((option) => option.value === filters.productId)
    ) {
      const selected = allProductOptions.find(
        (option) => option.value === filters.productId,
      );
      if (selected) {
        return [selected, ...capped.slice(0, 119)];
      }
    }
    return capped;
  }, [data, filters.productId]);
  const options = (key: keyof FilterState) =>
    key === "productId" ? productOptions : nonProductOptions[key];
  return (
    <OperationDialog
      area="Caja"
      crumb="Informe de caja"
      open={open}
      onClose={onClose}
      title="Informe de caja"
      width={1080}
      headingBadge="Consulta"
      description="Ventas y movimientos asociados al turno"
      closeDisabled={print.isPending}
    >
      <OperationReview
        id="caja-informe"
        facts={data ? [
          { label: "Turno", value: `Caja #${data.session.number}` },
          { label: "Estado", value: data.session.status === "OPEN" ? "Abierta" : "Cerrada" },
          { label: "Efectivo esperado", value: data.session.expectedAmountMinor == null ? "—" : formatMoney(data.session.expectedAmountMinor) },
        ] : undefined}
      >
        <div className="max-h-[75vh] min-h-0 overflow-y-auto">
          {data?.detailAvailable ? (
            <div className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  "tableId",
                  "waiterUserId",
                  "productId",
                  "categoryName",
                  "orderType",
                  "paymentMethodCode",
                  "operationalStatus",
                ] as const
              ).map((key) => (
                <Field
                  key={key}
                  label={
                    {
                      tableId: "Mesa",
                      waiterUserId: "Mozo",
                      productId: "Producto",
                      categoryName: "Categoría",
                      orderType: "Tipo de pedido",
                      paymentMethodCode: "Medio de pago",
                      operationalStatus: "Estado",
                    }[key]
                  }
                >
                  <Select
                    value={filters[key]}
                    onChange={(e) => change(key, e.target.value)}
                  >
                    <option value="">Todos</option>
                    {options(key).map((o, i) => (
                      <option key={`${o.value}-${i}`} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                    {key === "operationalStatus"
                      ? Object.entries(statusLabels).map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))
                      : null}
                  </Select>
                </Field>
              ))}
              <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
                <Button onClick={() => setApplied({ ...filters })}>
                  <Funnel /> Aplicar
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setFilters(empty);
                    setApplied(empty);
                  }}
                >
                  <X /> Limpiar
                </Button>
              </div>
            </div>
          ) : null}
          {report.isLoading ? (
            <p className="p-5 text-center text-xs text-slate-600">
              Calculando informe…
            </p>
          ) : report.isError ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {humanError(report.error, "No se pudo cargar el informe.")}
            </p>
          ) : data ? (
            <>
              <Card className="p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-extrabold">
                      Caja #{data.session.number} · {data.session.businessDate}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {new Date(data.session.openedAt).toLocaleString("es-AR", {
                        timeZone: "America/Buenos_Aires",
                        hourCycle: "h23",
                      })}{" "}
                      →{" "}
                      {data.session.closedAt
                        ? new Date(data.session.closedAt).toLocaleString(
                            "es-AR",
                            {
                              timeZone: "America/Buenos_Aires",
                              hourCycle: "h23",
                            },
                          )
                        : "turno en curso"}
                    </p>
                    <p className="text-xs text-slate-600">
                      Responsable: {data.session.openedByName}
                    </p>
                  </div>
                  <Badge
                    tone={data.session.status === "OPEN" ? "green" : "slate"}
                  >
                    {data.session.status === "OPEN" ? "Abierta" : "Cerrada"}
                  </Badge>
                </div>
              </Card>
              <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
                {[
                  ["Ventas", data.totals.salesMinor],
                  ["Pedidos", data.totals.orderCount],
                  ["Ticket promedio", data.totals.averageTicketMinor],
                  ["Descuentos", data.totals.discountsMinor],
                  ["Devoluciones", data.totals.refundsMinor],
                ].map(([l, v]) => (
                  <div key={String(l)} className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs uppercase text-slate-600">{l}</p>
                    <strong>
                      {String(l) === "Pedidos" ? v : formatMoney(v as number)}
                    </strong>
                  </div>
                ))}
              </div>
              <Card className="p-3">
                <h3 className="text-sm font-bold">Resultado del cierre</h3>
                <p className="mt-1 text-xs text-slate-600">
                  El cambio final queda aparte del esperado y contado. Los pagos
                  a repartidores se descuentan como egresos. Las ventas por
                  medio de pago no representan el efectivo disponible.
                  {Object.values(applied).some(Boolean)
                    ? " El arqueo corresponde al turno completo, sin aplicar filtros de ventas."
                    : ""}
                </p>
                <div className="mt-3 space-y-1 text-xs">
                  <p className="font-bold uppercase tracking-wide">
                    Movimientos de efectivo
                  </p>
                  {cashReportBreakdown(
                    data.session,
                    closingTotals!.closingFloatAmountMinor,
                  ).map((row) => (
                    <div key={row.label} className="flex justify-between gap-3">
                      <span>{row.label}</span>
                      <strong>{formatMoney(row.amountMinor)}</strong>
                    </div>
                  ))}
                  <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 font-bold">
                    <span>Esperado sin cambio</span>
                    <span>
                      {formatMoney(closingTotals!.expectedAmountMinor)}
                    </span>
                  </div>
                  {data.session.status === "CLOSED" ? (
                    <>
                      <div className="flex justify-between gap-3">
                        <span>Contado sin cambio</span>
                        <span>
                          {data.session.countedAmountMinor == null
                            ? "—"
                            : formatMoney(closingTotals!.countedAmountMinor!)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span>Cambio final</span>
                        <span>
                          {formatMoney(closingTotals!.closingFloatAmountMinor)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span>Diferencia</span>
                        <span>
                          {data.session.differenceMinor == null
                            ? "—"
                            : formatMoney(data.session.differenceMinor)}
                        </span>
                      </div>
                      {data.session.differenceMinor != null ? (
                        <p className="text-xs font-semibold">
                          {data.session.differenceMinor === 0
                            ? "Cuadra"
                            : data.session.differenceMinor < 0
                              ? "Faltante"
                              : "Sobrante"}
                        </p>
                      ) : null}
                      {closingReason ? (
                        <p className="text-xs">
                          <strong>Motivo del cierre:</strong> {closingReason}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="pt-1 text-xs text-slate-600">
                      Turno en curso: esperado sin cambio; los movimientos
                      reflejan el turno actual. El cambio inicial queda
                      excluido; contado, cambio final y diferencia estarán
                      disponibles al cerrar.
                    </p>
                  )}
                </div>
              </Card>
              {data.detailAvailable ? (
                <>
                  <Aggregates data={data} />
                  <div
                    role="region"
                    aria-label="Pedidos del turno"
                    tabIndex={0}
                    className="max-h-72 min-h-0 overflow-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    <table className="dn-table min-w-[640px]">
                      <thead>
                        <tr>
                          <SortHeader sort={ordersSort} column="number">Pedido</SortHeader>
                          <SortHeader sort={ordersSort} column="tableNumber">Mesa</SortHeader>
                          <SortHeader sort={ordersSort} column="waiterName">Mozo</SortHeader>
                          <SortHeader sort={ordersSort} column="type">Tipo</SortHeader>
                          <SortHeader sort={ordersSort} column="operationalStatus">Estado</SortHeader>
                          <SortHeader sort={ordersSort} column="paidMinor" className="text-right whitespace-nowrap">
                            Importe
                          </SortHeader>
                        </tr>
                      </thead>
                      <tbody>
                        {ordersSort.rows(data.orders, {
                          number: (row) => row.number,
                          tableNumber: (row) => row.tableNumber,
                          waiterName: (row) => row.waiterName,
                          type: (row) => typeLabels[row.type],
                          operationalStatus: (row) => statusLabels[row.operationalStatus],
                          paidMinor: (row) => row.paidMinor,
                        }).slice(0, ordersLimit).map((o) => (
                          <tr key={o.id}>
                            <td>#{o.number}</td>
                            <td>{o.tableNumber ?? "—"}</td>
                            <td>{o.waiterName ?? "—"}</td>
                            <td>{typeLabels[o.type]}</td>
                            <td>
                              <Badge tone="green">
                                {statusLabels[o.operationalStatus]}
                              </Badge>
                            </td>
                            <td className="whitespace-nowrap text-right font-bold">
                              {formatMoney(o.paidMinor)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {data.orders.length > ordersLimit ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-slate-600">
                        Mostrando {ordersLimit} de {data.orders.length} pedidos
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setOrdersLimit((limit) => limit + 100)}
                      >
                        Mostrar más pedidos
                      </Button>
                    </div>
                  ) : null}
                  <div
                    role="region"
                    aria-label="Movimientos del turno"
                    tabIndex={0}
                    className="max-h-72 min-h-0 overflow-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    <table className="dn-table min-w-[640px]">
                      <thead>
                        <tr>
                          <SortHeader sort={movementsSort} column="type">Movimiento</SortHeader>
                          <SortHeader sort={movementsSort} column="reason">Motivo</SortHeader>
                          <SortHeader sort={movementsSort} column="paymentMethodName">Medio</SortHeader>
                          <SortHeader sort={movementsSort} column="createdAt">Fecha</SortHeader>
                          <SortHeader sort={movementsSort} column="amountMinor" className="text-right">Importe</SortHeader>
                        </tr>
                      </thead>
                      <tbody>
                        {movementsSort.rows(data.movements, {
                          type: (row) => row.type,
                          reason: (row) => row.reason,
                          paymentMethodName: (row) => row.paymentMethodName ??
                            (row.paymentMethodCode === "CASH" ? "Efectivo" : row.paymentMethodCode),
                          createdAt: (row) => row.createdAt,
                          amountMinor: (row) => row.amountMinor,
                        }).slice(0, movementsLimit).map((m) => (
                          <tr key={m.id}>
                            <td>{m.type}</td>
                            <td>{m.reason ?? "—"}</td>
                            <td>
                              {m.paymentMethodName ??
                                (m.paymentMethodCode === "CASH"
                                  ? "Efectivo"
                                  : (m.paymentMethodCode ?? "—"))}
                            </td>
                            <td>
                              {new Date(m.createdAt).toLocaleString("es-AR", {
                                timeZone: "America/Buenos_Aires",
                                hourCycle: "h23",
                              })}
                            </td>
                            <td className="text-right font-bold">
                              {formatMoney(m.amountMinor)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {data.movements.length > movementsLimit ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-slate-600">
                        Mostrando {movementsLimit} de {data.movements.length} movimientos
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setMovementsLimit((limit) => limit + 100)}
                      >
                        Mostrar más movimientos
                      </Button>
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  Este cierre conserva los totales, pero no el detalle de pedidos ni de movimientos.
                </p>
              )}
            </>
          ) : null}
        </div>
      </OperationReview>
      {data && !report.isLoading && !report.isError ? (
          <OperationFooter>
            {printMessage && !printModalOpen && (
              <p role={print.isError ? "alert" : "status"} className={`mr-auto max-w-full flex-1 basis-60 text-xs ${print.isError ? "text-rose-700" : "text-slate-600"}`}>
                {printMessage}
              </p>
            )}
            <Button
              disabled={print.isPending}
              onClick={() => print.mutate({ ...mandatoryOnlyPrintSections })}
            >
              <Printer />{" "}
              {print.isPending ? "Enviando a imprimir…" : "Imprimir informe"}
            </Button>
            <Button
              variant="secondary"
              disabled={print.isPending}
              onClick={() => { setPrintMessage(null); setPrintModalOpen(true); }}
            >
              <Receipt /> Personalizar ticket
            </Button>
          </OperationFooter>
        ) : null}
      {printModalOpen && data ? (
          <PrintCashSessionReportModal
            open={printModalOpen}
            onClose={() => {
              if (!print.isPending) setPrintModalOpen(false);
            }}
            data={data}
            appliedFilters={applied}
            isPrinting={print.isPending}
            printError={print.isError ? printMessage : null}
            onPrint={(sections) => print.mutate(sections)}
          />
      ) : null}
    </OperationDialog>
  );
}

function Aggregates({ data }: { data: CashSessionReportDto }) {
  const [productLimit, setProductLimit] = useState(100);
  useEffect(() => {
    setProductLimit(100);
  }, [data]);
  const standardGroups = useMemo(
    () =>
      [
        [
          "Por producto",
          data.byProduct
            .slice(0, productLimit)
            .map((x) => `${x.name}: ${formatMoney(x.amountMinor)}`),
        ],
        [
          "Por categoría",
          data.byCategory.map((x) => `${x.name}: ${formatMoney(x.amountMinor)}`),
        ],
        [
          "Por mesa",
          data.byTable.map((x) => `${x.name}: ${formatMoney(x.amountMinor)}`),
        ],
        [
          "Por tipo",
          data.byType.map(
            (x) => `${typeLabels[x.type]}: ${formatMoney(x.amountMinor)}`,
          ),
        ],
        [
          "Por medio de pago",
          data.byPaymentMethod.map(
            (x) => `${x.name}: ${formatMoney(x.amountMinor)}`,
          ),
        ],
      ] as const,
    [data, productLimit],
  );
  return (
    <div className="grid min-h-0 min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {standardGroups.map(([label, values]) => (
        <div
          key={label}
          className="min-h-0 min-w-0 rounded-lg border border-slate-100 p-3"
        >
          <p className="text-xs font-bold uppercase text-slate-600">{label}</p>
          {values.length ? (
            <>
              <div
                role="region"
                aria-label={`Resumen ${label}`}
                className="mt-1 max-h-48 min-h-0 overflow-auto break-words"
                tabIndex={0}
              >
                {values.map((v, index) => (
                  <p key={`${v}-${index}`} className="mt-1 text-xs">
                    {v}
                  </p>
                ))}
              </div>
              {label === "Por producto" && data.byProduct.length > productLimit ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-600">
                    Mostrando {productLimit} de {data.byProduct.length}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setProductLimit((limit) => limit + 100)}
                  >
                    Mostrar más productos
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <p className="mt-1 text-xs text-slate-600">Sin datos</p>
          )}
        </div>
      ))}
      <div className="min-h-0 min-w-0 rounded-lg border border-slate-100 p-3">
        <p className="text-xs font-bold uppercase text-slate-600">Por mozo</p>
        {data.byWaiter.length ? (
          <div
            role="region"
            aria-label="Resumen Por mozo"
            className="mt-1 max-h-48 min-h-0 space-y-2 overflow-auto break-words"
            tabIndex={0}
          >
            {data.byWaiter.map((w) => (
              <div
                key={w.waiterUserId ?? w.name}
                className="border-b border-slate-100 pb-1.5 last:border-b-0 last:pb-0"
              >
                <div className="flex justify-between text-xs font-bold">
                  <span>{w.name}</span>
                  <span>{formatMoney(w.amountMinor)}</span>
                </div>
                {w.tables && w.tables.length > 0 ? (
                  <div className="mt-0.5 space-y-0.5 pl-2 text-xs text-slate-600">
                    {w.tables.map((t, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>{t.name}</span>
                        <span>{formatMoney(t.amountMinor)}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-xs text-slate-600">Sin datos</p>
        )}
      </div>
    </div>
  );
}

const mandatoryOnlyPrintSections: CashSessionReportPrintSections = {};

export function PrintCashSessionReportModal({
  open,
  onClose,
  data,
  appliedFilters,
  onPrint,
  isPrinting,
  printError,
}: {
  open: boolean;
  onClose: () => void;
  data: CashSessionReportDto;
  appliedFilters: FilterState;
  onPrint: (sections: CashSessionReportPrintSections) => void;
  isPrinting: boolean;
  printError?: string | null;
}) {
  const bootstrap = useBootstrap();
  const settings = bootstrap.data?.settings;
  const profile = settings?.printing.bill;
  const detected = useQuery({
    queryKey: ["cash-report-paper", profile?.deviceName],
    enabled: open && profile?.autoPaper === true,
    queryFn: () => window.gastronomy.getCashReportPaper(),
    retry: false,
  });
  const paperWidth = (profile?.autoPaper && detected.data) || profile?.paperWidth;
  const paper = paperWidth && getPrinterPaperPreset(paperWidth);
  const [sections, setSections] = useState<CashSessionReportPrintSections>(
    () => ({ ...mandatoryOnlyPrintSections }),
  );
  useEffect(() => {
    if (open) setSections({ ...mandatoryOnlyPrintSections });
  }, [open]);

  const previewHtml = useMemo(
    () => settings && profile && paperWidth
      ? cashSessionReportHtml(data, settings, sections, { ...profile, paperWidth })
      : null,
    [data, settings, sections, profile, paperWidth],
  );

  const toggle = (key: keyof CashSessionReportPrintSections) => {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const metrics = useMemo(() => cashTicketMetrics(data), [data]);
  const appliedFilterCount = Object.values(appliedFilters).filter(Boolean).length;
  const options: Array<{
    key: keyof CashSessionReportPrintSections;
    label: string;
    desc: string;
    count?: number;
    unavailable?: string;
  }> = [
    {
      key: "salesIndicators", label: "Indicadores de venta",
      desc: "Ticket promedio, ventas por canal, descuentos y devoluciones",
    },
    {
      key: "topProducts", label: "Más vendidos",
      desc: "Hasta 3 productos con más unidades vendidas",
      unavailable: metrics.topProducts.length ? undefined : "Sin productos vendidos en este informe",
    },
    {
      key: "topRevenue", label: "Mayor facturación",
      desc: "Los 3 productos que más facturaron y sus importes",
      unavailable: metrics.topRevenue.length ? undefined : "Sin ventas de productos con importe positivo",
    },
    {
      key: "restock", label: "Reposición prioritaria",
      desc: "Stock actual de hasta 5 productos vendidos: agotados, críticos o bajos",
      unavailable: metrics.restock.length ? undefined : data.restockAlerts
        ? "Sin alertas de stock entre los productos vendidos"
        : "Requiere control de stock activo",
    },
    {
      key: "peakHours", label: "Horarios pico",
      desc: "Hasta 3 franjas con más pedidos tomados y cobrados en el turno",
      unavailable: metrics.peakHours.length ? undefined : "Sin pedidos tomados y cobrados en este turno",
    },
    {
      key: "tableAverage", label: "Consumo por mesa",
      desc: "Venta promedio por mesa distinta atendida en el salón",
      unavailable: metrics.tableAverage ? undefined : "Sin ventas asociadas a mesas",
    },
    {
      key: "cancellations", label: "Control de anulaciones",
      desc: "Cantidad e importe de pedidos anulados, sin descontarlos de caja",
      unavailable: metrics.cancellations ? undefined : data.filters.paymentMethodCode
        ? "Quitá el filtro por medio de pago para ver anulaciones"
        : "Sin datos de anulaciones del turno",
    },
    {
      key: "weeklyComparison", label: "Comparativa semanal",
      desc: "Ventas frente a turnos similares del mismo día en las últimas 4 semanas",
      unavailable: metrics.weeklyComparison ? undefined
        : data.session.status !== "CLOSED" ? "Disponible al cerrar la caja"
        : appliedFilterCount ? "Quitá los filtros para comparar turnos completos"
        : "Sin turnos comparables en las últimas 4 semanas",
    },
    {
      key: "byProduct", label: "Por producto", count: data.byProduct.length,
      desc: "Cantidades y ventas desglosadas por cada artículo",
    },
    {
      key: "byCategory", label: "Por categoría", count: data.byCategory.length,
      desc: "Ventas agrupadas por rubro o categoría",
    },
    {
      key: "byTable", label: "Por mesa", count: data.byTable.length,
      desc: "Ventas y pedidos agrupados por mesa",
    },
    {
      key: "byWaiter", label: "Por mozo", count: data.byWaiter.length,
      desc: "Mesas atendidas de cada mozo y total acumulado",
    },
    {
      key: "orderDetails", label: "Detalle de pedidos", count: data.orders.length,
      desc: "Listado correlativo de comandas individuales",
    },
  ];
  const selectAll = () => {
    const available: CashSessionReportPrintSections = {};
    for (const { key, unavailable } of options) {
      if (!unavailable) available[key] = true;
    }
    setSections(available);
  };

  const selectMandatoryOnly = () => {
    setSections({ ...mandatoryOnlyPrintSections });
  };

  return (
    <OperationDialog
      area="Caja"
      crumb="Secciones y vista previa del ticket"
      open={open}
      onClose={onClose}
      title="Imprimir informe de caja"
      width={1024}
      headingBadge="Vista previa"
      description="Seleccioná qué secciones incluir y revisá la vista previa del ticket antes de imprimir"
      closeDisabled={isPrinting}
    >
      <OperationReview
        id="caja-imprimir-informe"
        facts={[
          { label: "Secciones obligatorias", value: "4 incluidas" },
          { label: "Papel", value: profile?.autoPaper && detected.isFetching
            ? "Detectando…"
            : paper && (profile?.autoPaper && !detected.data ? paper.label + " (de respaldo)" : paper.label) },
        ]}
      >
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Columna Izquierda: Configuración de secciones */}
        <div className="space-y-4 lg:col-span-6">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
              Secciones obligatorias (siempre incluidas)
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {[
                "Movimientos en efectivo",
                "Arqueo de caja",
                "Por medio de pago",
                "Resumen de ventas",
              ].map((name) => (
                <div
                  key={name}
                  className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs font-medium text-emerald-900"
                >
                  <Check
                    className="h-4 w-4 text-emerald-600 shrink-0"
                    weight="bold"
                  />
                  <span>{name}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Secciones opcionales
              </h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={selectAll}
                  disabled={!data.detailAvailable || isPrinting}
                  className="text-xs font-semibold text-brand-700 hover:text-brand-700 underline"
                >
                  Todas
                </button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={selectMandatoryOnly}
                  disabled={isPrinting}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-700 underline"
                >
                  Solo obligatorias
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {options.map(({ key, label, desc, count, unavailable }) => (
                <label
                  key={key}
                  className={`flex items-start gap-3 rounded-xl border px-3 py-2 transition-colors ${
                    unavailable || !data.detailAvailable
                      ? "cursor-not-allowed border-slate-200 bg-slate-50"
                      : sections[key]
                        ? "cursor-pointer border-brand-300 bg-brand-50/30"
                        : "cursor-pointer border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(sections[key])}
                    onChange={() => toggle(key)}
                    disabled={!data.detailAvailable || isPrinting || !!unavailable}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-300"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">
                        {label}
                      </span>
                      {count != null && (
                        <span className="text-xs font-medium text-slate-600">
                          {count} {count === 1 ? "ítem" : "ítems"}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">{unavailable ?? desc}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Columna Derecha: Vista previa en vivo del ticket */}
        <div className="lg:col-span-6 lg:sticky lg:top-3 lg:self-start min-w-0 flex flex-col items-center">
          <div className="w-full flex items-center justify-between mb-2 px-1">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Receipt className="h-4 w-4 text-slate-600" />
              Vista previa del ticket
            </span>
            <span className="text-xs text-slate-600">
              {appliedFilterCount === 0
                ? "Sin filtros"
                : appliedFilterCount === 1 ? "1 filtro activo" : `${appliedFilterCount} filtros activos`}
            </span>
          </div>

          {previewHtml && paper ? (
            <CashTicketPreview html={previewHtml} paper={paper} />
          ) : (
            <p role="status">Preparando la vista previa…</p>
          )}
        </div>
      </div>

      </OperationReview>
      <OperationFooter>
        {printError && <p role="alert" className="mr-auto max-w-full flex-1 basis-60 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {printError} Reintentá solo si el ticket no salió. El cierre no cambia.
        </p>}
        <Button variant="secondary" onClick={onClose} disabled={isPrinting}>
          Cancelar
        </Button>
        <Button onClick={() => onPrint(sections)} disabled={isPrinting}>
          <Printer /> {isPrinting ? "Enviando…" : printError ? "Reintentar impresión" : "Imprimir ticket"}
        </Button>
      </OperationFooter>
    </OperationDialog>
  );
}

/** Mantiene el ancho de impresión al reducir la hoja para que quepa en la columna. */
function CashTicketPreview({ html, paper }: { html: string; paper: PrinterPaperPreset }) {
  const container = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setAvailable(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // On a roll the preview includes the page margins; reserve the scrollbar outside the paper.
  const previewMm = paper.kind === "roll" ? paper.pageWidthMm : paper.pageWidthMm - 2 * paper.marginMm;
  const width = Math.ceil(previewMm * 96 / 25.4) + 18;
  const scale = available ? Math.min(1, available / width) : 1;
  return (
    <div ref={container} className="w-full overflow-hidden rounded-lg border border-slate-300 bg-slate-100 p-2">
      <iframe
        title="Vista previa del ticket"
        sandbox=""
        tabIndex={0}
        srcDoc={html}
        className={`mx-auto block border-0 ${paper.kind === "roll" ? "bg-transparent" : "bg-white shadow-sm"}`}
        style={{ width, zoom: scale, height: (50 / scale) + "vh" }}
      />
    </div>
  );
}
