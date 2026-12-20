import { sharedThemeCss } from '@gastronomy/ui/theme';
import { waiterRedesignCss } from './waiter-redesign-style.ts';

/** Mobile-first companion UI. Resumable access uses an HttpOnly cookie; the
 * browser never writes a PIN or bearer token to localStorage. */
export const waiterHtml = String.raw`<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
    <meta name="color-scheme" content="light" />
    <title>Comandas</title>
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
        <p class="muted" id="pairGuide" hidden>Ingresá el PIN que te dieron en caja.</p>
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
      </section>
      <section id="app" hidden>
        <div id="appMessage" class="status" role="status" tabindex="-1" hidden></div>
        <div id="tableChooser" class="card">
          <div class="stage-heading"><p class="eyebrow">Modo mozo</p><h2 tabindex="-1" id="tablesTitle">Mesas</h2><p class="muted" id="tablesHint">Elegí la mesa que vas a atender.</p></div>
          <button type="button" id="resumePending" hidden>Ver seguimiento</button>
          <section id="savedDrafts" aria-labelledby="draftsTitle" hidden>
            <h3 id="draftsTitle">Borradores sin enviar</h3>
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
          <div id="legacyTables"><div class="row split"><label class="muted" for="table">Mesa</label><span class="help-wrap"><button class="help-trigger" type="button" aria-label="Ayuda para elegir mesa" aria-expanded="false" aria-controls="help-table">?</button><span class="help-popover" id="help-table" role="tooltip" hidden>Elegí la mesa antes de agregar productos. El pedido se prepara para esa mesa.</span></span></div>
          <select id="table"></select>
          </div>
          <section id="myTablesSection" aria-labelledby="myTablesTitle" hidden>
            <h3 id="myTablesTitle">Mis mesas <span class="count" id="myTablesCount"></span></h3>
            <div id="myTables"></div>
          </section>
          <section id="otherTablesSection" aria-labelledby="otherTablesTitle" hidden><h3 id="otherTablesTitle">Otras mesas <span class="count" id="otherTablesCount"></span></h3><div id="otherTables"></div></section>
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
          </div>
        </div>
        <div class="card" id="tableCard" hidden>
          <div class="stage-heading"><p class="eyebrow">Detalle de mesa</p><h2 id="tableTitle" tabindex="-1">Detalle de mesa</h2></div>
          <button id="resumeDraft" type="button" class="secondary" hidden>Retomar borrador</button>
          <p class="muted" id="tableCount" role="status"></p>
          <button id="retryDetail" type="button" class="secondary" hidden>Actualizar mesa</button>
          <ul id="tableSummary"></ul>
          <button id="openMenu" type="button">Agregar productos</button>
          <button id="reprint" class="secondary" type="button" hidden>Reimprimir comanda</button>
        </div>
        <div class="card" id="menuCard">
          <div class="row split"><div class="stage-heading"><p class="eyebrow">Toma de pedido</p><h2 id="catalogTitle" tabindex="-1">Carta</h2></div><span class="help-wrap"><button class="help-trigger" type="button" aria-label="Ayuda sobre el menú" aria-expanded="false" aria-controls="help-menu">?</button><span class="help-popover" id="help-menu" role="tooltip" hidden>Buscá por nombre en toda la carta o elegí una categoría. Usá + para sumar el producto al pedido.</span></span></div>
          <div class="row menu-search" id="catalogSearch" role="search" hidden>
            <input type="search" id="productSearch" aria-label="Buscar productos" placeholder="Buscar en toda la carta" autocomplete="off" />
            <button type="button" class="secondary" id="clearSearch" hidden>Limpiar</button>
          </div>
          <div id="categories" class="categories"></div>
          <div id="products"></div>
          <p id="productRange" class="muted" aria-live="polite"></p>
          <button type="button" class="secondary" id="showMoreProducts" hidden>Mostrar más</button>
          <p id="noResults" class="muted" role="status" hidden>No se encontraron productos.</p>
        </div>
        <div class="card" id="draftCard">
          <div class="stage-heading"><p class="eyebrow">Comanda</p><h2 id="draftTitle" tabindex="-1">Para enviar</h2></div>
          <p id="reviewNotice" class="status warn" role="status" hidden></p>
          <button id="retryTable" type="button" class="secondary" hidden>Actualizar mesa</button>
          <div id="draftLegend" class="row split" hidden><strong>Por confirmar</strong><span id="draftUnits" class="count"></span></div>
          <div id="draft"><p class="muted">Elegí los productos del pedido.</p></div>
          <button id="clearDraft" class="secondary" type="button">Vaciar borrador</button>
          <details id="reviewHistory" open hidden><summary>Ya confirmado <span id="historyCount"></span></summary><ul id="historyItems"></ul></details>
        </div>
        <div id="printCard" class="card" tabindex="-1" hidden>
          <h2>Último envío</h2>
          <div id="printStatus" class="status" role="status"></div>
        </div>
      </section>
    </main>
    <dialog id="sessionDialog" aria-labelledby="sessionTitle">
      <p class="eyebrow">Modo mozo · Sesión</p><h2 id="sessionTitle">Mi sesión</h2><p class="muted" id="sessionExpiry"></p>
      <button id="sessionRefresh" type="button" class="secondary">Actualizar conexión</button>
      <details><summary>Ayuda del modo mozo</summary><p>Elegí una mesa, sumá productos desde la carta y revisá el pedido antes de confirmar. Podés volver a Mesas y retomar cada borrador en este teléfono. Si un envío queda pendiente, consultá su estado sin volver a cargarlo.</p></details>
      <button id="logout" class="secondary" type="button">Desvincular este dispositivo</button>
      <button id="closeSession" type="button">Cerrar</button>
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
          <label for="itemNote">Observaciones</label>
          <textarea id="itemNote" maxlength="300" placeholder="Por ejemplo: sin cebolla"></textarea>
        </div>
        <div class="row">
          <button type="button" class="secondary" id="cancelItem">Cancelar</button>
          <button id="saveItem" type="submit">Agregar al pedido</button>
        </div>
      </form>
    </dialog>
    <dialog id="printDialog" aria-labelledby="scopeTitle">
      <p class="eyebrow" id="printTableName"></p>
      <h2 id="scopeTitle">¿Qué querés imprimir?</h2>
      <p class="muted" id="scopeHint"></p>
      <button type="button" class="secondary scope-choice" id="scopeAdded" aria-pressed="false">Solo lo último agregado <small id="addedPrintCount"></small></button>
      <button type="button" class="secondary scope-choice" id="scopeFull" aria-pressed="false">Comanda completa <small id="fullPrintCount"></small></button>
      <button type="button" id="scopeSubmit">Confirmar e imprimir</button>
      <button type="button" class="secondary" id="scopeCancel">Cancelar</button>
    </dialog>
    <div id="addedToast" role="status" aria-live="polite" aria-atomic="true" hidden></div>
    <div id="sendBar" class="sticky" hidden>
      <div id="dockSummary" hidden><strong id="dockTable"></strong><span id="dockCount" aria-live="polite"></span></div>
      <div id="dockActions">
      <button id="reviewOrder" type="button" hidden>Revisar pedido <span id="reviewUnits"></span></button>
      <button id="send" type="button">Enviar pedido</button>
      <button id="confirmOnly" class="secondary" type="button" hidden disabled>Confirmar sin imprimir</button>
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
        document.addEventListener('click', (event) => { if (!event.target.closest('.help-wrap')) closeHelp(); });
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
        const readDevice = () => {
          try { return JSON.parse(safeGet(localStorage, DEVICE_KEY) || 'null'); } catch { return null; }
        };
        let device = readDevice(), tabReplaced = false;
        const TAB_GENERATION = 'waiter:tab-generation:v1';
        if (device?.generation && safeGet(sessionStorage, TAB_GENERATION) !== device.generation)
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
        let tableDetail = null, tableError = '', detailVersion = 0, workView = 'detail', printIntent = null;
        let tableTimer, pendingTimer, pendingDelay = 1200;
        const isBusyResponse = error => error.status === 429 || error.code === 'queue_full';
        const retryDelay = (error, delay) => (error.code === 'rate_limited' ? 30000 : delay) + Math.random() * 350;
        let canDiscoverSession = true, checkingAccess = false;
        let boxReachable = navigator.onLine;
        const canResume = () => !pairPending && !tabReplaced && !challengeId && !!(token || device || canDiscoverSession);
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
        function deviceWasReplaced() {
          const current = readDevice();
          if (!device?.generation || !current?.generation || device.generation === current.generation) return false;
          // Recreating the marker from a validated cookie is not a new pairing.
          // Never adopt an incomplete marker, another operator, box or shift.
          if (current.restored === true && state &&
              current.tenantId === tenantId && current.terminalId === terminalId &&
              current.waiterId === state.waiter.id && current.cashSessionId === state.cashSessionId) {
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
                });
              return data;
            } finally {
              clearTimeout(timer);
              opts.signal?.removeEventListener('abort', abort);
            }
          },
          errorText = (e) =>
            e && typeof e === 'object' ? e.message || e.code || 'Error' : String(e || 'Error'),
          waitRequest = async (id, signal) => {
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
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }
            throw new Error('request_timeout');
          },
          waitPair = async (id) => {
            for (let i = 0; i < 120; i++) {
              const r = await request('/pair/' + encodeURIComponent(id), {
                headers: { 'X-Waiter-Challenge': challengeId },
              });
              if (r.error || r.status === 'failed' || r.status === 'expired')
                throw Object.assign(new Error('pair'), {code: r.error?.code || r.error || (r.status === 'expired' ? 'pairing_expired' : 'pair_failed'), finished: true});
              if (r.status === 'completed') return r.result;
              if (i === 4) setMsg('pairMessage', 'Seguimos esperando la confirmación de caja. No hace falta volver a enviar el PIN.');
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }
            throw new Error('request_timeout');
          },
          rpc = async (method, params = {}, stableId = newRequestId(), signal) => {
            if (checkingAccess && ['waiter.submitBatch', 'waiter.reprintTable'].includes(method))
              throw new Error('Esperá a que caja confirme tu sesión.');
            const version = accessVersion;
            const live = () => version === accessVersion && !signal?.aborted;
            const startedWithBearer = Boolean(token);
            const submit = async () => {
              const queued = await request('/rpc', {
                method: 'POST', signal,
                body: JSON.stringify({ requestId: stableId, method, params }),
              });
              return await waitRequest(queued.requestId, signal);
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
                // Do not discard a live screen for an omitted credential. The
                // app stays read-only until a fresh session read succeeds.
                if (error.sessionStatus === 'missing' && (state || token)) throw error;
                // A stale tab token can mask a still-valid cookie.
                if (startedWithBearer && await recoverCookieSession(version, signal)) {
                  try { return await submit(); } catch (retryError) { error = retryError; }
                }
              }
              if (live() && accessEnded(error)) {
                if (error.sessionStatus === 'missing') {
                  if (method === 'waiter.revoke') throw error;
                  showMissingCredential(error);
                } else endAccess(endedMessage(error));
              }
              throw error;
            }
          };
        function accessEnded(error) {
          if (error.status === undefined) return ['unauthorized', 'session_revoked'].includes(error.code);
          return error.status === 401 && (error.code === 'session_revoked' ||
            ['ended', 'missing', 'wrong_mode'].includes(error.sessionStatus));
        }
        function endedMessage(error) {
          const reason = error.sessionStatus === 'missing' ? 'Este navegador no conserva la vinculación.'
            : error.sessionStatus === 'wrong_mode' ? 'El acceso corresponde a otro modo.'
            : error.reason === 'shift_closed' ? 'Caja cerró el turno.'
            : error.reason === 'shift_changed' ? 'Cambió el turno de caja.'
            : error.reason === 'logout' ? 'El dispositivo fue desvinculado.'
            : error.reason === 'pos_denied' ? 'Caja ya no autoriza este acceso.'
            : 'Tu acceso venció o fue revocado.';
          const ref = /^[a-f0-9]{8}$/.test(error.reference) ? ' Ref. ' + error.reference : '';
          return reason + ' Escaneá un QR nuevo en caja para continuar.' + ref;
        }
        async function recoverCookieSession(version, signal) {
          let scope;
          try {
            scope = await readWithAuthCheck(
              () => request('/session', { signal }, false),
              () => version === accessVersion && !signal?.aborted,
            );
          } catch (error) {
            if (accessEnded(error)) {
              if (!token && version === accessVersion && !signal?.aborted) {
                if (error.sessionStatus === 'missing') showMissingCredential(error);
                else endAccess(endedMessage(error), false);
              }
              return false;
            }
            throw error;
          }
          if (version !== accessVersion || signal?.aborted) return false;
          if (typeof scope.tenantId !== 'string' || !scope.tenantId || typeof scope.terminalId !== 'string' || !scope.terminalId)
            throw new Error('No se pudo comprobar el vínculo con caja.');
          if ((tenantId && scope.tenantId !== tenantId) || (terminalId && scope.terminalId !== terminalId) ||
              (device?.cashSessionId && scope.cashSessionId && scope.cashSessionId !== device.cashSessionId)) {
            replaceTab();
            return false;
          }
          tenantId = scope.tenantId;
          terminalId = scope.terminalId;
          device = { ...device, tenantId, terminalId, cashSessionId: scope.cashSessionId ?? device?.cashSessionId };
          token = '';
          safeRemove(sessionStorage, TOKEN_KEY);
          return true;
        }
        function showMissingCredential(error) {
          endAccess(endedMessage(error), false);
          // Keep a way back if the browser resumes sending the cookie. No
          // discovery result alone can show tables: the POS still checks them.
          canDiscoverSession = true;
          el('retrySession').hidden = false;
        }
        function endAccess(message, forget = true) {
          accessVersion++;
          canDiscoverSession = false;
          if (forget && (!device?.generation || readDevice()?.generation === device.generation))
            safeRemove(localStorage, DEVICE_KEY);
          device = null; token = ''; state = null;
          safeRemove(sessionStorage, TOKEN_KEY);
          safeRemove(sessionStorage, TAB_GENERATION);
          clearTimeout(watchTimer);
          suspendSessionRead();
          setAppVisible(false); el('sendBar').hidden = true; el('pairing').hidden = false;
          el('retrySession').hidden = true; el('pairForm').hidden = true; el('pairGuide').hidden = true;
          el('connection').textContent = 'Sin vincular';
          delete el('connection').dataset.state;
          el('pairTitle').textContent = 'Ingresar como mozo';
          el('sessionExpiry').textContent = '';
          setMsg('pairMessage',message,'warn');
        }
        function replaceTab() {
          tabReplaced = true;
          endAccess('Cambió el acceso de este teléfono. Volvé a abrir la página para continuar.', false);
        }
        window.addEventListener('storage', e => {
          if (e.key === DEVICE_KEY && !challengeId && deviceWasReplaced()) replaceTab();
          if (e.key !== PENDING_KEY || !state?.waiterTableWorkflow || busy || checkingPending) return;
          if (pending()) {
            el('retryPending').hidden = true;
            if (el('printDialog').open) el('printDialog').close();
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
          if (el('itemDialog').open) el('itemDialog').close();
          draft = loadDraft();
          draftUnsaved = false;
          pendingOverview = false;
          workView = draft.lines.length ? 'review' : 'detail';
        }
        function switchDraft(id) {
          if (draft.tableId && draft.lines.length) parkedDrafts.set(draft.tableId, draft);
          draft = parkedDrafts.get(id) || emptyDraft(id);
          parkedDrafts.delete(id);
          workView = draft.lines.length ? 'review' : 'detail';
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
        function renderMenu(locked) {
          const search = el('productSearch');
          const query = normalizeName(search.value);
          el('clearSearch').hidden = !search.value;
          const cats = state.menu?.categories || [];
          if (!selectedCategory || !cats.some((c) => String(c.id ?? c) === selectedCategory))
            selectedCategory = String(cats[0]?.id ?? cats[0] ?? '');
          if (query !== lastMenuQuery || selectedCategory !== lastMenuCategory) { menuLimit = 100; lastMenuQuery = query; lastMenuCategory = selectedCategory; filteredMenu = null; }
          const cs = el('categories');
          const categorySignature = JSON.stringify(cats.map((c) => [String(c.id ?? c), c.name || String(c)]));
          renderIfChanged(cs, categorySignature, () => {
            cs.replaceChildren();
            for (const c of cats) {
              const id = String(c.id ?? c), b = document.createElement('button');
              b.textContent = c.name || String(c);
              b.onclick = () => { selectedCategory = id; search.value = ''; updateMenu(); };
              cs.append(b);
            }
          });
          Array.from(cs.children).forEach((button, index) => {
            button.className = !query && String(cats[index]?.id ?? cats[index]) === selectedCategory ? 'active' : '';
            button.setAttribute('aria-pressed', String(button.className === 'active'));
          });
          const ps = el('products');
          filteredMenu = getFilteredMenu(query, selectedCategory, menuLimit);
          const visibleProducts = filteredMenu.visible.map(({ product }) => product);
          el('productRange').textContent = filteredMenu.matches.length ? 'Mostrando ' + visibleProducts.length + ' de ' + filteredMenu.matches.length + ' productos' : '';
          el('showMoreProducts').hidden = visibleProducts.length >= filteredMenu.matches.length;
          el('noResults').hidden = !query || filteredMenu.matches.length > 0;
          const productSignature = JSON.stringify([selectedCategory, state.menu?.halfAndHalfEnabled, state.menu?.halfAndHalfPricingMode, filteredMenu.signature]);
          const focusedProductId = document.activeElement?.dataset?.productId || '';
          renderIfChanged(ps, productSignature, () => {
            ps.replaceChildren();
            for (const { product: p, hasOtherHalf } of filteredMenu.visible) {
              const row = document.createElement('div'); row.className = hasOtherHalf ? 'product product-with-halves' : 'product';
              const info = document.createElement('span'); info.textContent = p.name || p.label || String(p.id);
              const control = document.createElement('div'); control.className = 'product-actions';
              const add = document.createElement('button'); add.textContent = '+';
              add.dataset.productId = String(p.id ?? p.productId);
              add.setAttribute('aria-label', 'Agregar ' + info.textContent);
              const count = document.createElement('small');
              count.className = 'product-count';
              count.dataset.countFor = add.dataset.productId;
              info.append(count);
              const withNote = document.createElement('button');
              withNote.className = 'secondary with-note';
              withNote.textContent = 'Nota';
              withNote.setAttribute('aria-label', 'Observaciones: ' + info.textContent);
              withNote.onclick = () => {
                const units = draft.lines.filter(line => line.productId === productId(p));
                openItem(p, units.find(line => !line.note?.trim()) || units[units.length - 1], false, true);
              };
              add.onclick = () => addLine(p);
              control.append(withNote);
              if (hasOtherHalf) {
                const half = document.createElement('button'); half.className = 'secondary'; half.textContent = 'Mitad y mitad';
                half.setAttribute('aria-label', 'Mitad y mitad: ' + info.textContent);
                half.onclick = () => openItem(p, null, true);
                control.append(half);
              }
              control.append(add); row.append(info, control); ps.append(row);
            }
          });
          const quantities = new Map();
          for (const line of draft.lines)
            quantities.set(line.productId, (quantities.get(line.productId) || 0) + line.quantity);
          for (const count of ps.querySelectorAll('.product-count')) {
            const quantity = quantities.get(count.dataset.countFor) || 0;
            const label = quantity ? quantity + ' en pedido' : '';
            if (count.textContent !== label) count.textContent = label;
            count.hidden = !quantity;
          }
          for (const button of ps.querySelectorAll('.product-actions button')) button.disabled = locked;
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
            tableDetail = null; detailVersion++; workView = 'detail';
            el('stageContext').hidden = true;
            if (el('sessionDialog').open) el('sessionDialog').close();
            if (el('printDialog').open) el('printDialog').close();
            if (el('itemDialog').open) el('itemDialog').close();
          }
        }
        async function loadTable(snapshot, delay = 1000) {
          clearTimeout(tableTimer);
          const id = draft.tableId, version = ++detailVersion;
          tableDetail = null; tableError = '';
          if (!id || !state?.waiterTableWorkflow) { render(); return; }
          if (!state.tables?.some(t => String(t.id) === id)) {
            tableError = 'La mesa del borrador ya no está disponible. Actualizá la lista o consultá en caja.';
            render();
            return;
          }
          if (!snapshot) render();
          try {
            const result = snapshot || await rpc('waiter.getTable', { tableId: id });
            if (version !== detailVersion || draft.tableId !== id || !state) return;
            if (!result || result.tableId !== id || !Array.isArray(result.items)) throw new Error();
            tableDetail = result;
            const table = state.tables.find((t) => String(t.id) === id);
            if (table) table.openOrderId = result.orderId || null;
          } catch (error) {
            if (version !== detailVersion || !state) return;
            if (error.definitive) {
              tableError = 'No se pudo abrir esta mesa. Revisá la asignación en caja.';
            } else {
              tableError = isBusyResponse(error)
                ? 'Caja está ocupada. Volvemos a consultar la mesa en unos segundos.'
                : 'No pudimos conectar con caja. Vamos a volver a consultar la mesa.';
              tableTimer = setTimeout(() => {
                if (version === detailVersion && state && draft.tableId === id && !document.hidden && boxReachable && !pending())
                  void loadTable(null, Math.min(15000, delay * 2));
              }, retryDelay(error, delay));
            }
          }
          render();
        }
        function activeStage() {
          if (!state.waiterTableWorkflow) return 'legacy';
          if (pending()) return pendingOverview ? 'tables' : 'status';
          if (!draft.tableId) return 'tables';
          if (draft.lines.length && (workView === 'review' || tableError)) return 'review';
          return workView === 'catalog' ? 'catalog' : 'detail';
        }
        function stageFocus(id) {
          window.scrollTo({ top: 0, behavior: 'instant' });
          el(id).focus({ preventScroll: true });
        }
        function renderTableTiles(container, tables, locked, modern) {
          renderIfChanged(container, JSON.stringify([modern, tables.map(t => [t.id,t.number,t.name,t.label,t.openOrderId])]), () => {
            container.replaceChildren(...tables.map(t => {
              const name = t.name || t.label || 'Mesa ' + (t.number ?? t.id);
              const b = document.createElement('button');
              b.type = 'button'; b.setAttribute('aria-label', name);
              if (!modern) { b.className = 'secondary'; b.textContent = name; }
              else {
                b.className = 'table-tile';
                const number = document.createElement('span'), copy = document.createElement('span');
                const title = document.createElement('strong'), sub = document.createElement('small');
                number.className = 'table-number'; number.textContent = t.number == null ? '·' : String(t.number).padStart(2,'0');
                copy.className = 'table-copy';
                const status = t.openOrderId ? 'Pedido abierto' : 'Sin pedido';
                if (t.number != null && name === 'Mesa ' + t.number) title.textContent = status;
                else { title.textContent = name; sub.textContent = status; }
                copy.append(title, sub); b.append(number, copy); b.title = name + ' · ' + status;
              }
              b.onclick = () => { if (!el('table').disabled) { el('table').value = String(t.id); el('table').onchange(); } };
              return b;
            }));
          });
          for (const b of container.children) b.disabled = locked;
        }
        function renderDraftList(locked) {
          el('savedDrafts').hidden = !parkedDrafts.size;
          el('draftList').replaceChildren(...Array.from(parkedDrafts.values(), item => {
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
          el('draftTitle').textContent = modern ? 'Revisar pedido' : 'Para enviar';
          el('draftLegend').hidden = !modern;
          const units = quantity + (quantity === 1 ? ' unidad' : ' unidades');
          el('draftUnits').textContent = units;
          const record = modern && pending();
          const pendingTable = record && state.tables?.find(t => String(t.id) === String(record.tableId));
          const contextName = record ? (pendingTable?.name || pendingTable?.label || (pendingTable?.number != null ? 'Mesa ' + pendingTable.number : 'Pedido pendiente')) : tableName;
          el('stageTable').textContent = contextName;
          el('stageContext').hidden = !modern || stage === 'tables';
          el('stageBack').textContent = stage === 'review' && tableDetail ? '‹ Volver a la carta' :
            stage === 'catalog' ? '‹ Detalle de mesa' : '‹ Mesas';
          if (modern) el('pendingCard').hidden = stage !== 'status';
          el('resumePending').hidden = !record;
          el('resumePending').textContent = 'Ver seguimiento · ' + contextName;
          el('tablesHint').textContent = record
            ? 'Hay un envío pendiente. Comprobá su estado antes de abrir otra mesa.'
            : 'Elegí la mesa que vas a atender.';
          if (stage === 'tables') renderDraftList(locked);
          el('resumeDraft').hidden = !quantity;
          el('resumeDraft').textContent = 'Retomar borrador · ' + units;
          el('resumeDraft').disabled = locked;
          el('dockTable').textContent = (stage === 'catalog' ? 'Borrador · ' : '') + contextName;
          el('dockCount').textContent = stage === 'catalog' ? 'Sin confirmar' : units + (quantity === 1 ? ' nueva' : ' nuevas');
          el('reviewUnits').textContent = String(quantity);
          const notice = !tableDetail ? (tableError || 'Consultando mesa…') :
            (tableDetail.orderId || null) !== draft.expectedOrderId ? 'El pedido de la mesa cambió. Revisalo en caja o vaciá el borrador antes de continuar.' :
            !tableDetail.canPrint ? 'Sin comandero disponible. Podés confirmar el pedido sin imprimir.' : '';
          el('reviewNotice').hidden = !notice || stage !== 'review';
          el('reviewNotice').textContent = notice;
          el('retryTable').hidden = !tableError || stage !== 'review';
          el('retryTable').disabled = locked;
          el('reviewHistory').hidden = stage !== 'review' || !tableDetail;
          if (!modern || !draft.tableId) return;
          el('tableTitle').textContent = tableName;
          const rows = tableDetail?.items || [];
          const total = rows.reduce((n, item) => n + item.quantity, 0);
          el('tableCount').textContent = tableDetail
            ? (total ? total + (total === 1 ? ' unidad confirmada' : ' unidades confirmadas') : 'Mesa sin productos confirmados.') +
              (tableDetail.canPrint ? '' : ' Sin comandero disponible: podés confirmar sin imprimir.')
            : tableError || 'Consultando mesa…';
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
          el('openMenu').disabled = locked || !tableDetail;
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
          el('tableNumber').disabled = sel.disabled;
          el('openTableNumber').disabled = sel.disabled;
          syncTableNumber();
          const mine = ts.filter(t => t.servedByMe && t.openOrderId);
          el('myTablesSection').hidden = !mine.length;
          const stage = activeStage(), modernMode = stage !== 'legacy';
          const quantity = draft.lines.reduce((n, item) => n + item.quantity, 0);
          const others = ts.filter(t => !(t.servedByMe && t.openOrderId));
          renderTableTiles(el('myTables'), mine, sel.disabled, modernMode);
          renderTableTiles(el('otherTables'), modernMode ? others : [], sel.disabled, modernMode);
          el('myTablesCount').textContent = String(mine.length);
          el('otherTablesCount').textContent = String(others.length);
          el('otherTablesSection').hidden = !modernMode || !others.length;
          el('noTables').hidden = !!ts.length;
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
          el('confirmOnly').hidden = !modern;
          el('reviewOrder').hidden = stage !== 'catalog' || !quantity;
          el('reviewOrder').disabled = locked;
          el('dockSummary').hidden = !modern || !quantity;
          if (modern) {
            el('sendBar').hidden = !quantity || (stage !== 'review' && stage !== 'catalog');
            const changed = !tableDetail || (tableDetail.orderId || null) !== draft.expectedOrderId;
            el('send').hidden = stage !== 'review' || !tableDetail?.canPrint;
            el('confirmOnly').hidden = stage !== 'review';
            el('send').textContent = busy ? 'Procesando…' : 'Elegir qué imprimir';
            el('send').disabled = checkingAccess || action.disabled || changed || !tableDetail?.canPrint || !boxReachable;
            el('confirmOnly').disabled = checkingAccess || action.disabled || changed || !boxReachable;
            el('send').onclick = () => askPrint('confirm');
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
          if (emptyReview) workView = tableDetail ? 'catalog' : 'detail';
          saveDraft();
          render();
          if (emptyReview) stageFocus(tableDetail ? 'catalogTitle' : 'tableTitle');
          if (delta > 0) showAddedToast(line);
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
            if (state?.menu?.version === menu.version && state.waiter?.id === next.waiter?.id &&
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
        async function refresh(signal) {
          const version = accessVersion;
          const live = () => !signal.aborted && version === accessVersion && !tabReplaced;
          try {
            const nextState = await readSessionWithMenu(live, signal);
            if (!nextState || !live()) return;
            if (deviceWasReplaced()) { replaceTab(); return; }
            state = nextState;
            checkingAccess = false;
            // A fresh, authorized POS reply is stronger than a stale offline
            // hint. Never use this signal to replay a write.
            boxReachable = true;
            const nextDevice = {...device, tenantId, terminalId, waiterId: state.waiter?.id, cashSessionId: state.cashSessionId,
              restored: device?.restored ?? (!token && !device?.generation),
              invitationHash: invitationHash || device?.invitationHash, generation: device?.generation || newRequestId()};
            device = nextDevice;
            const markerSaved = safeSet(localStorage, DEVICE_KEY, JSON.stringify(nextDevice));
            if (markerSaved) {
              safeSet(sessionStorage, TAB_GENERATION, nextDevice.generation);
            }
            resumeDelay = 3000;
            serverClockAnchor = createServerClockAnchor(state?.serverNow, performance.now(), Date.now());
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
            // Migrate the older cash-session-scoped key once, without replacing
            // an existing pending request for this waiter.
            if (!safeGet(localStorage, PENDING_KEY)) {
              const legacyPendingKey = 'waiter:pending:v1:' + scope;
              const legacyPending = safeGet(localStorage, legacyPendingKey);
              if (legacyPending) {
                safeSet(localStorage, PENDING_KEY, legacyPending);
                safeRemove(localStorage, legacyPendingKey);
              }
            }
            WATCH_KEY = 'waiter:watch:v1:' + scope;
            if (previousKey !== DRAFT_KEY || draftChangedElsewhere()) restoreDraft();
            tableDetail = null; tableError = ''; detailVersion++;
            el('connection').textContent = 'En línea';
            el('connection').dataset.state = 'online';
            if (!markerSaved) setMsg('appMessage', 'El navegador no permite guardar datos. Habilitá el almacenamiento antes de confirmar pedidos.', 'warn');
            else if (!draftUnsaved) el('appMessage').hidden = true;
            render();
            if (state.waiterTableWorkflow && draft.tableId) void loadTable();
            const p = pending();
            if (p && !busy) await checkPending();
            else if (readWatch()) await checkPrint();
          } catch (e) {
            if (!live()) return;
            const occupied = isBusyResponse(e);
            el('connection').textContent = occupied ? 'Caja ocupada' : 'Desconectado';
            el('connection').dataset.state = 'offline';
            setMsg('appMessage', checkingAccess ? 'Estamos verificando tu acceso con caja. Conservamos tu pedido; no repitas el envío.'
              : occupied ? 'Caja está ocupada. Tu pedido sigue guardado y volveremos a consultar.' : 'Sin conexión con caja. Tu pedido sigue guardado. Vamos a reconectar.', 'warn');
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
        el('pairForm').onsubmit = async (e) => {
          e.preventDefault();
          if (!challengeId || pairPending || tabReplaced) return;
          pairPending = true;
          el('pairSubmit').disabled = true; el('pin').disabled = true;
          el('pairSubmit').textContent = 'Verificando…';
          el('pairForm').setAttribute('aria-busy', 'true');
          setMsg('pairMessage', pairReceipt ? 'Consultando la respuesta de caja…' : 'Verificando tu PIN con caja…');
          try {
            if (!pairReceipt) {
              const queued = await request('/pair', {
                method: 'POST',
                body: JSON.stringify({ tenantId, terminalId, challengeId, pin: el('pin').value }),
              });
              pairReceipt = queued.requestId;
              el('pin').value = '';
            }
            const result = await waitPair(pairReceipt);
            token = result.sessionToken;
            const pairedDevice = {tenantId, terminalId, invitationHash, generation: newRequestId()};
            device = safeSet(localStorage, DEVICE_KEY, JSON.stringify(pairedDevice)) ? pairedDevice : null;
            safeSet(sessionStorage, 'waiter:tenant:v1', tenantId);
            safeSet(sessionStorage, 'waiter:terminal:v1', terminalId);
            safeSet(sessionStorage, TAB_GENERATION, pairedDevice.generation);
            safeSet(sessionStorage, TOKEN_KEY, token);
            challengeId = ''; pairReceipt = '';
            el('pairForm').hidden = true; el('pairGuide').hidden = true;
            // The PIN has been accepted. From now on this is a normal, resumable
            // session read, even if the phone sleeps before the tables arrive.
            pairPending = false;
            await resume({ paired: true });
          } catch (err) {
            if (err.finished || err.code === 'pairing_expired' || err.status === 404 || err.status === 401) {
              challengeId = ''; pairReceipt = ''; el('pin').value = '';
              el('pairForm').hidden = true; el('pairGuide').hidden = true;
              setMsg('pairMessage', err.code === 'invalid_pin' ? 'PIN incorrecto. Pedí un QR nuevo en caja para volver a intentar.'
                : err.code === 'pairing_expired' ? 'El QR venció o ya fue usado. Pedí un QR nuevo en caja.'
                : 'Caja no confirmó el ingreso. Verificá tu PIN y pedí un QR nuevo en caja.', 'error');
            } else {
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
        };
        function syncTableNumber() {
          const input = el('tableNumber');
          if (input.dataset.tableId === draft.tableId) return;
          input.dataset.tableId = draft.tableId;
          const selected = state?.tables?.find(t => String(t.id) === draft.tableId);
          input.value = selected?.number == null ? '' : String(selected.number);
          el('tableLookupMessage').hidden = true;
        }
        el('tableNumber').oninput = () => { el('tableLookupMessage').hidden = true; };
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
          if (!state || busy || pending()) return;
          if (state.waiterTableWorkflow) return openTable(el('table').value);
          draft.tableId = el('table').value;
          draft.expectedOrderId =
            (state.tables || []).find((t) => String(t.id) === draft.tableId)?.openOrderId ?? null;
          saveDraft();
          delete el('tableNumber').dataset.tableId;
          syncTableNumber();
        };
        function openTable(id) {
          if (!state || busy || pending() || activeStage() !== 'tables' || !id) return;
          switchDraft(id);
          el('printCard').hidden = true;
          void loadTable();
          stageFocus(draft.lines.length ? 'draftTitle' : 'tableTitle');
        }
        el('retryDetail').onclick = el('retryTable').onclick = () => {
          if (busy || pending()) return;
          if (!state.tables?.some(t => String(t.id) === draft.tableId)) void resume();
          else void loadTable();
        };
        el('openMenu').onclick = () => {
          if (!tableDetail || busy || pending()) return;
          workView = 'catalog'; render();
          window.scrollTo({ top: 0, behavior: 'instant' });
          el('productSearch').focus({ preventScroll: true });
        };
        let lastReviewTouch = null;
        el('reviewOrder').addEventListener('touchstart', (event) => {
          const touch = event.touches[0];
          if (touch) lastReviewTouch = { x: touch.clientX, y: touch.clientY, at: performance.now() };
        }, { passive: true });
        el('confirmOnly').addEventListener('touchstart', (event) => {
          const touch = event.touches[0];
          const previous = lastReviewTouch;
          lastReviewTouch = null;
          if (touch && previous && performance.now() - previous.at <= 250 &&
              Math.abs(touch.clientX - previous.x) <= 24 && Math.abs(touch.clientY - previous.y) <= 24) {
            // The view changed beneath the finger: consume only the follow-up
            // touch at the same point. Mouse and keyboard activation are untouched.
            event.preventDefault();
            event.stopImmediatePropagation();
          }
        }, { passive: false });
        el('resumeDraft').onclick = el('reviewOrder').onclick = () => {
          if (busy || pending() || !draft.lines.length) return;
          workView = 'review'; render(); el('addedToast').hidden = true; stageFocus('draftTitle');
        };
        el('resumePending').onclick = () => {
          if (!pending()) return;
          pendingOverview = false;
          render(); stageFocus('pendingCard');
        };
        function goBack() {
          if (!state?.waiterTableWorkflow) return;
          const dialog = document.querySelector('dialog[open]');
          if (dialog) { dialog.close(); return; }
          const stage = activeStage();
          if (stage === 'tables') return;
          el('addedToast').hidden = true;
          if (stage === 'review' && tableDetail) {
            workView = 'catalog'; render(); stageFocus('catalogTitle');
          } else if (stage === 'catalog') {
            workView = 'detail'; render(); stageFocus('tableTitle');
          } else {
            if (stage === 'status') pendingOverview = true;
            else switchDraft('');
            render(); stageFocus('tablesTitle');
          }
        }
        el('stageBack').onclick = goBack;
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
          el('sessionDialog').showModal();
          syncBackNavigation();
        };
        el('confirmOnly').onclick = () => sendBatch('NONE');
        el('reprint').onclick = () => askPrint('copy');
        function askPrint(kind) {
          if (!tableDetail?.canPrint || pending() || busy || !boxReachable) return;
          const canPrintAdded = kind !== 'copy' || tableDetail.canPrintLast !== false;
          printIntent = { kind, tableId: draft.tableId, orderId: tableDetail.orderId, scope: canPrintAdded ? 'ADDED' : 'FULL' };
          el('printTableName').textContent = 'Impresión · ' + el('stageTable').textContent;
          el('scopeHint').textContent = kind === 'copy'
            ? 'Esta impresión usa los productos ya confirmados. No agrega productos a la mesa.'
            : 'El pedido se confirma una sola vez. Elegí qué recibe cocina.';
          el('scopeAdded').disabled = !canPrintAdded;
          const added = draft.lines.reduce((n, l) => n + l.quantity, 0);
          const confirmed = tableDetail.items.reduce((n, item) => n + item.quantity, 0);
          const units = n => n + (n === 1 ? ' unidad' : ' unidades');
          el('addedPrintCount').textContent = kind === 'copy' ? 'Última tanda confirmada' : units(added) + ' del borrador';
          el('fullPrintCount').textContent = units(confirmed + (kind === 'copy' ? 0 : added)) + ' en total';
          el('scopeSubmit').textContent = kind === 'copy' ? 'Imprimir comanda' : 'Confirmar e imprimir';
          selectScope(printIntent.scope);
          el('printDialog').showModal();
        }
        function selectScope(scope) {
          if (!printIntent || (scope === 'ADDED' && el('scopeAdded').disabled)) return;
          printIntent.scope = scope;
          el('scopeAdded').setAttribute('aria-pressed', String(scope === 'ADDED'));
          el('scopeFull').setAttribute('aria-pressed', String(scope === 'FULL'));
        }
        el('printDialog').onclose = () => { if (!el('printDialog').open) printIntent = null; };
        el('scopeCancel').onclick = () => el('printDialog').close();
        el('scopeFull').onclick = () => selectScope('FULL');
        el('scopeAdded').onclick = () => selectScope('ADDED');
        el('scopeSubmit').onclick = () => { if (printIntent) void chooseScope(printIntent.scope); };
        async function chooseScope(scope) {
          const intent = printIntent;
          printIntent = null;
          el('printDialog').close();
          if (!intent || busy || pending() || !boxReachable || !tableDetail?.canPrint || draft.tableId !== intent.tableId || tableDetail.orderId !== intent.orderId) return;
          if (intent.kind === 'confirm') return sendBatch(scope);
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
            workView = tableDetail ? 'catalog' : 'detail';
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
          if (!state || pending()?.requestId !== record.requestId) return;
          el('retryPending').hidden = true;
          showPending(isBusyResponse(error) ? 'Caja está ocupada' : 'Comprobando el envío',
            'Tu pedido está guardado. Consultaremos si llegó. No lo envíes de nuevo.');
          clearTimeout(pendingTimer);
          pendingTimer = setTimeout(() => {
            if (state && !document.hidden && boxReachable && !busy && pending()?.requestId === record.requestId)
              void checkPending();
          }, retryDelay(error, pendingDelay));
          pendingDelay = Math.min(15000, pendingDelay * 2);
        }
        async function sendBatch(printMode) {
          if (!state || checkingAccess || busy || pending() || !draft.lines.length) return;
          if (state.waiterTableWorkflow && draftChangedElsewhere()) {
            restoreDraft();
            setMsg('appMessage', 'El pedido cambió en otra pestaña. Revisalo antes de confirmar.', 'warn');
            void loadTable();
            return;
          }
          if (state.waiterTableWorkflow && (activeStage() !== 'review' || !boxReachable || !tableDetail ||
              tableDetail.tableId !== draft.tableId || (tableDetail.orderId || null) !== draft.expectedOrderId ||
              !['NONE','FULL','ADDED'].includes(printMode) || (printMode !== 'NONE' && !tableDetail.canPrint))) return;
          if (
            draft.lines.some(
              (x) => x.quantity < 1 || x.quantity > 99 || String(x.note || '').length > 300,
            ) ||
            draft.lines.length > 80
          )
            return;
          busy = true;
          const record = {
            requestId: newRequestId(),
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
            setMsg('appMessage', 'No pudimos guardar el pedido. No se envió; mantené esta pantalla abierta.', 'error');
            render();
            return;
          }
          showPending('Enviando pedido…', 'Podés volver a Mesas. No vuelvas a cargar los productos.');
          el('retryPending').hidden = true;
          render();
          try {
            await submit(record);
          } catch (err) {
            if (err.definitive)
              updateBatch({ requestId: record.requestId, status: 'rejected', error: err.message });
            else recoverPending(record, err);
          } finally {
            busy = false;
            render();
            revealOrderStatus();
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
          updateBatch(d);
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
            workView = draft.lines.length ? 'review' : 'detail';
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
          if (!p || checkingPending) return;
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
            pendingDelay = 1200;
            updateBatch(d);
          } catch (err) {
            if (String(err.message).toLowerCase().includes('not_found')) {
              // An RPC/relay error is not authoritative proof the durable POS
              // lacks this request; only a successful getBatch result unlocks closure.
              showPending('No pudimos comprobarlo', 'El pedido sigue guardado. Volvé a consultar; no lo envíes de nuevo.');
              return;
            }
            el('closeOldPending').hidden = true;
            recoverPending(p, err);
          } finally {
            checkingPending = false;
            render();
            if (reveal) revealOrderStatus();
          }
        }
        el('checkPending').onclick = () => checkPending(true);
        el('closeOldPending').onclick = closeOldPending;
        el('retryPending').onclick = async () => {
          const p = pending();
          if (!p || busy || checkingPending || !state || el('retryPending').hidden) return;
          const version = accessVersion;
          checkingPending = true;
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
            checkingPending = false;
            el('retryPending').disabled = false;
            render();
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
        async function resume({ paired = false } = {}) {
          if (resumeRead || !canResume()) return;
          cancelResumeTimer();
          const read = new AbortController();
          resumeRead = read;
          if (!state) {
            el('connection').textContent = 'Reconectando';
            el('pairTitle').textContent = 'Recuperando tu sesión';
            el('pairForm').hidden = true; el('pairGuide').hidden = true;
            el('retrySession').hidden = true;
            setMsg('pairMessage', paired ? 'PIN aceptado. Cargando tus mesas…' : 'Reconectando con caja…');
          }
          try {
            if (!token && !device) {
              const version = accessVersion;
              try {
                if (!await recoverCookieSession(version, read.signal)) {
                  if (!read.signal.aborted && version === accessVersion) endAccess('Escaneá un QR nuevo en caja para ingresar.', false);
                  return;
                }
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
          } finally { if (resumeRead === read) resumeRead = null; }
        }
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
          boxReachable = false;
          suspendSessionRead();
          if (!canResume()) return;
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
          render();
        });
        window.addEventListener('online', reconnectNow);
        window.addEventListener('pagehide', suspendSessionRead);
        window.addEventListener('pageshow', e => { if (e.persisted) void resume(); });
        document.addEventListener('visibilitychange', () => { if (document.hidden) suspendSessionRead(); else void resume(); });
        async function start() {
          if (challengeId) {
            // Invitations are per waiter, not per terminal. Remember only a digest
            // of the consumed invitation; a different QR still needs its own PIN.
            if (crypto.subtle) {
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
                const scope = await readWithAuthCheck(
                  () => request('/session', { headers: { 'X-Waiter-Invitation': invitationHash } }),
                  () => !!challengeId && !pairPending && !tabReplaced,
                );
                sameInvitation = scope.invitationMatches === true && scope.tenantId === tenantId && scope.terminalId === terminalId;
                if (sameInvitation) device = { tenantId, terminalId, invitationHash, cashSessionId: scope.cashSessionId };
              } catch (error) {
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
              token = '';
              el('pairGuide').hidden = false; el('pairForm').hidden = false;
              return;
            }
          }
          await resume();
        }
        void start();
      })();
    </script>
  </body>
</html>`;
