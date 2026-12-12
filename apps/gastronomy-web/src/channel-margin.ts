import type { FinanceReportDto } from "@gastronomy/contracts";

const channelNames: Record<string, string> = {
  DINE_IN: "Salón",
  SALON: "Salón",
  TAKEAWAY: "Retiro",
  DELIVERY: "Envío",
};

export function channelMarginRows(finance: FinanceReportDto) {
  const complete =
    finance.unknownCostItems === 0 &&
    finance.unknownCostSalesMinor === 0 &&
    (finance.unknownCostOrders?.length ?? 0) === 0;
  const byChannel = new Map(
    (finance.channelMargins ?? []).map((item) => [item.channel, item]),
  );
  return ["DINE_IN", "TAKEAWAY", "DELIVERY"].map((channel) => {
    const item = byChannel.get(channel) ??
      (channel === "DINE_IN" ? byChannel.get("SALON") : undefined) ?? {
        channel,
        salesMinor: 0,
        cogsMinor: 0,
        deliveryCostsMinor: 0,
        grossMarginMinor: 0,
        orderCount: 0,
      };
    return {
      ...item,
      name: channelNames[channel] ?? item.channel,
      marginPercent:
        complete && item.salesMinor > 0
          ? Math.round((item.grossMarginMinor * 100) / item.salesMinor)
          : null,
      marginPerOrder:
        complete && item.orderCount > 0
          ? Math.round(item.grossMarginMinor / item.orderCount)
          : null,
      marginAvailable: complete && item.salesMinor > 0,
    };
  });
}

export function channelMarginLeader(
  rows: ReturnType<typeof channelMarginRows>,
) {
  const sold = rows.filter((row) => row.salesMinor > 0 && row.marginAvailable);
  const highest = sold.reduce(
    (max, row) => Math.max(max, row.grossMarginMinor),
    -Infinity,
  );
  const leaders = sold.filter((row) => row.grossMarginMinor === highest);
  return sold.length > 1 && leaders.length === 1 ? leaders[0] : null;
}
