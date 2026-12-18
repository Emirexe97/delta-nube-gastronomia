/** Visual layer for the approved mobile-first Modo Mozo redesign. */
export const waiterRedesignCss = String.raw`
:root {
  color-scheme: light;
  --waiter-ink: #202d3a;
  --waiter-muted: #596b79;
  --waiter-line: #d3dce1;
  --waiter-rust: #a94217;
  --waiter-rust-dark: #87350f;
  --waiter-peach: #f5e8df;
  --waiter-ground: #f5f6f7;
  --waiter-safe-bottom: env(safe-area-inset-bottom, 0px);
}
* { box-sizing: border-box; }
html { min-height: 100%; background: var(--waiter-ground); scroll-padding-top: 104px; }
body {
  min-width: 320px; min-height: 100vh; margin: 0; padding: 0 0 var(--waiter-safe-bottom);
  color: var(--waiter-ink); background: var(--waiter-ground);
  font: 16px/1.38 "Segoe UI", system-ui, -apple-system, sans-serif; font-variant-numeric: tabular-nums;
}
button, input, select, textarea { font: inherit; }
button { min-height: 44px; color: #fff; font-weight: 650; cursor: pointer; transition: background-color .16s ease, border-color .16s ease, transform .12s ease; }
button:active:not(:disabled) { transform: translateY(1px); }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 3px solid #a94319; outline-offset: 3px; box-shadow: 0 0 0 2px #fff; }
[hidden] { display: none !important; }

/* Header markup uses a .topbar div inside the sticky header. */
body > header {
  position: sticky; z-index: 5; top: 0; margin: 0; padding: 0; border: 0;
  color: #fff; background: #202c38; backdrop-filter: none;
}
.topbar {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  width: 100%; max-width: 744px; min-height: 54px; margin: 0 auto;
  padding: 4px 18px; color: #fff; background: #202c38;
}
.brand-main { display: flex; align-items: center; gap: 8px; min-width: 0; margin: 0; color: #fff; font-size: 18px; font-weight: 720; letter-spacing: -.4px; white-space: nowrap; }
.brand-main svg, .brand-main img { display: block; width: 34px; height: 34px; flex: none; border-radius: 9px; }
#connection { flex: none; margin-left: auto; color: #e0ebe7; font-size: 13px; white-space: nowrap; }
#connection::before { content: ""; display: inline-block; width: 8px; height: 8px; margin: 0 6px 1px 0; border-radius: 50%; background: #a6adb2; }
#connection[data-state="online"]::before { background: #87dbab; }
#connection[data-state="offline"], #connection[aria-label*="Sin conexión"] { color: #ffe1bd; }
#connection[data-state="offline"]::before { background: #ffc474; }
#sessionMenuTrigger { min-height: 44px; min-width: 44px; max-width: 35%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 0 2px 10px; border: 0; border-left: 1px solid #56636e; border-radius: 0; color: #fff; background: transparent; }
#sessionMenuTrigger:hover { color: #ffe2ce; background: transparent; }
#stageContext {
  position: sticky; z-index: 4; top: 54px; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  min-height: 46px; padding: 1px max(18px, calc((100vw - 708px) / 2));
  color: var(--waiter-ink); background: #fff; border-bottom: 1px solid var(--waiter-line);
}
#stageContext > * { min-width: 0; }
#stageContext button { min-height: 44px; padding: 5px 7px 5px 0; border: 0; color: var(--waiter-rust-dark); background: transparent; }
#stageContext button.secondary { color: var(--waiter-rust-dark); background: transparent; }
#stageBack { flex-shrink: 0; }
#stageTable { font-weight: 700; text-align: right; overflow-wrap: anywhere; }

main { width: 100%; max-width: 744px; margin: 0 auto; padding: 16px 18px calc(118px + var(--waiter-safe-bottom)); }
#pairing.card, #tableChooser, #tableCard, #menuCard, #draftCard, #pendingCard, #printCard {
  overflow: visible; margin: 0; padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none;
}
#appMessage { display: block; position: relative; z-index: 1; max-width: 100%; margin: 0 0 12px; padding: 10px 12px; border-radius: 9px; overflow-wrap: anywhere; scroll-margin-block: 112px; }
#appMessage:empty { display: none; }
.stage-heading { margin: 0 0 14px; }
.stage-heading .eyebrow, .eyebrow { color: #884224; font-size: 11px; font-weight: 700; line-height: 1.25; letter-spacing: 1.5px; text-transform: uppercase; }
.stage-heading h2 { margin: 3px 0 0; color: var(--waiter-ink); font-size: clamp(31px, 8vw, 39px); font-weight: 680; line-height: 1.05; letter-spacing: -1.3px; }
.stage-heading p:not(.eyebrow) { margin: 6px 0 0; color: var(--waiter-muted); font-size: 15px; }
h2 { color: var(--waiter-ink); }
#draftList { display: grid; gap: 8px; }
#draftList button, #resumeDraft, #resumePending { width: 100%; min-height: 48px; overflow-wrap: anywhere; }
#draftList button, #resumeDraft { text-align: left; color: var(--waiter-rust-dark); }
#savedDrafts, #resumePending, #retryTable { margin-bottom: 16px; }
#tableLookup { margin: 0 0 16px; }
#tableLookup label { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
#tableLookup .row { align-items: stretch; gap: 8px; }
#tableNumber, #productSearch, #secondProductSearch, #itemNote, #secondProduct, #table {
  min-width: 0; min-height: 46px; padding: 9px 12px; border: 1px solid #aab7c0; border-radius: 9px; color: var(--waiter-ink); background: #fff;
}
#tableNumber { flex: 1; }
#openTableNumber { flex: none; min-width: 86px; padding-inline: 12px; border: 1px solid #d8b29c; border-radius: 9px; color: var(--waiter-rust-dark); background: #fff7f2; }
#tableLookupMessage { margin: 8px 0 0; }
#myTablesSection h3, #otherTablesSection h3 { margin: 18px 0 8px; font-size: 20px; line-height: 1.2; letter-spacing: -.4px; }
#myTables { display: flex; flex-direction: column; gap: 0; overflow: hidden; border: 1px solid var(--waiter-line); border-radius: 12px; background: #fff; }
button.table-tile { display: flex; align-items: center; gap: 11px; width: 100%; min-height: 68px; padding: 8px 12px; border: 0; border-bottom: 1px solid #e2e7e9; border-radius: 0; color: var(--waiter-ink); text-align: left; background: #fff; }
#myTables .table-tile:last-child { border-bottom: 0; }
button.table-tile:hover { background: #fff9f5; }
.table-number { display: flex; flex: none; flex-direction: column; align-items: center; justify-content: center; width: 50px; min-height: 48px; border-radius: 9px; color: #88401d; background: var(--waiter-peach); font-size: 23px; font-weight: 700; line-height: 1; }
.table-copy { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
.table-copy strong { font-size: 16px; }
.table-copy small { color: var(--waiter-muted); font-size: 13px; font-weight: 400; }
#otherTables { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
#otherTables button.table-tile { min-height: 52px; gap: 7px; padding: 6px 8px; border: 1px solid var(--waiter-line); border-radius: 9px; }
#otherTables .table-number { width: 32px; min-height: 34px; border-radius: 7px; font-size: 16px; }
#legacyTables { margin-block: 12px; }
#table { width: 100%; margin-top: 5px; }
#reconnect { display: block; margin: 8px 0 0 auto; }
#tablesExpiry { margin-top: 7px; }

/* Cards are visually flat; list and order content carry the borders. */
#tableCard { margin-bottom: 16px; }
#tableCard > h2, #menuCard > h2, #draftCard > h2, #pendingCard > h2, #printCard > h2 { margin: 0 0 10px; font-size: 19px; letter-spacing: -.4px; }
#tableSummary { padding-left: 20px; }
#tableSummary li { margin-block: 5px; overflow-wrap: anywhere; }
#openMenu { margin-top: 7px; }
#app[data-stage="detail"] #openMenu {
  position: fixed; z-index: 4; bottom: calc(10px + var(--waiter-safe-bottom)); left: 50%;
  transform: translateX(-50%); width: min(708px, calc(100% - 32px)); min-height: 48px;
  box-shadow: 0 0 0 14px var(--waiter-ground);
}
#app[data-stage="detail"] #openMenu:active { transform: translateX(-50%) translateY(1px); }
#tableCard #tableSummary:not(:empty) { padding: 12px 16px 12px 34px; border-radius: 10px; border: 1px solid var(--waiter-line); background: #fff; }
#menuCard { scroll-margin-top: 108px; }
#menuCard > .row { gap: 7px; }
#menuCard .stage-heading { margin-bottom: 7px; }
#menuCard .stage-heading h2 { font-size: 31px; }
.help-wrap { flex: none; }
.help-trigger { width: 44px; min-height: 44px; padding: 0; border: 1px solid var(--waiter-line); border-radius: 50%; color: var(--waiter-rust-dark); background: #fff; }
.help-popover { position: fixed; z-index: 10; width: min(280px, calc(100vw - 24px)); padding: 12px 14px; border: 1px solid var(--waiter-line); border-radius: 10px; color: var(--waiter-ink); background: #fff; box-shadow: 0 8px 28px rgb(22 36 48 / 18%); font-size: 14px; line-height: 1.45; }
.help-popover[hidden] { display: none; }
#catalogSearch { display: flex; gap: 6px; margin: 6px 0 7px; }
#catalogSearch input { flex: 1; width: auto; }
#clearSearch { min-width: 64px; padding-inline: 8px; }
#categories { display: flex; gap: 6px; overflow: auto; padding: 0 0 8px; scroll-margin-top: 108px; scrollbar-width: thin; }
#categories button { flex: none; min-height: 44px; padding: 7px 11px; border: 1px solid #cfd8dd; border-radius: 8px; color: #344550; background: #fff; white-space: nowrap; }
#categories button.active { border-color: #283541; color: #fff; background: #283541; }
#products { overflow: hidden; border: 1px solid var(--waiter-line); border-radius: 11px; background: #fff; }
.product { display: flex; align-items: center; justify-content: space-between; gap: 5px; min-height: 53px; padding: 4px 8px 4px 11px; border-top: 1px solid #e2e7e9; }
.product:first-child { border-top: 0; }
.product > span { flex: 1; min-width: 0; font-size: 15px; font-weight: 650; line-height: 1.24; overflow-wrap: anywhere; }
.product-count { display: block; margin-top: 2px; color: var(--waiter-rust-dark); font-size: 11px; font-weight: 650; }
.product-actions { display: flex; flex: none; align-items: center; justify-content: flex-end; gap: 2px; max-width: 48%; }
.product-actions button { display: inline-flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; padding: 4px 6px; border: 1px solid #e8c4b0; border-radius: 8px; color: #a53d14; background: #fff4ec; }
.product-actions .with-note { min-width: 44px; border-color: transparent; color: #556473; background: transparent; font-size: 12px; }
.product-with-halves { flex-wrap: wrap; }
.product-with-halves > span { width: 100%; }
.product-with-halves .product-actions { width: 100%; max-width: none; justify-content: space-between; }
#productRange, #noResults { margin: 6px 0 0; }
#showMoreProducts { display: block; margin: 8px auto 0; }

#draftCard { margin-top: 18px; }
#draftCard .stage-heading { margin-bottom: 8px; }
#draftLegend { min-height: 36px; padding: 0 2px; }
#draft { overflow: hidden; border: 1px solid var(--waiter-line); border-radius: 11px; background: #fff; }
#draft:not(:has(.line)) { padding: 10px 12px; border: 1px dashed #b9c4cb; }
.line { padding: 10px 10px; border-bottom: 1px solid #e2e7e9; }
.line:last-child { border-bottom: 0; }
.line small { display: block; color: var(--waiter-muted); }
.line textarea { width: 100%; min-height: 44px; margin-top: 7px; resize: vertical; }
.line > .row { justify-content: space-between; gap: 6px; }
.stepper { display: flex; align-items: center; gap: 4px; flex: none; }
.stepper button { display: grid; place-items: center; width: 44px; min-height: 44px; padding: 0; border: 1px solid #d8dfe2; border-radius: 8px; color: #334653; background: #f3f5f6; }
.stepper output { min-width: 20px; text-align: center; }
.stepper .with-note, button.edit-line-note { width: auto; min-width: 44px; padding: 0 7px; border-color: transparent; color: #556473; background: transparent; font-size: 12px; }
#clearDraft { margin-top: 8px; }
#reviewHistory { margin-top: 12px; padding: 0 12px 8px; border: 1px solid var(--waiter-line); border-radius: 10px; background: #f0f3f4; }
#reviewHistory summary { display: flex; align-items: center; justify-content: space-between; min-height: 44px; cursor: pointer; font-size: 14px; font-weight: 700; }
#reviewHistory ul { padding-left: 19px; }
#reviewHistory li { margin-block: 4px; overflow-wrap: anywhere; }
#reviewNotice { margin: 10px 0 0; }
#pendingCard { margin-block: 10px; padding: 12px; border: 1px solid #e3b684; border-radius: 10px; background: #fff5e8; }
#pendingCard .row { flex-wrap: wrap; }
#printCard { margin-top: 10px; }

button.secondary { border: 1px solid #cbd4da; color: #344b59; background: #fff; }
button.secondary:hover:not(:disabled) { border-color: #c99b80; color: var(--waiter-rust-dark); background: #fff7f2; }
button:not(.secondary):not(.table-tile):not(.help-trigger):hover:not(:disabled) { background: #96380f; }
#pairing .stage-heading { margin-bottom: 14px; }
#pairForm .row { align-items: stretch; }
#pairForm .row > input { flex: 1; }
#pairMessage { scroll-margin-block: 104px; }

/* Send dock sits in its own compact stack and clears the home indicator. */
#sendBar { position: fixed; z-index: 6; right: 0; bottom: 0; left: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px max(12px, calc((100vw - 708px) / 2)) calc(9px + var(--waiter-safe-bottom)); border-top: 1px solid #cdd5db; background: rgb(255 255 255 / 98%); }
#dockSummary, #dockActions { width: 100%; max-width: 708px; }
#dockSummary { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 20px; color: var(--waiter-muted); font-size: 12px; }
#dockSummary > * { min-width: 0; overflow-wrap: anywhere; }
#dockActions { display: flex; gap: 8px; }
#dockActions button { min-width: 0; flex: 1; padding: 7px 10px; border-radius: 9px; color: #fff; background: #bd420f; white-space: normal; }
#dockActions button.secondary { color: #344b59; background: #fff; }
#send[hidden] ~ #confirmOnly:not([hidden]) { color: #fff; background: #bd420f; }
#sendBar[data-stage="review"] #dockActions { flex-direction: column; gap: 6px; }
#sendBar[data-stage="review"] #dockActions button { flex: none; width: 100%; min-height: 46px; }
body:has(#sendBar[data-stage="review"]:not([hidden])) main { padding-bottom: calc(166px + var(--waiter-safe-bottom)); }
#printDialog .scope-choice { display: block; min-height: 56px; text-align: left; padding: 10px 12px; }
#printDialog .scope-choice[aria-pressed="true"] { border-color: #aa4019; box-shadow: inset 0 0 0 1px #aa4019; background: #fff4ec; color: #81370f; }
#printDialog .scope-choice[aria-pressed="true"]::before { content: "✓  "; }
.scope-choice small { display: block; color: #536270; font-weight: 400; }
.count { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; padding: 2px 6px; border-radius: 5px; background:#e8ecef; color:#40515e; font-size: 13px; }
#draftLegend { background: #fff; border: 1px solid var(--waiter-line); border-top: 3px solid #c2410c; border-radius: 11px 11px 0 0; padding: 9px 12px; }
#draftLegend:not([hidden]) + #draft { margin: 0; border-radius: 0 0 11px 11px; border-top: 0; }
#draftUnits { color: #813910; background: #f8e7da; }
#myTables .table-number::before { content: "MESA"; font-size: 9px; letter-spacing: .08em; line-height: 1.4; }
#myTables .table-tile::after { content: "›"; color: var(--waiter-muted); }
.line > .row > strong, .table-copy, #stageTable, .edit-line-note { overflow-wrap: anywhere; }
button.edit-line-note { max-width: 100%; text-align: left; }
#reviewOrder { position: relative; }
#reviewUnits { display: inline-grid; place-items: center; min-width: 23px; height: 23px; margin-left: 6px; padding: 0 5px; border-radius: 6px; color: #92360e; background: #fff; font-size: 13px; }
#addedToast { bottom: calc(104px + var(--waiter-safe-bottom)); max-width: calc(100% - 24px); overflow-wrap: anywhere; }

/* Dialogs are modal sheets on phones, with their controls reachable above safe area. */
#sessionDialog, #printDialog, #itemDialog {
  position: fixed; inset: auto 0 0; width: 100%; max-width: none; max-height: min(88dvh, 760px); overflow: auto;
  margin: 0; padding: 20px max(18px, calc((100vw - 560px) / 2)) calc(18px + var(--waiter-safe-bottom));
  border: 1px solid var(--waiter-line); border-bottom: 0; border-radius: 18px 18px 0 0; color: var(--waiter-ink); background: #fff;
  box-shadow: 0 -12px 40px rgb(22 36 48 / 18%);
}
#sessionDialog[open], #printDialog[open], #itemDialog[open] { display: block; }
#sessionDialog::backdrop, #printDialog::backdrop, #itemDialog::backdrop { background: rgb(23 36 50 / 48%); backdrop-filter: blur(2px); }
#sessionDialog h2, #printDialog h2, #itemDialog h2 { margin: 3px 0 8px; font-size: 24px; letter-spacing: -.65px; }
#sessionDialog button, #printDialog button, #itemDialog button { display: block; width: 100%; margin-top: 8px; }
#sessionDialog details, #reviewHistory { color: var(--waiter-ink); }
#sessionDialog details { padding: 10px 0; }
#sessionDialog details summary { min-height: 44px; padding-top: 9px; cursor: pointer; font-weight: 650; }
#sessionDialog details p { color: var(--waiter-muted); font-size: 14px; }
#itemDialog label { display: block; margin: 11px 0 4px; }
#itemDialog .row { gap: 8px; margin-top: 12px; }
#itemDialog .row button { flex: 1; }

@media (min-width: 620px) {
  #myTables { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  #myTables .table-tile:nth-child(odd) { border-right: 1px solid #e2e7e9; }
  #myTables .table-tile:last-child:nth-child(odd) { border-bottom: 0; }
  #myTables .table-tile { border-bottom: 1px solid #e2e7e9; }
  main { padding-top: 20px; }
}
@media (max-width: 390px) {
  .topbar { gap: 6px; padding-inline: 12px; }
  .brand-main { gap: 6px; font-size: 16px; }
  .brand-main svg, .brand-main img { width: 31px; height: 31px; }
  #connection { font-size: 11px; }
  #connection::before { margin-right: 4px; }
  #sessionMenuTrigger { padding-left: 7px; font-size: 13px; }
  #stageContext { padding-inline: 12px; }
  main { padding: 13px 12px calc(118px + var(--waiter-safe-bottom)); }
  .stage-heading { margin-bottom: 11px; }
  .stage-heading h2 { font-size: 33px; }
  #myTablesSection h3, #otherTablesSection h3 { margin-top: 14px; }
  #otherTables { gap: 6px; }
  #otherTables button.table-tile { gap: 6px; padding-inline: 6px; font-size: 14px; }
  #otherTables .table-number { width: 28px; }
  .product { min-height: 51px; padding-inline: 7px; }
  .product > span { font-size: 15px; }
  .product-actions { gap: 0; max-width: 51%; }
  .product-actions button { min-width: 44px; padding-inline: 4px; }
  .product-actions .with-note { min-width: 44px; padding-inline: 2px; font-size: 13px; }
  #sendBar { padding-inline: 12px; }
  #dockActions { gap: 6px; }
  #dockActions button { padding-inline: 7px; font-size: 14px; }
}
@media (max-width: 390px) and (min-width: 341px) {
  #categories button { padding-inline: 9px; }
}
@media (max-width: 340px) {
  .topbar { gap: 4px; padding-inline: 8px; }
  .brand-main { gap: 4px; font-size: 15px; }
  .brand-main svg, .brand-main img { width: 28px; height: 28px; }
  #connection { font-size: 10px; }
  #sessionMenuTrigger { padding-left: 5px; font-size: 12px; }
  main { padding-inline: 10px; }
  #tableLookup .row { gap: 5px; }
  #openTableNumber { min-width: 72px; padding-inline: 7px; }
  #otherTables button.table-tile { font-size: 13px; }
  .product-actions { max-width: 53%; }
  #dockActions button { font-size: 13px; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { scroll-behavior: auto !important; transition-duration: .01ms !important; } }
`;
