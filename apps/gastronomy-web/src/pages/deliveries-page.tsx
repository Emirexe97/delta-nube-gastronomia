import { SortHeader, useTableSort } from "../components/table-sort";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { BootstrapDto, DeliveryLedgerDto } from "@gastronomy/contracts";
import {
  ArrowLeft,
  ArrowCounterClockwise,
  CheckCircle,
  Clock,
  Motorcycle,
  Plus,
  Wallet,
} from "@phosphor-icons/react";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Select,
} from "@gastronomy/ui";
import { ShipmentsPanel } from "../components/shipments-panel";
import { OperationDialog, OperationFooter, OperationGrid, OperationIdentity, OperationMetric, OperationNote, OperationSection } from "../components/operation-dialog";
import {
  DriverAmounts,
  DriverSectionHead,
  DriverViews,
  type DriverView,
} from "./driver-workspace";
import { useApiMutation } from "../api";
import {
  filterDeliveryLedger,
  filterDriverDeliveryActivity,
  localDateKey,
  visibleDeliveryRange,
  type DeliveryHistoryScope,
} from "../delivery-history";
import { formatMoney, humanError } from "../lib";

const formatDateTime = (value: string | null) =>
  value
    ? movementDateFormatter.format(new Date(value))
    : "—";

const movementDateFormatter = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

function describeSettlement(rows: readonly DeliveryLedgerDto[]) {
  let driverOwes = 0;
  let businessOwes = 0;
  const driverIds = new Set<string>();
  for (const row of rows) {
    driverIds.add(row.driverUserId);
    if (row.direction === "DRIVER_OWES_BUSINESS") driverOwes += row.amountDueMinor;
    else businessOwes += row.amountDueMinor;
  }
  const driverDescription = driverIds.size === 1
    ? rows[0]?.driverName || "Repartidor"
    : `${driverIds.size} repartidores`;
  return { driverOwes, businessOwes, driverDescription };
}

export function DeliveriesPage({ data }: { data: BootstrapDto }) {
  const [params] = useSearchParams();
  const dateParam = params.get("fecha") ?? "";
  const linkedDate = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : null;
  const [view, setView] = useState<DriverView>("rendiciones");
  const [driverOpen, setDriverOpen] = useState(false);
  const [settleOpen, setSettleOpen] = useState(false);
  const [reversingRow, setReversingRow] = useState<DeliveryLedgerDto | null>(
    null,
  );
  const [driverFilter, setDriverFilter] = useState(params.get("repartidor") || "ALL");
  const [historyScope, setHistoryScope] =
    useState<DeliveryHistoryScope>(linkedDate ? "DATE" : "CURRENT_SHIFT");
  const [selectedDate, setSelectedDate] = useState(() =>
    linkedDate ?? localDateKey(new Date()),
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const historyQuery = useQuery({
    queryKey: ["bootstrap", "delivery-history", historyScope, ...(historyScope === "DATE" ? [selectedDate] : [])],
    queryFn: () => window.gastronomy.getDeliveryHistory({
      scope: historyScope as "ALL" | "DATE",
      ...(historyScope === "DATE" ? { date: selectedDate } : {}),
    }),
    enabled: view === "rendiciones" && historyScope !== "CURRENT_SHIFT",
    networkMode: "always",
  });
  const sourceLedger = historyScope === "CURRENT_SHIFT"
    ? data.deliveryLedger
    : historyQuery.data?.deliveryLedger ?? [];
  const sourceActivity = historyScope === "CURRENT_SHIFT"
    ? data.driverDeliveryActivity
    : historyQuery.data?.driverDeliveryActivity ?? [];
  const drivers = useMemo(
    () => data.users.filter(
      (user) => user.roleCode === "DELIVERY_DRIVER" && user.active,
    ),
    [data.users],
  );
  const scopedLedger = useMemo(
    () =>
      filterDeliveryLedger(
        sourceLedger,
        data.cashSession,
        historyScope,
        selectedDate,
      ),
    [sourceLedger, data.cashSession, historyScope, selectedDate],
  );
  const scopedActivity = useMemo(
    () =>
      filterDriverDeliveryActivity(
        sourceActivity,
        data.cashSession,
        historyScope,
        selectedDate,
      ),
    [sourceActivity, data.cashSession, historyScope, selectedDate],
  );
  const ledger = useMemo(() =>
    driverFilter === "ALL"
      ? scopedLedger
      : scopedLedger.filter((row) => row.driverUserId === driverFilter), [driverFilter, scopedLedger]);
  const activity = useMemo(() =>
    driverFilter === "ALL"
      ? scopedActivity
      : scopedActivity.filter((row) => row.driverUserId === driverFilter), [driverFilter, scopedActivity]);
  const pending = useMemo(() => ledger.filter((row) => row.status === "PENDING"), [ledger]);
  const settled = useMemo(() => ledger.filter((row) => row.status === "SETTLED"), [ledger]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedRows = useMemo(() => pending.filter(row => selectedIdSet.has(row.id)), [pending, selectedIdSet]);

  useEffect(() => {
    setSelectedIds([]);
    setSettleOpen(false);
    if (ledgerScroll.current) ledgerScroll.current.scrollTop = 0;
    setLedgerScrollTop(0);
  }, [driverFilter, historyScope, selectedDate]);

  useEffect(() => {
    const valid = new Set(
      scopedLedger
        .filter(
          (row) =>
            row.status === "PENDING" &&
            (driverFilter === "ALL" || row.driverUserId === driverFilter),
        )
        .map((row) => row.id),
    );
    setSelectedIds((current) => {
      const next = current.filter((id) => valid.has(id));
      return next.length === current.length ? current : next;
    });
  }, [scopedLedger, driverFilter]);

  const totals = useMemo(() => {
    const result = activity.reduce(
      (summary, row) => {
        summary.earnings += row.earningsMinor;
        summary.deliveries += row.deliveryCount;
        return summary;
      },
      { earnings: 0, deliveries: 0 },
    );
    return pending.reduce(
      (summary, row) => {
        summary[row.direction] += row.amountDueMinor;
        return summary;
      },
      {
        ...result,
        DRIVER_OWES_BUSINESS: 0,
        BUSINESS_OWES_DRIVER: 0,
      },
    );
  }, [activity, pending]);
  const driverRows = useMemo(() => {
    const byDriver = new Map<string, {
      deliveries: number; earnings: number; pendingCount: number;
      receiveMinor: number; payMinor: number; lastDelivery: string | null; lastSettlement: string | null;
    }>();
    for (const driver of drivers) byDriver.set(driver.id, {
      deliveries: 0, earnings: 0, pendingCount: 0, receiveMinor: 0, payMinor: 0,
      lastDelivery: null, lastSettlement: null,
    });
    for (const row of scopedActivity) {
      const summary = byDriver.get(row.driverUserId);
      if (!summary) continue;
      summary.deliveries += row.deliveryCount;
      summary.earnings += row.earningsMinor;
      if (!summary.lastDelivery || row.lastDeliveryAt > summary.lastDelivery)
        summary.lastDelivery = row.lastDeliveryAt;
    }
    for (const row of scopedLedger) {
      const summary = byDriver.get(row.driverUserId);
      if (!summary) continue;
      if (row.status === "PENDING") {
        summary.pendingCount += 1;
        if (row.direction === "DRIVER_OWES_BUSINESS") summary.receiveMinor += row.amountDueMinor;
        else summary.payMinor += row.amountDueMinor;
      }
      if (row.settledAt && (!summary.lastSettlement || row.settledAt > summary.lastSettlement))
        summary.lastSettlement = row.settledAt;
    }
    return drivers.map((driver) => ({ driver, ...byDriver.get(driver.id)! }));
  }, [scopedActivity, scopedLedger, drivers]);

  const allVisibleSelected =
    pending.length > 0 && selectedRows.length === pending.length;
  const toggleAllVisible = () =>
    setSelectedIds(allVisibleSelected ? [] : pending.map((row) => row.id));
  const toggleMovement = (id: string) =>
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((selected) => selected !== id) : [...current, id],
    );
  const selection = useMemo(() => describeSettlement(selectedRows), [selectedRows]);
  const settlementActionLabel = !selectedRows.length
    ? "Liquidar"
    : selection.driverOwes && selection.businessOwes
      ? `Liquidar movimientos seleccionados (${selectedRows.length})`
      : selection.businessOwes
        ? `Liquidar: Pagar envíos al repartidor (${selectedRows.length})`
        : `Liquidar: Registrar rendición del repartidor (${selectedRows.length})`;
  const alreadySettled = useMemo(() => settled.reduce(
    (sum, row) => sum + row.amountDueMinor,
    0,
  ), [settled]);
  const ledgerScroll = useRef<HTMLDivElement>(null);
  const movementActions = useRef<HTMLDivElement>(null);
  function showDriverMovements(id: string) {
    setDriverFilter(id);
    requestAnimationFrame(() => {
      movementActions.current?.focus({ preventScroll: true });
      movementActions.current?.scrollIntoView({ block: "start" });
    });
  }
  const [ledgerScrollTop, setLedgerScrollTop] = useState(0);
  const ledgerSort = useTableSort(() => {
    if (ledgerScroll.current) ledgerScroll.current.scrollTop = 0;
    setLedgerScrollTop(0);
  });
  const orderById = useMemo(() => new Map(data.orders.map((order) => [order.id, order])), [data.orders]);
  const earnings = useMemo(() => (row: DeliveryLedgerDto) =>
    (row.deliveryFeeBelongsToDriver ?? orderById.get(row.orderId)?.deliveryFeeBelongsToDriver) === false
      ? 0 : row.deliveryFeeMinor, [orderById]);
  const sortedLedger = useMemo(() => ledgerSort.rows(ledger, {
    number: (row) => row.orderNumber,
    driver: (row) => row.driverName,
    delivery: (row) => row.createdAt,
    earnings,
    movement: (row) => row.direction === "DRIVER_OWES_BUSINESS" ? row.amountDueMinor : -row.amountDueMinor,
    status: (row) => row.status === "SETTLED" ? "Liquidado" : "Pendiente",
  }), [ledgerSort.rows, ledger, earnings]);
  const ledgerRange = visibleDeliveryRange(sortedLedger.length, ledgerScrollTop, 460);
  const visibleLedger = sortedLedger.slice(ledgerRange.start, ledgerRange.end);
  const driverSort = useTableSort();
  const shipmentSort = useTableSort();
  const sortedDrivers = driverSort.rows(driverRows, {
    driver: (row) => row.driver.fullName,
    deliveries: (row) => row.deliveries,
    earnings: (row) => row.earnings,
    receive: (row) => row.receiveMinor,
    pay: (row) => row.payMinor,
    delivery: (row) => row.lastDelivery,
    settlement: (row) => row.lastSettlement,
  });
  return (
    <div className="panel-enter rep-page">
      <header className="rep-head">
        <h2>Repartidores y rendiciones</h2>
        <Button variant="secondary" onClick={() => setDriverOpen(true)}>
          <Plus size={16} aria-hidden="true" /> Nuevo repartidor
        </Button>
      </header>
      {!data.cashSession ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
          Abrí caja antes de liquidar. Podés consultar todo el historial sin
          modificarlo.
        </div>
      ) : null}

      {view === "rendiciones" &&
      historyScope !== "CURRENT_SHIFT" &&
      historyQuery.isPending ? (
        <div
          role="status"
          className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600"
        >
          Cargando historial de repartidores…
        </div>
      ) : null}
      {view === "rendiciones" &&
      historyScope !== "CURRENT_SHIFT" &&
      historyQuery.isError ? (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          No se pudo cargar el historial.
          <Button variant="secondary" onClick={() => void historyQuery.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : null}

      <div className="rep-toolbar">
        <DriverViews
          view={view}
          change={(next) => {
            if (view === next) return;
            setSelectedIds([]);
            setView(next);
          }}
        />
        <div className="rep-filters">
          <Field label="Período">
            <Select
              value={historyScope}
              onChange={(event) =>
                setHistoryScope(event.target.value as DeliveryHistoryScope)
              }
            >
              <option value="CURRENT_SHIFT">Turno actual</option>
              <option value="DATE">Otro día</option>
              <option value="ALL">Historial completo</option>
            </Select>
          </Field>
          {historyScope === "DATE" ? (
            <Field label="Día">
              <Input
                type="date"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
              />
            </Field>
          ) : null}
          <Field label="Repartidor">
            <Select
              value={driverFilter}
              onChange={(event) => setDriverFilter(event.target.value)}
            >
              <option value="ALL">Todos los repartidores</option>
              {drivers.map((driver) => (
                <option key={driver.id} value={driver.id}>
                  {driver.fullName}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </div>

      {historyScope === "CURRENT_SHIFT" &&
        data.cashSession &&
        sourceLedger.some(
          (row) =>
            row.cashSessionId !== data.cashSession?.id &&
            row.status === "PENDING",
        ) && (
          <Button variant="secondary" onClick={() => setHistoryScope("ALL")}>
            Ver rendiciones pendientes de turnos anteriores
          </Button>
        )}
      <div
        role="tabpanel"
        id="rep-panel-envios"
        aria-labelledby="rep-tab-envios"
        className="rep-ship"
        hidden={view !== "envios"}
        tabIndex={0}
      >
        <ShipmentsPanel
          sort={shipmentSort}
          key={JSON.stringify([historyScope, selectedDate, driverFilter])}
          active={view === "envios"}
          data={data}
          scope={historyScope}
          date={selectedDate}
          driverFilter={driverFilter}
        />
      </div>
      <div
        role="tabpanel"
        id="rep-panel-rendiciones"
        aria-labelledby="rep-tab-rendiciones"
        className="rep-finance"
        hidden={view !== "rendiciones"}
        tabIndex={0}
      >
        {historyScope === "CURRENT_SHIFT" || historyQuery.data ? (
          <>
            <DriverAmounts totals={totals} settled={alreadySettled} />
            <Card className="rep-card rep-movements">
              <div
                ref={movementActions}
                className="rep-selection"
                role="group"
                aria-label="Liquidación de movimientos"
                tabIndex={-1}
              >
                {pending.length ? (
                  <>
                    <div className="rep-selection-buttons">
                      <Button type="button" variant="secondary" onClick={toggleAllVisible}>
                        {allVisibleSelected
                          ? "Quitar selección"
                          : `Seleccionar ${pending.length} pendiente${pending.length === 1 ? "" : "s"}`}
                      </Button>
                      <Button
                        type="button"
                        className="rep-settle"
                        aria-label={settlementActionLabel}
                        aria-describedby="rep-selection-summary"
                        onClick={() => setSettleOpen(true)}
                        disabled={!data.cashSession || !selectedRows.length}
                      >
                        <Wallet size={18} aria-hidden="true" /> Liquidar
                      </Button>
                    </div>
                    <div id="rep-selection-summary" className="rep-selection-summary" role="status" aria-atomic="true">
                      {selectedRows.length ? (
                        <>
                          <span className="rep-selection-who">
                            <strong>{selectedRows.length} {selectedRows.length === 1 ? "seleccionado" : "seleccionados"}</strong>
                            <span title={selection.driverDescription}>{selection.driverDescription}</span>
                          </span>
                          {selection.driverOwes > 0 && (
                            <span>El negocio recibe <b className="rep-receive">{formatMoney(selection.driverOwes)}</b></span>
                          )}
                          {selection.businessOwes > 0 && (
                            <span>El negocio paga <b className="rep-pay">{formatMoney(selection.businessOwes)}</b></span>
                          )}
                        </>
                      ) : data.cashSession ? (
                        "Marcá los pedidos que querés liquidar."
                      ) : null}
                      {!data.cashSession && <span>Abrí caja para liquidar.</span>}
                    </div>
                  </>
                ) : (
                  <h3>{ledger.length ? "Sin movimientos pendientes" : "Movimientos"}</h3>
                )}
              </div>
              {ledger.length ? (
                <div
                  ref={ledgerScroll}
                  className="rep-ledger-scroll"
                  onScroll={(event) =>
                    setLedgerScrollTop(event.currentTarget.scrollTop)
                  }
                >
                  <table
                    className="dn-table"
                    aria-label="Detalle de envíos y rendiciones"
                    aria-rowcount={ledger.length + 1}
                  >
                    <thead>
                      <tr>
                        <th>Elegir</th>
                        <SortHeader sort={ledgerSort} column="number">Pedido</SortHeader>
                        <SortHeader sort={ledgerSort} column="driver">Repartidor</SortHeader>
                        <SortHeader sort={ledgerSort} column="delivery">Entrega</SortHeader>
                        <SortHeader sort={ledgerSort} column="earnings" className="text-right">Ganancia</SortHeader>
                        <SortHeader sort={ledgerSort} column="movement">Movimiento de caja</SortHeader>
                        <SortHeader sort={ledgerSort} column="status">Estado</SortHeader>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerRange.top > 0 ? (
                        <tr aria-hidden="true">
                          <td
                            colSpan={7}
                            style={{
                              height: ledgerRange.top,
                              padding: 0,
                              border: 0,
                            }}
                          />
                        </tr>
                      ) : null}
                      {visibleLedger.map((row, visibleIndex) => (
                        <tr
                          key={row.id}
                          data-ledger-id={row.id}
                          data-pending={row.status === "PENDING"}
                          data-selected={selectedIdSet.has(row.id)}
                          style={{ height: 56 }}
                          aria-rowindex={ledgerRange.start + visibleIndex + 2}
                          tabIndex={0}
                          onClick={(event) => {
                            if (row.status !== "PENDING" || (event.target as Element).closest("input, label, button")) return;
                            toggleMovement(row.id);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === " " && event.target === event.currentTarget && row.status === "PENDING") {
                              event.preventDefault();
                              if (!event.repeat) toggleMovement(row.id);
                              return;
                            }
                            if (
                              event.key !== "ArrowDown" &&
                              event.key !== "ArrowUp"
                            )
                              return;
                            event.preventDefault();
                            const index =
                              ledgerRange.start +
                              visibleIndex +
                              (event.key === "ArrowDown" ? 1 : -1);
                            if (index < 0 || index >= ledger.length) return;
                            const target = sortedLedger[index];
                            if (!target) return;
                            if (ledgerScroll.current)
                              ledgerScroll.current.scrollTop = Math.max(
                                0,
                                index * 56 - 140,
                              );
                            requestAnimationFrame(() =>
                              ledgerScroll.current
                                ?.querySelector<HTMLElement>(
                                  `[data-ledger-id="${CSS.escape(target.id)}"]`,
                                )
                                ?.focus(),
                            );
                          }}
                        >
                          <td>
                            {row.status === "PENDING" ? (
                              <label className="rep-check">
                                <input
                                  type="checkbox"
                                  aria-label={`Seleccionar movimiento del pedido ${row.orderNumber}`}
                                  checked={selectedIdSet.has(row.id)}
                                  onChange={() => toggleMovement(row.id)}
                                />
                              </label>
                            ) : null}
                          </td>
                          <td className="font-extrabold text-slate-900">
                            #{row.orderNumber}
                          </td>
                          <td className="font-semibold">
                            <span className="rep-driver-name" title={row.driverName}>{row.driverName}</span>
                          </td>
                          <td>
                            <span className="inline-flex items-center gap-1 whitespace-nowrap">
                              <Clock size={13} aria-hidden="true" /> {formatDateTime(row.createdAt)}
                            </span>
                          </td>
                          <td className="text-right font-extrabold text-brand-700">
                            {formatMoney(earnings(row))}
                          </td>
                          <td
                            className="rep-direction"
                            data-direction={row.direction}
                          >
                            <span className="block">
                              {row.direction === "DRIVER_OWES_BUSINESS"
                                ? "Recibe el negocio"
                                : "Paga el negocio"}
                            </span>
                            <strong className="text-xs">
                              {formatMoney(row.amountDueMinor)}
                            </strong>
                          </td>
                          <td className="rep-ledger-status">
                            <Badge
                              tone={row.status === "SETTLED" ? "green" : "amber"}
                            >
                              {row.status === "SETTLED"
                                ? "Liquidado"
                                : "Pendiente"}
                            </Badge>
                            {row.status === "SETTLED" ? (
                              <Button
                                type="button"
                                variant="secondary"
                                className="rep-reverse"
                                title="Revertir liquidación"
                                disabled={!data.cashSession}
                                onClick={() => setReversingRow(row)}
                                aria-label={`Revertir liquidación del pedido ${row.orderNumber}`}
                              >
                                <ArrowCounterClockwise
                                  size={14}
                                  aria-hidden="true"
                                />
                              </Button>
                            ) : null}
                            {row.settledAt && (
                              <time dateTime={row.settledAt}>
                                <span className="sr-only">Liquidado el </span>{formatDateTime(row.settledAt)}
                              </time>
                            )}
                          </td>
                        </tr>
                      ))}
                      {ledgerRange.bottom > 0 ? (
                        <tr aria-hidden="true">
                          <td
                            colSpan={7}
                            style={{
                              height: ledgerRange.bottom,
                              padding: 0,
                              border: 0,
                            }}
                          />
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              ) : historyScope !== "CURRENT_SHIFT" &&
                (historyQuery.isPending || historyQuery.isError) ? null : (
                <div className="grid h-56 place-items-center text-center">
                  <div>
                    <CheckCircle className="mx-auto text-emerald-400" size={36} />
                    <p className="mt-2 text-sm font-semibold text-slate-600">
                      No hay envíos para esta selección
                    </p>
                  </div>
                </div>
              )}
            </Card>

            <Card className="rep-card rep-drivers">
              <DriverSectionHead kicker="Equipo" title="Resumen por repartidor">
                {driverFilter !== "ALL" ? (
                  <Button
                    variant="secondary"
                    onClick={() => showDriverMovements("ALL")}
                  >
                    Ver todos
                  </Button>
                ) : (
                  <span className="rep-chip">
                    {drivers.length} {drivers.length === 1 ? "activo" : "activos"}
                  </span>
                )}
              </DriverSectionHead>
              <div className="overflow-auto">
                <table className="dn-table min-w-[640px]">
                  <thead>
                    <tr>
                      <SortHeader sort={driverSort} column="driver">Repartidor</SortHeader>
                      <SortHeader sort={driverSort} column="deliveries" className="text-right">Envíos</SortHeader>
                      <SortHeader sort={driverSort} column="earnings" className="text-right">Ganancia</SortHeader>
                      <SortHeader sort={driverSort} column="receive" className="text-right">A recibir</SortHeader>
                      <SortHeader sort={driverSort} column="pay" className="text-right">A pagar</SortHeader>
                      <SortHeader sort={driverSort} column="delivery">Último envío</SortHeader>
                      <SortHeader sort={driverSort} column="settlement">Última rendición</SortHeader>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedDrivers
                      .filter(
                        (row) =>
                          driverFilter === "ALL" ||
                          driverFilter === row.driver.id,
                      )
                      .map((row) => (
                        <tr
                          key={row.driver.id}
                          className="rep-driver-row"
                          data-current={driverFilter === row.driver.id}
                          onClick={() => showDriverMovements(row.driver.id)}
                        >
                          <td>
                            <button
                              className="rep-person"
                              type="button"
                              aria-label={`Ver movimientos de ${row.driver.fullName}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                showDriverMovements(row.driver.id);
                              }}
                            >
                              <Motorcycle size={17} aria-hidden="true" />
                              <span>{row.driver.fullName}</span>
                              <small>
                                {row.pendingCount
                                  ? `${row.pendingCount} pendiente${row.pendingCount === 1 ? "" : "s"}`
                                  : "Al día"}
                              </small>
                            </button>
                          </td>
                          <td className="text-right font-extrabold">
                            {row.deliveries}
                          </td>
                          <td className="text-right font-extrabold text-brand-700">
                            {formatMoney(row.earnings)}
                          </td>
                          <td className="text-right">
                            <span
                              className={
                                row.receiveMinor ? "rep-receive" : "rep-zero"
                              }
                            >
                              {formatMoney(row.receiveMinor)}
                            </span>
                          </td>
                          <td className="text-right">
                            <span
                              className={row.payMinor ? "rep-pay" : "rep-zero"}
                            >
                              {formatMoney(row.payMinor)}
                            </span>
                          </td>
                          <td>{formatDateTime(row.lastDelivery)}</td>
                          <td>{formatDateTime(row.lastSettlement)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {!driverRows.length ? (
                  <div className="grid h-32 place-items-center text-xs text-slate-600">
                    Todavía no hay repartidores cargados.
                  </div>
                ) : null}
              </div>
            </Card>
          </>
        ) : null}
      </div>
      <DriverModal open={driverOpen} onClose={() => setDriverOpen(false)} />
      <ReverseSettlementModal
        row={reversingRow}
        onClose={() => setReversingRow(null)}
      />
      <SettlementModal
        open={settleOpen}
        rows={selectedRows}
        paymentMethods={data.paymentMethods}
        onClose={() => setSettleOpen(false)}
      />
    </div>
  );
}

function ReverseSettlementModal({
  row,
  onClose,
}: {
  row: DeliveryLedgerDto | null;
  onClose(): void;
}) {
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mutation = useApiMutation(
    (
      input: Parameters<typeof window.gastronomy.reverseDeliverySettlement>[0],
    ) => window.gastronomy.reverseDeliverySettlement(input),
    { onSuccess: onClose, onError: (value) => setError(humanError(value)) },
  );
  useEffect(() => {
    setReason("");
    setPin("");
    setConfirmed(false);
    setError(null);
  }, [row?.id]);
  const canSubmit = Boolean(
    row &&
    reason.trim() &&
    /^\d{4,8}$/.test(pin) &&
    confirmed &&
    !mutation.isPending,
  );
  return (
    <OperationDialog
      open={Boolean(row)}
      onClose={onClose}
      closeDisabled={mutation.isPending}
      title="Revertir liquidación del repartidor"
      area="Repartidores"
      crumb="Liquidaciones · Reversión"
      width={720}
    >
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit && row)
            mutation.mutate({
              ledgerId: row.id,
              reason: reason.trim(),
              authorizerPin: pin,
            });
        }}
      >
        <OperationNote tone="warning">
          Registra el movimiento inverso en caja y deja la liquidación pendiente para
          corregirla.
        </OperationNote>
        {row ? (
          <OperationSection title="Liquidación a revertir">
            <OperationGrid columns={2}>
              <OperationIdentity
                name={`Pedido #${row.orderNumber}`}
                detail={row.driverName}
                badge="Liquidado"
              />
              <OperationMetric
                label={
                  row.direction === "DRIVER_OWES_BUSINESS"
                    ? "El negocio debe devolver al repartidor"
                    : "El repartidor debe devolver al negocio"
                }
                value={formatMoney(row.settledAmountMinor)}
                hint="Movimiento inverso en caja"
                tone="warning"
              />
            </OperationGrid>
          </OperationSection>
        ) : null}
        <OperationSection title="Autorización">
          <OperationGrid>
            <Field label="Motivo de la reversión">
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
        <OperationSection title="Confirmación">
          <label className="flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Confirmo que el dinero fue devuelto según el movimiento indicado
          </label>
        </OperationSection>
        <OperationNote tone="warning">
          La reversión requiere marcar la confirmación de devolución antes de poder
          continuar.
        </OperationNote>
        {error ? (
          <p role="alert" className="text-sm text-rose-700">
            {error}
          </p>
        ) : null}
        <OperationFooter>
          <Button
            type="button"
            variant="secondary"
            disabled={mutation.isPending}
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={!canSubmit}>
            Confirmar reversión
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

function DriverModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const [name, setName] = useState("");
  const [authorizerPin, setAuthorizerPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mutation = useApiMutation(
    (input: Parameters<typeof window.gastronomy.createDriver>[0]) =>
      window.gastronomy.createDriver(input),
    {
      onSuccess: () => {
        setName("");
        setAuthorizerPin("");
        onClose();
      },
      onError: (value) => setError(humanError(value)),
    },
  );
  const close = () => {
    if (!mutation.isPending) onClose();
  };
  return (
    <OperationDialog
      open={open}
      onClose={close}
      title="Nuevo repartidor"
      area="Repartidores"
      crumb="Distribución"
      width={680}
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate({ fullName: name, authorizerPin });
        }}
      >
        <OperationSection title="Datos del repartidor">
          <Field label="Nombre completo">
            <Input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Juan Pérez"
            />
          </Field>
        </OperationSection>
        <OperationNote>
          Se crea para asignar envíos y calcular rendiciones. También estará visible y
          gestionable en la sección de Usuarios.
        </OperationNote>
        <OperationSection title="Autorización">
          <Field label="PIN de autorización del responsable">
            <Input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={authorizerPin}
              onChange={(event) =>
                setAuthorizerPin(event.target.value.replace(/\D/g, ""))
              }
            />
          </Field>
        </OperationSection>
        {error ? (
          <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{error}</p>
        ) : null}
        <OperationFooter>
          <Button type="button" variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={!name.trim() || authorizerPin.length < 4 || mutation.isPending}
          >
            Crear repartidor
          </Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

function SettlementModal({
  open,
  rows,
  paymentMethods,
  onClose,
}: {
  open: boolean;
  rows: DeliveryLedgerDto[];
  paymentMethods: BootstrapDto["paymentMethods"];
  onClose(): void;
}) {
  const allowedMethods = paymentMethods.filter(
    (method) => method.active && method.code !== "ACCOUNT",
  );
  const defaultMethodCode =
    allowedMethods.find((method) => method.code === "CASH")?.code ??
    allowedMethods[0]?.code ??
    "";
  const [reason, setReason] = useState("Cierre de turno");
  const [pin, setPin] = useState("");
  const [paymentMethodCode, setPaymentMethodCode] = useState(defaultMethodCode);
  const [error, setError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const { driverOwes, businessOwes, driverDescription } = describeSettlement(rows);
  const net = driverOwes - businessOwes;
  const mutation = useApiMutation(
    (input: Parameters<typeof window.gastronomy.settleDelivery>[0]) =>
      window.gastronomy.settleDelivery(input),
    {
      onSuccess: () => {
        setPin("");
        setReviewing(false);
        onClose();
      },
      onError: (value) => {
        setReviewing(false);
        setError(humanError(value));
      },
    },
  );

  const detailSort = useTableSort();
  const sortedRows = detailSort.rows(rows, {
    number: (row) => row.orderNumber,
    driver: (row) => row.driverName,
    direction: (row) => row.direction === "DRIVER_OWES_BUSINESS" ? "Recibe el negocio" : "Paga el negocio",
    amount: (row) => row.amountDueMinor,
  });
  const rowKey = rows.map((row) => row.id).sort().join("|");
  // Reset authorization before the new selection's form can accept input.
  useLayoutEffect(() => {
    if (!open) return;
    setReason("Cierre de turno");
    setPin("");
    setPaymentMethodCode(defaultMethodCode);
    setError(null);
    setReviewing(false);
  }, [open, rowKey, defaultMethodCode]);

  const selectedPaymentMethod = allowedMethods.find(
    (method) => method.code === paymentMethodCode,
  );

  const close = () => {
    if (!mutation.isPending) onClose();
  };
  const confirm = () =>
    mutation.mutate({
      ledgerIds: rows.map((row) => row.id),
      reason: reason.trim(),
      authorizerPin: pin,
      paymentMethodCode,
    });

  return (
    <OperationDialog
      open={open}
      onClose={close}
      title={reviewing ? "Confirmar movimiento de caja" : "Revisar pago o rendición"}
      description={`${driverDescription} · ${rows.length} ${rows.length === 1 ? "movimiento" : "movimientos"}`}
      area="Repartidores"
      crumb={reviewing ? "Liquidaciones · Paso 2 de 2" : "Liquidaciones · Paso 1 de 2"}
      width={800}
    >
      {reviewing ? (
        <div className="rep-review">
          <OperationNote tone="warning">
            <p className="text-xs leading-5">
              Se registrarán los movimientos seleccionados con el medio indicado y
              quedarán liquidados. Verificá repartidor, importes y sentido antes de
              confirmar.
            </p>
          </OperationNote>
          <OperationSection title="Resumen de movimientos">
            <SettlementSummary
              driverOwes={driverOwes}
              businessOwes={businessOwes}
              net={net}
              paymentMethodName={selectedPaymentMethod?.name}
              affectsCash={selectedPaymentMethod?.affectsCash ?? false}
            />
          </OperationSection>
          <OperationSection title="Detalle de la confirmación">
            <div className="grid gap-2">
              {rows.map((row) => (
                <OperationIdentity
                  key={row.id}
                  name={row.driverName || "Repartidor"}
                  detail={`Pedido #${row.orderNumber} · ${row.direction === "DRIVER_OWES_BUSINESS" ? "Recibe el negocio" : "Paga el negocio"} · ${formatMoney(row.amountDueMinor)}`}
                />
              ))}
            </div>
            <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <strong>Motivo:</strong> {reason.trim()}
            </p>
          </OperationSection>
          {error ? (
            <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{error}</p>
          ) : null}
          <OperationFooter>
            <Button type="button" variant="secondary" onClick={() => setReviewing(false)}>
              <ArrowLeft /> Volver a revisar
            </Button>
            <Button
              disabled={mutation.isPending || !selectedPaymentMethod}
              onClick={confirm}
            >
              <CheckCircle />
              {mutation.isPending ? "Registrando…" : "Confirmar movimiento"}
            </Button>
          </OperationFooter>
        </div>
      ) : (
        <form
          className="rep-review"
          onSubmit={(event) => {
            event.preventDefault();
            if (rows.length && selectedPaymentMethod && reason.trim() && pin.length >= 4)
              setReviewing(true);
          }}
        >
          <OperationSection title="Resumen de movimientos">
            <SettlementSummary
              driverOwes={driverOwes}
              businessOwes={businessOwes}
              net={net}
              paymentMethodName={selectedPaymentMethod?.name}
              affectsCash={selectedPaymentMethod?.affectsCash ?? false}
            />
          </OperationSection>
          <div className="rep-review-fields">
            <OperationSection title="Datos de liquidación">
              <OperationGrid>
                <Field
                  label="Medio de pago de la liquidación"
                  hint="Se aplicará a todos los movimientos seleccionados."
                >
                  <Select
                    value={paymentMethodCode}
                    onChange={(event) => setPaymentMethodCode(event.target.value)}
                    disabled={!allowedMethods.length || mutation.isPending}
                  >
                    {!allowedMethods.length ? (
                      <option value="">Sin medios permitidos</option>
                    ) : null}
                    {allowedMethods.map((method) => (
                      <option key={method.code} value={method.code}>
                        {method.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                {!allowedMethods.length ? (
                  <p
                    role="alert"
                    className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900"
                  >
                    No hay medios de pago activos permitidos para registrar la liquidación.
                    Activá un medio distinto de cuenta corriente.
                  </p>
                ) : null}
                <Field label="Motivo">
                  <Input
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </Field>
              </OperationGrid>
            </OperationSection>
            <OperationSection title="Autorización">
              <Field label="PIN de autorización">
                <Input
                  autoFocus
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={pin}
                  onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
                />
              </Field>
            </OperationSection>
          </div>
          <OperationSection title="Detalle seleccionado">
            <div className="rep-review-items overflow-auto rounded-xl border border-slate-200">
              <table className="dn-table min-w-[640px]">
                <thead>
                  <tr>
                    <SortHeader sort={detailSort} column="number">Pedido</SortHeader>
                    <SortHeader sort={detailSort} column="driver">Repartidor</SortHeader>
                    <SortHeader sort={detailSort} column="direction">Movimiento</SortHeader>
                    <SortHeader sort={detailSort} column="amount" className="text-right">Importe</SortHeader>
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map((row) => (
                    <tr key={row.id}>
                      <td className="font-bold">#{row.orderNumber}</td>
                      <td className="font-semibold">{row.driverName || "Repartidor"}</td>
                      <td>
                        {row.direction === "DRIVER_OWES_BUSINESS"
                          ? "Recibe el negocio"
                          : "Paga el negocio"}
                      </td>
                      <td className="text-right font-bold">
                        {formatMoney(row.amountDueMinor)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </OperationSection>
          {error ? (
            <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{error}</p>
          ) : null}
          <OperationFooter>
            <Button type="button" variant="secondary" onClick={close}>
              Volver
            </Button>
            <Button
              type="submit"
              disabled={
                !rows.length ||
                !selectedPaymentMethod ||
                !reason.trim() ||
                pin.length < 4 ||
                mutation.isPending
              }
            >
              Revisar liquidación
            </Button>
          </OperationFooter>
        </form>
      )}
    </OperationDialog>
  );
}

function SettlementSummary({
  driverOwes,
  businessOwes,
  net,
  paymentMethodName,
  affectsCash,
}: {
  driverOwes: number;
  businessOwes: number;
  net: number;
  paymentMethodName?: string;
  affectsCash: boolean;
}) {
  return (
    <div className="rep-review-totals">
      <OperationGrid columns={3}>
        <OperationMetric label="Repartidor rinde al negocio" value={formatMoney(driverOwes)} tone="positive" />
        <OperationMetric label="Negocio paga al repartidor" value={formatMoney(businessOwes)} tone="warning" />
        <OperationMetric label={net === 0 ? "Saldo neto equilibrado" : net > 0 ? "Saldo neto a favor del negocio" : "Saldo neto a favor del repartidor"} value={`${net >= 0 ? "+" : "−"}${formatMoney(Math.abs(net))}`} />
      </OperationGrid>
      <OperationNote>
        {paymentMethodName
          ? `Medio elegido: ${paymentMethodName}. ${affectsCash ? (net === 0 ? "Sin variación neta de efectivo." : `Impacto neto en efectivo: ${net > 0 ? "ingresa" : "sale"} ${formatMoney(Math.abs(net))}.`) : "Este medio no modifica el efectivo de caja."}`
          : "Seleccioná un medio para ver el impacto en efectivo."}
      </OperationNote>
    </div>
  );
}
