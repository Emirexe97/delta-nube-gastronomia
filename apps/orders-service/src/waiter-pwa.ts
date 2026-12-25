import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { waiterPwaIcons } from "./waiter-pwa-icons.ts";

// The invitation is carried in the fragment. Never persist request URLs,
// responses from APIs, or anything derived from a user's session here.
export const waiterPwaHead = `<meta name="waiter-pwa" content="shell-v1" />
    <meta name="theme-color" content="#202935" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <link rel="manifest" href="/waiter/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="/waiter/icon-180.png" />`;

// May appear more than once (session dialog and initial pairing screen).
export const waiterPwaControls = `<div class="waiter-pwa-controls">
  <button type="button" class="secondary" data-waiter-install>Instalar Comandas</button>
  <details data-waiter-install-help><summary>Cómo instalar en este teléfono</summary>
    <p>En Android, abrí el menú del navegador y elegí «Instalar aplicación» o «Agregar a pantalla de inicio». En iPhone o iPad, abrí este sitio en Safari, tocá Compartir y elegí «Agregar a pantalla de inicio».</p>
    <p>Instalá antes de empezar el turno, sin pedidos pendientes. Abrí Comandas desde su ícono. Si te pide vincularte, copiá el enlace del QR nuevo con la cámara y pegalo en «Vincular desde la app instalada». Usá siempre la misma app.</p>
  </details>
</div>`;

export const waiterPwaScript = String.raw`
(() => {
  let installPrompt;
  const showHelp = target => {
    const help = target.closest('.waiter-pwa-controls')?.querySelector('[data-waiter-install-help]');
    if (help) help.open = true;
  };
  const hideInstall = () => {
    document.querySelectorAll('.waiter-pwa-controls').forEach(el => { el.hidden = true; });
  };
  if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) hideInstall();
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
  });
  window.addEventListener('appinstalled', () => { installPrompt = undefined; hideInstall(); });
  document.addEventListener('click', async event => {
    if (!(event.target instanceof Element) || !event.target.closest('[data-waiter-install]')) return;
    const target = event.target;
    if (!installPrompt) { showHelp(target); return; }
    const prompt = installPrompt;
    installPrompt = undefined;
    try { await prompt.prompt(); await prompt.userChoice; } catch { showHelp(target); }
  });
  const readiness = document.getElementById('offlineShell');
  const warn = () => { readiness.textContent = 'No se pudo preparar la apertura sin conexión. Mantené esta pantalla abierta.'; };
  if (!('serviceWorker' in navigator)) { warn(); return; }
  window.addEventListener('load', () => {
    const deadline = setTimeout(warn, 15000);
    void navigator.serviceWorker.ready.then(() => {
      clearTimeout(deadline);
      readiness.textContent = 'Comandas está lista para abrir sin Internet.';
    }).catch(warn);
    navigator.serviceWorker.register('/waiter/sw.js', { scope: '/waiter', updateViaCache: 'none' })
      .then(registration => {
        let lastCheck = Date.now();
        const check = () => {
          if (document.hidden || !navigator.onLine || Date.now() - lastCheck < 3600000) return;
          lastCheck = Date.now();
          void registration.update().catch(() => {});
        };
        window.addEventListener('online', check);
        document.addEventListener('visibilitychange', check);
      }).catch(warn);
  });
})();
`;

const manifest = JSON.stringify({
  id: "/waiter",
  name: "Comandas · Modo mozo",
  short_name: "Comandas",
  lang: "es",
  start_url: "/waiter",
  scope: "/waiter",
  display: "standalone",
  background_color: "#202935",
  theme_color: "#202935",
  icons: [
    { src: "/waiter/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/waiter/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/waiter/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
});

// No skipWaiting: an update waits for existing controlled tabs to close.
// The only cache writes happen at install, using anonymous, fixed URLs.
const workerTemplate = String.raw`
const CACHE = 'dn-waiter-shell-' + VERSION;
const SHELL = '/waiter';
const ASSETS = {
  '/waiter/manifest.webmanifest': 'application/manifest+json',
  '/waiter/icon-192.png': 'image/png',
  '/waiter/icon-512.png': 'image/png',
  '/waiter/icon-180.png': 'image/png',
  '/waiter/icon-maskable-512.png': 'image/png',
};
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const entries = [[SHELL, 'text/html'], ...Object.entries(ASSETS)];
    const responses = await Promise.all(entries.map(async ([path, type]) => {
      const response = await fetch(path, { credentials: 'omit', cache: 'reload', redirect: 'error' });
      if (!response.ok || response.url !== self.location.origin + path ||
          !(response.headers.get('content-type') || '').toLowerCase().startsWith(type))
        throw new Error('Invalid public shell resource');
      if (path === SHELL && !(await response.clone().text()).includes('name="waiter-pwa" content="shell-v1"'))
        throw new Error('Invalid shell marker');
      return response;
    }));
    const cache = await caches.open(CACHE);
    await Promise.all(entries.map(([path], index) => cache.put(path, responses[index])));
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys())
      if (key.startsWith('dn-waiter-shell-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search || url.hash) return;
  if (request.mode === 'navigate' && (url.pathname === SHELL || url.pathname === SHELL + '/')) {
    // Never write navigation responses: only the anonymous shell is cached.
    event.respondWith((async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const response = await fetch(request, { signal: controller.signal });
        if (response.status < 500) return response;
        return (await (await caches.open(CACHE)).match(SHELL)) || response;
      } catch {
        return (await (await caches.open(CACHE)).match(SHELL)) || Response.error();
      } finally { clearTimeout(timer); }
    })());
  } else if (Object.prototype.hasOwnProperty.call(ASSETS, url.pathname)) {
    event.respondWith((async () => (await (await caches.open(CACHE)).match(url.pathname)) || fetch(request))());
  }
});
`;

export function handleWaiterPwa(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  publicBaseUrl: string,
  shell: string,
): boolean {
  const path = url.pathname;
  const iconName = path.slice("/waiter/".length);
  const icon = path.startsWith("/waiter/") && Object.hasOwn(waiterPwaIcons, iconName)
    ? waiterPwaIcons[iconName] : undefined;
  if (path !== "/waiter/manifest.webmanifest" && path !== "/waiter/sw.js" && !icon) return false;
  if ((req.headers.host ?? "").toLowerCase() !== new URL(publicBaseUrl).host.toLowerCase() ||
      url.search || (req.method !== "GET" && req.method !== "HEAD")) {
    res.writeHead(404, { "cache-control": "no-store" });
    res.end();
    return true;
  }
  let body: Buffer | string;
  let type: string;
  if (path === "/waiter/sw.js") {
    const hash = createHash("sha256").update(shell).update(manifest).update(workerTemplate);
    for (const value of Object.values(waiterPwaIcons)) hash.update(value);
    body = `const VERSION = "${hash.digest("hex")}";\n` + workerTemplate;
    type = "text/javascript; charset=utf-8";
  } else if (path === "/waiter/manifest.webmanifest") {
    body = manifest;
    type = "application/manifest+json; charset=utf-8";
  } else {
    body = Buffer.from(icon!, "base64");
    type = "image/png";
  }
  res.writeHead(200, {
    "content-type": type,
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
    ...(path === "/waiter/sw.js" ? { "service-worker-allowed": "/waiter" } : {}),
  });
  res.end(req.method === "HEAD" ? undefined : body);
  return true;
}
