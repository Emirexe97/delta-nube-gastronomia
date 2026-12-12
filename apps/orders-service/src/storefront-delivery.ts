import type { WebDeliveryPolicy, WebPoint } from "@gastronomy/web-orders";
import { deliveryQuote } from "./storefront-rules.js";

// All helpers below are compiled to plain browser functions in the single,
// hashed storefront script. No merchant-provided markup or provider keys.
function createDeliveryWidget(root: HTMLElement, onChange: () => void) {
  let policy: WebDeliveryPolicy | null = null;
  let subtotal = 0;
  let point: WebPoint | undefined;
  let center: WebPoint | undefined;
  let zoom = 15;
  let gpsRequest = 0;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, label = "") => {
    const node = document.createElement(tag);
    node.textContent = label;
    return node;
  };
  const button = (label: string, action: () => void) => {
    const b = el("button", label);
    b.type = "button";
    b.style.cssText =
      "border:1px solid currentColor;background:white;color:inherit;border-radius:9px;min-height:42px;padding:8px 12px;font-weight:650";
    b.onclick = action;
    return b;
  };
  const formatter = new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
  });
  const status = el("p");
  status.setAttribute("role", "status");
  status.style.cssText = "margin:4px 0;line-height:1.5;font-size:14px";
  const gpsStatus = el("small");
  gpsStatus.setAttribute("role", "status");
  const controls = el("div");
  controls.style.cssText = "display:flex;flex-wrap:wrap;gap:6px";
  const map = el("div");
  map.hidden = true;
  const viewport = el("div");
  viewport.style.cssText =
    "position:relative;height:224px;overflow:hidden;background:#eee9de;touch-action:none;border-radius:10px;cursor:crosshair";
  viewport.tabIndex = 0;
  viewport.setAttribute(
    "aria-label",
    "Mapa de entrega. Tocá el punto de entrega o usá las flechas y Enter para elegir el centro.",
  );
  const info = el("small");
  const coords = el("details");
  const input = el("input");
  input.type = "text";
  input.placeholder = "Ej. -34.6037, -58.3816";
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Latitud y longitud del punto de entrega");
  coords.append(el("summary", "Ingresar coordenadas"), input);
  const read = () => {
    if (!policy || !point) return { valid: false, feeMinor: 0 };
    const quote = deliveryQuote(policy, point, subtotal);
    return { valid: quote.valid, location: point, feeMinor: quote.feeMinor };
  };
  const refresh = () => {
    if (!policy) return;
    const quote = point ? deliveryQuote(policy, point, subtotal) : undefined;
    const range = (policy.radiusMeters / 1000).toLocaleString("es-AR") + " km";
    status.textContent = !quote
      ? "Indicá tu ubicación para calcular el envío. Radio: " + range + "."
      : quote.reason === "coverage"
        ? "Fuera del radio de " + range + ". Podés elegir retiro."
        : quote.reason === "minimum"
          ? "El mínimo para delivery es " +
            formatter.format(policy.minimumMinor / 100) +
            "."
          : (quote.meters / 1000).toLocaleString("es-AR", {
              maximumFractionDigits: 2,
            }) +
            " km en línea recta · " +
            (quote.feeMinor === 0
              ? "Envío gratis"
              : "Envío " + formatter.format(quote.feeMinor / 100));
    status.style.color = quote && !quote.valid ? "#a12c15" : "inherit";
  };
  const project = (p: WebPoint) => {
    const size = 256 * 2 ** zoom;
    const angle =
      (Math.max(-85.05, Math.min(85.05, p.latitude)) * Math.PI) / 180;
    return {
      x: ((p.longitude + 180) / 360) * size,
      y: ((1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2) * size,
    };
  };
  function offset(dx: number, dy: number) {
    const c = project(center!);
    const size = 256 * 2 ** zoom;
    return {
      latitude:
        (Math.atan(
          Math.sinh(
            Math.PI * (1 - 2 * Math.max(0, Math.min(1, (c.y + dy) / size))),
          ),
        ) *
          180) /
        Math.PI,
      longitude: (((c.x + dx + size) % size) / size) * 360 - 180,
    };
  }
  function draw() {
    if (map.hidden || !center || !viewport.clientWidth) return;
    const width = viewport.clientWidth,
      height = viewport.clientHeight;
    const c = project(center),
      left = c.x - width / 2,
      top = c.y - height / 2;
    const n = 2 ** zoom;
    info.textContent = "Tocá tu puerta o mové el mapa y elegí el centro.";
    viewport.replaceChildren();
    for (let x = Math.floor(left / 256); x * 256 < left + width; x++) {
      for (
        let y = Math.max(0, Math.floor(top / 256));
        y < n && y * 256 < top + height;
        y++
      ) {
        const img = el("img");
        img.alt = "";
        img.draggable = false;
        img.referrerPolicy = "origin";
        img.style.cssText =
          "position:absolute;pointer-events:none;width:256px;max-width:none;height:256px;left:" +
          (x * 256 - left) +
          "px;top:" +
          (y * 256 - top) +
          "px";
        img.onerror = () => {
          if (img.isConnected)
            info.textContent =
              "No se pudo cargar el mapa completo. Usá tu ubicación o ingresá coordenadas.";
        };
        img.src =
          "https://tile.openstreetmap.org/" +
          zoom +
          "/" +
          ((x + n) % n) +
          "/" +
          y +
          ".png";
        viewport.append(img);
      }
    }
    const pin = el("strong", point && center === point ? "Tu puerta" : "＋");
    pin.style.cssText =
      "position:absolute;pointer-events:none;top:50%;left:50%;transform:translate(-50%,-50%);color:white;background:#922f1d;border:2px solid white;padding:3px 7px;font-size:13px;border-radius:18px;box-shadow:0 1px 6px #0004";
    viewport.append(pin);
  }
  function choose(next: WebPoint | undefined, typed = false) {
    gpsRequest++;
    gpsStatus.textContent = "";
    point = next && { latitude: next.latitude, longitude: next.longitude };
    if (!typed)
      input.value = point
        ? point.latitude.toFixed(6) + ", " + point.longitude.toFixed(6)
        : "";
    center = point ?? policy ?? undefined;
    draw();
    refresh();
    onChange();
  }
  input.oninput = () => {
    const pair = input.value.trim().split(/\s*[,;]\s*/);
    const latitude = Number(pair[0]),
      longitude = Number(pair[1]);
    const valid =
      pair.length === 2 &&
      pair.every((s) => /^-?\d+(?:\.\d+)?$/.test(s)) &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180;
    choose(valid ? { latitude, longitude } : undefined, true);
  };
  const gps = button("Usar mi ubicación", () => {
    if (!navigator.geolocation) {
      gpsStatus.textContent = "Usá el mapa o ingresá coordenadas.";
      return;
    }
    const request = ++gpsRequest;
    gpsStatus.textContent = "Buscando ubicación…";
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request === gpsRequest)
          choose({ latitude: coords.latitude, longitude: coords.longitude });
      },
      () => {
        if (request === gpsRequest)
          gpsStatus.textContent =
            "No pudimos ubicarte. Marcá el punto en el mapa.";
      },
      { timeout: 10000, enableHighAccuracy: true },
    );
  });
  const toggle = button("Elegir en mapa", () => {
    map.hidden = !map.hidden;
    toggle.textContent = map.hidden ? "Elegir en mapa" : "Ocultar mapa";
    center = point ?? policy ?? undefined;
    draw();
  });
  const move = (x: number, y: number) => {
    center = offset(x, y);
    gpsRequest++;
    gpsStatus.textContent = "";
    point = undefined;
    input.value = "";
    draw();
    refresh();
    onChange();
  };
  let down: { x: number; y: number } | undefined;
  viewport.onpointerdown = (e) => {
    if (!e.isPrimary) return;
    down = { x: e.clientX, y: e.clientY };
    viewport.setPointerCapture(e.pointerId);
  };
  viewport.onpointercancel = () => {
    down = undefined;
  };
  viewport.onpointerup = (e) => {
    if (!down || !e.isPrimary) return;
    const dx = down.x - e.clientX,
      dy = down.y - e.clientY;
    down = undefined;
    if (Math.hypot(dx, dy) > 5) move(dx, dy);
    else {
      const b = viewport.getBoundingClientRect();
      choose(
        offset(
          e.clientX - b.left - b.width / 2,
          e.clientY - b.top - b.height / 2,
        ),
      );
    }
  };
  viewport.onkeydown = (e) => {
    if (
      !["ArrowUp", "ArrowDown", "ArrowRight", "ArrowLeft", "Enter"].includes(
        e.key,
      )
    )
      return;
    e.preventDefault();
    if (e.key === "Enter") choose(center);
    else
      move(
        e.key === "ArrowLeft" ? -50 : e.key === "ArrowRight" ? 50 : 0,
        e.key === "ArrowUp" ? -50 : e.key === "ArrowDown" ? 50 : 0,
      );
  };
  const credit = el("a", "© OpenStreetMap contributors");
  credit.href = "https://www.openstreetmap.org/copyright";
  credit.target = "_blank";
  credit.rel = "noopener noreferrer";
  credit.style.cssText =
    "display:block;text-align:right;font-size:12px;margin:4px 0";
  const plus = button("+", () => {
    zoom = Math.min(19, zoom + 1);
    draw();
  });
  const minus = button("−", () => {
    zoom = Math.max(9, zoom - 1);
    draw();
  });
  plus.setAttribute("aria-label", "Acercar mapa");
  minus.setAttribute("aria-label", "Alejar mapa");
  map.append(
    viewport,
    credit,
    minus,
    plus,
    button("Elegir centro", () => choose(center)),
    el("br"),
    info,
  );
  controls.append(gps, toggle);
  root.append(
    el("strong", "Punto de entrega"),
    controls,
    gpsStatus,
    map,
    coords,
    status,
  );
  if (typeof ResizeObserver !== "undefined")
    new ResizeObserver(draw).observe(viewport);
  function reset() {
    point = center = undefined;
    input.value = "";
    map.hidden = true;
    toggle.textContent = "Elegir en mapa";
    gpsStatus.textContent = "";
    gpsRequest++;
    refresh();
  }
  return {
    read,
    reset,
    update(next: WebDeliveryPolicy | null, selected: boolean, total: number) {
      subtotal = total;
      const enabled = selected && next;
      if (!enabled && policy) reset();
      policy = enabled || null;
      refresh();
    },
  };
}

function trackOrder(container: HTMLElement, token: string) {
  if (!/^[0-9a-f-]{36}$/.test(token)) return;
  const line = document.createElement("p");
  line.setAttribute("role", "status");
  container.append(line);
  const money = new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
  });
  let attempts = 0;
  async function poll() {
    if (!line.isConnected || attempts++ >= 120) return;
    if (!document.hidden) {
      try {
        const response = await fetch("/api/order-status", {
          headers: { "x-order-tracking": token },
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        if (response.status === 404) return;
        if (response.ok) {
          const result = await response.json();
          if (result.status === "CONFIRMED" || result.status === "REJECTED") {
            line.textContent =
              result.status === "CONFIRMED"
                ? "Pedido confirmado por el local · Total " +
                  money.format(result.totalMinor / 100)
                : "El local no pudo aceptar el pedido. Contactalo antes de volver a pedir.";
            container.querySelector("p:not([role])")?.remove();
            return;
          }
          line.textContent =
            result.status === "RECEIVED"
              ? "Recibido en caja. Esperando confirmación."
              : "Enviado. Esperando recepción en caja.";
        }
      } catch {
        line.textContent =
          "No pudimos actualizar el estado. Volveremos a intentar.";
      }
    }
    setTimeout(poll, 15000);
  }
  void poll();
}

export const storefrontDeliveryScript = [
  deliveryQuote,
  createDeliveryWidget,
  trackOrder,
]
  .map((fn) => fn.toString())
  .join("\n");
