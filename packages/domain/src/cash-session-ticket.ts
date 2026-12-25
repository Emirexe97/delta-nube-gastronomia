import type {
  AppSettingsDto,
  CashMovementDto,
  CashSessionReportDto,
  CashSessionReportPrintSections,
  CashSessionReportWaiterDto,
} from "@gastronomy/contracts";
import { getPrinterPaperPreset } from "@gastronomy/contracts";
import {
  businessDateFromOpening,
  cashClosingTotals,
  cashOutflowGroups,
  cashReportEntries,
} from "./cash";
import { formatMoney } from "./money";
import { cashTicketMetrics } from "./cash-ticket-metrics";

const units = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
const stockUnits = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });
const changePercent = new Intl.NumberFormat("es-AR", {
  style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero",
});
const stockLevels = { OUT: "Agotado", CRITICAL: "Crítico", LOW: "Bajo" };
const hourLabel = (hour: number) => String(hour % 24).padStart(2, "0") + ":00";

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/** Única plantilla para la vista personalizada y el documento enviado a imprimir. */
export function cashSessionReportHtml(
  report: CashSessionReportDto,
  settings: AppSettingsDto,
  sections: CashSessionReportPrintSections = {},
  profile = settings.printing.bill,
) {
  const session = report.session;
  const paper = getPrinterPaperPreset(profile.paperWidth);
  const sheet = paper.kind === "sheet";
  const paperMm = paper.pageWidthMm;
  const marginMm = paper.marginMm;
  const contentMm = paperMm - marginMm * 2;
  // @page is ignored on screen. Keep the margin outside the body: Electron
  // measures the body's height before printing. Paint only the paper, not the scrollbar gutter.
  const rollPreview = `@media screen{html{width:${paperMm}mm;margin:0 auto;padding:${marginMm}mm;background:linear-gradient(white,white) no-repeat}}`;
  const fontSizePx = sheet ? 14 : profile.paperWidth === "58mm" ? 12.8 : 14.1;
  const money = (value: unknown) => escapeHtml(formatMoney(Number(value) || 0));
  const timeZone = "America/Buenos_Aires";
  const date = new Intl.DateTimeFormat("es-AR", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
  const time = new Intl.DateTimeFormat("es-AR", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  });
  const closed = session.status === "CLOSED";
  const start = new Date(session.openedAt);
  const end = closed && session.closedAt ? new Date(session.closedAt) : null;
  const overnight = end != null && date.format(start) !== date.format(end);
  const shiftTime = `${date.format(start)} · ${time.format(start)} a ${end ? (overnight ? date.format(end) + " " : "") + time.format(end) : closed ? "—" : "ahora"}`;
  const movementTime = (stamp: string) => {
    const at = new Date(stamp);
    return overnight || date.format(at) !== date.format(start)
      ? `${date.format(at).slice(0, 5)}, ${time.format(at)}`
      : time.format(at);
  };
  const filterLabels: Record<string, string> = {
    tableId: "Mesa",
    waiterUserId: "Mozo",
    productId: "Producto",
    categoryName: "Categoría",
    orderType: "Tipo de pedido",
    paymentMethodCode: "Medio de pago",
    operationalStatus: "Estado",
  };
  const filterValue = (key: string, value: unknown) => {
    if (key === "tableId")
      return report.byTable.find((row) => row.tableId === value)?.name ?? value;
    if (key === "waiterUserId")
      return (
        report.byWaiter.find((row) => row.waiterUserId === value)?.name ?? value
      );
    if (key === "productId")
      return (
        report.byProduct.find((row) => row.productId === value)?.name ?? value
      );
    if (key === "paymentMethodCode")
      return (
        report.byPaymentMethod.find((row) => row.code === value)?.name ?? value
      );
    if (key === "orderType")
      return (
        { DINE_IN: "Salón", TAKEAWAY: "Para retirar", DELIVERY: "Delivery" }[
          String(value)
        ] ?? value
      );
    if (key === "operationalStatus")
      return (
        {
          OPEN: "Abierto",
          IN_PREPARATION: "En preparación",
          READY: "Listo",
          DELIVERED: "Entregado",
          CANCELLED: "Cancelado",
        }[String(value)] ?? value
      );
    return value;
  };
  const filters = Object.entries(report.filters ?? {})
    .filter(([key, value]) => key !== "cashSessionId" && value)
    .map(
      ([key, value]) =>
        `<p class="meta-line"><strong>${escapeHtml(filterLabels[key] ?? key)}:</strong> ${escapeHtml(filterValue(key, value))}</p>`,
    )
    .join("");
  const aggregate = (
    title: string,
    rows: Array<{ name: string; amountMinor: number; quantity?: number }>,
  ) =>
    rows.length
      ? `<h3 class="section-title">${escapeHtml(title)}</h3>${rows
          .map(
            (row) =>
              `<div class="row"><span>${escapeHtml(row.name)}${
                row.quantity == null ? "" : ` ×${row.quantity}`
              }</span><strong>${money(row.amountMinor)}</strong></div>`,
          )
          .join("")}`
      : "";

  const waiterSection = (waiters: CashSessionReportWaiterDto[]) => {
    if (!waiters.length) return "";
    return `<h3 class="section-title">Por mozo</h3>${waiters
      .map((w) => {
        const tablesHtml = (w.tables ?? [])
          .map(
            (t) =>
              `<div class="row waiter-table-row"><span>${escapeHtml(t.name)}</span><span>${money(t.amountMinor)}</span></div>`,
          )
          .join("");
        return `<div class="waiter-group"><div class="row waiter-name-row"><strong>${escapeHtml(w.name)}</strong></div>${tablesHtml}<div class="row waiter-total-row"><span>Total ${escapeHtml(w.name)}:</span><strong>${money(w.amountMinor)}</strong></div></div>`;
      })
      .join("")}`;
  };

  const typeLabels: Record<string, string> = {
    DINE_IN: "Salón",
    TAKEAWAY: "Para retirar",
    DELIVERY: "Delivery",
  };

  const optionalSections = report.detailAvailable
    ? `${sections.byProduct ? aggregate("Por producto", report.byProduct) : ""}${
        sections.byCategory ? aggregate("Por categoría", report.byCategory) : ""
      }${sections.byTable ? aggregate("Por mesa", report.byTable) : ""}${
        sections.byWaiter ? waiterSection(report.byWaiter) : ""
      }${
        sections.orderDetails && report.orders.length
          ? `<h3 class="section-title">Detalle de pedidos</h3>${report.orders
              .map(
                (order) =>
                  `<div class="row"><span>#${escapeHtml(
                    order.number,
                  )} · ${escapeHtml(
                    order.items[0]?.productNameSnapshot ?? order.type,
                  )}</span><strong>${money(order.totalMinor)}</strong></div>`,
              )
              .join("")}`
          : ""
      }`
    : `<div class="divider"></div><p class="notice">El detalle de este turno ya no está disponible; se muestra el resumen conservado.</p>`;

  const row = (label: string, value: string, className = "") =>
    `<div class="row${className ? " " + className : ""}"><span>${escapeHtml(label)}</span><strong>${value}</strong></div>`;
  const heading = (title: string) =>
    `<h3 class="section-title">${escapeHtml(title)}</h3>`;
  const title = `${closed ? "Cierre de caja" : "Informe provisorio"} #${escapeHtml(session.number)}`;
  const movements = report.detailAvailable
    ? (session.movements ?? report.movements)
    : undefined;
  const closingReason =
    closed && report.detailAvailable
      ? movements?.find((m) => m.type === "CLOSING")?.reason?.trim() ||
        session.closingReason?.trim()
      : null;
  const counted = session.countedAmountMinor;
  const difference = session.differenceMinor;
  const closing = cashClosingTotals(session);
  const reason = closingReason
    ? `<p class="hint"><strong>Motivo del cierre:</strong> ${escapeHtml(closingReason)}</p>`
    : "";
  const expected = row("Efectivo esperado", money(session.expectedAmountMinor));
  const result = () => {
    if (!closed)
      return `<p class="result-status">TURNO EN CURSO</p>${expected}`;
    if (counted == null)
      return `${expected}<p class="result-status">Arqueo no disponible</p>${reason}`;
    const discrepancy = difference != null && difference !== 0;
    const status = discrepancy
      ? `<div class="difference"><div class="row"><span class="result-status">${difference < 0 ? "Faltante" : "Sobrante"}</span><strong>${money(Math.abs(difference))}</strong></div>${reason}</div>`
      : `<p class="result-status">${difference === 0 ? "Coincide con lo esperado" : "Diferencia no disponible"}</p>${reason}`;
    // The physical count includes the float. Only the final withdrawal excludes it.
    return `${difference !== 0 ? expected : ""}
      ${row("Contado en caja", money(counted), "key-total")}
      ${status}
      ${row("Cambio que queda", money(closing.closingFloatAmountMinor))}
      ${row("Efectivo a retirar", money(closing.countedAmountMinor), "key-total")}`;
  };

  // Sales and drawer receipts can diverge (filtered orders, change, driver collections).
  const methods = report.byPaymentMethod.filter(
    (method) => method.amountMinor !== 0,
  );
  const cashMethod = methods.find((method) => method.code === "CASH");
  const cashShownInDrawer =
    !filters &&
    cashMethod != null &&
    cashMethod.amountMinor === session.cashSalesMinor;
  const salesMethods = aggregate(
    cashShownInDrawer ? "Ventas por otros medios" : "Ventas por medio de pago",
    cashShownInDrawer
      ? methods.filter((method) => method !== cashMethod)
      : methods,
  );
  const groups = cashOutflowGroups(movements ?? []);
  const entries = cashReportEntries({ ...session, movements });
  const signed = (amount: number) => (amount > 0 ? "+ " : "") + money(amount);
  // Adjustment outflows alone are not the signed net. Include both sides, even
  // when they cancel out, only if they reconcile with the saved drawer.
  const adjustments =
    movements?.filter(
      (item) =>
        item.type === "ADJUSTMENT" &&
        item.affectsCash !== false &&
        item.amountMinor !== 0,
    ) ?? [];
  const netAdjustments =
    entries.find((entry) => entry.kind === "adjustment")?.amountMinor ?? 0;
  const showAdjustments =
    adjustments.length > 0 &&
    adjustments.reduce((sum, item) => sum + item.amountMinor, 0) ===
      netAdjustments;
  const detailLine = (item: CashMovementDto, prefix: string, value: string) => {
    const concept = item.reason?.trim();
    const description = !concept
      ? prefix || "Sin concepto registrado"
      : !prefix || concept.toLowerCase().startsWith(prefix.toLowerCase())
        ? concept
        : prefix + " · " + concept;
    const note = item.reversedById
      ? " · Anulado · Compensado en el arqueo"
      : item.referenceId
        ? " · Anulación"
        : "";
    return `<div class="outflow-item"><div class="row"><span><span class="outflow-meta">${movementTime(item.createdAt)}</span> ${escapeHtml(description + note)}</span>${value ? `<strong>${value}</strong>` : ""}</div></div>`;
  };
  let missingDetails = false;
  const cashRows =
    entries
      .map(({ kind, label, amountMinor }) => {
        if (amountMinor === 0) return "";
        if (kind === "opening") return row(label, money(amountMinor));
        if (kind === "sales") {
          return row(
            !filters && !cashShownInDrawer && methods.length
              ? "Cobros en caja"
              : label,
            signed(amountMinor),
          );
        }
        if (kind === "income" || kind === "retained")
          return row(label, signed(amountMinor));
        if (kind === "adjustment")
          return showAdjustments ? "" : row(label, signed(amountMinor));

        const group = groups.find((candidate) => candidate.key === kind);
        if (!group || group.totalMinor !== -amountMinor) {
          missingDetails = true;
          return row(label, signed(amountMinor));
        }
        const items = group.items;
        const title = kind === "expense" ? "Gastos en efectivo" : group.title;
        const subtotal = row(`${title} (${items.length})`, signed(amountMinor));
        if (kind === "delivery") {
          const annulled = items.filter((item) => item.reversedById).length;
          const reversals = items.filter((item) => item.referenceId).length;
          const notice =
            annulled || reversals
              ? `<p class="hint">${annulled} anulados · ${reversals} anulaciones. Importe bruto; las compensaciones están incluidas en el arqueo.</p>`
              : "";
          return `<div class="outflow-group delivery-summary">${subtotal}${notice}</div>`;
        }
        if (kind === "expense") {
          const details = items
            .map((item) =>
              detailLine(
                item,
                "",
                items.length > 1 ? money(item.outflowMinor) : "",
              ),
            )
            .join("");
          return `<div class="outflow-group">${subtotal}<div class="subitems">${details}</div></div>`;
        }
        return items
          .map((item) =>
            detailLine(item, item.label, money(-item.outflowMinor)),
          )
          .join("");
      })
      .join("") +
    (showAdjustments
      ? adjustments
          .map((item) => detailLine(item, "Ajuste", signed(item.amountMinor)))
          .join("")
      : "");

  const totals = report.totals;
  const indicators =
    sections.salesIndicators && report.detailAvailable
      ? `${heading("Indicadores de venta")}
      ${row("Ticket promedio", money(totals.averageTicketMinor))}
      ${totals.discountsMinor ? row("Descuentos", money(totals.discountsMinor)) : ""}
      ${totals.refundsMinor ? row("Devoluciones", money(totals.refundsMinor)) : ""}
      ${aggregate(
        "Ventas por canal",
        report.byType
          .filter((channel) => channel.orderCount || channel.amountMinor)
          .map((channel) => ({
            name: typeLabels[channel.type] ?? channel.type,
            quantity: channel.orderCount,
            amountMinor: channel.amountMinor,
          })),
      )}`
      : "";
  const { topProducts, topRevenue, restock, peakHours, tableAverage, cancellations, weeklyComparison } =
    cashTicketMetrics(report, sections);
  const ranking = topProducts.length
    ? `<section class="top-products"><div class="section-title"><h3>Más vendidos</h3><span>Unid.</span></div>${topProducts
        .map(({ name, quantity }, index) => {
          // Orders paid in more than one shift can have prorated quantities.
          const count = quantity < 0.01 ? "&lt; 0,01" : units.format(quantity);
          return row(`${index + 1}. ${name}`, count);
        })
        .join("")}</section>`
    : "";
  const block = (className: string, title: string, content: string) =>
    content ? `<section class="metric ${className}">${heading(title)}${content}</section>` : "";
  const hint = (text: string) => `<p class="hint">${escapeHtml(text)}</p>`;
  const revenue = block("top-revenue", "Mayor facturación", topRevenue
    .map(({ name, amountMinor }, i) => row(`${i + 1}. ${name}`, money(amountMinor))).join(""));
  const replenish = restock.length ? block("restock", "Reposición prioritaria",
    hint("Stock actual en unidades") +
    restock.slice(0, 5).map(({ name, stockMinor, level }) =>
      row(name, `${stockLevels[level]} · ${stockUnits.format(stockMinor / 1000)}`),
    ).join("") +
    (restock.length > 5 ? hint(`Y ${restock.length - 5} más para reponer`) : ""),
  ) : "";
  const peaks = block("peak-hours", "Horarios pico", peakHours
    .map(([hour, count]) => row(`${hourLabel(hour)}–${hourLabel(hour + 1)}`,
      `${count} ${count === 1 ? "pedido" : "pedidos"}`)).join(""));
  const tables = tableAverage ? block("table-average", "Consumo por mesa",
    row("Mesas atendidas", String(tableAverage.count)) +
    row("Promedio", money(tableAverage.averageMinor)),
  ) : "";
  const voids = cancellations ? block("cancellations", "Control de anulaciones",
    cancellations.count
      ? row(`${cancellations.count} ${cancellations.count === 1 ? "pedido" : "pedidos"}`,
          money(cancellations.amountMinor)) + hint("Importe sin efecto en caja")
      : hint("Sin anulaciones"),
  ) : "";
  const comparison = weeklyComparison ? block("weekly-comparison", "Comparativa semanal",
    hint(weeklyComparison.sampleSize === 1 ? "1 turno comparable" : `${weeklyComparison.sampleSize} turnos comparables`) +
    row("Venta promedio", money(weeklyComparison.averageSalesMinor)) +
    (weeklyComparison.averageSalesMinor > 0
      ? row("Variación", changePercent.format(totals.salesMinor / weeklyComparison.averageSalesMinor - 1))
      : hint("Sin base para calcular la variación")),
  ) : "";
  const businessDay =
    businessDateFromOpening(session.openedAt) !== session.businessDate
      ? `<p class="meta-line">Día comercial: ${escapeHtml(session.businessDate)}</p>`
      : "";
  const people = `Abrió: <strong>${escapeHtml(session.openedByName)}</strong>${
    closed && session.closedByName
      ? ` · Cerró: <strong>${escapeHtml(session.closedByName)}</strong>`
      : ""
  }`;

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${title}</title><style>
    @page{size:${sheet ? `${paper.pageWidthMm}mm ${paper.pageHeightMm}mm` : `${paperMm}mm auto`};margin:${marginMm}mm}
    *{box-sizing:border-box}body{font-family:Verdana,Arial,sans-serif;width:${sheet ? "100%" : `${contentMm}mm`};margin:0;color:#000;background:#fff;font-size:${fontSizePx}px;font-weight:400;line-height:1.3;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
    h1,h2,h3,p{margin:0}.center{text-align:center}.title{font-size:1.18em;line-height:1.2;text-transform:uppercase}.terminal{font-size:.87em;letter-spacing:.06em;text-transform:uppercase;font-weight:700;margin-bottom:3px}
    .meta-line,.hint,.result-status{font-size:.87em;margin-top:3px}.section-title{font-size:.88em;text-transform:uppercase;letter-spacing:.4px;margin:8px 0 4px;padding-top:7px;border-top:1px solid;break-after:avoid}
    .row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:5px;padding:1.5px 0;break-inside:avoid}.row>span:first-child{min-width:0}.row strong,.row>span:last-child:not(:first-child){font-weight:700;white-space:nowrap}.total,.key-total{font-size:${profile.paperWidth === "58mm" ? "1.02em" : "1.08em"};font-weight:700}
    .outflow-meta{font-size:11px;white-space:nowrap}.subitems{margin:2px 5px 3px 4px;padding-left:7px;border-left:1px solid;font-size:.87em}.subitems .row{padding:1px 0}.subitems strong{font-weight:400}.delivery-summary,.outflow-item,.closing-result,.sales-summary{break-inside:avoid}
    .closing-result{border-block:2px solid;padding:6px 0;margin:8px 0}.closing-result+.sales-summary .section-title:first-child{border:0;padding-top:0}
    .result-status{margin:0 0 5px}.difference{border:1px solid;padding:3px 5px 5px;margin:4px 0}.difference .result-status{text-transform:uppercase;font-weight:700;margin:0;font-size:1em}
    .total{margin-top:6px;padding-top:6px;border-top:1px dashed}.sales-summary>.total:first-child{border:0;padding-top:0}
    .metric,.top-products{break-inside:avoid}.top-products .section-title{display:flex;justify-content:space-between;gap:5px;font-weight:700}.top-products h3{font:inherit}
    .notice{border:1px dashed;padding:5px;font-size:12px;margin:6px 0}.printed-footer{font-size:11px;margin:10px 0 4px}.waiter-group{margin:8px 0;break-inside:avoid}.waiter-name-row{font-weight:700}.waiter-name-row strong{white-space:normal}.waiter-table-row{padding-left:8px}.waiter-total-row{border-top:1px dashed;padding-top:4px}
    ${sheet ? `@media screen{body{width:min(100%,${contentMm}mm);margin:0 auto}}.section-title{font-size:15px;margin-top:16px}.meta-line,.hint,.notice,.outflow-meta{font-size:13px}.row{margin:5px 0}.total,.key-total{font-size:18px}.closing-result{padding:12px 0;margin:10px 0 14px}` : rollPreview}
  </style></head><body>
    <header class="center"><p class="terminal">${escapeHtml(settings.businessName)}${settings.printing.terminalLabel ? " · " + escapeHtml(settings.printing.terminalLabel) : ""}</p><h1 class="title">${title}</h1>
      <p class="meta-line">${shiftTime}</p>${businessDay}<p class="meta-line">${people}</p></header>
    ${filters ? `<section class="notice"><strong>Filtros de ventas</strong>${filters}<p class="hint">El arqueo corresponde al turno completo.</p></section>` : ""}
    ${cashRows ? `<section>${heading("Movimientos en efectivo")}${cashRows}</section>` : ""}
    ${missingDetails ? '<p class="hint">Detalle de egresos no disponible.</p>' : ""}
    <section class="closing-result">${result()}</section>
    <section class="sales-summary">${salesMethods}${row(filters ? "Ventas filtradas" : "Total vendido", money(totals.salesMinor), "total")}
      <p class="hint">${totals.orderCount} ${totals.orderCount === 1 ? "pedido" : "pedidos"}${filters ? "" : " · Todos los medios de pago"}</p></section>
    ${indicators}${ranking}${revenue}${replenish}${peaks}${tables}${voids}${comparison}${optionalSections}
    <footer class="center printed-footer">Informe interno · No fiscal</footer>
    ${sheet ? "" : `<div data-cut-feed aria-hidden="true" style="height:${Math.max(0, profile.feedLinesBeforeCut) * 3.5}mm"></div>`}
  </body></html>`;
}
