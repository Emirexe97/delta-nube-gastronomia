import type { BootstrapDto, OrderDto, PriceChannel } from "@gastronomy/contracts";

export const defaultLocalName = "Delta Nube Gastronomía";
export const localSettingsPath = "/configuracion#settings-general";

type Milestone = "local" | "menu" | "cash" | "order" | "payment";
type Action = { stage: Milestone; title: string; detail: string; href?: string; acceptDefaults?: boolean };

const channels: Array<{ code: PriceChannel; module: "diningRoom" | "takeaway" | "delivery" }> = [
  { code: "SALON", module: "diningRoom" },
  { code: "TAKEAWAY", module: "takeaway" },
  { code: "DELIVERY", module: "delivery" },
];

export function canPrepareLocal(data: BootstrapDto) {
  const permissions = data.currentUser.permissions;
  return permissions.includes("settings.manage") || permissions.includes("*");
}

function existingOrder(order: OrderDto, confirmed: boolean): Action {
  return {
    stage: confirmed ? "payment" : "order",
    title: confirmed ? `Cobrar el pedido #${order.number}` : `Retomar el pedido #${order.number}`,
    detail: confirmed
      ? "Ya hay un pedido pendiente de cobro. Continuá con ese pedido; no hace falta crear otro."
      : "Revisá los productos y confirmá el pedido que dejaste en borrador.",
    // Pedidos already opens the order editor by ID, including for a table.
    href: "/pedidos?ver=" + encodeURIComponent(order.id),
  };
}

export function firstSalePlan(data: BootstrapDto, acceptedDefaults: boolean) {
  const enabled = channels.filter(({ module }) => data.settings.modules[module]);
  const activeCategories = new Set(data.categories.filter(category => category.active).map(category => category.id));
  const priced = new Set<string>();
  for (const product of data.products) {
    if (!product.active || !activeCategories.has(product.categoryId)) continue;
    for (const price of product.prices) {
      if (price.amountMinor > 0) priced.add(price.priceListCode);
    }
  }
  const available = enabled.filter(({ code }) => priced.has(code));
  const pending = data.orders.find(order => order.lifecycleStatus === "CONFIRMED" &&
    order.operationalStatus !== "CANCELLED" && order.paymentStatus !== "PAID" &&
    order.totalMinor > order.paidMinor);
  const draft = data.orders.find(order => order.lifecycleStatus === "DRAFT" &&
    order.operationalStatus !== "CANCELLED" && order.id);
  const name = data.settings.businessName?.trim();
  const localReady = enabled.length > 0 && (acceptedDefaults || Boolean(name && name !== defaultLocalName));
  const menuReady = available.length > 0;
  const cashOpen = data.cashSession?.status === "OPEN";
  const methods = data.paymentMethods.filter(method => method.active);
  const onlyDining = menuReady && available.every(channel => channel.code === "SALON");
  const hasTable = data.tables.some(table => table.active);
  const milestones = [
    { id: "local", label: "Local", done: localReady },
    { id: "menu", label: "Carta", done: menuReady },
    { id: "cash", label: "Caja", done: cashOpen },
    { id: "order", label: "Pedido", done: !!pending },
    { id: "payment", label: "Cobro", done: false },
  ] as const;
  const openCash: Action = {
    stage: "cash", title: "Abrir caja", href: "/caja",
    detail: "Ingresá el efectivo inicial del turno. Si empezás sin cambio, indicá $0.",
  };

  function next(): Action {
    if (!methods.length) return {
      stage: "payment", title: "No hay medios de pago activos",
      detail: "Contactá a soporte antes de tomar pedidos. Sin un medio activo no vas a poder cobrar.",
    };
    // Existing work takes precedence even if a product or sales channel was later disabled.
    if (pending) return cashOpen ? existingOrder(pending, true) : openCash;
    if (draft && menuReady) return cashOpen ? existingOrder(draft, false) : openCash;
    if (!enabled.length) return {
      stage: "local", title: "Habilitar un canal de venta", href: localSettingsPath,
      detail: "Activá Salón, Para retirar o Envíos y guardá la configuración.",
    };
    if (!localReady && !cashOpen) return {
      stage: "local", title: "Confirmar nombre y modalidades", href: localSettingsPath, acceptDefaults: true,
      detail: name === defaultLocalName
        ? "El POS todavía usa el nombre de fábrica. Revisá el nombre visible y las modalidades de venta."
        : "Elegí el nombre visible y cómo vas a vender: en el salón, para retirar o con envío.",
    };
    if (!menuReady) return {
      stage: "menu", title: "Cargar mi carta", href: "/catalogo",
      detail: (data.currentUser.permissions.some(value => value === "*" || value === "prices.bulk_update")
        ? "Creá un producto o importá un CSV." : "Creá un producto.") +
        " Usá una categoría activa y un precio mayor a cero para una modalidad habilitada.",
    };
    if (!cashOpen) return openCash;
    if (onlyDining) return {
      stage: "order", title: "Tomar el primer pedido", href: "/salon",
      detail: hasTable ? "Abrí una mesa libre en Salón y asigná un responsable para tomar el pedido."
        : "Ingresá el número de la primera mesa en Salón y asigná un responsable.",
    };
    const takeaway = available.some(channel => channel.code === "TAKEAWAY");
    const delivery = available.some(channel => channel.code === "DELIVERY");
    return {
      stage: "order", title: "Tomar el primer pedido",
      href: takeaway && delivery ? "/pedidos" : takeaway ? "/pedidos?nuevo=TAKEAWAY" : "/pedidos?nuevo=DELIVERY",
      detail: takeaway && delivery ? "En Pedidos, elegí Para retirar o Nuevo envío y agregá los productos."
        : takeaway ? "Ingresá los datos del retiro y agregá los productos al pedido."
          : "Ingresá los datos del envío y agregá los productos al pedido.",
    };
  }
  return { action: next(), milestones, methods };
}
