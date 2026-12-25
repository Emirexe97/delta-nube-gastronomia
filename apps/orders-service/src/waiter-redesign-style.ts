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
  --waiter-safe-top: env(safe-area-inset-top, 0px);
  --waiter-gutter: max(clamp(10px, 3.6vw, 18px), env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px));
}
* { box-sizing: border-box; }
html { min-height: 100%; background: var(--waiter-ground); scroll-padding-block: calc(112px + var(--waiter-safe-top)) calc(150px + var(--waiter-safe-bottom)); }
body {
  display: flex; flex-direction: column; min-height: 100vh; min-height: 100dvh; margin: 0; padding: 0;
  color: var(--waiter-ink); background: var(--waiter-ground);
  font: 16px/1.38 "Segoe UI", system-ui, -apple-system, sans-serif; font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
button, input, select, textarea { font: inherit; }
button { min-height: 44px; max-width: 100%; color: #fff; font-weight: 650; cursor: pointer; touch-action: manipulation; transition: background-color .16s ease, border-color .16s ease, transform .12s ease; }
button:active:not(:disabled) { transform: translateY(1px); }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 3px solid #a94319; outline-offset: 3px; box-shadow: 0 0 0 2px #fff; }
[hidden] { display: none !important; }

/* Header markup uses a .topbar div inside the sticky header. */
body > header {
  position: sticky; z-index: 5; top: 0; margin: 0; padding: var(--waiter-safe-top) 0 0; border: 0;
  color: #fff; background: #202c38; backdrop-filter: none;
}
.topbar {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  width: 100%; max-width: 744px; min-height: 54px; margin: 0 auto;
  padding: 4px var(--waiter-gutter); color: #fff; background: #202c38;
}
.brand-main { display: flex; align-items: center; gap: 8px; min-width: 0; margin: 0; color: #fff; font-size: 18px; font-weight: 720; letter-spacing: -.4px; line-height: 1.05; }
.brand-main svg, .brand-main img { display: block; width: 34px; height: 34px; flex: none; border-radius: 9px; }
#connection { flex: 0 1 auto; min-width: 0; margin-left: auto; color: #e0ebe7; font-size: 13px; line-height: 1.2; }
#connection::before { content: ""; display: inline-block; width: 8px; height: 8px; margin: 0 6px 1px 0; border-radius: 50%; background: #a6adb2; }
#connection[data-state="online"]::before { background: #87dbab; }
#connection[data-state="offline"], #connection[aria-label*="Sin conexión"] { color: #ffe1bd; }
#connection[data-state="offline"]::before { background: #ffc474; }
#sessionMenuTrigger { display: flex; align-items: center; gap: 5px; min-height: 44px; min-width: 44px; max-width: 35%; padding: 2px 0 2px 10px; border: 0; border-left: 1px solid #56636e; border-radius: 0; color: #fff; background: transparent; }
#welcome { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#sessionMenuTrigger:hover { color: #ffe2ce; background: transparent; }
#stageContext {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  min-height: 46px; padding: 1px max(var(--waiter-gutter), calc((100% - 708px) / 2));
  color: var(--waiter-ink); background: #fff; border-bottom: 1px solid var(--waiter-line);
}
#stageContext > * { min-width: 0; }
#stageContext button { min-height: 44px; padding: 5px 7px 5px 0; border: 0; color: var(--waiter-rust-dark); background: transparent; }
#stageContext button.secondary { color: var(--waiter-rust-dark); background: transparent; }
#stageBack { flex-shrink: 0; min-width: 54px; max-width: 100%; white-space: nowrap; }
#stageTable { font-weight: 700; text-align: right; overflow-wrap: anywhere; line-height: 1.2; }

main { flex: 1 0 auto; width: 100%; max-width: 744px; margin: 0 auto; padding: 18px var(--waiter-gutter) calc(18px + var(--waiter-safe-bottom)); }
#pairing.card, #tableChooser, #tableCard, #menuCard, #draftCard, #pendingCard, #printCard {
  overflow: visible; margin: 0; padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none;
}
#appMessage { display: block; position: relative; z-index: 1; max-width: 100%; margin: 0 0 12px; padding: 10px 12px; border-radius: 9px; overflow-wrap: anywhere; scroll-margin-block: 112px; }
#appMessage:empty { display: none; }
.stage-heading { margin: 0 0 14px; }
.eyebrow { margin: 0 0 6px; color: #884224; font-size: 12px; font-weight: 700; line-height: 1.25; letter-spacing: 1.1px; text-transform: uppercase; }
.step { display: flex; align-items: center; gap: 9px; }
.step::after { content: ""; flex: 0 0 17px; height: 4px; margin-right: 42px; border-radius: 2px; background: var(--waiter-rust); box-shadow: 21px 0 var(--step-2, #cfd7dd), 42px 0 var(--step-3, #cfd7dd); }
#menuCard, #draftCard { --step-2: var(--waiter-rust); }
#draftCard { --step-3: var(--waiter-rust); }
#app[data-stage="legacy"] .step, #app[data-stage="legacy"] #catalogHint { display: none; }
.stage-heading h2 { margin: 0; color: var(--waiter-ink); font-size: clamp(26px, 7.5vw, 34px); font-weight: 700; line-height: 1.12; letter-spacing: -.9px; }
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
#openTableNumber { flex: none; min-width: 86px; padding-inline: 12px; border-radius: 9px; }
#tableLookupMessage { margin: 8px 0 0; }
#myTablesSection h3, #otherTablesSection h3 { margin: 18px 0 8px; font-size: 20px; line-height: 1.2; letter-spacing: -.4px; }
#myTables { display: flex; flex-direction: column; gap: 0; overflow: hidden; border: 1px solid var(--waiter-line); border-radius: 12px; background: #fff; }
button.table-tile { display: flex; align-items: center; gap: 11px; width: 100%; min-height: 68px; padding: 8px 12px; border: 0; border-bottom: 1px solid #e2e7e9; border-radius: 0; color: var(--waiter-ink); text-align: left; background: #fff; }
#myTables .table-tile:last-child { border-bottom: 0; }
button.table-tile:hover { background: #fff9f5; }
.table-number { display: flex; flex: none; flex-direction: column; align-items: center; justify-content: center; min-width: 50px; max-width: 48%; padding: 4px; min-height: 48px; border-radius: 9px; color: #344b59; background: #edf1f4; font-size: 23px; font-weight: 700; line-height: 1; }
.has-order .table-number { color: #88401d; background: var(--waiter-peach); }
.table-copy { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
.table-copy strong { font-size: 16px; }
.table-copy small { color: var(--waiter-muted); font-size: 13px; font-weight: 400; }
#otherTables { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 136px), 1fr)); gap: 8px; }
#otherTables button.table-tile { min-height: 60px; gap: 8px; padding: 7px 8px; border: 1px solid var(--waiter-line); border-radius: 10px; }
#otherTables .table-number { min-width: 38px; min-height: 40px; font-size: 20px; }
#otherTables .table-copy strong { font-size: 14px; line-height: 1.2; }
#otherTables .table-tile:not(.has-order) .table-copy strong { font-weight: 500; color: var(--waiter-muted); }
#legacyTables { margin-block: 12px; }
#table { width: 100%; margin-top: 5px; }
#reconnect { display: block; margin: 8px 0 0 auto; }
#tablesExpiry { margin-top: 7px; }

/* Cards are visually flat; list and order content carry the borders. */
#tableCard { margin-bottom: 16px; }
#tableCard > h2, #menuCard > h2, #draftCard > h2, #pendingCard > h2, #printCard > h2 { margin: 0 0 10px; font-size: 19px; letter-spacing: -.4px; }
#tableSummary { padding-left: 20px; }
#tableSummary li { margin-block: 5px; overflow-wrap: anywhere; }
#openMenu { display: block; width: 100%; min-height: 52px; border-radius: 10px; font-size: 17px; }
#resumeDraft { margin-bottom: 8px; }
#tableCount { margin: 22px 0 8px; font-weight: 600; }
#tableSummary { margin: 0 0 12px; }
#reprint { font-size: 14px; }
#tableCard #tableSummary:not(:empty) { padding: 12px 16px 12px 34px; border-radius: 10px; border: 1px solid var(--waiter-line); background: #fff; }
#menuCard { scroll-margin-top: 108px; }
#menuCard > .row { gap: 7px; }
#menuCard .stage-heading { margin-bottom: 7px; }
#catalogHint { margin: 0 0 10px; font-size: 14px; }
#catalogHint strong { color: var(--waiter-rust); font-size: 18px; line-height: 1; }
.help-wrap { flex: none; }
.help-trigger { width: 44px; min-height: 44px; padding: 0; border: 1px solid var(--waiter-line); border-radius: 50%; color: var(--waiter-rust-dark); background: #fff; }
.help-popover { position: fixed; z-index: 10; width: min(280px, calc(100vw - 24px)); padding: 12px 14px; border: 1px solid var(--waiter-line); border-radius: 10px; color: var(--waiter-ink); background: #fff; box-shadow: 0 8px 28px rgb(22 36 48 / 18%); font-size: 14px; line-height: 1.45; }
.help-popover[hidden] { display: none; }
#catalogSearch { display: flex; gap: 6px; margin: 6px 0 7px; }
#catalogSearch input { flex: 1; width: auto; }
#clearSearch { min-width: 64px; padding-inline: 8px; }
#categories { display: flex; gap: 6px; overflow: auto; padding: 0 0 8px; scroll-margin-top: 108px; scrollbar-width: thin; }
#categories button { flex: none; min-height: 44px; padding: 7px 11px; border: 1px solid #cfd8dd; border-radius: 8px; color: #344550; background: #fff; white-space: normal; line-height: 1.2; }
#categories button.active { border-color: #283541; color: #fff; background: #283541; }
#products { overflow: hidden; border: 1px solid var(--waiter-line); border-radius: 11px; background: #fff; }
.product { display: flex; align-items: center; justify-content: space-between; gap: 5px; min-height: 58px; padding: 6px 8px 6px 11px; border-top: 1px solid #e2e7e9; }
.product:first-child { border-top: 0; }
.product.in-order { background: #fff7f1; box-shadow: inset 3px 0 var(--waiter-rust); }
.product > span { flex: 1; min-width: 0; font-size: 16px; font-weight: 650; line-height: 1.24; overflow-wrap: anywhere; }
.product-count { display: block; margin-top: 2px; color: var(--waiter-rust-dark); font-size: 13px; font-weight: 650; }
.product-actions { display: flex; flex: none; align-items: center; justify-content: flex-end; gap: 6px; max-width: 60%; }
.product-actions button { display: inline-flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; padding: 4px 6px; border: 1px solid #e8c4b0; border-radius: 8px; color: #a53d14; background: #fff4ec; }
.product-actions button.with-note { min-width: 44px; border-color: transparent; color: #465967; background: transparent; font-size: 14px; }
.product-actions button[data-product-id], .product-actions button.remove-unit { width: 44px; height: 44px; font-size: 24px; line-height: 1; }
.product-actions button[data-product-id] { color: white; border: 0; background: var(--waiter-rust); }
.product-with-halves { flex-wrap: wrap; padding-block: 10px; }
.product-with-halves > span { flex-basis: 100%; }
.product-with-halves .product-actions { width: 100%; max-width: none; }
.product-with-halves .with-note { margin-right: auto; }
#productRange, #noResults { margin: 6px 0 0; }
#showMoreProducts { display: block; margin: 8px auto 0; }

#app[data-stage="legacy"] #draftCard { margin-top: 18px; }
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
#parkDraft { width: 100%; margin-top: 12px; }
#clearDraft { margin-top: 6px; padding: 8px 4px; color: #8e3822; font-size: 14px; background: transparent; border-color: transparent; }
#reviewHistory { margin-top: 12px; padding: 0 12px; border: 1px solid var(--waiter-line); border-radius: 10px; background: #f0f3f4; }
#reviewHistory summary { min-height: 44px; padding: 12px 0; cursor: pointer; font-size: 14px; font-weight: 700; }
#reviewHistory ul { padding-left: 19px; }
#reviewHistory li { margin-block: 4px; overflow-wrap: anywhere; }
#reviewNotice { margin: 10px 0; font-size: 14px; }
#pendingCard { margin-block: 10px; padding: 12px; border: 1px solid #e3b684; border-radius: 10px; background: #fff5e8; }
#pendingCard .row { flex-wrap: wrap; }
#printCard { margin: 0 0 16px; }

button.secondary { border: 1px solid #cbd4da; color: #344b59; background: #fff; }
button.secondary:hover:not(:disabled) { border-color: #c99b80; color: var(--waiter-rust-dark); background: #fff7f2; }
button:not(.secondary):not(.table-tile):not(.help-trigger):hover:not(:disabled) { background: #96380f; }
#pairing .stage-heading { margin-bottom: 14px; }
#pairForm .row { align-items: stretch; }
#pairForm .row > input { flex: 1; }
#pairMessage { scroll-margin-block: 104px; }

/* Sticky stays in the document: the last dish clears even a wrapped, two-action dock. */
#sendBar { position: sticky; z-index: 6; bottom: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px var(--waiter-gutter) calc(9px + var(--waiter-safe-bottom)); border-top: 1px solid #cdd5db; background: #fff; }
#dockSummary, #dockActions { width: 100%; max-width: 708px; }
#dockSummary { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 20px; color: var(--waiter-muted); font-size: 14px; }
#dockTable { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--waiter-ink); }
#dockCount { flex: none; }
#dockActions { display: flex; gap: 8px; }
#dockActions button { min-width: 0; min-height: 48px; flex: 1; padding: 7px 10px; border-radius: 9px; color: #fff; background: #bd420f; white-space: normal; }
#dockActions button.secondary { color: #344b59; background: #fff; }
#send[hidden] ~ #confirmOnly:not([hidden]) { color: #fff; background: #bd420f; }
#sendBar[data-stage="review"] #dockActions { flex-direction: column; gap: 6px; }
#sendBar[data-stage="review"] #dockActions button { flex: none; width: 100%; min-height: 46px; }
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
button.secondary.edit-line-note { max-width: 100%; min-height: 44px; padding-inline: 0; text-align: left; font-size: 14px; color: var(--waiter-rust-dark); border: 0; background: transparent; }
button.edit-line-note::before { content: "✎"; margin-right: 6px; font-size: 17px; }
#reviewOrder { position: relative; }
#reviewUnits { display: inline-grid; place-items: center; min-width: 23px; height: 23px; margin-left: 6px; padding: 0 5px; border-radius: 6px; color: #92360e; background: #fff; font-size: 13px; }
#sendBar[data-stage="catalog"] #addedToast {
  position: static; transform: none; width: 100%; max-width: 708px; padding: 0; line-height: 20px;
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: #246046; background: transparent; font-size: 14px; font-weight: 650;
}
#sendBar[data-stage="catalog"] #addedToast:not([hidden]) + #dockSummary { display: none; }

/* Dialogs are modal sheets on phones, with their controls reachable above safe area. */
#sessionDialog, #printDialog, #itemDialog {
  position: fixed; inset: auto 0 0; width: 100%; max-width: none; max-height: 90vh; max-height: min(92dvh, 760px); overflow: auto; overscroll-behavior: contain;
  margin: 0; padding: 20px max(var(--waiter-gutter), calc((100% - 560px) / 2)) calc(18px + var(--waiter-safe-bottom));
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
#noteHint { margin: 0 0 12px; }
#itemForm, #itemForm > *, #itemForm select { min-width: 0; max-width: 100%; }

@media (min-width: 620px) {
  #myTables { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  #myTables .table-tile:nth-child(odd) { border-right: 1px solid #e2e7e9; }
  #myTables .table-tile:last-child:nth-child(odd) { border-bottom: 0; }
  #myTables .table-tile { border-bottom: 1px solid #e2e7e9; }
  main { padding-top: 20px; }
}
@media (max-width: 390px) {
  .topbar { gap: 6px; }
  .brand-main { gap: 6px; font-size: 16px; }
  .brand-main svg, .brand-main img { width: 31px; height: 31px; }
  #connection { font-size: 12px; }
  #connection::before { margin-right: 4px; }
  #sessionMenuTrigger { padding-left: 7px; font-size: 14px; }
  main { padding-top: 14px; }
  .stage-heading { margin-bottom: 11px; }
  #myTablesSection h3, #otherTablesSection h3 { margin-top: 14px; }
  #otherTables { gap: 6px; }
  #otherTables button.table-tile { gap: 6px; padding-inline: 6px; font-size: 14px; }
  #otherTables .table-number { min-width: 34px; }
  .product { min-height: 51px; padding-inline: 7px; }
  .product > span { font-size: 15px; }
  .product-actions { gap: 4px; }
  .product-actions button { min-width: 44px; padding-inline: 4px; }
  .product-actions .with-note { min-width: 44px; padding-inline: 2px; font-size: 13px; }
  #dockActions { gap: 6px; }
  #dockActions button { padding-inline: 7px; }
}
@media (max-width: 390px) and (min-width: 341px) {
  #categories button { padding-inline: 9px; }
}
@media (max-width: 340px) {
  .topbar { gap: 6px; }
  .brand-main { gap: 4px; font-size: 15px; }
  .brand-main svg, .brand-main img { width: 28px; height: 28px; }
  #sessionMenuTrigger { padding-left: 5px; }
  #tableLookup .row { gap: 5px; }
  #openTableNumber { min-width: 72px; padding-inline: 7px; }
  #tableNumber { padding-inline: 6px; }
  #stageBack { font-size: 14px; }
  .product-with-halves .product-actions { gap: 3px; font-size: 14px; }
  #itemDialog .row button { padding-inline: 6px; }
}
@media (max-width: 310px) {
  #tableLookup .row { flex-direction: column; }
  #tableNumber { flex: none; }
  .line > .row { flex-wrap: wrap; }
  .product > span { font-size: 14px; }
}
@media (max-height: 480px) {
  html { scroll-padding-block: 56px 100px; }
  body > header { top: -54px; }
  main { padding-block: 10px; }
  #sendBar { gap: 3px; padding-block: 4px calc(5px + var(--waiter-safe-bottom)); }
  #sessionDialog, #printDialog, #itemDialog { max-height: 96dvh; padding-block: 12px calc(10px + var(--waiter-safe-bottom)); }
  #sendBar[data-stage="review"] #dockActions { flex-direction: row; }
  #sendBar[data-stage="review"] #dockActions button { flex: 1; line-height: 1.15; }
}
@media (max-height: 480px) and (min-width: 481px) {
  body > header:has(#stageContext:not([hidden])) { top: 0; display: flex; flex-direction: row-reverse; }
  #stageContext:not([hidden]) { flex: 1; min-width: 0; border: 0; }
  header:has(#stageContext:not([hidden])) .topbar { width: auto; max-width: 39%; min-height: 46px; padding-block: 1px; }
  header:has(#stageContext:not([hidden])) .brand-main { display: none; }
  #stageBack, #stageTable, #sessionMenuTrigger { font-size: 14px; }
  #sessionMenuTrigger { max-width: 52%; }
  #menuCard { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 12px; }
  #menuCard > * { grid-column: 1 / -1; min-width: 0; }
  #menuCard > .row.split { grid-column: 1; }
  #catalogSearch { grid-column: 2; margin-top: 0; }
  #catalogHint { display: none; }
  .stage-heading h2 { font-size: 22px; }
  .eyebrow { margin-bottom: 2px; }
}
@media (max-height: 350px) and (max-width: 480px) {
  body > header, #sendBar { position: static; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { scroll-behavior: auto !important; transition-duration: .01ms !important; } }

/* Approved compact flow; keep the legacy and pairing layouts independent. */
body:has(#app[data-stage]:not([data-stage="legacy"])) {
  --waiter-ink: #172d3c; --waiter-muted: #536777; --waiter-line: #d4dee4;
  --waiter-rust: #bd410e; --waiter-rust-dark: #9a360a;
  --waiter-peach: #fff2e9; --waiter-ground: #f4f6f7;
}
body:has(#app[data-stage]:not([data-stage="legacy"])) > header {
  background: #182f40; color: white;
}
body:has(#app[data-stage]:not([data-stage="legacy"])) .topbar {
  background: #182f40; min-height: 50px; padding-block: 3px; gap: 8px;
}
body:has(#app[data-stage]:not([data-stage="legacy"])) > header:has(#stageContext:not([hidden])) {
  display: flex; flex-flow: row nowrap; align-items: center; justify-content: center;
}
body:has(#app[data-stage]:not([data-stage="legacy"])) header:has(#stageContext:not([hidden])) .topbar {
  width: auto; flex: 0 1 30%; min-width: 0; margin: 0; justify-content: flex-end; max-width: none; padding-left: 0;
  padding-right: max(var(--waiter-gutter), calc((100vw - 708px) / 2));
}
body:has(#app[data-stage]:not([data-stage="legacy"])) header:has(#stageContext:not([hidden])) .brand-main {
  display: none;
}
body:has(#app[data-stage]:not([data-stage="legacy"])) #stageContext:not([hidden]) {
  order: -1; flex: 1; min-width: 0; min-height: 50px; border: 0; background: #182f40; color: white;
  padding: 2px 0 2px max(var(--waiter-gutter), calc((100vw - 708px) / 2));
  display: grid; grid-template-columns: minmax(64px, .9fr) minmax(0, 1.3fr); gap: 6px;
}
header:has(#stageContext:not([hidden])) #connection[data-state="online"] { font-size: 0; flex: none; }
header:has(#stageContext:not([hidden])) #connection[data-state="online"]::before { margin-right: 0; }
header:has(#stageContext:not([hidden])) #connection:not([data-state="online"]) { overflow-wrap: anywhere; }
header:has(#stageContext:not([hidden])) #sessionMenuTrigger { min-width: 44px; }
body:has(#app[data-stage]:not([data-stage="legacy"])) #stageContext button,
body:has(#app[data-stage]:not([data-stage="legacy"])) #stageContext button.secondary {
  color: white; background: transparent; padding: 4px 0; text-align: left; justify-self: start;
}
body:has(#app[data-stage]:not([data-stage="legacy"])) #stageTable {
  text-align: center; font-size: clamp(18px, 5.5vw, 23px); line-height: 1.15;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
}
body:has(#app[data-stage]:not([data-stage="legacy"])) #sessionMenuTrigger {
  border: 0; max-width: 100%; padding-inline: 4px; color: #dae8ef;
}
#app[data-stage]:not([data-stage="legacy"]) .step,
#app[data-stage]:not([data-stage="legacy"]) .eyebrow { display: none; }
#app[data-stage]:not([data-stage="legacy"]) .stage-heading { margin: 0 0 12px; }
#app[data-stage]:not([data-stage="legacy"]) .stage-heading h2 {
  font-size: clamp(24px, 6.8vw, 28px); line-height: 1.15; letter-spacing: -.85px;
}
#app[data-stage]:not([data-stage="legacy"]) .stage-heading p:not(.eyebrow) { margin-top: 5px; }
#app[data-stage]:not([data-stage="legacy"]) #tableLookup { margin: 0 0 12px; }
#app[data-stage]:not([data-stage="legacy"]) #tableLookup .row { flex-direction: row; }
#app[data-stage]:not([data-stage="legacy"]) #tableLookup #tableNumber {
  flex: 1; width: 100%; min-height: 48px; border-radius: 12px;
}
#app[data-stage]:not([data-stage="legacy"]) #openTableNumber,
#app[data-stage]:not([data-stage="legacy"]) #otherTablesTitle,
#app[data-stage]:not([data-stage="legacy"]) #myTablesSection { display: none !important; }
#app[data-stage]:not([data-stage="legacy"]) #tableFilters {
  display: flex; gap: 6px; margin: 0 0 12px;
}
#tableFilters button {
  flex: 1; min-width: 0; min-height: 44px; padding: 5px; gap: 4px;
  border: 1px solid var(--waiter-line); border-radius: 10px; color: var(--waiter-ink);
  background: white; font-size: 14px; line-height: 1.15;
}
#tableFilters button[aria-pressed="true"], #categories button[aria-pressed="true"] {
  color: white; border-color: #182f40; background: #182f40;
}
#draftCount {
  display: inline-block; min-width: 20px; padding: 2px 4px; border-radius: 6px;
  font-size: 13px; color: #9c3907; background: #ffe2cb;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  min-width: 0; min-height: 86px; gap: 5px; padding: 8px 2px;
  text-align: center; border: 1px solid var(--waiter-line); border-radius: 14px;
  color: var(--waiter-ink); background: white; box-shadow: 0 1px 2px #192e420a;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-number {
  display: block; min-height: 0; min-width: 0; max-width: 100%; padding: 0;
  color: inherit; background: transparent; font-size: 32px; font-weight: 650; line-height: 1.05;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-copy {
  flex: none; display: block; width: 100%; min-width: 0;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-copy strong:empty { display: none; }
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-copy strong:not(:empty) {
  display: block; font-size: 13px; font-weight: 550; line-height: 1.2;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-copy small:empty { display: none; }
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-copy small {
  display: block; font-size: 13px; line-height: 1.2; font-weight: 550; color: inherit;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile.has-order {
  background: #e8eef3; border-color: #c9d6df; color: #305069;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile.is-mine {
  color: #116657; background: #e6f5f0; border-color: #99cec1;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile.has-draft {
  color: #9a360a; background: #fff2e9; border-color: #e88554;
  box-shadow: inset 0 0 0 .5px #e88554;
}
#app[data-stage]:not([data-stage="legacy"]) #catalogHistory {
  margin-bottom: 12px; border: 1px solid #b8ded4; border-radius: 11px;
  background: #e6f5f0; color: #116657; overflow: hidden;
}
#catalogHistory #tableCount { margin: 0; cursor: pointer; padding: 11px 12px; min-height: 44px; font-weight: 650; }
#catalogHistory #tableSummary { padding: 10px 12px 10px 30px; background: white; color: var(--waiter-ink); margin: 0; }
#app[data-stage]:not([data-stage="legacy"]) #categories {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; overflow: visible; padding: 0; margin: 8px 0;
}
#app[data-stage]:not([data-stage="legacy"]) #categories button {
  min-width: 0; min-height: 44px; padding: 5px 4px; font-size: 14px; border-radius: 10px; white-space: normal; overflow-wrap: anywhere;
}
#app[data-stage]:not([data-stage="legacy"]) #categories button.active {
  color: white; background: #182f40; border-color: #182f40;
}
#app[data-stage]:not([data-stage="legacy"]) #products { border-radius: 14px; }
#app[data-stage]:not([data-stage="legacy"]) .product {
  min-height: 66px; gap: 6px; padding: 7px 10px 7px 13px;
}
#app[data-stage]:not([data-stage="legacy"]) .product.in-order {
  min-height: 85px; background: #fff6f0; box-shadow: inset 4px 0 var(--waiter-rust);
}
#app[data-stage]:not([data-stage="legacy"]) .product > span { display: flex; flex-direction: column; align-items: flex-start; }
#app[data-stage]:not([data-stage="legacy"]) .product-name {
  justify-content: flex-start; text-align: left; padding: 0; color: var(--waiter-ink);
  background: transparent; border: 0; font-size: 16px; font-weight: 650; min-height: 44px;
}
#app[data-stage]:not([data-stage="legacy"]) .product-name:hover,
#app[data-stage]:not([data-stage="legacy"]) .product > span .with-note:hover { background: transparent; color: var(--waiter-rust-dark); }
#app[data-stage]:not([data-stage="legacy"]) .product > span .with-note {
  color: var(--waiter-rust-dark); background: transparent; border: 0; padding: 0;
  font-size: 14px; min-height: 44px; text-align: left;
}
#app[data-stage]:not([data-stage="legacy"]) .product:not(.in-order):not(.product-with-halves) > span .with-note { display: none; }
#app[data-stage]:not([data-stage="legacy"]) .product.in-order .product-name,
#app[data-stage]:not([data-stage="legacy"]) .product.in-order > span .with-note { min-height: 44px; min-width: 44px; }
#app[data-stage]:not([data-stage="legacy"]) .product-actions { gap: 4px; max-width: none; }
#app[data-stage]:not([data-stage="legacy"]) .product-actions button { border-radius: 12px; }
#app[data-stage]:not([data-stage="legacy"]) .product-actions button[data-product-id]:not(.remove-unit) {
  background: #ffede2; border: 1px solid #f7cdb5; color: #b83f0e;
}
#app[data-stage]:not([data-stage="legacy"]) .product.in-order .product-actions button[data-product-id]:not(.remove-unit) {
  background: var(--waiter-rust); color: white; border-color: var(--waiter-rust);
}
#app[data-stage]:not([data-stage="legacy"]) .product-count {
  margin: 0; min-width: 22px; text-align: center; font-size: 20px; color: var(--waiter-ink);
}
#app[data-stage]:not([data-stage="legacy"]) .product-with-halves { flex-wrap: wrap; }
#app[data-stage]:not([data-stage="legacy"]) .product-with-halves > span { flex-basis: 100%; }
#app[data-stage]:not([data-stage="legacy"]) .product-with-halves .product-actions { width: 100%; }
#app[data-stage]:not([data-stage="legacy"]) #addMore {
  width: 100%; min-height: 49px; border-radius: 13px; margin-top: 12px;
}
#receiptActions { display: grid; gap: 10px; margin-top: 18px; }
#receiptActions button { min-height: 50px; }
#app[data-stage="done"] #printCard { padding-top: 40px; text-align: center; }
#app[data-stage="done"] #receiptTitle { font-size: 24px; }
#app[data-stage="done"] #receiptTitle::before { content: "✓"; display: block; margin: 0 auto 14px; width: 68px; height: 68px; border-radius: 50%; background: #e6f5f0; color: #116657; font-size: 46px; }
#app[data-stage="done"] #printStatus { margin-top: 16px; }
#app[data-stage="review"] #draftLegend { border: 0; background: none; color: var(--waiter-muted); padding: 0; font-size: 15px; min-height: 26px; margin: -5px 0 10px; }
#app[data-stage="review"] #draftUnits { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
#app[data-stage="review"] #draftCard:has(#reviewNotice:not([hidden])) #draftLegend { display: none; }
#app[data-stage="review"] #draft { border: 1px solid var(--waiter-line); border-radius: 14px; }
#resumeNotice { padding: 8px 12px; color: #903309; background: #fff2e9; border-radius: 10px; margin: 0 0 10px; }
#sendBar[data-stage="catalog"] #reviewOrder:disabled { color: #516270; background: #dfe7eb; opacity: 1; }
#app:not([data-stage="legacy"]) .product .product-name { width: 100%; overflow-wrap: anywhere; }
#app:not([data-stage="legacy"]) .product > span .with-note { overflow-wrap: anywhere; }
#app:not([data-stage="legacy"]) .product > span .with-note::before { content: "✎ "; }
#app:not([data-stage="legacy"]) .product-with-halves .product-actions { flex-wrap: wrap; }
#app:not([data-stage="legacy"]) .product-with-halves .product-actions button:first-child { margin-right: auto; }
#app:not([data-stage="legacy"]) .product .product-name:hover { background: transparent; color: var(--waiter-rust-dark); }
#app:not([data-stage="legacy"]) #categories button { white-space: normal; overflow-wrap: anywhere; }
#categoryList button { text-align: left; background: #f4f6f7; color: var(--waiter-ink); overflow-wrap: anywhere; }
#categoryList button.active { color: white; background: #182f40; }
#categoryClose { margin-top: 10px; }
#app[data-stage="review"] .line { min-height: 86px; }
#sendBar[data-stage="catalog"], #sendBar[data-stage="review"] {
  gap: 8px; padding-block: 10px calc(12px + var(--waiter-safe-bottom)); background: white;
}
#sendBar[data-stage="catalog"] #dockSummary { display: none; }
#sendBar[data-stage="review"] #dockActions { flex-direction: row; }
#sendBar[data-stage="catalog"] #dockActions button,
#sendBar[data-stage="review"] #dockActions button {
  min-height: 54px; width: 100%; border-radius: 13px; font-size: 17px; background: var(--waiter-rust);
}
#changePrint.secondary {
  width: 100%; max-width: 708px; display: flex; flex-wrap: wrap; justify-content: flex-start;
  align-items: center; gap: 5px; padding: 6px 0; border: 0; color: var(--waiter-muted);
  background: transparent; font-size: 14px; font-weight: 500; text-align: left;
}
#changePrint strong { color: var(--waiter-ink); }
#changePrint span { margin-left: auto; color: var(--waiter-rust-dark); font-weight: 700; }
#categoryDialog {
  position: fixed; inset: auto 0 0; width: 100%; max-width: none; max-height: 92dvh;
  overflow: auto; margin: 0; padding: 18px max(var(--waiter-gutter), calc((100% - 560px) / 2)) calc(18px + var(--waiter-safe-bottom));
  border: 1px solid var(--waiter-line); border-bottom: 0; border-radius: 18px 18px 0 0;
  color: var(--waiter-ink); background: white;
}
#categoryDialog::backdrop { background: rgb(23 36 50 / 48%); }
#categoryList { display: grid; gap: 6px; }
#categoryList button, #categoryClose { min-height: 44px; width: 100%; }
@media (max-width: 363px) {
  #app[data-stage]:not([data-stage="legacy"]) #otherTables { gap: 7px; }
  #app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile { min-height: 77px; }
  #app[data-stage]:not([data-stage="legacy"]) #otherTables .table-number { font-size: 29px; }
  #app[data-stage]:not([data-stage="legacy"]) #otherTables .table-copy small { font-size: 12px; }
  #tableFilters { gap: 4px; }
  #tableFilters button, #app[data-stage]:not([data-stage="legacy"]) #categories button { font-size: 13px; padding-inline: 3px; }
  #app[data-stage]:not([data-stage="legacy"]) .product { padding-inline: 7px; }
  #app[data-stage]:not([data-stage="legacy"]) .product-name { font-size: 15px; }
}
@media (max-width: 310px) {
  #app[data-stage]:not([data-stage="legacy"]) #otherTables { grid-template-columns: repeat(2, minmax(0,1fr)); }
  #app[data-stage]:not([data-stage="legacy"]) #categories { grid-template-columns: repeat(2, minmax(0,1fr)); }
  #tableFilters { flex-wrap: wrap; }
  #tableFilters button { flex: 1 1 75px; }
  #app[data-stage]:not([data-stage="legacy"]) .product { flex-wrap: wrap; }
  #app[data-stage]:not([data-stage="legacy"]) .product-actions { margin-left: auto; }
}
@media (min-width: 515px) {
  #app[data-stage]:not([data-stage="legacy"]) #otherTables { grid-template-columns: repeat(4, minmax(0,1fr)); }
}
@media (max-height: 660px) {
  #app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile { min-height: 72px; }
  #sendBar[data-stage="catalog"], #sendBar[data-stage="review"] { padding-block: 5px calc(6px + var(--waiter-safe-bottom)); gap: 3px; }
  #sendBar[data-stage="catalog"] #dockActions button, #sendBar[data-stage="review"] #dockActions button { min-height: 49px; }
}
@media (max-height: 480px) {
  body:has(#app[data-stage]:not([data-stage="legacy"])) header:has(#stageContext:not([hidden])) .topbar,
  body:has(#app[data-stage]:not([data-stage="legacy"])) #stageContext:not([hidden]) { min-height: 44px; }
}

/* Collection states are independent of draft/ownership indicators. */
.collection-summary {
  display: flex; align-items: baseline; flex-wrap: wrap; justify-content: space-between; gap: 3px 12px;
  margin: 0 0 12px; padding: 9px 11px; border: 1px solid var(--waiter-line);
  border-radius: 10px; background: #fff; color: var(--waiter-ink); font-size: 13px; font-weight: 550;
}
#collectionBalance { color: #512881; font-size: 15px; font-weight: 750; }
#collectionStale { color: #a51e25; font-size: 13px; }
#app[data-stage] #otherTables .table-copy small.collection-balance { margin-top: 2px; font-weight: 750; }
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile[data-collection-state="FREE"] {
  color: #15543a; background: #e5f5eb; border-color: #9bcaae;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile[data-collection-state="OCCUPIED"] {
  color: #813807; background: #fff0de; border-color: #e5b383;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile[data-collection-state="DUE"],
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile[data-collection-state="PARTIAL"] {
  color: #512881; background: #f1e8ff; border-color: #c4a4eb;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile[data-collection-state="PAID"] {
  color: #164d83; background: #e4f0ff; border-color: #9dc1e8;
}
#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile[data-collection-state]:not([data-collection-state="UNKNOWN"]) {
  min-height: 86px; padding: 8px 5px;
}
#app[data-stage] #otherTables .table-copy small.collection-clock::before {
  content: ""; display: inline-block; width: 11px; height: 11px;
  border-radius: 50%; border: 1.5px solid currentColor; margin-right: 4px; vertical-align: -1px;
  background: linear-gradient(currentColor,currentColor) 50% 22% / 1px 43% no-repeat,
    linear-gradient(currentColor,currentColor) 75% 57% / 35% 1px no-repeat;
}
#app[data-stage] #otherTables .table-copy small.collection-clock.is-late,
#app[data-stage] #otherTables .table-copy small.collection-warning { color: #a51e25; font-weight: 750; }
#otherTables .table-tile[data-collection-state]:focus-visible { outline: 3px solid #202c38; outline-offset: 2px; }
@media (max-width: 380px) {
  #app[data-stage]:not([data-stage="legacy"]) #otherTables { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
  #tableFilters:has([data-filter="due"]:not([hidden])) button { flex: 1 1 40%; }
}

#app[data-stage]:not([data-stage="legacy"]) #otherTables .table-tile.unprinted-partial {
  color: #813807; background: #fff0de; border-color: #e5b383;
}

#openSplit { width: 100%; margin: 0 0 12px; }
#splitDialog {
  width: min(440px, calc(100% - 20px)); max-height: calc(100dvh - 24px);
  overflow: auto; padding: 16px; border: 1px solid var(--waiter-line);
  border-radius: 14px; color: var(--waiter-ink); background: #fff;
}
#splitDialog::backdrop { background: rgb(20 30 40 / 50%); }
#splitDialog h2 { margin: 0 0 8px; font-size: 23px; }
#splitDialog p { margin: 8px 0; }
#splitDialog label { display: block; margin: 8px 0 4px; font-weight: 650; }
#splitDialog input, #splitDialog select {
  width: 100%; min-width: 0; min-height: 44px; padding: 8px;
  border: 1px solid #aab7c0; border-radius: 8px; color: var(--waiter-ink); background: #fff;
}
#splitDialog button { min-height: 44px; margin: 5px 0; padding: 8px 12px; border-radius: 9px; }
#splitEditor > button, #splitConfirmation > button, #splitRecovery > button { width: 100%; }
#splitItems label { display: grid; grid-template-columns: minmax(0, 1fr) minmax(84px, 34%); align-items: center; gap: 8px; }
#splitMessage:not(:empty) { padding: 9px; background: #eef3f8; border-radius: 8px; }
#splitHistoryDetails { margin: 10px 0; border-top: 1px solid var(--waiter-line); }
#splitHistoryDetails summary { cursor: pointer; min-height: 44px; padding: 10px 0; font-weight: 650; }
#splitHistory > div { padding: 6px 0; border-top: 1px solid var(--waiter-line); }
.split-footer { display: flex; flex-wrap: wrap; gap: 8px; }
.split-footer button { flex: 1 1 120px; }
`;
