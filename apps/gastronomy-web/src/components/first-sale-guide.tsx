import type { BootstrapDto, PriceChannel } from "@gastronomy/contracts";
import { Link } from "react-router-dom";

type GuideStep = { title: string; detail: string; href: string };

const channels: Array<{ code: PriceChannel; enabled: (data: BootstrapDto) => boolean }> = [
  { code: "SALON", enabled: data => data.settings.modules.diningRoom },
  { code: "TAKEAWAY", enabled: data => data.settings.modules.takeaway },
  { code: "DELIVERY", enabled: data => data.settings.modules.delivery },
];

function orderPath(type: string) {
  return type === "DINE_IN" ? "/salon" : "/pedidos";
}

function nextStep(data: BootstrapDto): GuideStep {
  const pending = data.orders.find(order =>
    order.lifecycleStatus === "CONFIRMED" &&
    order.operationalStatus !== "CANCELLED" &&
    order.paymentStatus !== "PAID" &&
    order.totalMinor - order.paidMinor > 0,
  );
  if (pending) {
    return {
      title: `Cobrar el pedido #${pending.number}`,
      detail: "Ya hay un pedido pendiente de cobro. Continuá con ese pedido; no hace falta crear otro.",
      href: orderPath(pending.type),
    };
  }

  const activeChannels = channels.filter(channel => channel.enabled(data)).map(channel => channel.code);
  if (activeChannels.length === 0) {
    return {
      title: "Habilitar un canal de venta",
      detail: "Activá Salón, Retiro o Envíos para poder preparar la carta y recibir pedidos.",
      href: "/configuracion#settings-general",
    };
  }

  const activeCategories = new Set(data.categories.filter(category => category.active).map(category => category.id));
  const sellableChannels = activeChannels.filter(channel => data.products.some(product =>
    product.active && activeCategories.has(product.categoryId) &&
    product.prices.some(price => price.priceListCode === channel && price.amountMinor > 0),
  ));
  if (sellableChannels.length === 0) {
    return {
      title: "Cargar mi carta",
      detail: "Necesitás al menos un producto activo, en una categoría activa y con precio para un canal habilitado.",
      href: "/catalogo",
    };
  }

  if (!data.cashSession) {
    return {
      title: "Abrir caja",
      detail: "Con la caja abierta vas a poder registrar cobros y empezar a operar.",
      href: "/caja",
    };
  }

  const hasCounterChannel = sellableChannels.some(channel => channel === "TAKEAWAY" || channel === "DELIVERY");
  return {
    title: "Tomar el primer pedido",
    detail: hasCounterChannel
      ? "Ya podés recibir un pedido para retiro o envío desde Pedidos."
      : "Ya podés tomar el primer pedido en una mesa del salón.",
    href: hasCounterChannel ? "/pedidos" : "/salon",
  };
}

export function FirstSaleGuide({ data, businessName }: { data: BootstrapDto; businessName?: string | null }) {
  const step = nextStep(data);
  const configuredName = data.settings.businessName?.trim();
  const name = configuredName && configuredName !== "Delta Nube Gastronomía"
    ? configuredName : businessName?.trim() || configuredName;
  return (
    <section aria-labelledby="first-sale-guide-title" className="my-3 rounded-xl border border-brand-200 bg-brand-50/40 p-4">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="first-sale-guide-title" className="break-words text-base font-bold text-slate-900">Preparar mi local</h2>
          {name && <p className="mt-1 break-words text-sm font-medium text-slate-700">{name}</p>}
          <p className="mt-1 text-sm text-slate-600">{step.detail}</p>
        </div>
        <div className="min-w-0 max-w-full">
          <Link to={step.href} className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
            <span className="break-words">{step.title}</span><span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
      <nav aria-label="Otros ajustes del local" className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-brand-800">
        <Link to="/configuracion#settings-general" className="underline-offset-2 hover:underline">Confirmar nombre y modalidades</Link>
        <Link to="/configuracion#settings-printing" className="underline-offset-2 hover:underline">Configurar o probar impresora</Link>
      </nav>
    </section>
  );
}
