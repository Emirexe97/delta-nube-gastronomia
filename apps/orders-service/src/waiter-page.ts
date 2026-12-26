import { sharedThemeCss } from '@gastronomy/ui/theme';
import { waiterRedesignCss } from './waiter-redesign-style.ts';
import { waiterSplitHtml, waiterSplitScript } from './waiter-split.ts';
import { waiterContinuityScript } from './waiter-continuity.ts';
import { waiterPwaHead, waiterPwaControls, waiterPwaScript } from './waiter-pwa.ts';

/** Mobile-first companion UI. Resumable access uses an HttpOnly cookie; the
 * browser never writes a PIN or bearer token to localStorage. */
export const waiterHtml = String.raw`<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
    <meta name="color-scheme" content="light" />
    <title>Comandas</title>
    ${waiterPwaHead}
    <style>
      ${sharedThemeCss}
      :root { font: 16px var(--dn-font-sans, system-ui, -apple-system, 'Segoe UI', sans-serif); color: var(--dn-color-text); background: var(--dn-color-background); }
      * {
        box-sizing: border-box;
      }
      body {
        margin: 0;
        padding: 0 0 env(safe-area-inset-bottom);
        background: var(--dn-color-background);
      }
      button,
      input,
      select,
      textarea {
        font: inherit;
      }
      button {
        border: 0;
        border-radius: var(--dn-radius-control);
        padding: 13px 16px;
        background: var(--dn-color-primary);
        color: white;
        font-weight: 700;
        min-height: 46px;
      }
      button:disabled {
        opacity: 0.45;
      }
      button.secondary { background: var(--dn-color-surface-2); color: var(--dn-color-text-body); border: 1px solid var(--dn-color-border); }
      header {
        position: sticky;
        top: 0;
        background: color-mix(in srgb, var(--dn-color-background) 94%, transparent);
        backdrop-filter: blur(12px);
        padding: 12px 16px;
        border-bottom: 1px solid var(--dn-color-border);
        z-index: 2;
      }
      header h1 {
        font-size: 22px;
        letter-spacing: -.035em;
        margin: 0;
      }
      .brand { color: var(--dn-color-primary); font-size: 11px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
      header small {
        color: var(--dn-color-text-muted);
      }
      main {
        max-width: 600px;
        margin: auto;
        padding: 20px 16px 112px;
      }
      .card {
        background: var(--dn-color-surface);
        border: 1px solid var(--dn-color-border);
        border-radius: var(--dn-radius-card);
        padding: 18px;
        margin: 0 0 16px;
        box-shadow: 0 1px 2px color-mix(in srgb, var(--dn-color-text) 5%, transparent);
      }
      h2 {
        font-size: 17px;
        letter-spacing: -.02em;
        margin: 0 0 12px;
      }
      .row {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .row > * {
        min-width: 0;
      }
      .row > button { flex-shrink: 0; }
      .split {
        justify-content: space-between;
      }
      .muted {
        color: var(--dn-color-text-muted);
        font-size: 14px;
      }
      .status {
        padding: 9px 12px;
        border-radius: 12px;
        background: #e9f1eb;
        color: #28543d;
        margin: 10px 0;
      }
      .status.warn {
        background: #fff1d8;
        color: #754f00;
      }
      .status.error {
        background: #fde9e7;
        color: #9d3028;
      }
      input,
      select,
      textarea {
        border: 1px solid var(--dn-color-border);
        background: var(--dn-color-surface);
        border-radius: var(--dn-radius-control);
        padding: 12px;
        min-height: 46px;
        width: 100%;
      }
      .pin {
        font-size: 22px;
        letter-spacing: 0.2em;
        text-align: center;
      }
      #tableLookup { margin: 0 0 12px; }
      #tableLookup label { display: block; margin-bottom: 6px; }
      #tableNumber { font-variant-numeric: tabular-nums; }
      #secondProductSearch { margin-bottom: 8px; }
      #menuCard { scroll-margin-top: 96px; }
      .menu-search { margin: 8px 0 12px; }
      #myTables { display: flex; flex-wrap: wrap; gap: 8px; }
      #productSearch { border-color: var(--dn-color-primary); }
      #categories { scroll-margin-top: 166px; }
      .product-count { display: block; font-size: 13px; font-weight: 700; margin-top: 3px; color: var(--dn-color-primary-hover); }
      #addedToast { position: fixed; bottom: calc(84px + env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%); z-index: 4; background: var(--dn-color-text); color: white; border-radius: var(--dn-radius-control); padding: 10px 16px; width: max-content; max-width: calc(100% - 32px); overflow-wrap: anywhere; pointer-events: none; }
      .categories {
        display: flex;
        overflow: auto;
        gap: 8px;
        padding: 2px 0 12px;
      }
      .categories button {
        white-space: nowrap;
        background: var(--dn-color-surface-2);
        color: var(--dn-color-text-body);
        padding: 9px 13px;
        min-height: 44px;
      }
      .categories button.active {
        background: var(--dn-color-primary);
        color: white;
      }
      .product {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 2px;
        border-top: 1px solid #eef0ec;
        gap: 10px;
      }
      .product-actions { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:6px; max-width:52%; }
      .product-actions button { min-width:44px; padding:10px 12px; }
      .product-with-halves { flex-wrap:wrap; }
      .product-with-halves > span { width:100%; }
      .product-with-halves .product-actions { width:100%; max-width:none; }
      .product:first-child {
        border: 0;
      }
      .stepper {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .stepper button {
        min-height: 44px;
        width: 44px;
        padding: 0;
        font-size: 20px;
      }
      .stepper output {
        min-width: 20px;
        text-align: center;
      }
      .line {
        padding: 14px 0;
        border-bottom: 1px solid #eef0ec;
      }
      .line:last-child {
        border: 0;
      }
      .line small {
        display: block;
        color: var(--dn-color-text-muted);
      }
      .sticky {
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
        background: var(--dn-color-surface);
        border-top: 1px solid var(--dn-color-border);
        display: flex;
        justify-content: center;
        z-index: 3;
      }
      .sticky button {
        width: min(568px, 100%);
      }
      .sticky { gap: 8px; }
      .sticky button.secondary { width: auto; }
      #printDialog { width: min(380px, calc(100% - 24px)); border: 1px solid var(--dn-color-border); border-radius: var(--dn-radius-card); padding: 18px; }
      #printDialog::backdrop { background: rgb(0 0 0 / 45%); }
      #printDialog button { display: block; width: 100%; margin-top: 8px; }
      #tableSummary li { margin-block: 6px; overflow-wrap: anywhere; }
      #pendingCard { border-color: #fdba74; background: var(--dn-color-primary-soft); }
      #pendingCard .row { flex-wrap: wrap; }
      #pendingCard, #printCard, #pairMessage, #appMessage { scroll-margin-block: 96px; }
      #pendingCard:focus-visible, #printCard:focus-visible { outline: 2px solid var(--dn-color-primary); outline-offset: 3px; }
      .row h2 { margin: 0; }
      .card > .row + .muted { margin-top: 8px; }
      .product > span { font-weight: 600; line-height: 1.35; }
      .stepper .with-note { width: auto; padding-inline: 10px; font-size: 14px; }
      #itemDialog { width: min(420px, calc(100% - 24px)); border: 1px solid var(--dn-color-border); border-radius: var(--dn-radius-card); padding: 20px; color: inherit; }
      #itemDialog::backdrop { background: rgb(0 0 0 / 45%); }
      #itemDialog label, .line label { display: block; margin: 12px 0 4px; }
      #itemDialog .row { justify-content: flex-end; margin-top: 16px; flex-wrap: wrap; }
      #table { font-weight: 650; }
      #draft:has(.line) { border-top: 1px solid var(--dn-color-border); margin-top: 10px; }
      .line textarea { margin-top: 9px; min-height: 44px; resize: vertical; }
      button { cursor: pointer; transition: background-color .16s ease, transform .16s ease; }
      button:not(.secondary):not(.help-trigger):hover:not(:disabled) { background: var(--dn-color-primary-hover); color: white; }
      button.secondary:hover:not(:disabled), .categories button:not(.active):hover:not(:disabled), .help-trigger:hover:not(:disabled) { background: var(--dn-color-primary-soft); color: var(--dn-color-primary-hover); }
      button:active:not(:disabled) { transform: translateY(1px); }
      button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 3px solid var(--dn-color-primary); outline-offset: 2px; }
      .help-wrap { position: relative; display: inline-flex; flex: 0 0 auto; }
      .help-trigger { width: 44px; height: 44px; min-height: 44px; padding: 0; border-radius: 50%; background: var(--dn-color-surface-2); color: var(--dn-color-primary); border: 1px solid var(--dn-color-border); font-weight: 800; }
      .help-popover { position: fixed; z-index: 10; width: min(280px, calc(100vw - 24px)); padding: 12px 14px; border: 1px solid var(--dn-color-border); border-radius: var(--dn-radius-control); background: var(--dn-color-surface); color: var(--dn-color-text-body); box-shadow: var(--dn-shadow-card); font-size: 14px; line-height: 1.45; }
      .help-popover[hidden] { display: none; }
      @media (max-width: 380px) { main { padding-inline: 12px; } .card { padding: 14px; } header { padding-inline: 12px; } .row { gap: 8px; } #pairForm .row { align-items: stretch; } #pairForm button { padding-inline: 12px; } }
      @media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: .01ms !important; scroll-behavior: auto !important; } }
      [hidden] {
        display: none !important;
      }
      #qr {
        display: block;
        max-width: 220px;
        max-height: 220px;
        margin: 12px auto;
      }
      code {
        overflow-wrap: anywhere;
      }
      ${waiterRedesignCss}
      #connection[data-state="retry"]::before { background: #ffd065; }
      #connection[data-state="offline"]::before { background: #ff9389; }
      #networkNotice { padding: 10px 12px; border-left: 4px solid #b45309; background: #fff7e6; color: #733810; margin-bottom: 12px; border-radius: 8px; font-size: 14px; line-height: 1.4; }
      #networkNotice button { width: 100%; margin-top: 6px; }
      #morePending { display: grid; gap: 6px; }
      #morePending button, #resumePending { margin-bottom: 8px; width: 100%; white-space: normal; }
      #queueOffline { grid-column: 1 / -1; width: 100%; background: #88450d; color: white; white-space: normal; }
      #otherTables .has-pending { background: #fff6dd; border-color: #c87616; color: #713d03; }
      #inviteLink { width: 100%; min-width: 0; }
      #inviteBox { margin-top: 12px; }
    </style>
  </head>
  <body>
    <header>
      <div class="topbar">
        <h1 class="brand-main"><svg aria-hidden="true" width="28" height="28" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#202b37"/><path fill="white" d="M9 25a6.4 6.4 0 0 1-1.2-12.7 8.4 8.4 0 0 1 16.4 0A6.4 6.4 0 0 1 23 25h-3v-2h2c1 0 1.4-.8 1-1.6l-6-10a1.2 1.2 0 0 0-2 0l-6 10c-.4.8 0 1.6 1 1.6h2v2z"/><path fill="none" stroke="#ff9c19" stroke-width="1.6" stroke-linecap="round" d="M13 16v3m2-3v3m-4-3v3q2 4 4 0m-2 2v5m6 0V16q-2 2-2 5h2"/></svg> Delta Nube</h1>
        <small id="connection" role="status">Sin vincular</small>
        <button id="sessionMenuTrigger" type="button" aria-haspopup="dialog" aria-controls="sessionDialog" hidden><span id="welcome">Mozo</span> ▾</button>
      </div>
      <nav id="stageContext" aria-label="Mesa en atención" hidden><button type="button" id="stageBack" class="secondary"></button><strong id="stageTable"></strong></nav>
    </header>
    <main>
      <section id="pairing" class="card">
        <div class="stage-heading"><p class="eyebrow">Modo mozo · Acceso</p><h2 id="pairTitle">Ingresar como mozo</h2></div>
        <p class="muted" id="pairGuide" hidden>Abrí este enlace en tu navegador habitual, fuera del lector de QR y del modo privado. Usá siempre ese navegador para volver a Comandas.</p>
        <div id="qrbox" hidden><div class="muted" id="qrtext"></div></div>
        <form id="pairForm" hidden>
          <div class="row split"><label class="muted" for="pin">PIN</label><span class="help-wrap"><button class="help-trigger" type="button" aria-label="Ayuda sobre el PIN" aria-expanded="false" aria-controls="help-pin">?</button><span class="help-popover" id="help-pin" role="tooltip" hidden>Usá el PIN que te dieron en caja. Si no lo tenés, pedí que te vinculen.</span></span></div>
          <div class="row">
            <input
              id="pin"
              class="pin"
              type="password"
              inputmode="numeric"
              autocomplete="one-time-code"
              pattern="[0-9]{4,8}"
              title="Ingresá entre 4 y 8 dígitos"
              maxlength="8"
              required
            /><button id="pairSubmit" type="submit">Vincular</button>
          </div>
        </form>
        <div id="pairMessage" class="status" role="status" aria-live="polite" tabindex="-1" hidden></div>
        <button id="retrySession" type="button" hidden>Reintentar conexión</button>
        <div id="startInstall" hidden>${waiterPwaControls}</div>
        <details id="inviteBox" hidden>
          <summary>Vincular desde la app instalada</summary>
          <p class="muted">Con la cámara del teléfono, copiá el enlace de un QR nuevo de caja sin abrirlo. Pegalo acá y luego ingresá tu PIN. No compartas el enlace.</p>
          <form id="inviteForm"><label for="inviteLink">Enlace del QR de caja</label>
            <input id="inviteLink" type="password" autocomplete="off" maxlength="1200" required />
            <button type="submit" class="secondary">Continuar con el QR</button>
          </form>
        </details>
      </section>
      <section id="app" hidden>
        <div id="networkNotice" role="status" hidden><span id="networkText"></span></div>
        <div id="deliveryNotice" class="status" role="status" hidden></div>
        <div id="appMessage" class="status" role="status" tabindex="-1" hidden></div>
        <div id="printCard" class="card" tabindex="-1" hidden>
          <h2 id="receiptTitle">Último envío</h2>
          <div id="printStatus" class="status" role="status"></div>
          <div id="receiptActions" hidden>
            <button id="backToTables" type="button">Volver a mesas</button>
            <button id="keepTable" type="button" class="secondary">Seguir en esta mesa</button>
          </div>
        </div>
        <div id="tableChooser" class="card">
          <div class="stage-heading"><h2 tabindex="-1" id="tablesTitle">Elegí una mesa</h2><p class="muted" id="tablesHint"></p></div>
          <button type="button" id="resumePending" hidden>Ver seguimiento</button>
          <div id="morePending" hidden></div>
          <section id="savedDrafts" aria-labelledby="draftsTitle" hidden>
            <h3 id="draftsTitle">Pedidos sin enviar</h3>
            <div id="draftList"></div>
          </section>
          <form id="tableLookup" novalidate>
            <label class="muted" for="tableNumber">Número de mesa</label>
            <div class="row">
              <input id="tableNumber" type="text" inputmode="numeric" enterkeyhint="go" autocomplete="off" maxlength="4" placeholder="Número de mesa" aria-describedby="tableLookupMessage" />
              <button id="openTableNumber" type="submit">Abrir mesa</button>
            </div>
            <div id="tableLookupMessage" class="status" role="status" aria-live="polite" hidden></div>
          </form>
          <div id="collectionSummary" class="collection-summary" role="status" aria-live="polite" hidden>
            <span id="collectionCounts"></span> <strong id="collectionBalance"></strong>
            <small id="collectionStale" hidden>No se pudo actualizar. Verificá el saldo en caja.</small>
          </div>
          <div id="tableFilters" role="group" aria-label="Filtrar mesas" hidden>
            <button type="button" data-filter="all" aria-pressed="true">Todas</button>
            <button type="button" data-filter="due" aria-pressed="false" hidden>Por cobrar</button>
            <button type="button" data-filter="mine" aria-pressed="false">Mis mesas</button>
            <button type="button" data-filter="draft" aria-pressed="false">Sin enviar <span id="draftCount" aria-hidden="true" hidden></span></button>
          </div>
          <div id="legacyTables"><div class="row split"><label class="muted" for="table">Mesa</label><span class="help-wrap"><button class="help-trigger" type="button" aria-label="Ayuda para elegir mesa" aria-expanded="false" aria-controls="help-table">?</button><span class="help-popover" id="help-table" role="tooltip" hidden>Elegí la mesa antes de agregar productos. El pedido se prepara para esa mesa.</span></span></div>
          <select id="table"></select>
          </div>
          <section id="myTablesSection" aria-labelledby="myTablesTitle" hidden>
            <h3 id="myTablesTitle">Mis mesas <span class="count" id="myTablesCount"></span></h3>
            <div id="myTables"></div>
          </section>
          <section id="otherTablesSection" aria-labelledby="otherTablesTitle" hidden><h3 id="otherTablesTitle" hidden><span id="otherTablesLabel">Otras mesas</span> <span class="count" id="otherTablesCount"></span></h3><div id="otherTables"></div></section>
          <p class="muted" id="noTables" hidden>No hay mesas disponibles. Actualizá la lista o consultá en caja.</p>
          <button id="reconnect" class="secondary" type="button">Actualizar mesas</button>
          <p id="tablesExpiry" class="muted"></p>
        </div>
        <div id="pendingCard" class="card" role="status" aria-live="polite" tabindex="-1" hidden>
          <h2 id="pendingTitle">Pedido por confirmar</h2>
          <p id="pendingText" class="muted"></p>
          <div class="row">
            <button id="checkPending" type="button">Ver estado</button>
            <button id="retryPending" type="button" hidden>Volver a intentar</button>
            <button id="closeOldPending" class="secondary" type="button" hidden>Quitar aviso anterior</button>
            <button id="undoOffline" class="secondary" type="button" hidden>Volver a borrador</button>
          </div>
        </div>
        <div class="card" id="tableCard" hidden>
          <div class="stage-heading"><p class="eyebrow">Mesa elegida</p><h2 id="tableTitle" tabindex="-1">Detalle de mesa</h2></div>
          <p id="tableLoadStatus" role="status"></p>
          <button id="retryDetail" type="button" class="secondary" hidden>Actualizar mesa</button>
        </div>
        <div class="card" id="menuCard">
          <button id="openSplit" type="button" class="secondary" hidden>Dividir cuenta</button>
          <details id="catalogHistory" hidden>
            <summary id="tableCount"></summary>
            <ul id="tableSummary"></ul>
            <button id="reprint" class="secondary" type="button" hidden>Reimprimir comanda</button>
          </details>
          <p id="resumeNotice" class="muted" role="status" hidden></p>
          <div class="row split"><div class="stage-heading"><h2 id="catalogTitle" tabindex="-1">Carta</h2></div><span class="help-wrap"><button class="help-trigger" type="button" aria-label="Ayuda sobre el menú" aria-expanded="false" aria-controls="help-menu">?</button><span class="help-popover" id="help-menu" role="tooltip" hidden>Buscá por nombre o elegí una categoría. En «Ver pedido» podés cambiar cantidades y notas antes de confirmar.</span></span></div>
          <p class="muted" id="catalogHint">Tocá un producto o <strong>+</strong> para sumarlo.</p>
          <div class="row menu-search" id="catalogSearch" role="search" hidden>
            <input type="search" id="productSearch" aria-label="Buscar productos" placeholder="Buscar en toda la carta" autocomplete="off" />
            <button type="button" class="secondary" id="clearSearch" hidden>Limpiar</button>
          </div>
          <div id="categories" class="categories" role="group" aria-label="Categorías"></div>
          <div id="products"></div>
          <p id="productRange" class="muted" aria-live="polite"></p>
          <button type="button" class="secondary" id="showMoreProducts" hidden>Mostrar más</button>
          <p id="noResults" class="muted" role="status" hidden>No se encontraron productos.</p>
        </div>
        <div class="card" id="draftCard">
          <div class="stage-heading"><h2 id="draftTitle" tabindex="-1">Para enviar</h2></div>
          <p id="reviewNotice" class="status warn" role="status" hidden></p>
          <button id="retryTable" type="button" class="secondary" hidden>Actualizar mesa</button>
          <div id="draftLegend" class="row split" hidden><span id="reviewHint"></span><span id="draftUnits" class="count"></span></div>
          <div id="draft"><p class="muted">Elegí los productos del pedido.</p></div>
          <button id="addMore" class="secondary" type="button" hidden>＋ Agregar más productos</button>
          <details id="reviewHistory" hidden><summary>Ya confirmado <span id="historyCount"></span></summary><ul id="historyItems"></ul></details>
          <button id="parkDraft" class="secondary" type="button" hidden>Volver a mesas sin enviar</button>
          <button id="clearDraft" class="secondary" type="button">Vaciar borrador</button>
        </div>
      </section>
    </main>
    <dialog id="sessionDialog" aria-labelledby="sessionTitle">
      <p class="eyebrow">Modo mozo · Sesión</p><h2 id="sessionTitle">Mi sesión</h2><p class="muted" id="sessionExpiry"></p>
      <p class="muted" id="recoveryStatus"></p>
      <p class="muted" id="offlineReady"></p>
      <p class="muted" id="offlineShell"></p>
      ${waiterPwaControls}
      <button id="sessionRefresh" type="button" class="secondary">Actualizar conexión</button>
      <details><summary>Ayuda del modo mozo</summary><p>Elegí una mesa, sumá productos desde la carta y revisá el pedido antes de confirmar. Podés volver a Mesas y retomar cada borrador en este teléfono. Si un envío queda pendiente, consultá su estado sin volver a cargarlo.</p></details>
      <button id="logout" class="secondary" type="button">Desvincular este dispositivo</button>
      <button id="closeSession" type="button">Cerrar</button>
    </dialog>
    <dialog id="categoryDialog" aria-labelledby="categoryTitle">
      <h2 id="categoryTitle">Más categorías</h2>
      <div id="categoryList"></div>
      <button id="categoryClose" type="button" class="secondary">Cerrar</button>
    </dialog>
    <dialog id="itemDialog" aria-labelledby="itemTitle">
      <form id="itemForm">
        <h2 id="itemTitle"></h2>
        <div id="halfOptions">
          <div id="secondChoice" hidden>
            <label for="secondProductSearch">Buscar otra mitad</label>
            <input id="secondProductSearch" type="search" autocomplete="off" placeholder="Escribí el nombre del producto" aria-describedby="secondProductMessage" />
            <label for="secondProduct">Otra mitad</label>
            <select id="secondProduct"></select>
            <p id="secondProductMessage" class="muted" role="status" aria-live="polite" hidden></p>
          </div>
        </div>
        <div id="itemNoteField">
          <p id="noteHint" class="muted"></p>
          <label for="itemNote">Observaciones</label>
          <textarea id="itemNote" maxlength="300" aria-describedby="noteHint" placeholder="Por ejemplo: sin cebolla"></textarea>
        </div>
        <div class="row">
          <button type="button" class="secondary" id="cancelItem">Cancelar</button>
          <button id="saveItem" type="submit">Agregar al pedido</button>
        </div>
      </form>
    </dialog>
    ${waiterSplitHtml}
    <dialog id="printDialog" aria-labelledby="scopeTitle">
      <p class="eyebrow" id="printTableName"></p>
      <h2 id="scopeTitle">¿Qué querés imprimir?</h2>
      <p class="muted" id="scopeHint"></p>
      <button type="button" class="secondary scope-choice" id="scopeAdded" aria-pressed="false">Solo lo último agregado <small id="addedPrintCount"></small></button>
      <button type="button" class="secondary scope-choice" id="scopeFull" aria-pressed="false">Comanda completa <small id="fullPrintCount"></small></button>
      <button type="button" class="secondary scope-choice" id="scopeNone" aria-pressed="false" hidden>Sin imprimir</button>
      <button type="button" id="scopeSubmit">Confirmar e imprimir</button>
      <button type="button" class="secondary" id="scopeCancel">Cancelar</button>
    </dialog>
    <div id="sendBar" class="sticky" hidden>
      <div id="addedToast" role="status" aria-live="polite" aria-atomic="true" hidden></div>
      <div id="dockSummary" hidden><strong id="dockTable"></strong><span id="dockCount" aria-live="polite"></span></div>
      <button type="button" id="changePrint" class="secondary" aria-haspopup="dialog" hidden>Impresión: <strong id="printChoice"></strong> <span>Cambiar</span></button>
      <div id="dockActions">
      <button id="reviewOrder" type="button" hidden>Ver pedido <span id="reviewUnits"></span></button>
      <button id="send" type="button">Enviar pedido</button>
      <button id="confirmOnly" class="secondary" type="button" hidden disabled>Confirmar sin imprimir</button>
      <button id="queueOffline" type="button" hidden>Enviar cuando vuelva la conexión</button>
      </div>
    </div>
    <script>
      (() => {
        'use strict';
        const helpButtons = Array.from(document.querySelectorAll('.help-trigger'));
        function closeHelp(except) {
          for (const button of helpButtons) {
            if (button === except) continue;
            button.setAttribute('aria-expanded', 'false');
            button.dataset.helpPinned = 'false';
            button.removeAttribute('aria-describedby');
            document.getElementById(button.getAttribute('aria-controls')).hidden = true;
          }
        }
        function positionHelp(button, panel) {
          const rect = button.getBoundingClientRect(), margin = 12;
          panel.hidden = false;
          const width = Math.min(280, window.innerWidth - margin * 2);
          panel.style.width = width + 'px';
          const height = panel.getBoundingClientRect().height;
          const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
          const top = rect.bottom + height + margin <= window.innerHeight ? rect.bottom + 8 : Math.max(margin, rect.top - height - 8);
          panel.style.left = left + 'px'; panel.style.top = top + 'px';
        }
        for (const button of helpButtons) {
          const panel = document.getElementById(button.getAttribute('aria-controls'));
          function openHelp() { closeHelp(button); positionHelp(button, panel); button.setAttribute('aria-expanded', 'true'); button.setAttribute('aria-describedby', panel.id); }
          let hoverTimer = 0;
          button.addEventListener('mouseenter', () => { clearTimeout(hoverTimer); openHelp(); });
          button.addEventListener('mouseleave', () => { if (document.activeElement !== button) hoverTimer = setTimeout(() => { if (!panel.matches(':hover')) { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); button.removeAttribute('aria-describedby'); } }, 180); });
          button.addEventListener('focus', openHelp);
          button.addEventListener('blur', () => { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); button.removeAttribute('aria-describedby'); });
          button.addEventListener('click', (event) => { event.stopPropagation(); const shouldOpen = button.dataset.helpPinned !== 'true'; closeHelp(); if (shouldOpen) { button.dataset.helpPinned = 'true'; openHelp(); } });
          panel.addEventListener('mouseenter', () => clearTimeout(hoverTimer));
          panel.addEventListener('mouseleave', () => { if (document.activeElement !== button) { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); button.removeAttribute('aria-describedby'); } });
        }
        function dismissOutsideHelp(event) {
          if (!event.target.closest('.help-wrap') && helpButtons.some(button => button.getAttribute('aria-expanded') === 'true'))
            closeHelp();
        }
        // WebKit can omit a synthetic click when a finger lands on plain text.
        document.addEventListener('pointerdown', dismissOutsideHelp);
        document.addEventListener('click', dismissOutsideHelp);
        document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeHelp(); });
        window.addEventListener('resize', () => closeHelp());
        window.addEventListener('scroll', () => closeHelp(), true);
        const API = '/v1/waiter',
          TOKEN_KEY = 'waiter:session:v1';
        function newRequestId() {
          if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
          // Older mobile browsers can lack randomUUID; never fall back to Math.random.
          const bytes = crypto.getRandomValues(new Uint8Array(16));
          bytes[6] = (bytes[6] & 15) | 64;
          bytes[8] = (bytes[8] & 63) | 128;
          const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
          return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
        }
        function createServerClockAnchor(serverNow, monotonicAtReceipt, wallAtReceipt) {
          const serverTime = typeof serverNow === 'string' ? Date.parse(serverNow) : NaN;
          if (!Number.isFinite(serverTime) || !Number.isFinite(monotonicAtReceipt) || !Number.isFinite(wallAtReceipt)) return null;
          return { serverTime, monotonicAtReceipt, wallAtReceipt };
        }
        function estimateServerTimestamp(anchor, monotonicNow, wallNow) {
          if (!anchor || !Number.isFinite(monotonicNow) || !Number.isFinite(wallNow)) return null;
          const elapsed = Math.max(0, monotonicNow - anchor.monotonicAtReceipt, wallNow - anchor.wallAtReceipt);
          const timestamp = anchor.serverTime + elapsed;
          return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
        }
        let DRAFT_KEY = '',
          PENDING_KEY = '',
          WATCH_KEY = '',
          watchTimer = null,
          serverClockAnchor = null;
        const renderedSignatures = new WeakMap();
        function renderIfChanged(node, signature, build) {
          if (renderedSignatures.get(node) === signature) return false;
          build();
          renderedSignatures.set(node, signature);
          return true;
        }
        // Some mobile privacy policies throw on the window getter itself,
        // before getItem/setItem can enter their own try blocks.
        const browserStore = name => {
          try { return window[name]; } catch { return null; }
        };
        const localStorage = browserStore('localStorage'), sessionStorage = browserStore('sessionStorage');
        const safeGet = (store, key) => {
            try {
              return store.getItem(key);
            } catch {
              return null;
            }
          },
          safeSet = (store, key, value) => {
            try {
              store.setItem(key, value);
              return true;
            } catch {
              return false;
            }
          },
          safeRemove = (store, key) => {
            try {
              store.removeItem(key);
            } catch {}
          };
        const fragment = new URLSearchParams(location.hash.slice(1));
        const DEVICE_KEY = 'waiter:device:v1';
        const BINDING_KEY = 'waiter:binding:v1';
        const BACKUP_INVITE = 'waiter:backup-invitation:v1';
        const PAIR_KEY = 'waiter:pair-lookup:v1';
        const DELIVERY_KEY = 'pending-pair';
        const ENDED_KEY = 'waiter:ended:v1';
        const ENDED_GENERATION = 'waiter:ended-generation:v1';
        const readDevice = () => {
          try { return JSON.parse(safeGet(localStorage, DEVICE_KEY) || 'null'); } catch { return null; }
        };
        let device = readDevice(), tabReplaced = false, delivery = null, pairRetry = null;
        const TAB_GENERATION = 'waiter:tab-generation:v1';
        const tabGeneration = safeGet(sessionStorage, TAB_GENERATION);
        let binding = safeGet(localStorage, BINDING_KEY);
        if ((device?.generation && tabGeneration !== device.generation) ||
            (!device && binding && tabGeneration && tabGeneration !== binding))
          safeRemove(sessionStorage, TOKEN_KEY);
        const tabToken = safeGet(sessionStorage, TOKEN_KEY);
        let tenantId = fragment.get('tenant') || (tabToken && safeGet(sessionStorage, 'waiter:tenant:v1')) || device?.tenantId || '',
          terminalId = fragment.get('terminal') || (tabToken && safeGet(sessionStorage, 'waiter:terminal:v1')) || device?.terminalId || '',
          challengeId = fragment.get('challenge') || '';
        if (location.hash) history.replaceState(null, '', location.pathname);
        // Opening a QR in an existing tab may be a fragment-only navigation.
        window.addEventListener('hashchange', () => { if (location.hash) location.reload(); });
        let token = tabToken || '',
          state = null,
          selectedCategory = '',
          invitationHash = '', pairPending = false, pairReceipt = '', accessVersion = 0,
          oldShiftNotFoundId = '',
          oldShiftNotFoundSessionId = '',
          busy = false,
          checkingPending = false;
        let tableDetail = null, tableError = '', detailVersion = 0, workView = 'catalog', printIntent = null;
        let tableFilter = 'all', printChoice = 'ADDED', resumedTable = false;
        let tableTimer, pendingTimer, pendingDelay = 1200;
        // Resume just the outstanding GET after a reload. A new invitation
        // or another pairing in this browser supersedes this tab's lookup.
        const pendingPair = safeGet(sessionStorage, PAIR_KEY);
        if (pendingPair) {
          try {
            const p = JSON.parse(pendingPair);
            if (!challengeId && p?.requestId && /^[a-f0-9]{64}$/.test(p.lookupKey) &&
                p.until > Date.now() && p.generation === (device?.generation || binding || null)) {
              tenantId = p.tenantId; terminalId = p.terminalId;
              invitationHash = p.invitationHash; pairReceipt = p.requestId;
              challengeId = p.lookupKey; token = '';
            }
          } catch { /* A malformed lookup never authorizes access. */ }
          if (!pairReceipt) safeRemove(sessionStorage, PAIR_KEY);
        }
        const isBusyResponse = error => error.status === 429 || error.code === 'queue_full';
        const retryDelay = (error, delay) => (error.code === 'rate_limited' ? 30000 : delay) + Math.random() * 350;
        let canDiscoverSession = true, checkingAccess = false, booting = false;
        let checkDelivery = true, storageWaitSince = null;
        let boxReachable = navigator.onLine;
        const canResume = () => !booting && !pairPending && !tabReplaced && !challengeId && !!(token || device || canDiscoverSession);
        const httpUnauthorized = error => error.status === 401 && error.code === 'unauthorized';
        // A generic HTTP denial, even repeated, is not a POS revocation.
        // Only repeat session reads, never the PIN, a batch, a print or a logout.
        async function readWithAuthCheck(read, live) {
          for (let attempt = 0; ; attempt++) {
            try { return await read(); }
            catch (error) {
              // "missing" describes ONE request, unlike an actual POS denial.
              const missing = error.sessionStatus === 'missing';
              if (!live() || !httpUnauthorized(error) || (!missing && accessEnded(error)) ||
                  attempt >= (missing ? 2 : 1)) throw error;
              if (state && !checkingAccess) {
                checkingAccess = true;
                if (el('printDialog').open) el('printDialog').close();
                render();
              }
              await new Promise(resolve => setTimeout(resolve, missing ? 400 * (attempt + 1) : 750));
              if (!live()) throw error;
            }
          }
        }
        // A single receipt per browser. Do not store a PIN, bearer or raw
        // signing secret. IDB can be unavailable or blocked by an old tab.
        const inaccessible = Symbol('inaccessible');
        function receiptStore(action, key = 'current', failed = null) {
          return new Promise(resolve => {
            let done = false, db;
            const finish = value => {
              done = true; clearTimeout(timer); db?.close(); resolve(value);
            };
            const timer = setTimeout(() => finish(failed), 1500);
            try {
              const open = indexedDB.open('waiter-turn-v1', 1);
              open.onupgradeneeded = () => open.result.createObjectStore('device');
              open.onerror = open.onblocked = () => finish(failed);
              open.onsuccess = () => {
                db = open.result;
                if (done) { db.close(); return; }
                try {
                  const tx = db.transaction('device', 'readwrite');
                  const store = tx.objectStore('device');
                  const read = store.get(key);
                  read.onsuccess = () => {
                    if (done) return;
                    try { action?.(store, read.result); } catch { tx.abort(); }
                  };
                  tx.oncomplete = () => finish(action ? true : read.result || null);
                  tx.onabort = () => finish(failed);
                } catch { finish(failed); }
              };
            } catch { finish(failed); }
          });
        }
        async function importReceipt(receipt) {
          const raw = Uint8Array.from(atob(receipt.secret), c => c.charCodeAt(0));
          try { return await crypto.subtle.importKey('raw', raw, {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']); }
          finally { raw.fill(0); }
        }
        async function rememberReceipt(receipt, marker, repairing) {
          let key;
          try {
            if (receipt && crypto.subtle) key = await importReceipt(receipt);
          } catch { /* Cookie and tab access remain independent of IndexedDB. */ }
          // A new pairing supersedes the previous person's proof, including
          // when Web Storage is blocked or this pairing has no usable key.
          let written = false;
          const committed = await receiptStore((store, previous) => {
            const active = readDevice();
            if (active && active.generation !== marker.generation) return;
            if (repairing && (!key || !repairing() || (previous && previous.id !== receipt.id &&
                (!active || safeGet(localStorage, BINDING_KEY) !== marker.generation)))) return;
            if (!key) { store.delete('current'); return; }
            store.put({ generation: marker.generation, id: receipt.id, ticket: receipt.ticket, key }, 'current');
            written = true;
          });
          return committed && written;
        }
        // Web Storage remembers a binding, not whether the proof is still on
        // disk. Check the actual record after a verified POS read, independently
        // of orders. A blocked database is not an invitation to overwrite it.
        let verifiedBackup = '', backupCheck = 0, repairTimer;
        function showBackupStatus() {
          el('recoveryStatus').textContent = verifiedBackup && verifiedBackup === device?.generation
            ? 'Recuperación del turno configurada en este navegador. Volvé a abrir Comandas acá.'
            : 'Usá este mismo navegador y no borres los datos del sitio. Si el teléfono no guarda la sesión, mantené abierta esta pestaña.';
        }
        async function verifyTurnBackup(menu = false) {
          const check = ++backupCheck, version = accessVersion, marker = device;
          const live = () => check === backupCheck && version === accessVersion && !tabReplaced &&
            marker?.generation && device?.generation === marker.generation &&
            safeGet(localStorage, ENDED_GENERATION) !== marker.generation && !deviceWasReplaced();
          if (menu) { verifiedBackup = ''; showBackupStatus(); }
          if (!live() || !crypto.subtle || !verifiedTurn) return;
          try {
            const saved = await receiptStore(undefined, 'current', inaccessible);
            if (!live()) return;
            const id = marker.recoveryId || marker.expectedRecoveryId;
            const usable = id && saved?.id === id && saved.key?.extractable === false &&
              typeof saved.ticket === 'string' && saved.ticket && saved.generation &&
              saved.generation !== safeGet(localStorage, ENDED_GENERATION) &&
              (saved.generation === marker.generation || (marker.restored && marker.expectedRecoveryId === id));
            verifiedBackup = usable ? marker.generation : '';
            showBackupStatus();
            if (usable || saved === inaccessible || !marker.cashSessionId || offlineMode || checkingAccess ||
                (!id && !marker.invitationHash)) return;
            if (menu) {
              clearTimeout(repairTimer);
              repairTimer = setTimeout(() => { if (live()) void verifyTurnBackup(); }, 1000);
              return;
            }
            const { recovery } = await request('/recovery/repair', {
              method: 'POST', headers: { 'X-Waiter-Recovery': 'v1' },
              body: JSON.stringify({ tenantId, terminalId, cashSessionId: marker.cashSessionId,
                recoveryId: id, invitationHash: marker.invitationHash }),
            });
            if (!live() || !recovery?.id || !recovery.ticket || (id && recovery.id !== id) ||
                !await rememberReceipt(recovery, marker, live) || !live()) return;
            device.recoveryId = recovery.id;
            if (readDevice()?.generation === marker.generation) {
              safeSet(localStorage, DEVICE_KEY, JSON.stringify(device));
              if (device.invitationHash) safeSet(localStorage, BACKUP_INVITE, device.invitationHash);
            }
            verifiedBackup = marker.generation;
            showBackupStatus();
          } catch { /* Retry after the next confirmed POS read. Never interrupt a working session. */ }
        }
        async function restoreReceipt(live, signal, invitation) {
          // A discarded tab can lose Web Storage and its cookie independently
          // of IndexedDB. A marker is a conflict check, NOT the proof of access.
          const marker = device;
          if (!crypto.subtle || (challengeId && !invitation) ||
              (!marker && (token || safeGet(sessionStorage, ENDED_KEY)))) return false;
          const saved = await receiptStore(undefined, 'current', inaccessible);
          // A locked store is not an empty one. A digest only identifies a
          // previously backed-up invitation; it never grants access.
          if (invitation && (saved === inaccessible || (!saved && checkDelivery)))
            throw new Error('backup_temporarily_unavailable');
          const rebuilt = marker?.restored && marker.expectedRecoveryId && marker.expectedRecoveryId === saved?.id;
          if (!saved?.generation || saved.generation === safeGet(localStorage, ENDED_GENERATION) ||
              !saved.id || (marker && ((!rebuilt && marker.generation !== saved.generation) ||
              (marker.expectedRecoveryId && !rebuilt) ||
              (marker.recoveryId && marker.recoveryId !== saved.id))) ||
              saved.key?.extractable !== false || typeof saved.ticket !== 'string') return false;
          const current = () => {
            if (!live() || tabReplaced || saved.generation === safeGet(localStorage, ENDED_GENERATION)) return false;
            const bound = safeGet(localStorage, BINDING_KEY);
            if (bound && bound !== saved.generation) return false;
            const active = readDevice();
            // A faster tab may have already validated this exact same
            // receipt. A new QR or another receipt is never equivalent.
            if (!marker) return !device && !token && (!active ||
              (active.restored === true && active.generation === saved.generation && active.recoveryId === saved.id));
            if (rebuilt) return device === marker && (!active || (active.generation === marker.generation &&
              active.expectedRecoveryId === saved.id));
            return device?.generation === saved.generation && (!active ||
              (active.generation === saved.generation && (!active.recoveryId || active.recoveryId === saved.id)));
          };
          if (!await proveReceipt(saved, current, signal)) return false;
          if (rebuilt) device.recoveryId = saved.id;
          return saved.id;
        }
        async function proveReceipt(saved, current, signal, deliveryId) {
          if (!current()) return false;
          const post = (path, data) => request(path, { method: 'POST', signal, body: JSON.stringify(data) }, false);
          const { nonce } = await post('/recovery/challenge', {id: saved.id, deliveryId});
          if (!current() || typeof nonce !== 'string' || !/^[a-f0-9]{64}$/.test(nonce)) return false;
          const bytes = new TextEncoder().encode('waiter-recovery-v1:' + nonce);
          const signature = await crypto.subtle.sign('HMAC', saved.key, bytes);
          if (!current()) return false;
          const proof = Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, '0')).join('');
          const response = await post('/recovery', { id: saved.id, ticket: saved.ticket, nonce, proof, deliveryId });
          return current() && response.restored === true;
        }
        async function attachReceipt(scope, live) {
          // A validated cookie can reconnect only its own backup, even when
          // the browser reopened the original invitation instead of /waiter.
          if (device?.generation || !scope.recoveryId) return;
          const saved = await receiptStore();
          if (!live()) return;
          const active = readDevice();
          if (active) {
            if (active.recoveryId !== scope.recoveryId) replaceTab();
            else device = active;
          } else if (saved?.id === scope.recoveryId && saved.generation)
            device = { generation: saved.generation, recoveryId: saved.id, restored: true };
          else {
            // Cookie verified by the relay while IndexedDB was unavailable.
            // Preserve the original binding and check the exact backup ID
            // before reattaching it, even if all local markers were evicted.
            device = { generation: binding || undefined, expectedRecoveryId: scope.recoveryId, restored: true };
          }
        }
        function deviceWasReplaced(verified = state) {
          const current = readDevice();
          const bound = safeGet(localStorage, BINDING_KEY);
          if (!current && device?.generation && bound && bound !== binding && bound !== device.generation) return true;
          if (!current?.generation || device?.generation === current.generation || (!device?.generation && !verified)) return false;
          // Recreating the marker from a validated cookie is not a new pairing.
          // Concurrent tabs may still be waiting for the same POS reply. Allow
          // that read to finish but only adopt the marker after checking it.
          if (current.restored === true && current.tenantId === tenantId && current.terminalId === terminalId &&
              current.waiterId && current.cashSessionId &&
              (!device?.recoveryId || !current.recoveryId || device.recoveryId === current.recoveryId) &&
              (!device?.waiterId || device.waiterId === current.waiterId) &&
              (!device?.cashSessionId || device.cashSessionId === current.cashSessionId)) {
            if (!verified) return false;
            if (current.waiterId !== verified.waiter?.id || current.cashSessionId !== verified.cashSessionId) return true;
            device = current;
            safeSet(sessionStorage, TAB_GENERATION, current.generation);
            return false;
          }
          return true;
        }
        const el = (id) => document.getElementById(id),
          request = async (path, opts = {}, useBearer = true) => {
            if (tabReplaced || (!challengeId && deviceWasReplaced())) {
              replaceTab(); throw new Error('La vinculación cambió en otra pestaña.');
            }
            const headers = {
              accept: 'application/json',
              'X-Staff-Mode': 'waiter',
              ...(opts.body ? { 'content-type': 'application/json' } : {}),
              ...(useBearer && token ? { authorization: 'Bearer ' + token } : {}),
            };
            const controller = new AbortController();
            const abort = () => controller.abort();
            if (opts.signal?.aborted) abort();
            else opts.signal?.addEventListener('abort', abort, { once: true });
            // Also bound reads on browsers without AbortSignal.timeout. A suspended
            // TCP connection may never finish, including while reading its body.
            const timer = setTimeout(abort, 12000);
            try {
              const res = await fetch(API + path, {
                ...opts, signal: controller.signal,
                headers: { ...headers, ...opts.headers }, cache: 'no-store',
              });
              let data = {};
              try { data = await res.json(); } catch (error) { if (res.ok) throw error; }
              if (controller.signal.aborted) throw new Error('request_interrupted');
              if (!res.ok)
                throw Object.assign(new Error(errorText(data.error) || 'Error de conexión'), {
                  status: res.status, code: data.error?.code || data.error,
                  sessionStatus: data.sessionStatus, reason: data.reason, reference: data.reference,
                  invitationFresh: data.invitationFresh,
                });
              return data;
            } finally {
              clearTimeout(timer);
              opts.signal?.removeEventListener('abort', abort);
            }
          },
          errorText = (e) =>
            e && typeof e === 'object' ? e.message || e.code || 'Error' : String(e || 'Error'),
          waitRequest = async (id, signal, bounded) => {
            const started = Date.now();
            for (let i = 0; i < 120; i++) {
              const r = await request('/requests/' + encodeURIComponent(id), { signal, headers: { Prefer: 'wait=3' } });
              if (r.status === 'completed') {
                if (r.error) {
                  const e = new Error(errorText(r.error));
                  e.code = r.error?.code || '';
                  e.definitive = ['rejected', 'reject', 'invalid_batch'].includes(e.code);
                  throw e;
                }
                return r.result;
              }
              if (r.status === 'failed') {
                const e = new Error(errorText(r.error) || r.status);
                e.code = r.error?.code || '';
                e.definitive = ['rejected', 'reject', 'invalid_batch'].includes(e.code);
                throw e;
              }
              if (r.status === 'expired') throw new Error(errorText(r.error) || r.status);
              // A reachable intermediary can keep saying "pending" long after
              // the POS stopped polling. Break out to the offline scratchpad.
              if (bounded && Date.now() - started >= 7000) throw new Error('request_timeout');
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }
            throw new Error('request_timeout');
          },
          waitPair = async (id) => {
            for (let i = 0; i < 120; i++) {
              const r = await request('/pair/' + encodeURIComponent(id), {
                headers: { 'X-Waiter-Challenge': challengeId, 'X-Waiter-Recovery': 'v1' },
              });
              if (r.error || r.status === 'failed' || r.status === 'expired')
                throw Object.assign(new Error('pair'), {code: r.error?.code || r.error || (r.status === 'expired' ? 'pairing_expired' : 'pair_failed'), finished: true});
              if (r.status === 'completed') return r;
              if (i === 4) setMsg('pairMessage', 'Seguimos esperando la confirmación de caja. No hace falta volver a enviar el PIN.');
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }
            throw new Error('request_timeout');
          },
          rpc = async (method, params = {}, stableId = newRequestId(), signal) => {
            if ((checkingAccess || !verifiedTurn || !boxReachable || offlineMode) &&
                ['waiter.submitBatch', 'waiter.reprintTable', 'waiter.tablePayment'].includes(method))
              throw new Error('Esperá a que caja confirme tu sesión.');
            const version = accessVersion;
            const live = () => version === accessVersion && !signal?.aborted;
            const startedWithBearer = Boolean(token);
            const submit = async () => {
              const queued = await request('/rpc', {
                method: 'POST', signal,
                body: JSON.stringify({ requestId: stableId, method, params }),
              });
              return await waitRequest(queued.requestId, signal, method.startsWith('waiter.get') || method === 'waiter.submitBatch');
            };
            try {
              return method === 'waiter.getState' ? await readWithAuthCheck(submit, live) : await submit();
            } catch (error) {
              if (live() && httpUnauthorized(error) && method !== 'waiter.revoke') {
                checkingAccess = true;
                if (el('printDialog').open) el('printDialog').close();
                render();
                if (method !== 'waiter.getState') {
                  // Revalidate separately. The caller still owns the original receipt.
                  scheduleResume();
                  throw error;
                }
                // A stale or omitted tab header can mask a still-valid cookie.
                if (startedWithBearer && await recoverCookieSession(version, signal)) {
                  try { return await submit(); } catch (retryError) { error = retryError; }
                }
                // Only getState is retried, never a write or an explicit denial.
                if (live() && error.sessionStatus === 'missing') {
                  try {
                    if (await restoreReceipt(live, signal)) {
                      if (token && !await recoverCookieSession(version, signal)) throw error;
                      return await submit();
                    }
                  } catch (recoveryError) { error = recoveryError; }
                }
              }
              if (live() && accessEnded(error) && error.sessionStatus !== 'missing') endAccess(endedMessage(error));
              throw error;
            }
          };
        function accessEnded(error) {
          if (error.status === undefined) return ['unauthorized', 'session_revoked'].includes(error.code);
          return error.status === 401 && (error.code === 'session_revoked' ||
            ['ended', 'missing', 'wrong_mode'].includes(error.sessionStatus));
        }
        function endedMessage(error) {
          const reason = error.sessionStatus === 'wrong_mode' ? 'El acceso corresponde a otro modo.'
            : error.reason === 'shift_closed' ? 'Caja cerró el turno.'
            : error.reason === 'shift_changed' ? 'Cambió el turno de caja.'
            : error.reason === 'logout' ? 'El dispositivo fue desvinculado.'
            : error.reason === 'pos_denied' ? 'Caja ya no autoriza este acceso.'
            : 'Tu acceso venció o fue revocado.';
          const ref = /^[a-f0-9]{8}$/.test(error.reference) ? ' Ref. ' + error.reference : '';
          return reason + ' Escaneá un QR nuevo en caja para continuar.' + ref;
        }
        async function discoverScope(live, signal, invitation = '') {
          const headers = { 'X-Waiter-Recovery': 'v1', ...(invitation ? { 'X-Waiter-Invitation': invitation } : {}) };
          const lookup = async () => {
            const scope = await request('/session', { signal, headers }, !!invitation);
            if (typeof scope?.tenantId !== 'string' || !scope.tenantId || typeof scope.terminalId !== 'string' || !scope.terminalId)
              throw new Error('No se pudo comprobar el vínculo con caja.');
            return scope;
          };
          try { return await readWithAuthCheck(lookup, live); }
          catch (error) {
            // A marker rebuilt on /waiter from a cookie can be missing the
            // invitation digest. Permit the original proof, never the marker
            // alone. The service must still identify this exact invitation.
            const rebuilt = invitation && device?.restored && !device.invitationHash &&
              device.tenantId === tenantId && device.terminalId === terminalId;
            if (!live() || token || (device && !rebuilt) || !httpUnauthorized(error) || error.sessionStatus !== 'missing') throw error;
            const restoredId = await restoreReceipt(live, signal, invitation).catch(e => {
              if (e.message === 'backup_temporarily_unavailable') e.invitationFresh = error.invitationFresh;
              throw e;
            });
            if (!restoredId) throw error;
            // Never infer a tenant, terminal or shift from local storage.
            const scope = await readWithAuthCheck(lookup, live).catch(e => {
              // The proof succeeded but the browser lost Set-Cookie. This
              // is not a new invitation; retry only the read and proof.
              if (invitation && live() && httpUnauthorized(e) && e.sessionStatus === 'missing')
                throw new Error('recovery_cookie_missing');
              throw e;
            });
            if (!scope.recoveryId) throw new Error('No se pudo comprobar el respaldo del turno.');
            if (live() && (scope.recoveryId !== restoredId ||
                (rebuilt && device?.cashSessionId && scope.cashSessionId !== device.cashSessionId))) replaceTab();
            return scope;
          }
        }
        async function recoverCookieSession(version, signal) {
          const live = () => version === accessVersion && !signal?.aborted;
          let scope;
          try {
            scope = await discoverScope(live, signal);
          } catch (error) {
            if (accessEnded(error)) {
              if (!token && version === accessVersion && !signal?.aborted) {
                if (error.sessionStatus === 'missing') showMissingCredential();
                else endAccess(endedMessage(error), false);
              }
              return false;
            }
            throw error;
          }
          if (version !== accessVersion || signal?.aborted) return false;
          if ((tenantId && scope.tenantId !== tenantId) || (terminalId && scope.terminalId !== terminalId) ||
              (device?.recoveryId && scope.recoveryId && device.recoveryId !== scope.recoveryId) ||
              (device?.cashSessionId && scope.cashSessionId && scope.cashSessionId !== device.cashSessionId)) {
            replaceTab();
            return false;
          }
          tenantId = scope.tenantId;
          terminalId = scope.terminalId;
          await attachReceipt(scope, live);
          if (!live()) return false;
          device = { ...device, tenantId, terminalId, cashSessionId: scope.cashSessionId ?? device?.cashSessionId };
          token = '';
          safeRemove(sessionStorage, TOKEN_KEY);
          return true;
        }
        function showMissingCredential() {
          el('pairing').append(el('retrySession'));
          const ended = safeGet(sessionStorage, ENDED_KEY);
          if (ended && !device) { endAccess(ended, false); return; }
          el('connection').textContent = 'Verificando acceso';
          el('pairing').hidden = false;
          el('pairForm').hidden = true; el('pairGuide').hidden = true;
          el('retrySession').hidden = false;
          setMsg('pairMessage', inStandalone && !device
            ? 'Si ya ingresaste en esta app, vamos a reintentar. Si es tu primer ingreso, pegá el enlace del QR de caja en «Vincular desde la app instalada».'
            : device
            ? 'Todavía no pudimos verificar este teléfono. Vamos a reintentar. Usá el mismo navegador y permití las cookies. Si borraste los datos del sitio, pedí una vinculación en caja.'
            : 'Si ya ingresaste, volvé al navegador donde abriste Comandas. Vamos a reintentar. Si es tu primer ingreso, escaneá el QR de caja.', 'warn');
          scheduleResume();
        }
        function hideTurn(forget) {
          stopContinuity(forget);
          accessVersion++;
          verifiedBackup = '';
          clearTimeout(repairTimer);
          state = null;
          clearTimeout(watchTimer);
          suspendSessionRead();
          setAppVisible(false); el('sendBar').hidden = true; el('pairing').hidden = false;
          el('pairForm').hidden = true; el('pairGuide').hidden = true;
          el('sessionExpiry').textContent = '';
        }
        function endAccess(message, forget = true) {
          hideTurn(forget);
          canDiscoverSession = false;
          const active = readDevice();
          if (forget && (!active || active.generation === device?.generation)) {
            const generation = device?.generation;
            safeSet(sessionStorage, ENDED_KEY, message);
            if (generation) safeSet(localStorage, ENDED_GENERATION, generation);
            if (generation) void receiptStore((store, current) => {
              if (current?.generation === generation) store.delete('current');
            });
            safeRemove(localStorage, DEVICE_KEY);
            safeRemove(localStorage, BACKUP_INVITE);
          }
          device = null; token = '';
          safeRemove(sessionStorage, TOKEN_KEY);
          safeRemove(sessionStorage, TAB_GENERATION);
          el('retrySession').hidden = true;
          el('connection').textContent = 'Sin vincular';
          delete el('connection').dataset.state;
          el('pairTitle').textContent = 'Ingresar como mozo';
          setMsg('pairMessage',message,'warn');
        }
        function replaceTab() {
          tabReplaced = true;
          endAccess('Cambió el acceso de este teléfono. Volvé a abrir la página para continuar.', false);
        }
        function endedInAnotherTab() {
          // A missing marker alone is not a logout. Only a confirmed denial
          // or logout for this exact generation can close the other tabs.
          if (challengeId || !device?.generation || safeGet(localStorage, ENDED_GENERATION) !== device.generation) return false;
          const message = 'Terminó el acceso de este teléfono. Escaneá un QR nuevo en caja para continuar.';
          safeSet(sessionStorage, ENDED_KEY, message);
          endAccess(message, false);
          return true;
        }
        window.addEventListener('storage', e => {
          if (e.key === ENDED_GENERATION && endedInAnotherTab()) return;
          if ((e.key === DEVICE_KEY || e.key === BINDING_KEY) && !challengeId && deviceWasReplaced()) replaceTab();
          if (!state?.waiterTableWorkflow || !e.key || (e.key !== pendingBase && !e.key.startsWith(pendingPrefix))) return;
          if (e.key !== PENDING_KEY) {
            if (storedRecord(e.key)?.tableId !== draft.tableId) { renderFollowUps(); return; }
            PENDING_KEY = e.key;
          }
          if (busy || checkingPending) return;
          if (pending()) {
            el('retryPending').hidden = true;
            if (el('printDialog').open) el('printDialog').close();
            if (el('splitDialog').open) el('splitDialog').close();
            if (el('itemDialog').open) el('itemDialog').close();
            showPending('Envío en otra pestaña', 'Consultá su estado. No vuelvas a cargar los productos.');
            render();
          } else if (draftChangedElsewhere()) {
            restoreDraft();
            void loadTable();
          } else render();
        });
        // Keep the active draft in the original format and park the others in
        // the same write, scoped by tenant, terminal, waiter and cash session.
        const parkedDrafts = new Map();
        const emptyDraft = (tableId = '') => ({ tableId, expectedOrderId: null, lines: [] });
        let draft = emptyDraft(), pendingOverview = false, draftUnsaved = false, savedSnapshot = null;
        ${waiterContinuityScript}
        function loadDraft() {
          parkedDrafts.clear();
          savedSnapshot = safeGet(localStorage, DRAFT_KEY);
          try {
            const { others, ...active } = JSON.parse(savedSnapshot || '{}');
            for (const item of Array.isArray(others) ? others : []) {
              if (item?.tableId && item.tableId !== active.tableId && Array.isArray(item.lines) && item.lines.length)
                parkedDrafts.set(item.tableId, item);
            }
            return Array.isArray(active.lines) ? active : emptyDraft();
          } catch {
            return emptyDraft();
          }
        }
        function saveDraft() {
          try {
            const snapshot = JSON.stringify(parkedDrafts.size
              ? { ...draft, others: Array.from(parkedDrafts.values()) } : draft);
            localStorage.setItem(DRAFT_KEY, snapshot);
            savedSnapshot = snapshot;
            draftUnsaved = false;
            return true;
          } catch {
            draftUnsaved = true;
            incident('storage');
            setMsg(
              'appMessage',
              'No se pudo guardar el borrador en este dispositivo. No cierres la pestaña.',
              'error',
            );
            return false;
          }
        }
        function draftChangedElsewhere() {
          return !draftUnsaved && savedSnapshot !== safeGet(localStorage, DRAFT_KEY);
        }
        // A suspended tab may have missed a confirmation in another tab.
        // Do not let its old review or print dialog send the same lines again.
        function restoreDraft() {
          if (el('printDialog').open) el('printDialog').close();
          if (el('categoryDialog').open) el('categoryDialog').close();
          if (el('itemDialog').open) el('itemDialog').close();
          draft = loadDraft();
          selectPendingKey(draft.tableId, true);
          draftUnsaved = false;
          pendingOverview = false;
          workView = draft.lines.length ? 'review' : 'catalog';
          printChoice = 'ADDED';
          resumedTable = false;
          el('catalogHistory').open = false;
        }
        function switchDraft(id) {
          if (draft.tableId && draft.lines.length) parkedDrafts.set(draft.tableId, draft);
          draft = parkedDrafts.get(id) || emptyDraft(id);
          selectPendingKey(id);
          pendingOverview = false;
          parkedDrafts.delete(id);
          workView = 'catalog';
          printChoice = 'ADDED';
          resumedTable = !!draft.lines.length;
          el('catalogHistory').open = false;
          tableFilter = 'all';
          selectedCategory = '';
          tableDetail = null; tableError = ''; detailVersion++;
          clearTimeout(tableTimer);
          el('productSearch').value = '';
          el('addedToast').hidden = true;
          el('appMessage').hidden = true;
          saveDraft();
        }
        function setMsg(id, text, kind = '') {
          const n = el(id);
          n.textContent = text;
          n.className = 'status ' + kind;
          n.hidden = false;
          if (id === 'printStatus') el('printCard').hidden = !!pending();
        }
        function showPending(title, text) {
          el('pendingCard').hidden = false;
          el('pendingTitle').textContent = title;
          el('pendingText').textContent = text;
          el('appMessage').hidden = true;
          el('printCard').hidden = true;
        }
        function revealOrderStatus() {
          const ids = el('app').hidden ? ['pairMessage'] : ['pendingCard', 'printCard', 'appMessage'];
          const target = ids.map(el).find((node) => !node.hidden);
          if (!target) return;
          target.focus({ preventScroll: true });
          target.scrollIntoView({
            block: 'center',
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
          });
        }
        function primaryAction(hasPending, isBusy, hasLines, isChecking = false) {
          return {
            disabled: isBusy || isChecking || (!hasPending && !hasLines),
            label: isBusy ? 'Enviando…' : isChecking ? 'Consultando…' : hasPending ? 'Ver estado del pedido' : 'Enviar pedido',
          };
        }
        function allProducts() {
          return state?.menu?.products || [];
        }
        function normalizeName(value) {
          return value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        }
        let indexedMenu = null, menuIndex = [], filteredMenu = null, menuLimit = 100, lastMenuQuery = '', lastMenuCategory = '';
        function getMenuIndex() {
          if (indexedMenu !== state.menu) {
            indexedMenu = state.menu;
            const products = allProducts();
            const groupKey = (product) => JSON.stringify([product.categoryId, product.halfAndHalfGroupId]);
            const groupMembers = new Map();
            if (state.menu?.halfAndHalfEnabled) for (const product of products) {
              if (!product.halfAndHalfGroupId) continue;
              const key = groupKey(product);
              const ids = groupMembers.get(key) || new Set();
              ids.add(productId(product));
              groupMembers.set(key, ids);
            }
            menuIndex = products.map((product) => {
              const id = productId(product);
              const hasOtherHalf = (groupMembers.get(groupKey(product))?.size ?? 0) > 1;
              return { product, name: normalizeName(product.name || product.label || String(product.id ?? product.productId)), hasOtherHalf,
                signature: JSON.stringify([id, product.name, product.label, product.priceMinor, product.price, product.halfAndHalfGroupId ?? null, product.halfAndHalfPricingMode, product.categoryId, hasOtherHalf]) };
            });
            filteredMenu = null;
          }
          return menuIndex;
        }
        function getFilteredMenu(query, category, limit) {
          if (!filteredMenu || filteredMenu.menu !== state.menu || filteredMenu.query !== query || filteredMenu.category !== category || filteredMenu.limit !== limit) {
            const matches = getMenuIndex().filter(({ product: p, name }) => query
              ? name.includes(query)
              : !p.categoryId || String(p.categoryId) === category);
            filteredMenu = { menu: state.menu, query, category, limit, matches,
              visible: matches.slice(0, limit), signature: matches.slice(0, limit).map(entry => entry.signature) };
          }
          return filteredMenu;
        }
        el('showMoreProducts').onclick = () => { menuLimit += 100; updateMenu(); };
        function updateMenu() {
          if (state) renderMenu(busy || !!pending() || (!!state.waiterTableWorkflow && !tableDetail));
        }
        el('productSearch').oninput = updateMenu;
        el('clearSearch').onclick = () => {
          el('productSearch').value = '';
          updateMenu();
          el('productSearch').focus();
        };
        el('categoryClose').onclick = () => el('categoryDialog').close();
        function renderMenu(locked) {
          const modern = !!state.waiterTableWorkflow;
          const search = el('productSearch');
          const query = normalizeName(search.value);
          el('clearSearch').hidden = !search.value;
          const cats = state.menu?.categories || [];
          if (!selectedCategory || !cats.some((c) => String(c.id ?? c) === selectedCategory))
            selectedCategory = String(cats[0]?.id ?? cats[0] ?? '');
          if (query !== lastMenuQuery || selectedCategory !== lastMenuCategory) { menuLimit = 100; lastMenuQuery = query; lastMenuCategory = selectedCategory; filteredMenu = null; }
          const cs = el('categories');
          const overflow = modern && cats.length > 4;
          const categorySignature = JSON.stringify([modern, cats.map((c) => [String(c.id ?? c), c.name || String(c)])]);
          const moreList = el('categoryList');
          renderIfChanged(cs, categorySignature, () => {
            cs.replaceChildren();
            moreList.replaceChildren();
            cats.forEach((c, index) => {
              const id = String(c.id ?? c), b = document.createElement('button');
              b.textContent = c.name || String(c);
              b.dataset.category = id;
              b.onclick = () => {
                if (el('categoryDialog').open) el('categoryDialog').close();
                selectedCategory = id; search.value = ''; updateMenu();
              };
              (overflow && index >= 3 ? moreList : cs).append(b);
            });
            if (overflow) {
              const more = document.createElement('button');
              more.id = 'moreCategories';
              more.setAttribute('aria-haspopup', 'dialog');
              more.onclick = () => el('categoryDialog').showModal();
              cs.append(more);
            }
          });
          let chosen = '';
          for (const button of [...moreList.children, ...cs.children]) {
            const active = !query && button.dataset.category === selectedCategory;
            if (active && button.parentElement === moreList) chosen = button.textContent;
            if (button.id === 'moreCategories') button.textContent = (chosen || 'Más') + ' ▾';
            button.className = active || (button.id === 'moreCategories' && chosen) ? 'active' : '';
            button.setAttribute('aria-pressed', String(button.className === 'active'));
          }
          const ps = el('products');
          filteredMenu = getFilteredMenu(query, selectedCategory, menuLimit);
          const visibleProducts = filteredMenu.visible.map(({ product }) => product);
          el('productRange').textContent = filteredMenu.matches.length ? 'Mostrando ' + visibleProducts.length + ' de ' + filteredMenu.matches.length + ' productos' : '';
          el('showMoreProducts').hidden = visibleProducts.length >= filteredMenu.matches.length;
          el('noResults').hidden = !query || filteredMenu.matches.length > 0;
          const productSignature = JSON.stringify([modern, selectedCategory, state.menu?.halfAndHalfEnabled, state.menu?.halfAndHalfPricingMode, filteredMenu.signature]);
          const focusedProductId = document.activeElement?.dataset?.productId || '';
          renderIfChanged(ps, productSignature, () => {
            ps.replaceChildren();
            for (const { product: p, hasOtherHalf } of filteredMenu.visible) {
              const row = document.createElement('div'); row.className = hasOtherHalf ? 'product product-with-halves' : 'product';
              const info = document.createElement('span');
              const name = p.name || p.label || String(p.id);
              if (modern) {
                const label = document.createElement('button');
                label.type = 'button'; label.className = 'product-name'; label.textContent = name;
                label.onclick = () => addLine(p);
                info.append(label);
              } else info.textContent = name;
              const control = document.createElement('div'); control.className = 'product-actions';
              const add = document.createElement('button'); add.textContent = '+';
              add.dataset.productId = String(p.id ?? p.productId);
              add.setAttribute('aria-label', 'Agregar ' + info.textContent);
              const count = document.createElement('small');
              count.className = 'product-count';
              count.dataset.countFor = add.dataset.productId;
              if (!modern) info.append(count);
              const withNote = document.createElement('button');
              withNote.className = 'secondary with-note';
              withNote.textContent = 'Nota';
              withNote.setAttribute('aria-label', 'Observaciones: ' + info.textContent);
              withNote.onclick = () => {
                const units = draft.lines.filter(line => line.productId === productId(p));
                openItem(p, units.find(line => !line.note?.trim()) || units[units.length - 1], false, true);
              };
              add.onclick = () => addLine(p);
              (modern ? info : control).append(withNote);
              if (hasOtherHalf) {
                const half = document.createElement('button'); half.className = 'secondary'; half.textContent = 'Mitad y mitad';
                half.setAttribute('aria-label', 'Mitad y mitad: ' + name);
                half.onclick = () => openItem(p, null, true);
                control.append(half);
              }
              const remove = document.createElement('button');
              remove.className = 'secondary remove-unit';
              remove.textContent = '−';
              remove.setAttribute('aria-label', 'Restar una unidad de ' + info.textContent);
              remove.onclick = () => {
                const lines = draft.lines.filter(item => item.productId === add.dataset.productId);
                if (lines.length === 1 && !lines[0].secondProductId) changeQuantity(lines[0], -1);
              };
              control.append(remove);
              if (modern) control.append(count);
              control.append(add); row.append(info, control); ps.append(row);
            }
          });
          const quantities = new Map(), single = new Map();
          for (const line of draft.lines) {
            quantities.set(line.productId, (quantities.get(line.productId) || 0) + line.quantity);
            single.set(line.productId, single.has(line.productId) ? null : line);
          }
          for (const count of ps.querySelectorAll('.product-count')) {
            const id = count.dataset.countFor, quantity = quantities.get(id) || 0;
            const label = quantity ? String(quantity) + (modern ? '' : ' en pedido') : '';
            if (count.textContent !== label) count.textContent = label;
            count.hidden = !quantity;
            const row = count.closest('.product');
            row.classList.toggle('in-order', !!quantity);
            const only = single.get(id);
            row.querySelector('.remove-unit').hidden = !modern || !only || !!only.secondProductId;
            if (modern) {
              const note = row.querySelector('.with-note');
              note.hidden = !quantity;
              note.textContent = only?.note || (only ? 'Agregar nota' : 'Ver notas');
              // Mixed customizations must be edited on their own review lines.
              note.onclick = only
                ? () => openItem(allProducts().find(p => productId(p) === id), only, false, true)
                : showReview;
            }
          }
          for (const button of ps.querySelectorAll('button')) button.disabled = locked;
          if (focusedProductId) {
            const matchingButton = Array.from(ps.querySelectorAll('.product-actions button[data-product-id]')).find((button) => button.dataset.productId === focusedProductId);
            if (matchingButton && document.activeElement !== matchingButton) matchingButton.focus({ preventScroll: true });
          }
        }
        function setAppVisible(visible) {
          el('app').hidden = !visible;
          el('sessionMenuTrigger').hidden = !visible;
          el('catalogSearch').hidden = !visible;
          if (!visible) {
            el('addedToast').hidden = true;
            tableDetail = null; detailVersion++; workView = 'catalog';
            if (el('categoryDialog').open) el('categoryDialog').close();
            el('stageContext').hidden = true;
            if (el('sessionDialog').open) el('sessionDialog').close();
            if (el('printDialog').open) el('printDialog').close();
            if (el('itemDialog').open) el('itemDialog').close();
          }
        }
        async function loadTable(snapshot, delay = 1000, probe = false) {
          clearTimeout(tableTimer);
          const id = draft.tableId, version = ++detailVersion;
          tableDetail = null; tableError = '';
          if (!id || !state?.waiterTableWorkflow) { render(); return; }
          if (!state.tables?.some(t => String(t.id) === id)) {
            tableError = 'La mesa del borrador ya no está disponible. Actualizá la lista o consultá en caja.';
            render();
            return;
          }
          if (!snapshot && !probe && (!boxReachable || offlineMode)) {
            tableDetail = offlineDetail();
            render();
            return;
          }
          if (!snapshot) render();
          try {
            const result = snapshot || await rpc('waiter.getTable', { tableId: id });
            if (version !== detailVersion || draft.tableId !== id || !state) return;
            if (!result || result.tableId !== id || !Array.isArray(result.items)) throw new Error();
            tableDetail = result;
            if (verifiedTurn) {
              lastPrinter = !!result.canPrint;
              if (!checkingAccess && !offlineMode) markOnline();
            }
            const table = state.tables.find((t) => String(t.id) === id);
            if (table) table.openOrderId = result.orderId || null;
          } catch (error) {
            if (version !== detailVersion || !state) return;
            if (error.definitive) {
              tableError = 'No se pudo abrir esta mesa. Revisá la asignación en caja.';
            } else {
              if (networkFailure(error) || isBusyResponse(error)) {
                markUnavailable(error, !isBusyResponse(error));
                if (!isBusyResponse(error) && !checkingAccess && verifiedTurn) tableDetail = offlineDetail();
              }
              tableError = isBusyResponse(error)
                ? 'Caja está ocupada. Volvemos a consultar la mesa en unos segundos.'
                : 'No pudimos conectar con caja. Vamos a volver a consultar la mesa.';
              tableTimer = setTimeout(() => {
                if (version === detailVersion && state && draft.tableId === id && !document.hidden && !offlineMode && !pending())
                  void loadTable(null, Math.min(15000, delay * 2), true);
              }, retryDelay(error, delay));
            }
          }
          render();
        }
        function activeStage() {
          if (!state.waiterTableWorkflow) return 'legacy';
          if (pending()) return pendingOverview ? 'tables' : 'status';
          if (!draft.tableId) return 'tables';
          if (workView === 'done' && !draft.lines.length && !el('printCard').hidden) return 'done';
          if (draft.lines.length && (workView === 'review' || (tableError && !tableDetail?.localOnly) ||
              (tableDetail && (tableDetail.orderId || null) !== draft.expectedOrderId))) return 'review';
          return !tableDetail ? 'detail' : 'catalog';
        }
        function stageFocus(id) {
          window.scrollTo({ top: 0, behavior: 'instant' });
          el(id).focus({ preventScroll: true });
        }
        // A missing collection is meaningful only when the POS advertises tracking.
        ${waiterSplitScript}
        function collectionEnabled(snapshot) {
          return snapshot?.collectionTracking === true || (snapshot?.tables || []).some(t =>
            ['DUE', 'PARTIAL', 'PAID'].includes(t.collection?.state));
        }
        function tableCollectionState(table, enabled) {
          if (!enabled) return 'UNKNOWN';
          if (['DUE', 'PARTIAL', 'PAID'].includes(table.collection?.state)) return table.collection.state;
          return table.openOrderId ? 'OCCUPIED' : 'FREE';
        }
        function isUnprintedPartial(table) {
          return table.collection?.state === 'PARTIAL' && !table.collection.printedAt;
        }
        function collectionAge(printedAt, now) {
          const start = typeof printedAt === 'string' ? Date.parse(printedAt) : NaN;
          if (!Number.isFinite(start) || !Number.isFinite(now)) return null;
          const minutes = Math.max(0, Math.floor((now - start) / 60000));
          return { minutes, late: minutes >= 10 };
        }
        function collectionMoney(minor) {
          return Number.isSafeInteger(minor) ? formatMoneyMinor(minor) : '—';
        }
        function updateCollectionClocks() {
          const now = Date.parse(estimateServerTimestamp(serverClockAnchor, performance.now(), Date.now()) || '') || Date.now();
          for (const clock of document.querySelectorAll('[data-printed-at]')) {
            const age = collectionAge(clock.dataset.printedAt, now);
            if (!age) continue;
            const text = age.minutes ? 'Hace ' + age.minutes + ' min' : 'Recién impresa';
            if (clock.textContent !== text) clock.textContent = text;
            clock.classList.toggle('is-late', age.late);
          }
        }
        function renderTableTiles(container, tables, locked, modern) {
          const enabled = collectionEnabled(state);
          const tracked = new Set(pendingRecords().map(item => item.record.tableId));
          const signature = tables.map(t => [t.id, t.number, t.name, t.label, t.openOrderId, t.servedByMe, t.collection, parkedDrafts.has(String(t.id)), tracked.has(String(t.id))]);
          renderIfChanged(container, JSON.stringify([modern, enabled, signature]), () => {
            const focusedId = container.contains(document.activeElement) ? document.activeElement?.dataset.tableId : null;
            container.replaceChildren(...tables.map(t => {
              const name = t.name || t.label || 'Mesa ' + (t.number ?? t.id);
              const b = document.createElement('button');
              b.type = 'button'; b.setAttribute('aria-label', name);
              if (!modern) { b.className = 'secondary'; b.textContent = name; }
              else {
                b.className = 'table-tile';
                const number = document.createElement('span'), copy = document.createElement('span');
                const title = document.createElement('strong'), sub = document.createElement('small');
                number.className = 'table-number';
                number.textContent = t.number == null ? name : String(t.number);
                copy.className = 'table-copy';
                const mine = !!(t.servedByMe && t.openOrderId);
                const hasPending = tracked.has(String(t.id));
                const hasDraft = parkedDrafts.has(String(t.id)) && !hasPending;
                const collectionState = tableCollectionState(t, enabled);
                const labels = { FREE: 'Libre', OCCUPIED: 'Ocupada', DUE: 'Por cobrar', PARTIAL: 'Pago parcial', PAID: 'Cobrada' };
                const status = enabled ? labels[collectionState] : hasDraft ? 'Sin enviar' : mine ? 'Mi mesa' : t.openOrderId ? 'Con pedido' : 'Sin pedido';
                b.dataset.tableId = String(t.id);
                b.dataset.collectionState = collectionState;
                b.classList.toggle('unprinted-partial', isUnprintedPartial(t));
                b.classList.toggle('has-order', !!t.openOrderId);
                b.classList.toggle('is-mine', mine);
                b.classList.toggle('has-draft', hasDraft);
                b.classList.toggle('has-pending', hasPending);
                if (t.number != null && name !== 'Mesa ' + t.number && name !== String(t.number)) title.textContent = name;
                sub.textContent = hasPending ? 'Ver seguimiento' : status;
                copy.append(title, sub);
                if (enabled && t.collection && ['DUE', 'PARTIAL', 'PAID'].includes(collectionState)) {
                  const amounts = document.createElement('small');
                  amounts.textContent = collectionState === 'PAID' ? 'Sin finalizar' :
                    'Saldo ' + collectionMoney(t.collection.balanceMinor);
                  amounts.className = 'collection-balance';
                  copy.append(amounts);
                  if (collectionState === 'PARTIAL') {
                    const paid = document.createElement('small');
                    paid.textContent = 'Cobrado ' + collectionMoney(t.collection.paidMinor);
                    copy.append(paid);
                  }
                  if (collectionState !== 'PAID' && t.collection.printedAt && collectionAge(t.collection.printedAt, Date.now())) {
                    const clock = document.createElement('small');
                    clock.className = 'collection-clock';
                    clock.title = 'Tiempo desde la impresión de la cuenta';
                    clock.dataset.printedAt = t.collection.printedAt;
                    copy.append(clock);
                  }
                  if (t.collection.needsReprint) {
                    const warning = document.createElement('small');
                    warning.className = 'collection-warning';
                    warning.textContent = 'Actualizar cuenta';
                    copy.append(warning);
                  }
                }
                if (enabled && mine) {
                  const owner = document.createElement('small');
                  owner.textContent = 'Mi mesa'; copy.append(owner);
                }
                if (enabled && hasDraft) {
                  const draftLabel = document.createElement('small');
                  draftLabel.textContent = 'Sin enviar'; copy.append(draftLabel);
                }
                b.append(number, copy); b.title = name + ' · ' + status;
                b.setAttribute('aria-description', Array.from(copy.querySelectorAll('small'), item => item.textContent).filter(Boolean).join(' · '));
              }
              b.onclick = () => { if (!el('table').disabled) { el('table').value = String(t.id); el('table').onchange(); } };
              return b;
            }));
            if (focusedId) Array.from(container.children).find(b => b.dataset.tableId === focusedId)?.focus({ preventScroll: true });
          });
          updateCollectionClocks();
          for (const b of container.children) b.disabled = locked;
        }
        // Never move a parked order to another table. Even a removed table
        // remains accessible for reviewing or discarding its unsent draft.
        function renderTables() {
          const ts = state.tables || [];
          const modern = !!state.waiterTableWorkflow;
          const locked = el('table').disabled;
          const mine = ts.filter(t => t.servedByMe && t.openOrderId);
          el('myTablesSection').hidden = modern || !mine.length;
          el('myTablesCount').textContent = String(mine.length);
          renderTableTiles(el('myTables'), modern ? [] : mine, locked, false);
          el('tableFilters').hidden = !modern;
          el('otherTablesSection').hidden = !modern;
          el('noTables').hidden = !!ts.length;
          el('tableNumber').placeholder = modern ? 'Buscar por número' : 'Número de mesa';
          if (!modern) return;
          const enabled = collectionEnabled(state);
          el('collectionSummary').hidden = !enabled;
          el('tableFilters').querySelector('[data-filter="due"]').hidden = !enabled;
          if (!enabled && tableFilter === 'due') tableFilter = 'all';
          if (enabled) {
            const counts = { FREE: 0, OCCUPIED: 0, DUE: 0, PARTIAL: 0, PAID: 0 };
            let balance = 0;
            for (const t of ts) {
              const key = tableCollectionState(t, true);
              if (isUnprintedPartial(t)) { counts.OCCUPIED++; continue; }
              counts[key]++;
              if (key === 'DUE' || key === 'PARTIAL') balance += t.collection.balanceMinor;
            }
            const summary = 'Libres ' + counts.FREE + ' · Ocupadas ' + (counts.OCCUPIED + counts.PAID) +
              ' · Por cobrar ' + (counts.DUE + counts.PARTIAL);
            const amount = 'Saldo pendiente ' + collectionMoney(balance);
            if (el('collectionCounts').textContent !== summary) el('collectionCounts').textContent = summary;
            if (el('collectionBalance').textContent !== amount) el('collectionBalance').textContent = amount;
          }
          const query = el('tableNumber').value.trim().replace(/^0+(?=\d)/, '');
          const matches = ts.filter(t => {
            const saved = parkedDrafts.has(String(t.id));
            if (tableFilter === 'due' && (isUnprintedPartial(t) || !['DUE', 'PARTIAL'].includes(tableCollectionState(t, enabled)))) return false;
            if (tableFilter === 'draft' && !saved) return false;
            if (tableFilter === 'mine' && !saved && !(t.servedByMe && t.openOrderId)) return false;
            return !query || (t.number != null && String(t.number).startsWith(query));
          }).sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity));
          for (const button of el('tableFilters').children) {
            button.setAttribute('aria-pressed', String(button.dataset.filter === tableFilter));
          }
          el('draftCount').textContent = String(parkedDrafts.size);
          el('draftCount').hidden = !parkedDrafts.size;
          renderTableTiles(el('otherTables'), matches, locked, true);
          el('otherTablesCount').textContent = String(matches.length);
          el('otherTablesLabel').textContent = 'Mesas del salón';
          const missing = Array.from(parkedDrafts.values()).filter(item => !ts.some(t => String(t.id) === item.tableId));
          el('savedDrafts').hidden = !missing.length;
          el('noTables').hidden = !!matches.length || (!!missing.length && tableFilter === 'draft');
          el('noTables').textContent = query ? 'No hay mesas con ese número.' :
            tableFilter === 'due' ? 'No hay mesas por cobrar.' : tableFilter === 'draft' ? 'No hay pedidos sin enviar.' : tableFilter === 'mine' ? 'No tenés mesas en atención.' :
            'No hay mesas disponibles. Actualizá la lista o consultá en caja.';
          el('draftList').replaceChildren(...missing.map(item => {
            const button = document.createElement('button');
            const count = item.lines.reduce((sum, line) => sum + line.quantity, 0);
            button.type = 'button';
            button.className = 'secondary';
            button.textContent = 'Retomar ' + (item.tableName || 'Mesa ' + item.tableId) + ' · ' +
              count + (count === 1 ? ' unidad' : ' unidades');
            button.disabled = locked;
            button.onclick = () => openTable(item.tableId);
            return button;
          }));
        }
        function renderTableDetail(locked, stage, quantity) {
          const modern = stage !== 'legacy';
          const tableName = draft.tableName || el('table').selectedOptions[0]?.textContent || 'Mesa';
          el('app').dataset.stage = stage;
          el('sendBar').dataset.stage = stage;
          el('tableChooser').hidden = modern && stage !== 'tables';
          el('legacyTables').hidden = modern;
          el('tableCard').hidden = stage !== 'detail';
          el('menuCard').hidden = el('catalogSearch').hidden = modern && stage !== 'catalog';
          el('draftCard').hidden = modern && stage !== 'review';
          el('draftTitle').textContent = modern ? 'Revisá el pedido' : 'Para enviar';
          el('draftLegend').hidden = !modern;
          el('reviewHint').textContent = tableDetail?.items.length ? 'Solo se agrega lo nuevo.' : 'Todavía no se envió a caja.';
          el('addMore').hidden = stage !== 'review' || !tableDetail || (tableDetail.orderId || null) !== draft.expectedOrderId;
          el('addMore').disabled = locked;
          el('catalogTitle').textContent = modern ? '¿Qué te pidieron?' : 'Carta';
          el('openSplit').hidden = stage !== 'catalog' || !tableDetail?.split || !tableDetail.orderId || !!quantity;
          el('openSplit').disabled = locked || checkingAccess || !boxReachable;
          el('resumeNotice').hidden = !resumedTable || !quantity;
          el('resumeNotice').textContent = 'Retomaste el pedido sin enviar de ' + tableName + '.';
          el('receiptActions').hidden = stage !== 'done';
          el('keepTable').disabled = !tableDetail || locked;
          el('backToTables').disabled = locked;
          el('receiptTitle').textContent = stage === 'done' ? 'Pedido confirmado · ' + tableName : 'Último envío';
          el('keepTable').textContent = 'Seguir en ' + tableName;
          el('parkDraft').hidden = stage !== 'review';
          el('parkDraft').disabled = locked || draftUnsaved;
          const units = quantity + (quantity === 1 ? ' unidad' : ' unidades');
          el('draftUnits').textContent = units;
          const record = modern && pending();
          el('undoOffline').hidden = !record?.queuedOffline || record.expectedCashSessionId !== state.cashSessionId;
          const pendingTable = record && state.tables?.find(t => String(t.id) === String(record.tableId));
          const contextName = record ? (pendingTable?.name || pendingTable?.label || (pendingTable?.number != null ? 'Mesa ' + pendingTable.number : 'Pedido pendiente')) : tableName;
          el('stageTable').textContent = contextName;
          el('stageContext').hidden = !modern || stage === 'tables';
          el('stageBack').textContent = stage === 'review' && !el('addMore').hidden ? '‹ Carta' : '‹ Mesas';
          if (modern) el('pendingCard').hidden = stage !== 'status';
          if (modern && stage === 'tables') renderFollowUps();
          else el('resumePending').hidden = true;
          el('dockTable').textContent = contextName;
          el('dockCount').textContent = stage === 'catalog' ? 'Sin enviar' : units + (quantity === 1 ? ' nueva' : ' nuevas');
          el('reviewUnits').textContent = String(quantity);
          const notice = !tableDetail ? (tableError || 'Consultando mesa…') :
            (tableDetail.orderId || null) !== draft.expectedOrderId ? 'El pedido de la mesa cambió. Revisalo en caja o vaciá el borrador antes de continuar.' :
            tableDetail.localOnly || !boxReachable ? 'Borrador local. Caja verificará la mesa al reconectar.' :
            !tableDetail.canPrint ? 'No hay impresora disponible. Confirmá sin imprimir para registrar el pedido en la mesa.' : '';
          el('reviewNotice').hidden = !notice || stage !== 'review';
          el('reviewNotice').textContent = notice;
          el('retryTable').hidden = !tableError || stage !== 'review';
          el('retryTable').disabled = locked;
          el('reviewHistory').hidden = stage !== 'review' || !tableDetail?.items.length;
          if (stage !== 'review') el('reviewHistory').open = false;
          if (!modern || !draft.tableId) return;
          el('tableTitle').textContent = tableName;
          const rows = tableDetail?.items || [];
          const total = rows.reduce((n, item) => n + item.quantity, 0);
          el('catalogHistory').hidden = stage !== 'catalog' || (!total && !tableDetail?.canReprint);
          el('tableCount').textContent = 'Ya confirmado · ' + total + (total === 1 ? ' unidad' : ' unidades');
          el('tableLoadStatus').textContent = tableError || 'Consultando mesa…';
          renderIfChanged(el('tableSummary'), JSON.stringify(rows), () => {
            el('tableSummary').replaceChildren(...rows.map((item) => {
              const li = document.createElement('li');
              li.textContent = item.quantity + ' × ' + item.name + (item.note ? ' · ' + item.note : '');
              return li;
            }));
            el('historyItems').replaceChildren(...Array.from(el('tableSummary').children, li => li.cloneNode(true)));
            el('historyCount').textContent = ' · ' + total + (total === 1 ? ' unidad' : ' unidades');
          });
          el('retryDetail').hidden = !tableError;
          el('retryDetail').disabled = locked;
          el('reprint').hidden = !tableDetail?.canReprint;
          el('reprint').textContent = tableDetail?.hasPrinted === false ? 'Imprimir comanda' : 'Reimprimir comanda';
          el('reprint').disabled = locked || checkingAccess || !tableDetail?.canPrint || !boxReachable;
        }
        function render() {
          if (!state) return;
          if (pendingOverview && !pending()) {
            // A late reply must not pull the waiter away from Mesas. At this
            // point only rejected or unaccepted lines remain in the draft.
            pendingOverview = false;
            switchDraft('');
          }
          el('pairing').hidden = true;
          setAppVisible(true);
          el('sendBar').hidden = false;
          el('sessionExpiry').textContent = state.validUntil === 'CASH_CLOSE' && state.cashSessionId
            ? 'Hasta el cierre de caja'
            : state.expiresAt
              ? 'Sesión hasta ' + new Date(state.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : '';
          el('tablesExpiry').textContent = el('sessionExpiry').textContent;
          showBackupStatus();
          el('welcome').textContent = state.waiter?.name || 'Mozo/a';
          el('sessionTitle').textContent = state.waiter?.name || 'Mi sesión';
          const locked = busy || !!pending(),
            ts = state.tables || [];
          const sel = el('table');
          const previousDraftTableId = draft.tableId;
          const availableTable = (id) => ts.some((t) => String(t.id) === String(id));
          const missingTable = !!(draft.lines.length && !availableTable(draft.tableId));
          const tableSignature = JSON.stringify([ts, state.waiterTableWorkflow, missingTable ? draft.tableId : null]);
          renderIfChanged(sel, tableSignature, () => {
            sel.replaceChildren();
            if (state.waiterTableWorkflow) sel.add(new Option('Elegí una mesa', ''));
            for (const t of ts) {
              const o = document.createElement('option');
              o.value = String(t.id);
              o.textContent = t.name || t.label || 'Mesa ' + (t.number ?? t.id);
              sel.append(o);
            }
            if (missingTable) {
              const missing = document.createElement('option');
              missing.value = String(draft.tableId);
              missing.textContent = 'Mesa original no disponible';
              missing.selected = true;
              sel.prepend(missing);
            }
          });
          if (draft.tableId && availableTable(draft.tableId)) {
            sel.value = draft.tableId;
            if (state.waiterTableWorkflow) draft.tableName = sel.selectedOptions[0].textContent;
          } else if (draft.lines.length) {
            setMsg(
              'appMessage',
              'La mesa del borrador ya no está disponible. No se cambió automáticamente.',
              'warn',
            );
          } else if (state.waiterTableWorkflow) {
            draft.tableId = ''; sel.value = '';
          } else if (ts.length) {
            draft.tableId = String(ts[0].id);
            sel.value = draft.tableId;
          }
          if (!draft.lines.length) {
            const expectedOrderId =
              ts.find((t) => String(t.id) === String(draft.tableId))?.openOrderId ?? null;
            if (draft.tableId !== previousDraftTableId || draft.expectedOrderId !== expectedOrderId) {
              draft.expectedOrderId = expectedOrderId;
              saveDraft();
            }
          }
          sel.disabled =
            locked || Boolean(state.waiterTableWorkflow && draft.lines.length) ||
            Boolean(draft.lines.length && !ts.some((t) => String(t.id) === String(draft.tableId)));
          if (state.waiterTableWorkflow && pendingOverview && pending() && !draftUnsaved &&
              (!busy || ts.some(t => String(t.id) !== draft.tableId))) sel.disabled = false;
          el('tableNumber').disabled = sel.disabled;
          el('openTableNumber').disabled = sel.disabled;
          syncTableNumber();
          renderTables();
          const stage = activeStage(), modernMode = stage !== 'legacy';
          const quantity = draft.lines.reduce((n, item) => n + item.quantity, 0);
          renderTableDetail(locked, stage, quantity);
          renderMenu(locked || (modernMode && !tableDetail));
          const box = el('draft');
          box.replaceChildren();
          if (!draft.lines.length) {
            const p = document.createElement('p');
            p.className = 'muted';
            p.textContent = 'Elegí los productos del pedido.';
            box.append(p);
          }
          for (const line of draft.lines) {
            const p = allProducts().find((x) => String(x.id ?? x.productId) === String(line.productId));
            const row = document.createElement('div');
            row.className = 'line';
            const head = document.createElement('div');
            head.className = 'row split';
            const name = document.createElement('strong');
            const lineName = displayLineName(line, p);
            name.textContent = modernMode ? lineName : lineName + ' × ' + line.quantity;
            const step = document.createElement('div');
            step.className = 'stepper';
            const minus = document.createElement('button');
            minus.textContent = '−';
            minus.setAttribute('aria-label', 'Quitar una unidad de ' + lineName);
            minus.disabled = locked;
            minus.onclick = () => changeQuantity(line, -1);
            const plus = document.createElement('button');
            plus.textContent = '+';
            plus.setAttribute('aria-label', 'Sumar una unidad de ' + lineName);
            plus.disabled = locked;
            plus.onclick = () => changeQuantity(line, 1);
            step.append(minus);
            if (modernMode) {
              const count = document.createElement('output');
              count.setAttribute('aria-label', 'Cantidad de ' + lineName);
              count.textContent = '× ' + line.quantity;
              step.append(count);
            }
            step.append(plus);
            head.append(name, step);
            row.append(head);
            if (modernMode) {
              const noteButton = document.createElement('button');
              noteButton.type = 'button'; noteButton.className = 'secondary edit-line-note';
              noteButton.textContent = line.note?.trim() || 'Agregar nota';
              noteButton.setAttribute('aria-label', 'Editar nota de ' + lineName + (line.note ? ': ' + line.note : ''));
              noteButton.disabled = locked || !p;
              noteButton.onclick = () => openItem(p, line, false, true);
              row.append(noteButton); box.append(row); continue;
            }
            const note = document.createElement('textarea');
            note.maxLength = 300;
            note.placeholder = 'Nota para cocina (opcional)';
            note.id = 'note-' + line.lineId;
            const label = document.createElement('label');
            label.htmlFor = note.id; label.className = 'muted'; label.textContent = 'Observaciones para cocina';
            note.setAttribute('aria-label', 'Nota para cocina de ' + lineName);
            note.value = line.note || '';
            note.disabled = locked;
            note.oninput = () => {
              line.note = note.value;
              saveDraft();
            };
            row.append(label, note);
            box.append(row);
          }
          el('clearDraft').disabled = locked;
          const action = primaryAction(!!pending(), busy, draft.lines.length > 0, checkingPending);
          el('send').disabled = action.disabled || (checkingAccess && !pending());
          el('send').hidden = false;
          el('send').textContent = action.label;
          el('checkPending').disabled = checkingPending || busy;
          el('send').onclick = pending() ? () => checkPending(true) : () => sendBatch();
          const modern = state.waiterTableWorkflow && !pending();
          el('changePrint').hidden = true;
          el('confirmOnly').hidden = true;
          el('queueOffline').hidden = true;
          el('queueOffline').disabled = true;
          el('reviewOrder').hidden = stage !== 'catalog';
          el('reviewOrder').disabled = locked || !quantity;
          el('dockSummary').hidden = !modern || !quantity;
          if (modern) {
            el('sendBar').hidden = stage !== 'review' && stage !== 'catalog';
            const changed = !tableDetail || (tableDetail.orderId || null) !== draft.expectedOrderId;
            const local = offlineMode || !boxReachable || tableDetail?.localOnly;
            const scope = tableDetail?.canPrint ? printChoice : 'NONE';
            el('changePrint').hidden = local || stage !== 'review' || !tableDetail?.canPrint;
            el('changePrint').disabled = locked || changed || checkingAccess || !boxReachable;
            el('printChoice').textContent = scope === 'ADDED' ? 'Solo lo nuevo' : scope === 'FULL' ? 'Comanda completa' : 'Sin imprimir';
            el('send').hidden = local || stage !== 'review' || scope === 'NONE';
            el('confirmOnly').hidden = local || stage !== 'review' || scope !== 'NONE';
            el('queueOffline').hidden = !local || stage !== 'review' || checkingAccess;
            el('queueOffline').disabled = !local || changed || action.disabled || draftUnsaved || checkingAccess;
            el('send').textContent = busy ? 'Procesando…' : 'Confirmar e imprimir';
            el('send').disabled = checkingAccess || action.disabled || changed || !tableDetail?.canPrint || !!local;
            el('confirmOnly').disabled = checkingAccess || action.disabled || changed || !!local;
            el('send').onclick = () => sendBatch(scope);
            if (changed && tableDetail && draft.lines.length)
              setMsg('appMessage', 'El pedido de la mesa cambió. Revisalo en caja o vaciá el borrador antes de continuar.', 'warn');
          }
          // Recovery actions belong to the status card, not to a second send button.
          if (modernMode && pending()) el('sendBar').hidden = true;
          syncBackNavigation();
        }
        const productId = (p) => String(p.id ?? p.productId);
        let editingProductId = '', noteTarget = null;
        function canPairHalf(first, second) {
          if (!state?.menu?.halfAndHalfEnabled || !first || !second) return false;
          const group = first.halfAndHalfGroupId;
          return group != null && group !== '' && group === second.halfAndHalfGroupId &&
            String(first.categoryId ?? '') === String(second.categoryId ?? '') && productId(first) !== productId(second);
        }
        function productPriceMinor(product) {
          const value = product?.priceMinor ?? product?.unitPriceMinor ?? product?.price;
          return Number.isSafeInteger(value) && value >= 0 ? value : null;
        }
        function formatMoneyMinor(value) {
          return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value / 100);
        }
        function halfAndHalfPrice(first, second) {
          const firstPrice = productPriceMinor(first), secondPrice = productPriceMinor(second);
          if (firstPrice == null || secondPrice == null) return null;
          const mode = first?.halfAndHalfPricingMode || second?.halfAndHalfPricingMode || state?.menu?.halfAndHalfPricingMode || 'HALF_PLUS_HALF';
          return mode === 'MOST_EXPENSIVE' ? Math.max(firstPrice, secondPrice) : Math.round(firstPrice / 2 + secondPrice / 2);
        }
        function secondHalfLabel(first, second) {
          const name = second.name || second.label || productId(second);
          const total = halfAndHalfPrice(first, second);
          return total == null ? name : name + ' — ' + formatMoneyMinor(total);
        }
        function otherHalfProducts() {
          const first = allProducts().find(p => productId(p) === editingProductId);
          return first ? allProducts().filter(p => canPairHalf(first, p)) : [];
        }
        function searchSecondProducts() {
          const query = normalizeName(el('secondProductSearch').value);
          const matches = otherHalfProducts().filter(p => normalizeName(p.name || p.label || '').includes(query));
          const select = el('secondProduct');
          select.replaceChildren(new Option(query && !matches.length ? 'Sin coincidencias' : 'Elegí la otra mitad', ''));
          const first = allProducts().find(p => productId(p) === editingProductId);
          for (const p of matches) select.add(new Option(secondHalfLabel(first, p), productId(p)));
          // Preselect one match, but wait for explicit confirmation on touch or keyboard.
          select.value = query && matches.length === 1 ? productId(matches[0]) : '';
          updateHalfSelection();
        }
        function updateHalfSelection() {
          if (el('secondChoice').hidden) return;
          const select = el('secondProduct');
          const query = normalizeName(el('secondProductSearch').value);
          el('saveItem').disabled = !select.value;
          const message = el('secondProductMessage');
          message.className = 'muted';
          message.hidden = !query && !select.value;
          message.textContent = select.options.length === 1 ? 'No encontramos ese producto. Probá con otro nombre.'
            : select.value ? 'Otra mitad seleccionada. Tocá «Agregar al pedido» para confirmar.'
            : 'Elegí la otra mitad entre las coincidencias.';
        }
        el('secondProductSearch').oninput = searchSecondProducts;
        el('secondProductSearch').onkeydown = (event) => {
          if (event.key !== 'Enter' || event.isComposing) return;
          event.preventDefault();
          if (!el('saveItem').disabled) el('itemForm').requestSubmit();
        };
        function openItem(product, existingLine = null, startHalf = false, noteMode = false) {
          if (!state || busy || pending()) return;
          editingProductId = productId(product);
          noteTarget = existingLine && { lineId: existingLine.lineId, note: existingLine.note || '' };
          const others = otherHalfProducts();
          if (startHalf && !others.length) return;
          el('itemTitle').textContent = existingLine ? displayLineName(existingLine, product) : product.name || product.label;
          el('halfOptions').hidden = noteMode || !!noteTarget || !others.length;
          el('secondChoice').hidden = !startHalf;
          el('saveItem').disabled = false;
          el('secondProductSearch').value = '';
          searchSecondProducts();
          el('itemNote').value = noteTarget?.note || '';
          el('noteHint').textContent = noteTarget
            ? 'La nota se aplica a 1 unidad del pedido. No suma otra.'
            : 'Vas a agregar 1 unidad con esta nota.';
          el('itemNoteField').hidden = startHalf;
          el('saveItem').textContent = noteTarget ? 'Guardar nota' : 'Agregar al pedido';
          el('itemDialog').showModal();
          if (startHalf) el('secondProductSearch').focus();
        }
        function finishHalfSelection() {
          if (!el('itemDialog').open) return;
          const first = allProducts().find((p) => productId(p) === editingProductId);
          const second = otherHalfProducts().find((p) => productId(p) === el('secondProduct').value);
          if (!canPairHalf(first, second)) {
            searchSecondProducts();
            setMsg('secondProductMessage', 'La otra mitad ya no está disponible. Volvé a elegir un producto.', 'warn');
            return;
          }
          el('itemDialog').close();
          addLine(first, second);
        }
        el('secondProduct').onchange = updateHalfSelection;
        el('cancelItem').onclick = () => el('itemDialog').close();
        el('itemForm').onsubmit = (event) => {
          event.preventDefault();
          if (!el('itemDialog').open || !state || busy || pending()) return;
          if (!el('secondChoice').hidden) {
            finishHalfSelection();
            return;
          }
          const first = allProducts().find((p) => productId(p) === editingProductId);
          el('itemDialog').close();
          if (!first) {
            setMsg('appMessage', 'El menú cambió. Volvé a elegir el producto.', 'warn');
            return;
          }
          const note = el('itemNote').value.trim();
          if (noteTarget) {
            const line = draft.lines.find(x => x.lineId === noteTarget.lineId && x.productId === editingProductId);
            if (!line || (line.note || '') !== noteTarget.note) {
              setMsg('appMessage', 'El borrador cambió. Volvé a elegir la unidad que querés anotar.', 'warn');
              return;
            }
            if (note !== noteTarget.note) updateUnitNote(line, note);
          } else addLine(first, null, note);
        };
        function updateUnitNote(line, note) {
          // Move one pending unit, never add to the order total.
          const matching = draft.lines.find(x => x !== line && x.productId === line.productId &&
            (x.secondProductId || null) === (line.secondProductId || null) && (x.note || '') === note && x.quantity < 99);
          if (matching) {
            matching.quantity++;
            if (--line.quantity === 0) draft.lines = draft.lines.filter(x => x !== line);
          } else if (line.quantity === 1) {
            line.note = note;
          } else {
            if (draft.lines.length >= 80) {
              setMsg('appMessage', 'No hay lugar para separar una unidad con otra nota. El pedido no cambió.', 'warn');
              return;
            }
            draft.lines.push({ ...line, lineId: newRequestId(), quantity: 1, note });
            line.quantity--;
          }
          saveDraft();
          render();
        }
        function addLine(product, second = null, note = '') {
          if (!state || busy || pending()) return;
          if (state.waiterTableWorkflow && (activeStage() !== 'catalog' || tableDetail?.tableId !== draft.tableId)) return;
          const id = productId(product), secondId = second && productId(second);
          let line = draft.lines.find((x) => x.productId === id && (x.secondProductId || null) === secondId && (x.note || '') === note);
          if (!line) {
            if (draft.lines.length >= 80) {
              setMsg('appMessage', 'Podés enviar hasta 80 productos diferentes a la vez.', 'warn');
              return;
            }
            line = {
              lineId: newRequestId(),
              productId: id,
              quantity: 0,
              name: product.name || product.label || '',
              ...(second ? { secondProductId: secondId, secondName: second.name || second.label } : {}),
              note,
            };
            draft.lines.push(line);
          }
          changeQuantity(line, 1);
        }
        function displayLineName(line, first) {
          const name = first?.name || line.name || line.productId;
          if (!line.secondProductId) return name;
          const second = allProducts().find((p) => productId(p) === line.secondProductId);
          return 'Mitad ' + name + ' / mitad ' + (second?.name || line.secondName || line.secondProductId);
        }
        let addedToastTimer;
        function showAddedToast(line) {
          const toast = el('addedToast');
          clearTimeout(addedToastTimer);
          toast.textContent = 'Agregaste 1 × ' + displayLineName(line, allProducts().find((p) => productId(p) === line.productId));
          toast.hidden = false;
          addedToastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
        }
        function changeQuantity(line, delta) {
          if (busy || pending()) return;
          const previous = line.quantity;
          line.quantity = Math.max(0, Math.min(99, line.quantity + delta));
          if (line.quantity === previous) return;
          if (line.quantity <= 0) draft.lines = draft.lines.filter((x) => x !== line);
          const emptyReview = !draft.lines.length && workView === 'review' && state?.waiterTableWorkflow;
          if (emptyReview) workView = 'catalog';
          if (!draft.lines.length) printChoice = 'ADDED';
          resumedTable = false;
          saveDraft();
          render();
          if (emptyReview) stageFocus(tableDetail ? 'catalogTitle' : 'tableTitle');
          if (delta > 0 && activeStage() !== 'review') showAddedToast(line);
          else el('addedToast').hidden = true;
        }
        function pending() {
          try {
            return JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
          } catch {
            return null;
          }
        }
        function readWatch() {
          try {
            return JSON.parse(localStorage.getItem(WATCH_KEY) || 'null');
          } catch {
            return null;
          }
        }
        function saveWatch(value) {
          try {
            if (value) localStorage.setItem(WATCH_KEY, JSON.stringify(value));
            else localStorage.removeItem(WATCH_KEY);
          } catch {
            setMsg(
              'appMessage',
              'No se pudo guardar el seguimiento de impresión. Consultá el estado antes de cerrar.',
              'warn',
            );
          }
        }
        // Negotiate on the existing RPC: an older desktop ignores menuProtocol
        // and still returns a complete menu. Never install a partial catalog.
        async function readSessionWithMenu(live, signal) {
          for (let attempt = 0; attempt < 2 && live(); attempt++) {
            const next = await rpc('waiter.getState', {menuProtocol: 2}, undefined, signal);
            if (!live()) return null;
            // Missing fields are not evidence of a different waiter or shift.
            if (typeof next?.waiter?.id !== 'string' || !next.waiter.id ||
                typeof next.cashSessionId !== 'string' || !next.cashSessionId)
              throw new Error('Caja no pudo comprobar el turno.');
            if (device?.waiterId && device.waiterId !== next.waiter?.id) { replaceTab(); return null; }
            if (device?.cashSessionId && device.cashSessionId !== next.cashSessionId) {
              endAccess('Cambió el turno de caja. Escaneá un QR nuevo para ingresar.'); return null;
            }
            const menu = next.menu;
            if (!menu?.version) return next; // Legacy desktop.
            if (!Number.isSafeInteger(menu.productCount) || menu.productCount < 0 || !Array.isArray(menu.products))
              throw new Error('Menú de caja inválido.');
            if (!offlineMode && state?.menu?.version === menu.version && state.waiter?.id === next.waiter?.id &&
                state.cashSessionId === next.cashSessionId && state.menu.products.length === menu.productCount) {
              // Keep the normalized search index too when only table/session data changed.
              if (menu.halfAndHalfEnabled === state.menu.halfAndHalfEnabled &&
                  JSON.stringify(menu.categories) === JSON.stringify(state.menu.categories)) next.menu = state.menu;
              else menu.products = state.menu.products;
              return next;
            }
            if (menu.products.length === menu.productCount) return next;
            const loaded = [];
            while (live()) {
              const chunk = await rpc('waiter.getMenuPage', {version: menu.version, offset: loaded.length}, undefined, signal);
              if (!live()) return null;
              if (chunk.version !== menu.version) break; // Restart from fresh session metadata, once.
              if (!Array.isArray(chunk.products) || !chunk.products.length || chunk.products.length > 1000 ||
                  loaded.length + chunk.products.length > menu.productCount) throw new Error('Página de menú inválida.');
              loaded.push(...chunk.products);
              if (chunk.nextOffset === null && loaded.length === menu.productCount) {
                menu.products = loaded;
                return next;
              }
              if (chunk.nextOffset !== loaded.length || loaded.length >= menu.productCount) throw new Error('Menú incompleto.');
            }
          }
          if (live()) throw new Error('El menú cambió mientras se cargaba.');
          return null;
        }
        function bindStorage() {
            const scope =
              encodeURIComponent(tenantId) +
              ':' +
              encodeURIComponent(terminalId) +
              ':' +
              encodeURIComponent(state.waiter?.id || 'unknown') +
              ':' +
              encodeURIComponent(state.cashSessionId || 'unknown');
            const previousKey = DRAFT_KEY;
            DRAFT_KEY = 'waiter:draft:v1:' + scope;
            // Pending batches outlive a cash-session change/re-pair, but never
            // cross waiter identities on a shared device.
            PENDING_KEY = 'waiter:pending:v1:' +
              encodeURIComponent(tenantId) + ':' +
              encodeURIComponent(terminalId) + ':' +
              encodeURIComponent(state.waiter?.id || 'unknown');
            pendingBase = PENDING_KEY;
            pendingPrefix = pendingBase + ':table:';
            // Migrate the older cash-session-scoped key once, without replacing
            // an existing pending request for this waiter.
            if (!safeGet(localStorage, PENDING_KEY)) {
              const legacyPendingKey = 'waiter:pending:v1:' + scope;
              const legacyPending = safeGet(localStorage, legacyPendingKey);
              if (legacyPending) {
                if (safeSet(localStorage, PENDING_KEY, legacyPending)) safeRemove(localStorage, legacyPendingKey);
                else { PENDING_KEY = pendingBase = legacyPendingKey; incident('storage'); }
              }
            }
            WATCH_KEY = 'waiter:watch:v1:' + scope;
            if (previousKey !== DRAFT_KEY || draftChangedElsewhere()) restoreDraft();
            else selectPendingKey(draft.tableId, !!pendingOverview);
        }
        async function refresh(signal) {
          const version = accessVersion;
          const live = () => !signal.aborted && version === accessVersion && !tabReplaced;
          try {
            const nextState = await readSessionWithMenu(live, signal);
            if (!nextState || !live()) return;
            if (deviceWasReplaced(nextState)) { replaceTab(); return; }
            state = nextState;
            el('collectionStale').hidden = true;
            safeRemove(sessionStorage, ENDED_KEY);
            checkingAccess = false;
            offlineMode = false; verifiedTurn = true;
            clearTimeout(offlineDeadline);
            const nextDevice = {...device, tenantId, terminalId, waiterId: state.waiter?.id, cashSessionId: state.cashSessionId,
              restored: device?.restored ?? (!token && !device?.generation),
              invitationHash: invitationHash || device?.invitationHash, generation: device?.generation || newRequestId()};
            device = nextDevice;
            const markerSaved = safeSet(localStorage, DEVICE_KEY, JSON.stringify(nextDevice));
            if (markerSaved) safeSet(sessionStorage, TAB_GENERATION, nextDevice.generation);
            void verifyTurnBackup();
            resumeDelay = 3000;
            serverClockAnchor = createServerClockAnchor(state?.serverNow, performance.now(), Date.now());
            bindStorage();
            if (markerSaved) rememberCatalog(state);
            tableDetail = null; tableError = ''; detailVersion++;
            markOnline();
            startHeartbeat();
            if (!markerSaved) setMsg('appMessage', 'El navegador no permite guardar datos. Habilitá el almacenamiento antes de confirmar pedidos.', 'warn');
            else if (!draftUnsaved) el('appMessage').hidden = true;
            render();
            const p = pending();
            if (state.waiterTableWorkflow && draft.tableId && !p) void loadTable();
            void syncParked();
            if (p && !busy && !p.queuedOffline) await checkPending();
            else if (readWatch()) await checkPrint();
          } catch (e) {
            if (!live()) return;
            const occupied = isBusyResponse(e);
            if (!state && networkFailure(e) && !accessEnded(e)) await restoreCatalog(live);
            if (!live()) return;
            if (httpUnauthorized(e)) incident('session');
            if (state && (networkFailure(e) || occupied)) {
              markUnavailable(e);
              render();
            }
            el('connection').textContent = occupied ? 'Caja ocupada' : 'Desconectado';
            el('connection').dataset.state = occupied ? 'retry' : 'offline';
            if (!state && e.sessionStatus === 'missing' && !token) { showMissingCredential(); return; }
            setMsg('appMessage', checkingAccess ? 'Estamos verificando tu acceso con caja. Conservamos tu pedido; no repitas el envío.'
              : occupied ? 'Caja está ocupada. Tu pedido sigue guardado y volveremos a consultar.' : 'Sin conexión con caja. Tu pedido sigue guardado. Vamos a reconectar.', 'warn');
            if (state?.waiterTableWorkflow && !checkingAccess && !el('networkNotice').hidden) el('appMessage').hidden = true;
            if (!challengeId && (token || device)) {
              if (!state) {
                el('pairing').hidden = false;
                el('pairForm').hidden = true; el('pairGuide').hidden = true;
                el('retrySession').hidden = false;
                setMsg('pairMessage', occupied ? 'Caja está ocupada. Vamos a reconectar sin pedirte otro QR.' : 'No pudimos conectar con caja. Tu vínculo se conserva; no necesitás otro QR.', 'warn');
              }
              scheduleResume();
            }
          }
        }
        // Prepare the return path BEFORE submitting. If even the 202 is
        // lost, the phone can retrieve only its own encrypted backup, not
        // another PIN response. No bearer, raw invitation or PIN goes to IDB.
        async function stageDelivery() {
          if (!crypto.subtle || !invitationHash) return;
          const raw = crypto.getRandomValues(new Uint8Array(32));
          try {
            const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
            const header = hex(raw);
            const id = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(header))));
            const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
            delivery = { id, key, invitationHash, tenantId, terminalId, until: Date.now() + 120000,
              generation: device?.generation || binding || null };
            await receiptStore(store => store.put(delivery, DELIVERY_KEY), DELIVERY_KEY);
            return header;
          } catch { delivery = null; }
          finally { raw.fill(0); }
        }
        function clearDelivery() {
          clearTimeout(pairRetry);
          const id = delivery?.id;
          delivery = null;
          if (id) void receiptStore((store, current) => {
            if (current?.id === id) store.delete(DELIVERY_KEY);
          }, DELIVERY_KEY);
        }
        const sameDeliveryDevice = d => !!d && !tabReplaced &&
          d.generation === (readDevice()?.generation || safeGet(localStorage, BINDING_KEY) || null);
        const deliveryCurrent = d => sameDeliveryDevice(d) && d.until > Date.now();
        async function readDelivery() {
          const d = delivery;
          const current = () => delivery === d && deliveryCurrent(d);
          for (let i = 0; i < 120 && current(); i++) {
            const reply = await request('/recovery/delivery', {
              method: 'POST', body: JSON.stringify({ id: d.id }),
            }, false);
            if (reply.status === 'pending') {
              await new Promise(resolve => setTimeout(resolve, 1000));
              continue;
            }
            if (reply.status === 'failed')
              throw Object.assign(new Error('pair'), {code: reply.error?.code || 'pair_failed', finished: true});
            if (!current() || reply.status !== 'completed' || reply.tenantId !== tenantId ||
                reply.terminalId !== terminalId || reply.invitationHash !== invitationHash)
              throw Object.assign(new Error('pair'), {code: 'session_changed'});
            const data = Uint8Array.from(atob(reply.sealed), c => c.charCodeAt(0));
            const plain = await crypto.subtle.decrypt({name:'AES-GCM', iv:data.slice(0,12)}, d.key, data.slice(12));
            const recovery = JSON.parse(new TextDecoder().decode(plain));
            const saved = { id: recovery.id, ticket: recovery.ticket, key: await importReceipt(recovery) };
            if (!await proveReceipt(saved, current, undefined, d.id)) throw new Error('request_interrupted');
            return { result: { sessionToken: '' }, recovery };
          }
          throw Object.assign(new Error('pair'), {code: d?.until <= Date.now() ? 'pairing_expired' : 'session_changed'});
        }
        async function readPairResult() {
          const expired = e => e.code === 'pairing_expired' || e.code === 'not_found';
          try {
            if (pairReceipt !== DELIVERY_KEY) {
              try { return await waitPair(pairReceipt); }
              catch (error) { if (!delivery || !expired(error)) throw error; }
            }
            return await readDelivery();
          } catch (error) {
            // Pickup expired, not necessarily the shift. A lost response body
            // can leave a valid HttpOnly cookie. Confirm it without renewing
            // the delivery, returning a bearer or submitting another PIN.
            if (!invitationHash || !expired(error)) throw error;
            let scope;
            try {
              scope = await request('/session', { headers: { 'X-Waiter-Invitation': invitationHash } }, false);
            } catch (lookupError) {
              if (accessEnded(lookupError)) throw error;
              throw lookupError;
            }
            if (scope?.invitationMatches !== true || scope.tenantId !== tenantId || scope.terminalId !== terminalId)
              throw error;
            return { result: { sessionToken: '' }, confirmedCookie: true };
          }
        }
        el('pairForm').onsubmit = e => { e.preventDefault(); void submitPair(); };
        async function submitPair() {
          if (!challengeId || pairPending || tabReplaced) return;
          clearTimeout(pairRetry);
          pairPending = true;
          el('pairSubmit').disabled = true; el('pin').disabled = true;
          el('pairSubmit').textContent = 'Verificando…';
          el('pairForm').setAttribute('aria-busy', 'true');
          setMsg('pairMessage', pairReceipt ? 'Consultando la respuesta de caja…' : 'Verificando tu PIN con caja…');
          try {
            if (!pairReceipt) {
              const deliveryKey = await stageDelivery();
              const queued = await request('/pair', {
                method: 'POST',
                headers: { 'X-Waiter-Recovery': 'v1', ...(deliveryKey ? { 'X-Waiter-Delivery': deliveryKey } : {}) },
                body: JSON.stringify({ tenantId, terminalId, challengeId, pin: el('pin').value }),
              });
              pairReceipt = queued.requestId;
              el('pin').value = '';
              if (queued.lookupKey) {
                challengeId = queued.lookupKey;
                safeSet(sessionStorage, PAIR_KEY, JSON.stringify({
                  requestId: pairReceipt, lookupKey: queued.lookupKey, tenantId, terminalId,
                  invitationHash, generation: device?.generation || binding || null, until: Date.now() + 120000,
                }));
              }
            }
            const { result, recovery, confirmedCookie } = await readPairResult();
            if (delivery && !(confirmedCookie ? sameDeliveryDevice(delivery) : deliveryCurrent(delivery)))
              throw Object.assign(new Error('pair'), {code: 'session_changed'});
            token = result.sessionToken;
            const pairedDevice = {tenantId, terminalId, invitationHash, generation: newRequestId()};
            device = pairedDevice;
            // On quota failure do not let the previous marker override the
            // newly accepted PIN. Keep a small separate fence in case the
            // previous IndexedDB proof could not be overwritten either.
            if (!safeSet(localStorage, DEVICE_KEY, JSON.stringify(pairedDevice)))
              safeRemove(localStorage, DEVICE_KEY);
            if (safeSet(localStorage, BINDING_KEY, pairedDevice.generation)) binding = pairedDevice.generation;
            safeSet(sessionStorage, 'waiter:tenant:v1', tenantId);
            safeSet(sessionStorage, 'waiter:terminal:v1', terminalId);
            safeSet(sessionStorage, TAB_GENERATION, pairedDevice.generation);
            if (token) safeSet(sessionStorage, TOKEN_KEY, token);
            else safeRemove(sessionStorage, TOKEN_KEY);
            safeRemove(sessionStorage, PAIR_KEY);
            safeRemove(sessionStorage, ENDED_KEY);
            safeRemove(localStorage, BACKUP_INVITE);
            if (await rememberReceipt(recovery, pairedDevice)) {
              pairedDevice.recoveryId = recovery.id;
              if (invitationHash) safeSet(localStorage, BACKUP_INVITE, invitationHash);
              if (readDevice()?.generation === pairedDevice.generation)
                safeSet(localStorage, DEVICE_KEY, JSON.stringify(pairedDevice));
            }
            clearDelivery();
            challengeId = ''; pairReceipt = '';
            el('pairForm').hidden = true; el('pairGuide').hidden = true;
            // The PIN has been accepted. From now on this is a normal, resumable
            // session read, even if the phone sleeps before the tables arrive.
            pairPending = false;
            await resume({ paired: true });
          } catch (err) {
            if (err.code === 'session_changed') {
              clearDelivery();
              safeRemove(sessionStorage, PAIR_KEY);
              replaceTab();
            } else if (err.finished || err.code === 'pairing_expired' || err.code === 'not_found' ||
                err.sessionStatus === 'ended' || err.code === 'invalid_recovery') {
              clearDelivery();
              safeRemove(sessionStorage, PAIR_KEY);
              challengeId = ''; pairReceipt = ''; el('pin').value = '';
              el('pairForm').hidden = true; el('pairGuide').hidden = true;
              setMsg('pairMessage', err.code === 'invalid_pin' ? 'PIN incorrecto. Pedí un QR nuevo en caja para volver a intentar.'
                : err.code === 'pairing_expired' ? 'El QR venció o ya fue usado. Pedí un QR nuevo en caja.'
                : 'Caja no confirmó el ingreso. Verificá tu PIN y pedí un QR nuevo en caja.', 'error');
            } else {
              // A proxy's 401/5xx is not a decision from the POS. Never
              // resubmit a PIN whose acknowledgement might have been lost.
              if (!pairReceipt && delivery && (networkFailure(err) || err.status === 401 || err.name === 'SyntaxError')) {
                pairReceipt = DELIVERY_KEY;
                el('pin').value = '';
              }
              if (!pairReceipt) clearDelivery();
              else if (delivery) pairRetry = setTimeout(retryInvitation, isBusyResponse(err) ? 30000 : 5000);
              el('pairForm').hidden = false;
              setMsg('pairMessage', pairReceipt ? 'No pudimos leer la respuesta de caja. Recuperá la conexión y tocá «Consultar estado»; no reenvíes el PIN.'
                : err.code === 'queue_full' ? 'Caja está ocupada. Esperá unos segundos y volvé a intentar con este QR.'
                : err.status === 429 ? 'Hay demasiados intentos. Esperá un momento antes de volver a intentar.'
                : 'No pudimos confirmar el envío del PIN. Comprobá la conexión y volvé a intentar.', 'warn');
            }
          } finally {
            pairPending = false;
            el('pairForm').removeAttribute('aria-busy');
            el('pin').disabled = !!pairReceipt; el('pairSubmit').disabled = false;
            el('pairSubmit').textContent = pairReceipt ? 'Consultar estado' : 'Vincular';
          }
        }
        function syncTableNumber() {
          const input = el('tableNumber');
          if (input.dataset.tableId === draft.tableId) return;
          input.dataset.tableId = draft.tableId;
          const selected = state?.tables?.find(t => String(t.id) === draft.tableId);
          input.value = selected?.number == null ? '' : String(selected.number);
          el('tableLookupMessage').hidden = true;
        }
        el('tableNumber').oninput = () => {
          el('tableLookupMessage').hidden = true;
          if (state?.waiterTableWorkflow) {
            if (el('tableNumber').value) tableFilter = 'all';
            renderTables();
          }
        };
        for (const filter of el('tableFilters').children) filter.onclick = () => {
          tableFilter = filter.dataset.filter;
          el('tableNumber').value = '';
          el('tableLookupMessage').hidden = true;
          renderTables();
        };
        el('tableLookup').onsubmit = (event) => {
          event.preventDefault();
          if (!state || el('table').disabled) return;
          const value = el('tableNumber').value.trim();
          if (!/^\d{1,4}$/.test(value) || Number(value) < 1) {
            setMsg('tableLookupMessage', 'Ingresá un número de mesa válido.', 'warn'); return;
          }
          const matches = (state.tables || []).filter(t => t.number != null && Number(t.number) === Number(value));
          if (matches.length !== 1) {
            setMsg('tableLookupMessage', matches.length ? 'Hay más de una mesa con ese número. Elegila por su nombre en la lista.'
              : 'No existe la mesa ' + Number(value) + '. Revisá el número o actualizá las mesas.', 'warn'); return;
          }
          el('table').value = String(matches[0].id);
          el('table').onchange();
          setMsg('tableLookupMessage', 'Mesa ' + matches[0].number + ' seleccionada.');
        };
        el('table').onchange = () => {
          if (!state) return;
          if (state.waiterTableWorkflow) return openTable(el('table').value);
          if (busy || pending()) return;
          draft.tableId = el('table').value;
          draft.expectedOrderId =
            (state.tables || []).find((t) => String(t.id) === draft.tableId)?.openOrderId ?? null;
          saveDraft();
          delete el('tableNumber').dataset.tableId;
          syncTableNumber();
        };
        function openTable(id) {
          if (!state || ((busy || pending()) && !pendingOverview) || activeStage() !== 'tables' || !id || draftUnsaved) return;
          if (draftChangedElsewhere()) { restoreDraft(); void loadTable(); return; }
          const tracked = pendingRecords().find(item => item.record.tableId === id);
          if (tracked) { viewPending(tracked.key); return; }
          if (pendingOverview) detachPending();
          switchDraft(id);
          el('printCard').hidden = true;
          void loadTable().then(() => {
            if (!state || draft.tableId !== id || document.querySelector('dialog[open]')) return;
            const stage = activeStage();
            if (stage === 'catalog' || stage === 'review') stageFocus(stage === 'catalog' ? 'catalogTitle' : 'draftTitle');
          });
          stageFocus('tableTitle');
        }
        el('retryDetail').onclick = el('retryTable').onclick = () => {
          if (busy || pending()) return;
          if (!state.tables?.some(t => String(t.id) === draft.tableId)) void resume();
          else void loadTable();
        };
        function showCatalog() {
          if (busy || pending() || !tableDetail) return;
          if (!readWatch() && !el('printStatus').matches('.warn, .error')) el('printCard').hidden = true;
          workView = 'catalog'; render(); stageFocus('catalogTitle');
        }
        el('addMore').onclick = showCatalog;
        el('keepTable').onclick = showCatalog;
        el('backToTables').onclick = goBack;
        // A new action can land under the same finger. Arm on release and
        // measure from the next paint opportunity, not the initial press.
        // Consume only the next nearby touch, never a keyboard or mouse click.
        const confirmationGuardMs = 800;
        function guardConfirmation(openers, confirmation) {
          let lastTouch = null;
          for (const opener of openers) el(opener).addEventListener('touchend', event => {
            const touch = event.changedTouches[0];
            if (!touch) return;
            const point = lastTouch = { x: touch.clientX, y: touch.clientY, at: performance.now() };
            requestAnimationFrame(() => {
              if (lastTouch === point && !document.hidden) point.at = performance.now();
            });
          }, { passive: true });
          el(confirmation).addEventListener('touchstart', event => {
            const touch = event.touches[0], previous = lastTouch;
            lastTouch = null;
            if (touch && previous && performance.now() - previous.at <= confirmationGuardMs &&
                Math.abs(touch.clientX - previous.x) <= 24 && Math.abs(touch.clientY - previous.y) <= 24) {
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          }, { passive: false });
        }
        guardConfirmation(['reviewOrder', 'scopeNone', 'scopeAdded', 'scopeFull'], 'confirmOnly');
        guardConfirmation(['reviewOrder', 'scopeNone', 'scopeAdded', 'scopeFull'], 'send');
        guardConfirmation(['reprint'], 'scopeSubmit');
        guardConfirmation(['splitReview', 'splitHistory'], 'splitConfirm');
        el('reviewOrder').onclick = showReview;
        function showReview() {
          if (busy || pending() || !draft.lines.length) return;
          workView = 'review'; render(); el('addedToast').hidden = true; stageFocus('draftTitle');
        };
        function goBack() {
          if (!state?.waiterTableWorkflow) return;
          const dialog = document.querySelector('dialog[open]');
          if (dialog) { dialog.close(); return; }
          const stage = activeStage();
          if (stage === 'tables') return;
          el('addedToast').hidden = true;
          if (stage === 'review' && !el('addMore').hidden) {
            showCatalog();
          } else if ((stage === 'catalog' || stage === 'review') && draft.lines.length) {
            parkDraft();
          } else {
            if (stage === 'status') {
              pendingOverview = true;
              tableFilter = 'all';
              el('tableNumber').value = '';
              el('tableLookupMessage').hidden = true;
            }
            else {
              if (busy || draftChangedElsewhere()) {
                if (!busy) { restoreDraft(); void loadTable(); }
                return;
              }
              switchDraft('');
              if (!readWatch() && !el('printStatus').matches('.warn, .error')) el('printCard').hidden = true;
            }
            render(); stageFocus('tablesTitle');
          }
        }
        el('stageBack').onclick = goBack;
        el('parkDraft').onclick = parkDraft;
        function parkDraft() {
          if (!state || busy || pending() || draftUnsaved || !draft.lines.length) return;
          if (draftChangedElsewhere()) {
            restoreDraft();
            void loadTable();
            return;
          }
          switchDraft('');
          render(); stageFocus('tablesTitle');
        };
        // One disposable back entry, never a snapshot of the order, PIN or QR.
        // Forward cannot replay an edit, confirmation or printing operation.
        let removingBackEntry = false;
        function syncBackNavigation() {
          if (!state?.waiterTableWorkflow || removingBackEntry || location.hash) return;
          const nested = activeStage() !== 'tables' || document.querySelector('dialog[open]');
          if (nested && !history.state?.waiterBack) {
            history.pushState({ waiterBack: true }, '');
          } else if (!nested && history.state?.waiterBack) {
            removingBackEntry = true;
            history.back();
          }
        }
        window.addEventListener('popstate', event => {
          if (location.hash || !state?.waiterTableWorkflow) return;
          if (!removingBackEntry && !event.state?.waiterBack) goBack();
          removingBackEntry = false;
          syncBackNavigation();
        });
        el('sessionDialog').addEventListener('close', syncBackNavigation);
        el('sessionMenuTrigger').onclick = () => {
          void verifyTurnBackup(true);
          el('sessionDialog').showModal();
          syncBackNavigation();
        };
        el('confirmOnly').onclick = () => sendBatch('NONE');
        el('queueOffline').onclick = () => {
          if (el('queueOffline').disabled || el('queueOffline').hidden || checkingAccess || !state || pending()) return;
          const mode = tableDetail?.localOnly ? (lastPrinter === false ? 'NONE' : lastPrinter ? printChoice : undefined)
            : tableDetail?.canPrint ? printChoice : 'NONE';
          const print = mode === 'NONE' ? 'Sin impresión.' : mode === 'FULL' ? 'Se imprimirá la comanda completa.' :
            mode === 'ADDED' ? 'Se imprimirá solo lo nuevo.' : 'Se aplicará la configuración de impresión de caja.';
          if (confirm('¿Enviar ' + (draft.tableName || 'este pedido') + ' automáticamente cuando vuelva la conexión? ' + print +
              ' Si llega demorado, caja tendrá que aprobarlo.')) void sendBatch(mode, true);
        };
        el('reprint').onclick = () => askPrint('copy');
        el('changePrint').onclick = () => askPrint('confirm');
        function askPrint(kind) {
          if (!tableDetail?.canPrint || pending() || busy || !boxReachable) return;
          const canPrintAdded = kind !== 'copy' || tableDetail.canPrintLast !== false;
          printIntent = { kind, tableId: draft.tableId, orderId: tableDetail.orderId, scope: kind === 'confirm' ? printChoice : canPrintAdded ? 'ADDED' : 'FULL' };
          el('printTableName').textContent = 'Impresión · ' + el('stageTable').textContent;
          el('scopeHint').textContent = kind === 'copy'
            ? 'Esta impresión usa los productos ya confirmados. No agrega productos a la mesa.'
            : 'Solo se agrega lo nuevo a la mesa. Elegí qué querés que salga en la comanda.';
          el('scopeAdded').disabled = !canPrintAdded;
          const added = draft.lines.reduce((n, l) => n + l.quantity, 0);
          const confirmed = tableDetail.items.reduce((n, item) => n + item.quantity, 0);
          const units = n => n + (n === 1 ? ' unidad' : ' unidades');
          el('addedPrintCount').textContent = kind === 'copy' ? 'Último envío confirmado' : units(added) + ' sin confirmar';
          el('fullPrintCount').textContent = units(confirmed + (kind === 'copy' ? 0 : added)) + ' en total';
          el('scopeSubmit').textContent = 'Imprimir comanda';
          el('scopeSubmit').hidden = kind !== 'copy';
          el('scopeNone').hidden = kind === 'copy';
          selectScope(printIntent.scope);
          el('printDialog').showModal();
        }
        function selectScope(scope) {
          if (!printIntent || (scope === 'ADDED' && el('scopeAdded').disabled)) return;
          printIntent.scope = scope;
          el('scopeAdded').setAttribute('aria-pressed', String(scope === 'ADDED'));
          el('scopeFull').setAttribute('aria-pressed', String(scope === 'FULL'));
          el('scopeNone').setAttribute('aria-pressed', String(scope === 'NONE'));
        }
        el('printDialog').onclose = () => { if (!el('printDialog').open) printIntent = null; };
        el('scopeCancel').onclick = () => el('printDialog').close();
        for (const [id, scope] of [['scopeFull','FULL'], ['scopeAdded','ADDED'], ['scopeNone','NONE']]) {
          el(id).onclick = () => {
            if (!printIntent) return;
            if (printIntent.kind === 'confirm') void chooseScope(scope);
            else if (scope !== 'NONE') selectScope(scope);
          };
        }
        el('scopeSubmit').onclick = () => { if (printIntent) void chooseScope(printIntent.scope); };
        async function chooseScope(scope) {
          const intent = printIntent;
          printIntent = null;
          el('printDialog').close();
          if (!intent || busy || pending() || !boxReachable || !tableDetail?.canPrint || draft.tableId !== intent.tableId || tableDetail.orderId !== intent.orderId) return;
          if (intent.kind === 'confirm') {
            if (activeStage() !== 'review' || (tableDetail.orderId || null) !== draft.expectedOrderId) return;
            printChoice = scope;
            render();
            return;
          }
          if (scope === 'NONE') return;
          const key = DRAFT_KEY + ':copy:' + intent.orderId + ':' + scope;
          const requestId = safeGet(sessionStorage, key) || newRequestId();
          if (!safeSet(sessionStorage, key, requestId)) {
            setMsg('appMessage', 'No se pudo guardar la solicitud de copia. No se imprimió.', 'error'); return;
          }
          busy = true; render();
          try {
            const result = await rpc('waiter.reprintTable', { tableId: intent.tableId, orderId: intent.orderId, requestId, scope }, requestId);
            safeRemove(sessionStorage, key);
            setMsg('printStatus', result?.status === 'FAILED' ? 'Falló la reimpresión. Consultá en caja.' : 'Solicitud de reimpresión recibida en caja.');
          } catch (err) {
            if (err.definitive) safeRemove(sessionStorage, key);
            setMsg('printStatus', isBusyResponse(err) ? 'Caja está ocupada. Comprobá la copia en caja antes de pedir otra.' : err.definitive ? 'No se pudo reimprimir. Revisá la comanda y la impresora en caja.' : 'No pudimos confirmar la reimpresión. Revisá en caja antes de intentar otra copia.', 'warn');
          } finally {
            busy = false; render(); revealOrderStatus();
          }
        }
        el('clearDraft').onclick = () => {
          if (busy || pending()) return;
          if (!draft.lines.length || confirm('¿Quitar los productos que todavía no enviaste?')) {
            draft = { tableId: draft.tableId, expectedOrderId: draft.expectedOrderId, lines: [] };
            workView = 'catalog'; printChoice = 'ADDED';
            saveDraft();
            render();
            if (state?.waiterTableWorkflow) stageFocus(activeStage() === 'catalog' ? 'catalogTitle' : activeStage() === 'tables' ? 'tablesTitle' : 'tableTitle');
          }
        };
        el('reconnect').onclick = reconnectNow;
        el('closeSession').onclick = () => el('sessionDialog').close();
        el('sessionRefresh').onclick = () => { el('sessionDialog').close(); reconnectNow(); };
        // A transport error says nothing about the durable order. Only query
        // its status automatically; a new submission always needs a human.
        function recoverPending(record, error) {
          if (state && (networkFailure(error) || isBusyResponse(error))) {
            markUnavailable(error, pending()?.requestId !== record.requestId);
            render();
          }
          if (!state || pending()?.requestId !== record.requestId) return;
          el('retryPending').hidden = true;
          showPending(isBusyResponse(error) ? 'Caja está ocupada' : 'Comprobando el envío',
            'Tu pedido está guardado. Consultaremos si llegó. No lo envíes de nuevo.');
          clearTimeout(pendingTimer);
          pendingTimer = setTimeout(() => {
            if (state && !document.hidden && verifiedTurn && !offlineMode && !busy && pending()?.requestId === record.requestId)
              void checkPending();
            else if (state && !document.hidden && !boxReachable) scheduleResume();
          }, retryDelay(error, pendingDelay));
          pendingDelay = Math.min(15000, pendingDelay * 2);
        }
        async function sendBatch(printMode, queueOffline = false, locked = false) {
          if (!state || checkingAccess || busy || pending() || !draft.lines.length) return;
          if (!locked && navigator.locks?.request) {
            const original = draft, version = accessVersion;
            try {
              await claimSlot(() => {
                if (draft === original && version === accessVersion && !deviceWasReplaced())
                  void sendBatch(printMode, queueOffline, true);
              });
            } catch {
              incident('storage');
              setMsg('appMessage', 'El navegador no pudo proteger el envío. No se envió el pedido.', 'error');
            }
            return;
          }
          if (queueOffline && (!state.waiterTableWorkflow || (boxReachable && !offlineMode && !tableDetail?.localOnly))) return;
          if (!queueOffline && (!verifiedTurn || offlineMode || tableDetail?.localOnly || !boxReachable)) return;
          if (state.waiterTableWorkflow && draftChangedElsewhere()) {
            restoreDraft();
            setMsg('appMessage', 'El pedido cambió en otra pestaña. Revisalo antes de confirmar.', 'warn');
            void loadTable();
            return;
          }
          if (state.waiterTableWorkflow && (activeStage() !== 'review' || !tableDetail ||
              tableDetail.tableId !== draft.tableId || (tableDetail.orderId || null) !== draft.expectedOrderId ||
              (!queueOffline && (!['NONE','FULL','ADDED'].includes(printMode) || (printMode !== 'NONE' && !tableDetail.canPrint))))) return;
          if (
            draft.lines.some(
              (x) => x.quantity < 1 || x.quantity > 99 || String(x.note || '').length > 300,
            ) ||
            draft.lines.length > 80
          )
            return;
          selectPendingKey(draft.tableId);
          if (pending() || safeGet(localStorage, PENDING_KEY)) { render(); return; }
          busy = true;
          const record = {
            requestId: newRequestId(),
            ...(queueOffline ? { queuedOffline: true, queuedGeneration: device?.generation, menuVersion: state.menu?.version } : {}),
            ...(printMode ? { printMode } : {}),
            // Immutable across retries; the DB uses this to quarantine delayed sends.
            submittedAt: estimateServerTimestamp(serverClockAnchor, performance.now(), Date.now()),
            tableId: draft.tableId,
            expectedOrderId: draft.expectedOrderId ?? null,
            expectedCashSessionId: state.cashSessionId ?? null,
            lines: draft.lines.map(({ lineId, productId, secondProductId, quantity, note }) => ({
              lineId, productId, ...(secondProductId ? { secondProductId } : {}), quantity, note,
            })),
          };
          try {
            if (draftUnsaved && !saveDraft()) throw new Error('draft_not_saved');
            localStorage.setItem(PENDING_KEY, JSON.stringify(record));
          } catch {
            busy = false;
            incident('storage');
            setMsg('appMessage', 'No pudimos guardar el pedido. No se envió; mantené esta pantalla abierta.', 'error');
            render();
            return;
          }
          if (queueOffline) {
            busy = false;
            describePending(record); render(); revealOrderStatus();
            scheduleResume();
            return;
          }
          activeSend = record.requestId;
          showPending('Enviando pedido…', 'Podés volver a Mesas. No vuelvas a cargar los productos.');
          el('retryPending').hidden = true;
          render();
          try {
            await submit(record);
          } catch (err) {
            if (err.definitive)
              batchReply(record, { requestId: record.requestId, status: 'rejected', error: err.message });
            else recoverPending(record, err);
          } finally {
            if (activeSend === record.requestId) {
              activeSend = ''; busy = false;
              render();
              if (!pendingOverview) revealOrderStatus();
            }
          }
        }
        async function submit(record) {
          const d = await rpc(
            'waiter.submitBatch',
            {
              requestId: record.requestId,
              tableId: record.tableId,
              expectedOrderId: record.expectedOrderId,
              expectedCashSessionId: record.expectedCashSessionId ?? null,
              submittedAt: record.submittedAt,
              ...(record.printMode ? { printMode: record.printMode } : {}),
              lines: record.lines,
            },
            record.requestId,
          );
          batchReply(record, d);
        }
        function applyAccepted(record, d) {
          const sameCashSession =
            record.expectedCashSessionId != null &&
            String(record.expectedCashSessionId) === String(state?.cashSessionId || '');
          const accepted = new Set(
            (Array.isArray(d.acceptedLineIds)
              ? d.acceptedLineIds
              : record.lines.map((x) => x.lineId)
            ).map(String),
          );
          draft.lines = draft.lines.filter((x) => !accepted.has(String(x.lineId)));
          if (sameCashSession && d.orderId) {
            const table = (state.tables || []).find((t) => String(t.id) === String(record.tableId));
            if (table) { table.openOrderId = d.orderId; if (state.waiterTableWorkflow) table.servedByMe = true; }
            if (String(draft.tableId) === String(record.tableId)) draft.expectedOrderId = d.orderId;
          }
          // Never expose an old saved copy for resubmission after a storage
          // failure. Keep the receipt locked until we can persist its effect.
          if (saveDraft() === false) {
            showPending('Pedido recibido', 'No se pudo actualizar el borrador. Liberá espacio y consultá el estado. No lo vuelvas a enviar.');
            el('retryPending').hidden = true;
            render();
            return;
          }
          safeRemove(localStorage, PENDING_KEY);
          el('pendingCard').hidden = true;
          el('retryPending').hidden = true;
          const s = String(d.status || d.printStatus || '').toLowerCase();
          if (s === 'printed') {
            saveWatch(null);
            setMsg('printStatus', sameCashSession
              ? 'Comanda enviada a la impresora'
              : 'El pedido del turno anterior ya fue confirmado.', sameCashSession ? '' : 'warn');
          } else if (s === 'failed') {
            saveWatch(null);
            setMsg('printStatus', sameCashSession
              ? 'Pedido recibido. Avisá en caja: falló la impresión. No lo vuelvas a enviar.'
              : 'El pedido del turno anterior fue recibido. Avisá en caja: falló la impresión.', 'warn');
          } else if (s === 'recorded') {
            saveWatch(null);
            setMsg('printStatus', 'Pedido registrado en la mesa, sin impresión.');
          } else {
            saveWatch({
              requestId: record.requestId,
              tableId: record.tableId,
              orderId: d.orderId,
              printJobId: d.printJobId,
            });
            setMsg('printStatus', sameCashSession
              ? 'Pedido recibido. Preparando la comanda…'
              : 'Pedido del turno anterior recibido. Preparando la comanda…', '');
            schedulePrintCheck();
          }
          if (sameCashSession && state?.waiterTableWorkflow && !pendingOverview) {
            workView = draft.lines.length ? 'review' : 'done';
            printChoice = 'ADDED'; resumedTable = false;
            el('productSearch').value = '';
            el('catalogHistory').open = false;
            const current = d.orderId && d.table?.orderId === d.orderId &&
              d.table.tableId === draft.tableId && d.table.tableId === record.tableId &&
              Array.isArray(d.table.items);
            void loadTable(current ? d.table : null);
          } else render();
        }
        function updateBatch(d) {
          const record = pending();
          if (!record || d.requestId !== record.requestId) return;
          const status = String(d.status || d.printStatus || '').toLowerCase();
          oldShiftNotFoundId = '';
          oldShiftNotFoundSessionId = '';
          el('closeOldPending').hidden = true;
          if (status === 'pending_review') {
            showPending('Pedido pendiente de revisión', 'Avisá en caja para que revisen el pedido. Todavía no se envió a cocina.');
            el('retryPending').hidden = true;
            render();
            return;
          }
          if (status === 'not_found') {
            const sameCashSession =
              String(record.expectedCashSessionId || '') === String(state?.cashSessionId || '');
            showPending(sameCashSession ? 'El pedido no llegó' : 'Revisá el pedido anterior', sameCashSession
              ? 'Podés volver a intentar este envío. No agregues los productos de nuevo.'
              : 'Es de un turno anterior. No lo reenvíes: consultá en caja.');
            el('retryPending').hidden = !sameCashSession;
            el('closeOldPending').hidden = sameCashSession || !record.expectedCashSessionId;
            if (!sameCashSession && record.expectedCashSessionId) {
              oldShiftNotFoundId = record.requestId;
              oldShiftNotFoundSessionId = String(state?.cashSessionId || '');
            }
            render();
            return;
          }
          const hasAcceptance = Array.isArray(d.acceptedLineIds) && d.acceptedLineIds.length > 0;
          if (
            hasAcceptance ||
            ['accepted', 'recorded', 'printed', 'printing', 'queued', 'recovering', 'receiving', 'failed'].includes(
              status,
            )
          ) {
            applyAccepted(record, d);
          } else if (status === 'rejected' || d.rejected === true) {
            el('pendingCard').hidden = true;
            el('retryPending').hidden = true;
            setMsg(
              'printStatus',
              'El pedido no se agregó. Revisalo con caja antes de enviarlo otra vez.',
              'error',
            );
            safeRemove(localStorage, PENDING_KEY);
            el('printCard').hidden = false;
            render();
          } else {
            showPending('Comprobá si llegó', 'Todavía no pudimos confirmar el pedido. Tocá «Ver estado»; no lo envíes de nuevo.');
            el('retryPending').hidden = true;
            render();
          }
        }
        function closeOldPending() {
          const record = pending();
          if (
            !record ||
            !state ||
            !oldShiftNotFoundId ||
            !oldShiftNotFoundSessionId ||
            record.requestId !== oldShiftNotFoundId ||
            record.expectedCashSessionId == null ||
            String(record.expectedCashSessionId) === String(state.cashSessionId || '') ||
            String(state.cashSessionId || '') !== oldShiftNotFoundSessionId
          ) return;
          const sessionId = String(state.cashSessionId || '');
          if (!confirm(
            '¿Verificaste con caja que el pedido anterior no llegó? Quitar este aviso no cancela un pedido recibido.'
          )) return;
          const current = pending();
          if (
            !current ||
            current.requestId !== record.requestId ||
            current.requestId !== oldShiftNotFoundId ||
            !state ||
            String(state.cashSessionId || '') !== sessionId ||
            sessionId !== oldShiftNotFoundSessionId ||
            String(current.expectedCashSessionId || '') === sessionId
          ) return;
          safeRemove(localStorage, PENDING_KEY);
          oldShiftNotFoundId = '';
          oldShiftNotFoundSessionId = '';
          el('pendingCard').hidden = true;
          el('closeOldPending').hidden = true;
          setMsg(
            'printStatus',
            'Aviso anterior quitado. Los pedidos recibidos no se cancelaron.',
            'warn',
          );
          render();
        }
        async function checkPrint() {
          const w = readWatch();
          if (!w) return;
          try {
            const d = await rpc('waiter.getBatch', { requestId: w.requestId });
            if (!state || readWatch()?.requestId !== w.requestId) return;
            const status = String(d.status || '').toLowerCase();
            setMsg(
              'printStatus',
              status === 'printed'
                ? 'Comanda enviada a la impresora'
                : status === 'recorded'
                  ? 'Pedido registrado en la mesa, sin impresión.'
                : status === 'failed'
                  ? 'Pedido recibido. Avisá en caja: falló la impresión. No lo vuelvas a enviar.'
                  : 'Pedido recibido. Preparando la comanda…',
              status === 'failed' ? 'warn' : '',
            );
            if (status === 'printed' || status === 'failed' || status === 'recorded') {
              if (status === 'printed' && tableDetail && w.orderId === tableDetail.orderId) {
                tableDetail.hasPrinted = true;
                el('reprint').textContent = 'Reimprimir comanda';
              }
              saveWatch(null);
              if (watchTimer) {
                clearTimeout(watchTimer);
                watchTimer = null;
              }
            } else schedulePrintCheck();
          } catch (error) {
            if (!state || readWatch()?.requestId !== w.requestId) return;
            setMsg(
              'printStatus',
              isBusyResponse(error) ? 'Pedido recibido. Caja está ocupada; vamos a comprobar la impresión.' :
                'Pedido recibido. Volveremos a comprobar la impresión. No lo envíes de nuevo.',
              'warn',
            );
            schedulePrintCheck();
          }
        }
        function schedulePrintCheck() {
          if (watchTimer) clearTimeout(watchTimer);
          if (state && readWatch()) watchTimer = setTimeout(checkPrint, 5000);
        }
        async function checkPending(reveal = false) {
          const p = pending();
          if (!p || checkingPending || busy) return;
          if (p.queuedOffline) {
            describePending(p);
            if (verifiedTurn && boxReachable) void syncParked();
            else reconnectNow();
            return;
          }
          activeCheck = p.requestId;
          clearTimeout(pendingTimer);
          checkingPending = true;
          oldShiftNotFoundId = '';
          showPending('Consultando pedido…', 'Esperá un momento.');
          el('retryPending').hidden = true;
          el('closeOldPending').hidden = true;
          render();
          if (reveal) revealOrderStatus();
          try {
            const d = await rpc('waiter.getBatch', { requestId: p.requestId });
            if (d?.requestId === p.requestId) markOnline();
            pendingDelay = 1200;
            batchReply(p, d);
          } catch (err) {
            if (activeCheck !== p.requestId) return;
            if (String(err.message).toLowerCase().includes('not_found')) {
              // An RPC/relay error is not authoritative proof the durable POS
              // lacks this request; only a successful getBatch result unlocks closure.
              showPending('No pudimos comprobarlo', 'El pedido sigue guardado. Volvé a consultar; no lo envíes de nuevo.');
              return;
            }
            el('closeOldPending').hidden = true;
            recoverPending(p, err);
          } finally {
            if (activeCheck === p.requestId) {
              activeCheck = ''; checkingPending = false;
              render();
              if (reveal) revealOrderStatus();
            }
          }
        }
        el('checkPending').onclick = () => checkPending(true);
        el('undoOffline').onclick = async () => {
          const record = pending(), key = PENDING_KEY;
          if (!record?.queuedOffline || record.expectedCashSessionId !== state?.cashSessionId ||
              !confirm('¿Volver a borrador? El pedido no se enviará al reconectar.')) return;
          await claimSlot(() => {
            if (!state || pending()?.requestId !== record.requestId || !pending()?.queuedOffline) return;
            cancelQueued(key, record, 'Se canceló el envío automático. El borrador sigue guardado.');
          });
        };
        el('closeOldPending').onclick = closeOldPending;
        el('retryPending').onclick = async () => {
          const p = pending();
          if (!p || busy || checkingPending || !state || el('retryPending').hidden || p.queuedOffline) return;
          if (checkingAccess || !boxReachable || !verifiedTurn || offlineMode) { reconnectNow(); return; }
          const version = accessVersion;
          checkingPending = true;
          activeCheck = p.requestId;
          clearTimeout(pendingTimer);
          el('retryPending').disabled = true;
          render();
          try {
            // The relay queue is short-lived. Always ask the durable POS first;
            // an expired transport request does not mean the batch was lost.
            const current = await rpc('waiter.getBatch', { requestId: p.requestId });
            if (version !== accessVersion || !state || pending()?.requestId !== p.requestId) return;
            if (current?.requestId !== p.requestId) throw new Error('unverified_batch');
            if (String(current.status || '').toLowerCase() !== 'not_found') {
              updateBatch(current);
              return;
            }
            if (
              String(p.expectedCashSessionId || '') !== String(state?.cashSessionId || '')
            ) {
              updateBatch(current);
              return;
            }
            try {
              await submit(p);
            } catch (err) {
              if (!err.definitive) throw err;
              updateBatch({ requestId: p.requestId, status: 'rejected', error: err.message });
            }
          } catch (err) {
            // A failed query is not proof that the original submission failed.
            recoverPending(p, err);
          } finally {
            if (activeCheck === p.requestId) {
              activeCheck = ''; checkingPending = false;
              el('retryPending').disabled = false;
              render();
            }
            revealOrderStatus();
          }
        };
        el('logout').onclick = async () => {
          if (!confirm('¿Desvincular este dispositivo? Necesitarás un nuevo QR para ingresar.')) return;
          el('sessionDialog').close();
          try {
            await rpc('waiter.revoke');
          } catch (e) {
            if (!accessEnded(e) || e.sessionStatus === 'missing') {
              setMsg('appMessage', 'No se confirmó la desvinculación. Reintentá con conexión o revocá el acceso desde caja.', 'warn');
              return;
            }
          }
          endAccess('Dispositivo desvinculado. Escaneá un QR nuevo para volver a ingresar.');
        };
        let resumeRead = null, resumeTimer = null, resumeDelay = 3000;
        function cancelResumeTimer() {
          clearTimeout(resumeTimer);
          resumeTimer = null;
        }
        function suspendSessionRead() {
          clearTimeout(heartbeatTimer);
          heartbeatRead?.abort(); heartbeatRead = null;
          cancelResumeTimer();
          clearTimeout(tableTimer); clearTimeout(pendingTimer);
          // Never abort or replay a pairing, order, print or revoke on wake.
          resumeRead?.abort();
          resumeRead = null;
        }
        function scheduleResume() {
          // Repeated table/receipt errors must not push the first check further away.
          if (resumeTimer === null && !document.hidden && canResume()) {
            resumeTimer = setTimeout(() => {
              resumeTimer = null;
              void resume();
            }, resumeDelay);
            resumeDelay = Math.min(30000, resumeDelay * 2);
          }
        }
        async function resume({ paired = false, checkedDelivery = false } = {}) {
          if (resumeRead || !canResume() || endedInAnotherTab()) return;
          cancelResumeTimer();
          // A blocked store at launch says nothing about whether an approved
          // pairing is waiting. Retry it on manual, timed and network resumes.
          if (!checkedDelivery && !paired && !state && checkDelivery) return start();
          const read = new AbortController();
          resumeRead = read;
          if (state && !boxReachable) {
            el('connection').textContent = 'Reconectando';
            el('connection').dataset.state = 'retry';
          }
          if (!state) {
            el('connection').textContent = 'Reconectando';
            el('pairTitle').textContent = 'Recuperando tu sesión';
            el('pairForm').hidden = true; el('pairGuide').hidden = true;
            el('retrySession').hidden = true;
            setMsg('pairMessage', paired ? 'PIN aceptado. Cargando tus mesas…' : 'Reconectando con caja…');
          }
          try {
            // A reload can retain the authenticated tab but lose the device
            // marker. Keep its generation instead of orphaning a valid proof.
            if (token && !device && tabGeneration) {
              const saved = await receiptStore();
              if (read.signal.aborted || tabReplaced) return;
              device = { generation: tabGeneration, restored: true,
                recoveryId: saved?.generation === tabGeneration ? saved.id : undefined };
            }
            if (!token && !device) {
              const version = accessVersion;
              try {
                if (!await recoverCookieSession(version, read.signal)) return;
              } catch {
                if (!read.signal.aborted && version === accessVersion) {
                  el('retrySession').hidden = false;
                  setMsg('pairMessage', 'No pudimos comprobar el acceso. Reintentá la conexión con caja.', 'warn');
                  scheduleResume();
                }
                return;
              }
            }
            await refresh(read.signal);
          } finally {
            if (resumeRead === read) {
              resumeRead = null;
              // A retry timer may have fired while a pending receipt was
              // still being checked. Don't strand the phone until a tap.
              if (state && (checkingAccess || !boxReachable)) scheduleResume();
            }
          }
        }
        let collectionRead = false;
        async function refreshTableCollections() {
          if (document.hidden || !state?.waiterTableWorkflow || !collectionEnabled(state) || draft.tableId || busy || pending() ||
              !boxReachable || checkingAccess || resumeRead || collectionRead || tabReplaced) return;
          const current = state, version = accessVersion;
          collectionRead = true;
          try {
            const next = await rpc('waiter.getState', { menuProtocol: 2, tablesOnly: true });
            if (state !== current || version !== accessVersion || draft.tableId || busy || pending() ||
                next?.waiter?.id !== current.waiter?.id || next?.cashSessionId !== current.cashSessionId ||
                !Array.isArray(next.tables)) return;
            state = { ...current, tables: next.tables, collectionTracking: next.collectionTracking };
            el('collectionStale').hidden = true;
            serverClockAnchor = createServerClockAnchor(next.serverNow, performance.now(), Date.now()) || serverClockAnchor;
            // Also refresh the underlying selector if the cashier added a new table.
            render();
          } catch (error) {
            // Background reads must not replace the current screen or replay any action.
            if (state === current && version === accessVersion) {
              el('collectionStale').hidden = false;
              if (networkFailure(error) || isBusyResponse(error)) { markUnavailable(error); render(); }
            }
          } finally {
            collectionRead = false;
            // A partial tables response cannot unlock writes after a missing
            // credential. Ask for a full session even if the retry succeeded.
            if (checkingAccess && version === accessVersion) scheduleResume();
          }
        }
        setInterval(() => { updateCollectionClocks(); void refreshTableCollections(); }, 15000);
        function reconnectNow() {
          if (!canResume() || document.hidden) return;
          // A manual refresh or network handoff must not wait on the old connection.
          resumeRead?.abort();
          resumeRead = null;
          resumeDelay = 3000;
          void resume();
        }
        el('retrySession').onclick = () => challengeId ? void start() : reconnectNow();
        window.addEventListener('offline', () => {
          suspendSessionRead();
          if (!canResume()) { boxReachable = false; return; }
          markUnavailable({ code: 'offline' });
          // Some phones miss the matching online event after sleep or a Wi-Fi handoff.
          scheduleResume();
          el('connection').textContent = 'Sin conexión';
          el('connection').dataset.state = 'offline';
          if (!state) {
            el('retrySession').hidden = false;
            setMsg('pairMessage', 'Sin conexión. Vamos a volver a comprobar tu sesión con caja.', 'warn');
            return;
          }
          if (el('printDialog').open) el('printDialog').close();
          setMsg('appMessage', pending() ? 'Sin conexión. Consultá el estado cuando vuelva la conexión; no repitas el envío.' :
            'Sin conexión. Conservá el borrador y esperá a recuperar la conexión para confirmar.', 'warn');
          if (state.waiterTableWorkflow && !pending()) el('appMessage').hidden = true;
          render();
        });
        let invitationRetry = null;
        function retryInvitation() {
          if (booting || tabReplaced) return;
          if (pairReceipt && !pairPending && !document.hidden) { void submitPair(); return; }
          if (invitationRetry !== null && challengeId && !pairPending && !document.hidden && !el('pin').value) void start();
        }
        window.addEventListener('online', () => { if (challengeId) retryInvitation(); else reconnectNow(); });
        window.addEventListener('pagehide', suspendSessionRead);
        function resumeVisible() {
          if (challengeId) retryInvitation();
          else void resume();
        }
        window.addEventListener('pageshow', e => { if (e.persisted) resumeVisible(); });
        document.addEventListener('visibilitychange', () => { if (document.hidden) suspendSessionRead(); else resumeVisible(); });
        async function start() {
          if (booting || tabReplaced || pairPending) return;
          if (checkDelivery) {
            booting = true;
            try { await checkPendingDelivery(); }
            finally { booting = false; }
            if (tabReplaced || pairPending) return;
          }
          if (challengeId) {
            clearTimeout(invitationRetry);
            invitationRetry = null;
            if (pairReceipt) {
              el('pairForm').hidden = true; el('pairGuide').hidden = true;
              return submitPair();
            }
            // Invitations are per waiter, not per terminal. Remember only a digest
            // of the consumed invitation; a different QR still needs its own PIN.
            if (crypto.subtle && !invitationHash) {
              const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(challengeId));
              invitationHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
            }
            let sameInvitation = invitationHash && device?.invitationHash === invitationHash &&
              device.tenantId === tenantId && device.terminalId === terminalId;
            if (invitationHash && !device?.invitationHash) {
              // A mobile browser can evict JS storage but retain the HttpOnly cookie.
              // Never infer the waiter from the terminal alone or send the raw QR.
              el('retrySession').hidden = true;
              el('pairForm').hidden = true;
              try {
                const live = () => !!challengeId && !pairPending && !tabReplaced;
                // History can reopen the consumed URL instead of /waiter.
                // A valid backup alone must never accept a different QR.
                const scope = await discoverScope(live, undefined, invitationHash);
                if (!live()) return;
                sameInvitation = scope.invitationMatches === true && scope.tenantId === tenantId && scope.terminalId === terminalId;
                if (sameInvitation) {
                  await attachReceipt(scope, live);
                  if (tabReplaced || !challengeId || pairPending) return;
                  device = { ...device, tenantId, terminalId, invitationHash, cashSessionId: scope.cashSessionId };
                }
              } catch (error) {
                if (tabReplaced || pairPending || !challengeId) return;
                if (!accessEnded(error) && !['invalid_recovery', 'session_changed', 'forbidden', 'bad_request'].includes(error.code)) {
                  // An incomplete reply or a proxy's HTTP error cannot tell
                  // us this QR is new. Never retry the PIN or pairing.
                  el('connection').textContent = 'Reconectando';
                  el('retrySession').hidden = false;
                  setMsg('pairMessage', 'Vamos a comprobar tu acceso cuando vuelva la conexión. No hace falta otro QR.', 'warn');
                  if (error.message === 'backup_temporarily_unavailable') {
                    // Never reveal the PIN on a consumed QR just because
                    // the database is slow. Older relays omit this hint.
                    checkDelivery = true;
                    storageWaitSince ??= performance.now();
                    if (error.invitationFresh !== false && safeGet(localStorage, BACKUP_INVITE) !== invitationHash &&
                        performance.now() - storageWaitSince >= 2500) {
                      el('pairForm').hidden = false;
                      setMsg('pairMessage', 'No podemos leer el respaldo del teléfono. Si ya ingresaste, reintentá la conexión. Para una vinculación nueva, ingresá tu PIN.', 'warn');
                    }
                  }
                  invitationRetry = setTimeout(retryInvitation, resumeDelay);
                  resumeDelay = Math.min(30000, resumeDelay * 2);
                  return;
                }
                if (!accessEnded(error)) {
                  el('retrySession').hidden = false;
                  setMsg('pairMessage', 'Si ya te vinculaste, reintentá la conexión antes de ingresar el PIN.', 'warn');
                }
              }
            }
            if (sameInvitation) {
              challengeId = '';
            } else {
              // Just viewing another invitation must not discard a still-valid tab.
              el('connection').textContent = 'Sin vincular';
              token = '';
              el('pairGuide').hidden = !!inStandalone; el('pairForm').hidden = false;
              return;
            }
          }
          await resume({ checkedDelivery: true });
        }
        async function checkPendingDelivery() {
          // sessionStorage covers reloads; IDB also survives a closed tab.
          // A different QR must always go through its own PIN.
          const d = await receiptStore(undefined, DELIVERY_KEY, inaccessible);
          if (d === inaccessible || tabReplaced || pairPending) return;
          checkDelivery = false;
          if (d?.key?.extractable === false && deliveryCurrent(d)) {
            if (challengeId && !pairReceipt && crypto.subtle) {
              const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(challengeId));
              invitationHash = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
            }
            if (!challengeId || (d.invitationHash === invitationHash && d.tenantId === tenantId && d.terminalId === terminalId)) {
              delivery = d;
              tenantId = d.tenantId; terminalId = d.terminalId;
              invitationHash = d.invitationHash; token = '';
              if (!pairReceipt) { pairReceipt = DELIVERY_KEY; challengeId = d.id; }
            }
          } else if (d && d.until <= Date.now()) {
            delivery = d; clearDelivery();
          }
        }
        void start();
      })();
      ${waiterPwaScript}
    </script>
  </body>
</html>`;
