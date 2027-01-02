import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MagnifyingGlass, Receipt } from "@phosphor-icons/react";
import type { BootstrapDto, OrderDto } from "@gastronomy/contracts";
import { Button } from "@gastronomy/ui";
import { OperationDialog } from "./operation-dialog";
import { formatMoney, statusLabels, typeLabels } from "../lib";
import { isCurrent, useOrderShortcuts } from "./order-shortcuts";
import "./quick-operations.css";

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-AR").trim();

function searchText(order: OrderDto, tableName?: string | null) {
  return normalize([
    order.number, `#${order.number}`, order.tableNumber ?? "", order.tableNumber != null ? `mesa ${order.tableNumber}` : "",
    tableName ?? "", order.customerNameSnapshot ?? "", order.customerPhoneSnapshot ?? "",
    (order.customerPhoneSnapshot ?? "").replace(/[^0-9]/g, ""),
  ].join(" "));
}

export function QuickOperations({ data, onOpen, onClose, onPrinted }: {
  data: BootstrapDto;
  onOpen: (orderId: string, pay: boolean) => void;
  onClose: () => void;
  onPrinted?: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const shortcuts = useOrderShortcuts(data, onOpen, onPrinted);
  const index = useMemo(() => {
    const tables = new Map(data.tables.map(t => [t.id, t.name]));
    return data.orders.filter(isCurrent).map(order => {
      const tableName = order.tableId ? tables.get(order.tableId) : undefined;
      return { order, tableName, text: searchText(order, tableName) };
    });
  }, [data.orders, data.tables]);
  const results = useMemo(() => {
    const needle = normalize(query).replace(/^m(?:esa)?\s*(\d+)$/, "mesa $1");
    const phone = /^[+\d\s().-]+$/.test(needle) && needle.replace(/[^0-9]/g, "").length >= 6
      ? needle.replace(/[^0-9]/g, "") : null;
    const terms = phone ? [phone] : needle.split(/\s+/).filter(Boolean);
    const exactNumber = /^#?\d+$/.test(needle) ? Number(needle.replace("#", "")) : null;
    const exactTable = /^mesa\s+\d+$/.test(needle) ? Number(needle.slice(4).trim()) : null;
    const rank = (order: OrderDto) =>
      Number(exactNumber !== null && order.number === exactNumber ||
        exactTable !== null && order.tableNumber === exactTable);
    return index.filter(({ order, text }) => exactTable !== null
      ? order.tableNumber != null && String(order.tableNumber).startsWith(String(exactTable))
      : terms.every(term => text.includes(term)))
      .sort((a, b) => rank(b.order) - rank(a.order) || b.order.number - a.order.number);
  }, [index, query]);
  const visible = results.slice(0, 80);
  const activeIndex = Math.max(0, visible.findIndex(({ order }) => order.id === selectedId));
  const active = visible[activeIndex]?.order;
  const activeRow = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    activeRow.current?.scrollIntoView({ block: "nearest" });
  }, [active?.id, activeIndex, query]);

  return <>
    <OperationDialog area="Pedidos" crumb="Acceso rápido" title="Buscar operaciones" width={880} open onClose={onClose} initialFocusRef={input}>
      <div className="quick-ops" data-testid="quick-operations">
        <label className="quick-ops-search">
          <MagnifyingGlass size={21} aria-hidden="true" />
          <input ref={input} data-testid="quick-operations-search" aria-label="Buscar mesa, pedido o cliente" value={query}
            role="combobox" aria-haspopup="grid" aria-expanded="true" aria-controls={listId}
            aria-activedescendant={active ? listId + "-" + active.id : undefined} aria-autocomplete="list"
            onChange={e => { shortcuts.keepOpen(); setQuery(e.target.value); setSelectedId(null); }}
            placeholder="Mesa (m5), pedido (#12), cliente o teléfono"
            onKeyDown={e => {
              if (!["Enter", "ArrowDown", "ArrowUp", "F8"].includes(e.key) || e.nativeEvent.isComposing) return;
              e.preventDefault();
              e.stopPropagation();
              if (!active || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                shortcuts.keepOpen();
                const step = e.key === "ArrowDown" ? 1 : -1;
                setSelectedId(visible[(activeIndex + step + visible.length) % visible.length]!.order.id);
              } else if (!e.repeat && (e.key === "Enter" || shortcuts.canPay(active))) {
                onOpen(active.id, e.key === "F8");
              }
            }} />
        </label>
        <div className="quick-ops-count">
          <span role="status">{results.length} en curso{results.length > visible.length ? ` · Mostrando ${visible.length}` : ""}</span>
          {active && <span>↑ ↓ Elegir · Enter Abrir{shortcuts.canPay(active) && " · F8 Abrir cobro"}</span>}
        </div>
        {shortcuts.feedback}
        {!visible.length && <p className="quick-ops-empty">No hay operaciones en curso que coincidan con la búsqueda.</p>}
        <div className="quick-ops-list" role="grid" id={listId} aria-label="Operaciones en curso">
          {visible.map(({ order, tableName }) => {
            const selected = active?.id === order.id;
            return <div className="quick-ops-row" key={order.id} data-testid={`quick-operation-${order.id}`}
              role="row" id={listId + "-" + order.id} aria-selected={selected} ref={selected ? activeRow : undefined}>
              <div className="quick-ops-info" role="gridcell">
                <strong>{order.type === "DINE_IN" ? `Mesa ${order.tableNumber ?? "—"}${tableName ? ` · ${tableName}` : ""}` : order.customerNameSnapshot || typeLabels[order.type]}</strong>
                <span>Pedido #{order.number} · {typeLabels[order.type]} · {statusLabels[order.operationalStatus]}</span>
                {order.type !== "DINE_IN" && order.customerPhoneSnapshot && <small>{order.customerPhoneSnapshot}</small>}
                <small>{formatMoney(order.totalMinor)} · {order.paymentStatus === "PAID" ? "Pagado" : "Saldo " + formatMoney(Math.max(0, order.totalMinor - order.paidMinor))}</small>
                {shortcuts.pendingLabel(order)}
              </div>
              <div className="quick-ops-actions" role="gridcell">
                <Button type="button" variant="secondary" onClick={() => onOpen(order.id, false)}><Receipt size={16} /> Abrir</Button>
                {shortcuts.buttons(order)}
              </div>
            </div>;
          })}
        </div>
      </div>
    </OperationDialog>
    {shortcuts.dialog}
  </>;
}
