import { cashierClient } from "./cashier-client.js";
import { sharedThemeCss } from "@gastronomy/ui/theme";

/** Mobile cashier companion. Authentication follows the waiter QR/PIN and cookie protocol. */
export const cashierHtml = String.raw`<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
    <meta name="color-scheme" content="light" />
    <title>Pedidos · Delta Nube</title>
    <style>
      ${sharedThemeCss}
      :root {
        font: 16px var(--dn-font-sans, system-ui, sans-serif);
        color: var(--dn-color-text);
        background: var(--dn-color-background);
      }
      * {
        box-sizing: border-box;
      }
      body {
        margin: 0;
        padding-bottom: env(safe-area-inset-bottom);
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
        padding: 12px 15px;
        min-height: 44px;
        background: var(--dn-color-primary);
        color: white;
        font-weight: 750;
        cursor: pointer;
      }
      button.secondary {
        background: var(--dn-color-surface-2);
        color: var(--dn-color-text-body);
        border: 1px solid var(--dn-color-border);
      }
      button:disabled {
        opacity: 0.5;
      }
      header {
        position: sticky;
        top: 0;
        z-index: 2;
        padding: 12px 16px;
        background: color-mix(in srgb, var(--dn-color-background) 94%, transparent);
        backdrop-filter: blur(12px);
        border-bottom: 1px solid var(--dn-color-border);
      }
      header .bar {
        max-width: 720px;
        margin: auto;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      h1 {
        font-size: 20px;
        letter-spacing: -0.035em;
        margin: 0;
      }
      .brand {
        font-size: 11px;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--dn-color-primary);
        font-weight: 850;
      }
      main {
        max-width: 720px;
        margin: auto;
        padding: 18px 14px 110px;
      }
      .card {
        background: var(--dn-color-surface);
        border: 1px solid var(--dn-color-border);
        border-radius: var(--dn-radius-card);
        padding: 16px;
        margin-bottom: 14px;
        box-shadow: 0 1px 2px #18212a0d;
      }
      h2 {
        font-size: 17px;
        margin: 0 0 12px;
        letter-spacing: -0.02em;
      }
      .muted {
        color: var(--dn-color-text-muted);
        font-size: 14px;
      }
      .eyebrow {
        font-size: 11px;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--dn-color-primary);
        font-weight: 800;
        margin: 0 0 3px;
      }
      .row {
        display: flex;
        align-items: center;
        gap: 9px;
      }
      .row > * {
        min-width: 0;
      }
      .row.spread {
        justify-content: space-between;
      }
      input,
      select,
      textarea {
        width: 100%;
        min-height: 46px;
        border: 1px solid var(--dn-color-border);
        border-radius: var(--dn-radius-control);
        padding: 11px;
        background: var(--dn-color-surface);
        color: inherit;
      }
      textarea {
        min-height: 76px;
      }
      label {
        display: block;
        font-size: 13px;
        color: var(--dn-color-text-muted);
        margin: 12px 0 5px;
      }
      .status {
        padding: 10px 12px;
        border-radius: 12px;
        background: #e9f1eb;
        color: #28543d;
        margin: 10px 0;
      }
      .status.error {
        background: #fde9e7;
        color: #9d3028;
      }
      .status.warn {
        background: #fff1d8;
        color: #754f00;
      }
      .pin {
        text-align: center;
        font-size: 22px;
        letter-spacing: 0.2em;
      }
      .orders {
        display: grid;
        gap: 12px;
        margin-top: 14px;
      }
      .toolbar, .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .toolbar {
        justify-content: space-between;
        margin-bottom: 12px;
      }
      .toolbar h2 {
        margin-bottom: 0;
      }
      .toolbar button, .filters button {
        font-size: 14px;
        padding: 8px 11px;
      }
      .filters {
        margin-top: 10px;
        gap: 6px;
      }
      .filters button {
        flex: 1 1 auto;
        min-height: 40px;
        padding-inline: 7px;
        font-size: 13px;
      }
      .filters [aria-pressed=true], .tabs .secondary.active {
        background: var(--dn-color-primary-soft);
        border-color: var(--dn-color-primary);
        color: var(--dn-color-primary-hover);
      }
      .filters span {
        margin-left: 4px;
        font-variant-numeric: tabular-nums;
      }
      .order {
        min-width: 0;
        border: 1px solid var(--dn-color-border);
        border-radius: 14px;
        padding: 13px;
      }
      .order h3 {
        margin: 0;
        font-size: 16px;
      }
      .order p {
        margin: 6px 0;
      }
      #orders .order {
        display: flex;
        flex-direction: column;
      }
      #orders .actions {
        margin-top: auto;
        padding-top: 8px;
      }
      .order .pill {
        flex-shrink: 0;
      }
      .order [data-action=COLLECT], .order [data-action=OPEN], .order [data-action=CLAIM] {
        background: var(--dn-color-primary);
        color: white;
        border-color: transparent;
      }
      .order [data-action=COLLECT] {
        flex: 1;
      }
      .pill {
        font-size: 11px;
        font-weight: 800;
        border-radius: 999px;
        padding: 5px 9px;
        background: var(--dn-color-primary-soft);
        color: var(--dn-color-primary-hover);
        white-space: nowrap;
      }
      .pill.wait {
        background: #fff1d8;
        color: #754f00;
      }
      .line {
        border-top: 1px solid var(--dn-color-border);
        padding: 11px 0;
      }
      .product {
        padding: 5px 0;
        border-top: 1px solid var(--dn-color-border);
      }
      .product .product-detail {
        flex: 1;
        min-width: 0;
        text-align: left;
        overflow-wrap: anywhere;
        padding: 7px 4px;
        color: inherit;
        background: transparent;
        font-size: 16px;
      }
      .product-detail small {
        display: block;
        margin-top: 3px;
        font-weight: 500;
      }
      .product [data-quick-add] {
        min-width: 56px;
        padding: 8px;
      }
      #total, #checkoutBalance, #draft .amount {
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        font-weight: 750;
        color: var(--dn-color-text);
      }
      #total, #checkoutBalance { font-size: 21px; }
      #ticketTitle { margin: 0; }
      #draft { margin-top: 10px; }
      #draft .line strong { color: var(--dn-color-text); }
      #draft .line button { padding: 7px 12px; min-width: 44px; font-size: 17px; }
      .quantity-controls {
        display: flex;
        gap: 10px;
        align-items: center;
        margin-top: 7px;
      }
      .quantity-controls [data-remove] { margin-left: auto; }
      .product:first-child {
        border: 0;
      }
      .sticky {
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        background: var(--dn-color-surface);
        border-top: 1px solid var(--dn-color-border);
        padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
        z-index: 2;
      }
      .sticky button {
        display: block;
        width: min(680px, 100%);
        margin: auto;
      }
      .tabs {
        display: flex;
        gap: 8px;
        overflow: auto;
        margin: 0 0 12px;
      }
      .tabs button {
        white-space: nowrap;
      }
      dialog {
        width: min(620px, calc(100% - 20px));
        max-height: 88dvh;
        overflow: auto;
        border: 1px solid var(--dn-color-border);
        border-radius: 18px;
        padding: 18px;
        color: inherit;
        background: var(--dn-color-surface);
      }
      dialog::backdrop {
        background: #10182080;
      }
      .actions {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        margin-top: 10px;
      }
      .actions button {
        flex: 1 1 auto;
      }
      .grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }
      .hidden,
      [hidden] {
        display: none !important;
      }
      button:focus-visible,
      input:focus-visible,
      select:focus-visible,
      textarea:focus-visible {
        outline: 3px solid var(--dn-color-primary);
        outline-offset: 2px;
      }
      @media (max-width: 390px) {
        .grid {
          grid-template-columns: 1fr;
        }
        .card {
          padding: 13px;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        * {
          scroll-behavior: auto !important;
          transition: none !important;
        }
      }
      input[type='checkbox'] {
        width: 20px;
        min-height: 20px;
        vertical-align: middle;
      }
      fieldset {
        border: 1px solid var(--dn-color-border);
        margin: 10px 0;
        border-radius: 12px;
        min-width: 0;
      }
      summary {
        padding: 12px 0;
        font-weight: 700;
        color: var(--dn-color-primary);
      }
      .row button {
        flex-shrink: 0;
      }
      #products {
        max-height: 37dvh;
        overflow: auto;
      }
      #message {
        scroll-margin-top: 90px;
      }
      .order,
      .line {
        overflow-wrap: anywhere;
      }
      #message:not([hidden]) {
        position: sticky;
        top: 72px;
        z-index: 1;
      }
      .tabs button {
        flex: 1;
        padding-inline: 9px;
      }
      #tablePanel select {
        min-width: 0;
        text-overflow: ellipsis;
      }
      #tablePanel .grid:has(#waiter:disabled) {
        grid-template-columns: minmax(0, 1fr);
      }
      #tablePanel .grid > div:has(#waiter:disabled) {
        display: none;
      }
      #tableTiles {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
        gap: 8px;
        max-height: 38dvh;
        overflow-y: auto;
        padding: 4px;
        margin: 6px -4px 0;
      }
      #tableTiles button {
        padding: 10px;
        text-align: left;
        overflow-wrap: anywhere;
        background: var(--dn-color-surface);
      }
      #tableTiles small {
        display: block;
        font-weight: 550;
        margin-top: 4px;
      }
      #tableTiles .occupied {
        background: var(--dn-color-primary-soft);
        border-color: color-mix(in srgb, var(--dn-color-primary) 38%, white);
        color: var(--dn-color-primary-hover);
      }
      #tableTiles .paid {
        color: #246043;
        background: #eef8f1;
        border-color: #bbd9c7;
      }
      #tableTiles .muted { grid-column: 1 / -1; }
      #tablePanel .toolbar { margin-bottom: 4px; }
      #tablePicker { margin-top: 12px; }
      #tableHint {
        margin: 12px 0 0;
        line-height: 1.45;
      }
      #tablePanel .eyebrow {
        margin-bottom: 0;
      }
      #tablePanel .row {
        flex-wrap: wrap;
      }
      #roundTarget {
        overflow-wrap: anywhere;
        margin: 0 0 12px;
      }
      #tableActions {
        display: flex;
        flex-wrap: wrap;
        gap: 9px;
        margin-top: 12px;
      }
      #tableActions button {
        flex: 1 1 190px;
      }
      #tablePrintHint {
        margin: 10px 0 0;
        line-height: 1.4;
      }
      #checkoutDialog, #refundDialog {
        max-width: 470px;
        max-height: 94dvh;
      }
      #checkoutDialog .line {
        padding-block: 7px;
      }
      #checkoutPaid, #qrNotice, #qrStatus {
        margin-block: 8px;
      }
      #checkoutDialog:has(#qrImage:not([hidden])) :is(#checkoutItems, #checkoutPaid, label[for="paymentMode"], #paymentMode) {
        display: none;
      }
      #mixedParts .line {
        display: grid;
        grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
        align-items: end;
        gap: 8px;
      }
      #mixedParts label {
        min-width: 0;
        margin: 0;
      }
      #mixedParts [data-remove-part] {
        grid-column: 1 / -1;
        justify-self: end;
        font-size: 14px;
      }
      #mixedParts [data-complete-rest] {
        grid-column: 1 / -1;
        justify-self: start;
        font-size: 14px;
      }
      #mixedParts:not(:has(.line:nth-child(3))) [data-remove-part] {
        display: none;
      }
      #qrPanel {
        text-align: center;
      }
      #qrImage {
        display: block;
        width: min(300px, 100%, 42dvh);
        margin: auto;
      }
      #qrStatus {
        font-weight: 700;
      }
      #checkoutItems {
        max-height: 22dvh;
        overflow: auto;
      }
      #checkoutItems span:first-child, #checkoutTitle {
        overflow-wrap: anywhere;
      }
      #checkoutItems span:last-child {
        white-space: nowrap;
        flex-shrink: 0;
      }
      #checkoutBalance {
        font-size: 22px;
        font-variant-numeric: tabular-nums;
      }
      #composer.dining {
        display: flex;
        flex-direction: column;
      }
      #composer.dining .jump {
        position: sticky;
        order: 1;
        margin: 12px -14px 0;
      }
      main:has(#composer.dining) {
        padding-bottom: 0;
      }
      @media (min-width: 900px) {
        main:has(#app:not([hidden])),
        body:has(#app:not([hidden])) header .bar {
          max-width: 1140px;
        }
        #inbox .filters { max-width: 480px; }
        .orders { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        #composer {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          grid-template-rows: auto auto 1fr;
          column-gap: 16px;
          align-items: start;
        }
        #customerPanel {
          grid-row: 1 / 4;
        }
        #composer.dining {
          display: grid;
          grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
          padding-bottom: 24px;
        }
        #composer .jump {
          display: none;
        }
        #tablePanel {
          grid-column: 1 / -1;
        }
        .dining #menuPanel {
          grid-row: 2 / 4;
        }
        .dining #products {
          max-height: max(240px, 100dvh - 525px);
        }
        #ticketActions {
          margin-top: 0;
        }
      }
      @media (max-width: 420px) {
        .tabs button {
          font-size: 14px;
          padding-inline: 6px;
        }
        #tablePanel:has(#toggleTables:not([hidden])) .eyebrow {
          display: none;
        }
        #tablePanel .toolbar > .row:has(#toggleTables:not([hidden])) {
          width: 100%;
          justify-content: space-between;
        }
      }
      input[type='datetime-local'] {
        min-width: 0;
        max-width: 100%;
      }
      .grid > div {
        min-width: 0;
      }
      #saveDraft {
        width: 100%;
        margin-top: 12px;
      }
      .product button {
        font-size: 18px;
        padding: 8px 14px;
      }
      .sticky {
        box-shadow: 0 -4px 18px #0f172a08;
      }
      .jump {
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        z-index: 2;
        display: flex;
        justify-content: center;
        gap: 6px;
        background: var(--dn-color-surface);
        border-top: 1px solid var(--dn-color-border);
        padding: 9px 10px calc(9px + env(safe-area-inset-bottom));
      }
      .jump button {
        padding: 9px 11px;
        font-size: 14px;
      }
      .jump button:last-child {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
        max-width: 360px;
      }
      .jump button:first-child,
      .jump button:nth-child(2) {
        min-width: 72px;
      }
      #customerName,
      #customerPhone,
      #deliveryAddress,
      #deliveryFee,
      #promised,
      #notes {
        scroll-margin-block: 100px;
      }
      .order .actions button {
        font-size: 14px;
        padding: 9px;
      }
      .product .product-detail:hover, .product .product-detail:active {
        background: var(--dn-color-surface-2);
      }
      button:not(:disabled):active {
        filter: brightness(.92);
      }
      #busy {
        margin: 0;
        color: var(--dn-color-primary-hover);
        font-size: 14px;
        font-weight: 700;
      }
      header:has(#busy:not([hidden])) #connection { display: none; }
      #app[inert] { cursor: progress; }
      #app input[type=search] { scroll-margin-block: 120px; }
      #tablePicker:not([hidden]) ~ #tableActions,
      #tablePicker:not([hidden]) ~ #tablePrintHint { display: none; }
      .quick-tools { display: flex; margin: 0 0 10px; }
      #quickSearchOpen { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 8px; text-align: left; }
      .operation-bar { display: flex; gap: 8px; overflow-x: auto; padding: 4px 0 12px; }
      .operation-bar button {
        display: grid; gap: 2px; flex: 0 0 auto; min-width: 155px; max-width: 220px;
        padding: 7px 12px; text-align: left; line-height: 1.25; font-size: 14px;
      }
      .operation-bar button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .operation-bar button small { color: #42586b; font-size: 12px; font-weight: 550; }
      .operation-bar button[aria-current="true"] { border-color: var(--dn-color-primary); background: #fff7ed; }
      #checkoutOperations { scroll-snap-type: x proximity; }
      #checkoutOperations button { flex: 1 0 calc(50% - 4px); min-width: 0; max-width: none; scroll-snap-align: start; }
      .return-draft {
        display: flex; align-items: center; gap: 8px; margin: 10px 0; padding: 8px 10px;
        border: 1px solid #bfded5; border-radius: 9px; background: #edf7f4; color: #20584e;
        cursor: pointer; font-size: 14px; font-weight: 600;
      }
      .return-draft input { width: 18px; min-height: 18px; margin: 0; padding: 0; flex: none; accent-color: #16675c; }
      .return-draft small { display: block; font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
      #quickSearchResults { max-height: 48dvh; overflow: auto; margin: 12px 0; }
      #quickSearchResults .actions { margin-top: 8px; }
      #quickSearchResults [data-search-active="true"] {
        border-color: var(--dn-color-primary);
        box-shadow: inset 3px 0 var(--dn-color-primary);
      }
      .choice-buttons {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px;
      }
      .choice-buttons button {
        background: var(--dn-color-surface-2);
        color: var(--dn-color-text-body);
        border: 1px solid var(--dn-color-border);
        padding: 9px 6px;
        min-width: 0;
      }
      .choice-buttons button[aria-pressed="true"] {
        background: var(--dn-color-primary);
        color: white;
        border-color: var(--dn-color-primary);
      }
      #orderModePanel { padding: 13px 16px; }
      #orderModePanel h2 { margin-bottom: 8px; }
      #assignCustomer { width: 100%; margin-top: 12px; text-align: left; overflow-wrap: anywhere; }
      #customerPanel { scroll-margin-top: 85px; }
      #customerPanel .toolbar { align-items: start; }
      #customerPanel .toolbar h2 { margin-bottom: 0; }
      #customerPanel .toolbar button { padding: 8px 12px; }
      select {
        appearance: none;
        padding-right: 34px;
        background-image: linear-gradient(45deg, transparent 50%, currentColor 50%),
          linear-gradient(135deg, currentColor 50%, transparent 50%);
        background-size: 6px 6px;
        background-position: calc(100% - 17px) 50%, calc(100% - 11px) 50%;
        background-repeat: no-repeat;
      }
      select:disabled { opacity: .65; }
      @media (forced-colors: active) {
        select { appearance: auto; background-image: none; }
        .choice-buttons button[aria-pressed="true"] { border: 2px solid Highlight; }
      }
      .entry-column, .ticket-column { display: contents; }
      #orderModePanel { display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 9px 14px; }
      #orderModePanel h2 { margin: 0; }
      #orderModeButtons { flex: 0 1 300px; }
      #menuPanel, #ticketPanel, #draft { scroll-margin-top: 76px; }
      #menuFilters { display: flex; gap: 6px; overflow-x: auto; margin: 10px 0 4px; }
      #menuFilters button { flex-shrink: 0; padding: 7px 12px; font-size: 14px; min-height: 40px; }
      #menuFilters [aria-pressed=true] { background: var(--dn-color-primary); color: white; }
      #customerPanel { scroll-margin-top: 80px; display: flex; flex-direction: column; gap: 10px; }
      #app:has(#composer:not([hidden])) #message { position: static; }
      #customerPanel .toolbar { align-items: center; margin: 0; }
      #customerPanel label { margin: 0 0 5px; }
      #customerPanel #notes { min-height: 60px; }
      #customerPanel button { padding: 8px 10px; font-size: 14px; }
      #customerSearch { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; }
      #customerSearch label, #customerResults { grid-column: 1 / -1; }
      #customerSearch label { margin: 0; }
      #newCustomer { grid-column: 2; grid-row: 2; }
      #customerResults { max-height: 245px; overflow-y: auto; }
      #customerResults .order { border: none; padding: 0; margin: 0 0 4px; }
      #customerResults .customer-result, #addressChoices button { text-align: left; width: 100%; overflow-wrap: anywhere; }
      #customerResults .customer-result span, #addressChoices button span { display: block; font-weight: 500; margin-top: 3px; }
      #customerResults .customer-result:is(:hover,.active), #addressChoices button[aria-pressed=true] {
        background: #fff4e7; border-color: var(--dn-color-primary); color: #81320d;
        box-shadow: inset 3px 0 var(--dn-color-primary);
      }
      #addressChoices { grid-template-columns: repeat(auto-fit, minmax(min(165px,100%),1fr)); }
      #customerSummary { background: #eef7f5; border: 1px solid #b7d9d2; padding: 12px; border-radius: var(--dn-radius-control); }
      #customerSummaryText { overflow-wrap: anywhere; font-size: 14px; line-height: 1.5; }
      #customerSummaryText strong { font-size: 17px; }
      #customerSummary .actions { margin-top: 8px; }
      #customerSummary .actions button { background: white; }
      #deliveryFields { display: grid; grid-template-columns: minmax(0,1fr) 130px; gap: 4px 10px; margin-top: 8px; }
      #deliveryAddress { grid-column: 1; grid-row: 2; }
      #deliveryFee { grid-row: 2; grid-column: 2; }
      #deliverySummary { padding-top: 9px; color: var(--dn-color-text-body); font-size: 14px; overflow-wrap: anywhere; }
      #deliverySummary .row { align-items: start; }
      #deliverySummary strong { flex: none; }
      .ticket-column #ticketActions { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; }
      #ticketActions button { font-size: 14px; padding: 9px 8px; margin: 0; }
      #ticketActions #discard { color: #a33322; }
      .dining .ticket-column #ticketActions { display:flex; }
      #mobileReview { display: none; }
      #composer:not(.dining) #customerHint { margin: 0; }
      @media (min-width: 900px) {
        body:has(#app:not([hidden])) header { padding-block: 6px; }
        main:has(#app:not([hidden])) { padding-block: 10px 22px; }
        .work-tools { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; }
        .work-tools .quick-tools { margin: 0; flex: 1; }
        .work-tools .tabs { margin: 0; flex: 1.2; }
        .work-tools .operation-bar { padding: 0; max-width: 28%; }
        .work-tools button { min-height: 42px; padding-block: 8px; font-size: 14px; }
        #composer:not(.dining) {
          grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
          grid-template-rows: auto 1fr;
        }
        #composer:not(.dining) #orderModePanel { grid-column: 1 / -1; grid-row: 1; }
        #composer:not(.dining) .entry-column { display: flex; flex-direction: column; min-width: 0; }
        #composer:not(.dining) #customerPanel { order: -1; }
        #composer:not(.dining) #channelButtons { grid-template-columns: repeat(4, minmax(0,1fr)); }
        #composer:not(.dining) .ticket-column {
          position: sticky; top: 68px; display: flex; flex-direction: column;
          max-height: calc(100dvh - 80px); overflow-y: auto; padding-bottom: 4px;
        }
        #composer:not(.dining) #ticketPanel { display: flex; flex-direction: column; min-height: min(185px,45dvh); }
        #composer:not(.dining) #draft { overflow-y: auto; min-height: 48px; }
        #composer:not(.dining) #ticketActions { flex-shrink: 0; }
        #composer:not(.dining) #products { max-height: max(285px, 100dvh - 395px); }
      }
      @media (max-width: 899px) {
        #app:has(#composer:not([hidden])) .quick-tools { margin-bottom: 6px; }
        #app:has(#composer:not([hidden])) .tabs { margin-bottom: 9px; }
        #composer:not(.dining) .jump { flex-wrap: wrap; }
        #composer:not(.dining) #mobileReview { flex: 1 0 100%; display:flex; gap: 8px; align-items: center; justify-content: space-between; }
        #mobileReview span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: left; font-size: 13px; }
        #mobileReview #mobileFee { flex: none; font-weight: 650; }
        #mobileReview button { flex: none; padding: 5px 10px; min-height: 38px; }
        main:has(#mobileReview:not([hidden])) { padding-bottom: calc(132px + env(safe-area-inset-bottom)); }
        #composer :is(input,textarea,button) { scroll-margin-bottom: 128px; }
        #orderModePanel { gap: 8px; }
        #orderModePanel h2 { font-size: 15px; flex-shrink: 0; }
        #menuPanel .toolbar .muted { font-size: 12px; }
        #customerPanel .toolbar button { max-width: 45%; }
        #deliveryFields { grid-template-columns: minmax(0,1fr); }
        #deliveryFee { grid-row: 4; grid-column: 1; }
      }
    </style>
  </head>
  <body>
    <header>
      <div class="bar">
        <div>
          <div class="brand">Delta Nube · Caja</div>
          <h1>Pedidos</h1>
        </div>
        <span id="connection" class="muted">Sin vincular</span>
        <span id="busy" role="status" hidden>Consultando caja…</span>
        <button id="session" class="secondary" hidden>Sesión</button>
      </div>
    </header>
    <main>
      <section id="pairing" class="card">
        <p class="eyebrow">Modo cajero · Acceso</p>
        <h2>Vincular este dispositivo</h2>
        <p class="muted" id="pairGuide" hidden>Ingresá el PIN que te dieron en caja.</p>
        <form id="pairForm" hidden>
          <label for="pin">PIN de acceso</label>
          <div class="row">
            <input
              id="pin"
              class="pin"
              type="password"
              inputmode="numeric"
              autocomplete="one-time-code"
              pattern="[0-9]{4,8}"
              maxlength="8"
              required
            />
            <button id="pairSubmit">Vincular</button>
          </div>
        </form>
        <p id="pairMessage" class="status" role="status" aria-live="polite" hidden></p>
        <button id="retry" class="secondary" hidden>Reintentar conexión</button>
      </section>

      <section id="app" hidden>
        <div class="work-tools">
        <div class="quick-tools">
          <button id="quickSearchOpen" class="secondary">Buscar mesa, pedido o cliente <small>Ctrl K</small></button>
        </div>
        <nav id="operationBar" class="operation-bar" aria-label="Operaciones guardadas" hidden></nav>
        <div class="tabs">
          <button id="tabInbox" class="secondary active">Bandeja</button>
          <button id="tabNew" class="secondary">Nuevo pedido</button>
          <button id="tabTables" class="secondary" hidden>Mesas</button>
        </div>
        </div>
        <div id="message" class="status" role="status" aria-live="polite" hidden></div>
        <button id="recover" hidden>Verificar último cambio</button>
        <section id="inbox" class="card">
          <div class="toolbar">
            <div>
              <p class="eyebrow">Turno activo</p>
              <h2 id="cashierName">Bandeja compartida</h2>
            </div>
            <div class="row">
              <button id="refundOpen" class="secondary" hidden>Devoluciones</button>
              <button id="refresh" class="secondary">Actualizar</button>
            </div>
          </div>
          <input id="orderSearch" type="search" aria-label="Buscar pedido" placeholder="N.º de pedido, cliente o teléfono" />
          <div class="filters" id="orderFilters" role="group" aria-label="Filtrar pedidos">
            <button class="secondary" data-filter="all" aria-pressed="true">Todos <span></span></button>
            <button class="secondary" data-filter="draft" aria-pressed="false">Borradores <span></span></button>
            <button class="secondary" data-filter="collect" aria-pressed="false" hidden>Por cobrar <span></span></button>
          </div>
          <div id="orders" class="orders"></div>
          <p id="empty" class="muted" role="status" hidden>No hay pedidos para atender.</p>
        </section>

        <section id="composer" hidden>
          <nav aria-label="Ir a" class="jump">
            <div id="mobileReview" hidden>
              <span id="mobileItems"></span>
              <span id="mobileFee"></span>
              <button type="button" id="mobileConfirm" class="secondary">Confirmar</button>
            </div>
            <button id="goMenu" class="secondary">Productos</button>
            <button id="goCustomer" class="secondary">Cliente</button>
            <button id="goTicket">Pedido</button>
          </nav>
          <div class="card" id="orderModePanel">
            <h2 id="composeTitle">Nuevo pedido</h2>
            <div id="orderModeButtons" class="choice-buttons" role="group" aria-label="Modalidad">
              <button type="button" data-order-type="TAKEAWAY" aria-pressed="true">Retiro</button>
              <button type="button" data-order-type="DELIVERY" aria-pressed="false">Envío</button>
            </div>
            <select id="type" hidden aria-label="Modalidad">
              <option value="TAKEAWAY">Retiro</option>
              <option value="DELIVERY">Envío</option>
            </select>
          </div>
          <div class="card" id="tablePanel" hidden>
            <div class="toolbar">
              <p class="eyebrow">Salón · Mesas</p>
              <div class="row">
                <button id="toggleTables" class="secondary" aria-controls="tablePicker" aria-expanded="true" hidden>Cambiar mesa</button>
                <button id="refreshTables" class="secondary">Actualizar mesas</button>
              </div>
            </div>
            <div id="tablePicker">
              <input type="search" id="tableSearch" aria-label="Buscar mesa" placeholder="Buscar por número, mesa o mozo" />
              <div id="tableTiles" role="group" aria-label="Mesas del salón"></div>
            </div>
            <div class="grid">
              <div>
                <label for="table">Mesa</label>
                <select id="table"></select>
              </div>
              <div>
                <label for="waiter">Mozo responsable</label>
                <select id="waiter"></select>
              </div>
            </div>
            <p id="tableHint" class="muted" role="status"></p>
            <div id="tableActions" hidden>
              <button id="printKitchen" class="secondary" hidden>Reimprimir comanda</button>
              <button id="printBill" class="secondary" hidden>Imprimir cuenta</button>
              <button id="chargeTable" hidden>Cobrar mesa</button>
            </div>
            <p id="tablePrintHint" class="muted" role="status" hidden></p>
          </div>
          <div class="entry-column">
          <div class="card" id="menuPanel">
            <div class="toolbar">
              <h2>Productos</h2>
              <span class="muted">Tocá el nombre para personalizar</span>
            </div>
            <input id="search" type="search" aria-label="Buscar producto" placeholder="Nombre, código o categoría" />
            <div id="menuFilters" role="group" aria-label="Filtrar productos">
              <button type="button" class="secondary" id="allProducts" aria-pressed="true">Todos</button>
              <button type="button" class="secondary" id="frequentProducts" aria-pressed="false" title="Los más vendidos en los últimos 90 días"><span aria-hidden="true">★ </span>Frecuentes</button>
            </div>
            <p id="menuStatus" class="muted" role="status" hidden></p>
            <button id="retryMenu" class="secondary" hidden>Reintentar carga</button>
            <div id="products"></div>
            <button id="more" class="secondary" hidden>Ver más productos</button>
          </div>
          <div class="card" id="customerPanel" hidden>
            <div class="toolbar">
              <div><p class="eyebrow">Datos del pedido</p><h2>Cliente y entrega</h2></div>
              <button id="closeCustomer" type="button" class="secondary">Volver a productos</button>
            </div>
            <p id="customerHint" class="status" role="status" hidden></p>
            <div>
                <label>Canal de ingreso</label>
                <div id="channelButtons" class="choice-buttons" role="group" aria-label="Canal de ingreso">
                  <button type="button" data-channel="PHONE">Teléfono</button>
                  <button type="button" data-channel="WHATSAPP">WhatsApp</button>
                  <button type="button" data-channel="COUNTER">Mostrador</button>
                  <button type="button" data-channel="MOBILE">Móvil</button>
                </div>
                <select id="channel" hidden aria-label="Canal de ingreso">
                  <option value="PHONE">Teléfono</option>
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="COUNTER">Mostrador</option>
                  <option value="MOBILE">Móvil</option>
                </select>
            </div>
            <div id="customerSearch">
              <label for="phone">Buscar cliente</label>
              <input id="phone" type="search" role="combobox" aria-autocomplete="list" aria-expanded="false" maxlength="64" autocomplete="off" placeholder="Nombre, teléfono o dirección" aria-controls="customerResults" />
              <div id="customerResults" role="listbox" aria-label="Clientes encontrados" aria-live="polite"></div>
              <button id="newCustomer" type="button" class="secondary">Nuevo cliente</button>
            </div>
            <div id="customerSummary" hidden>
              <div id="customerSummaryText"></div>
              <div class="actions">
                <button id="changeCustomer" type="button" class="secondary">Cambiar cliente</button>
                <button id="editCustomer" type="button" class="secondary">Editar datos</button>
              </div>
            </div>
            <div id="customerFields" class="grid">
              <div>
                <label for="customerName">Nombre</label>
                <input id="customerName" autocomplete="name" />
              </div>
              <div>
                <label for="customerPhone">Teléfono</label>
                <input id="customerPhone" inputmode="tel" />
              </div>
            </div>
            <button id="finishCustomer" type="button" class="secondary" hidden>Listo</button>
            <div id="addressWrap" hidden>
              <label id="addressChoicesLabel" hidden>Direcciones guardadas</label>
              <div id="addressChoices" role="group" aria-labelledby="addressChoicesLabel" class="choice-buttons" hidden></div>
              <select id="address" hidden aria-label="Dirección guardada">
                <option value="">Ingresar dirección</option>
              </select>
              <div id="deliveryFields">
              <label for="deliveryAddress">Dirección de entrega</label>
              <input id="deliveryAddress" autocomplete="street-address" placeholder="Calle, número, localidad" />
              <label for="deliveryFee">Costo de envío</label>
              <input id="deliveryFee" type="number" min="0" step="1" inputmode="numeric" placeholder="0" />
              </div>
            </div>
            <div>
                <label>Horario</label>
                <div id="scheduleButtons" class="choice-buttons" role="group" aria-label="Tipo de horario">
                  <button type="button" data-scheduled="false">Lo antes posible</button>
                  <button type="button" data-scheduled="true">Programado</button>
                </div>
                <select id="scheduled" hidden aria-label="Tipo de horario">
                  <option value="false">Lo antes posible</option>
                  <option value="true">Programado</option>
                </select>
                <label for="promised">Horario prometido</label>
                <input id="promised" type="datetime-local" />
            </div>
            <label for="notes">Nota general</label>
            <textarea id="notes" maxlength="1000" placeholder="Aclaraciones para el equipo"></textarea>
          </div>

          </div>
          <div class="ticket-column">
          <div class="card" id="ticketPanel">
            <div class="row spread">
              <h2 id="ticketTitle">Pedido</h2>
              <strong id="total">$0</strong>
            </div>
            <p id="roundTarget" class="muted" hidden></p>
            <div id="draft" class="muted">Todavía no agregaste productos.</div>
            <div id="deliverySummary" hidden></div>
            <button id="assignCustomer" type="button" class="secondary" aria-controls="customerPanel" aria-expanded="false">Agregar cliente</button>
          </div>
          <div class="actions" id="ticketActions">
            <button id="confirmOnly" type="button">Confirmar pedido</button>
            <button id="confirmPrint" type="button" class="secondary" aria-keyshortcuts="F7" title="Confirmar e imprimir comanda (F7)">Confirmar e imprimir comanda</button>
            <button id="saveDraft" type="button" class="secondary">Pausar pedido</button>
            <button id="discard" type="button" class="secondary" hidden>Descartar pedido</button>
          </div>
          </div>
        </section>
      </section>
    </main>
    <div class="sticky" id="newBar" hidden><button id="startOrder">＋ Crear pedido</button></div>
    <dialog id="sessionDialog">
      <p class="eyebrow">Modo cajero · Sesión</p>
      <h2>Acceso del dispositivo</h2>
      <p class="muted" id="expiry"></p>
      <div class="actions">
        <button id="reconnect" class="secondary">Actualizar conexión</button>
        <button id="logout" class="secondary">Desvincular dispositivo</button>
        <button id="closeDialog">Cerrar</button>
      </div>
    </dialog>
    <dialog id="checkoutDialog" aria-labelledby="checkoutTitle">
      <div class="row spread">
        <p class="eyebrow">Cobro · Caja compartida</p>
        <button id="checkoutSearch" class="secondary" type="button">Buscar mesa o pedido</button>
      </div>
      <h2 id="checkoutTitle"></h2>
      <nav id="checkoutOperations" class="operation-bar" aria-label="Operaciones abiertas"></nav>
      <p id="checkoutNotice" class="status" role="status" hidden></p>
      <div id="checkoutItems" class="muted"></div>
      <p class="muted" id="checkoutPaid"></p>
      <div class="row spread"><strong>Saldo a cobrar</strong><strong id="checkoutBalance"></strong></div>
      <label for="paymentMode">Tipo de cobro</label>
      <select id="paymentMode">
        <option value="SINGLE">Un medio</option>
        <option value="MIXED">Mixto</option>
        <option value="QR" hidden>QR de Mercado Pago</option>
      </select>
      <div id="manualPayment">
        <div id="singlePayment">
          <label for="paymentMethod">Medio de pago</label>
          <select id="paymentMethod"></select>
        </div>
        <div id="mixedParts" hidden></div>
        <button id="addPart" class="secondary" hidden>Agregar medio</button>
        <div id="cashTender" hidden>
          <label for="cashReceived">Efectivo recibido (pesos)</label>
          <input id="cashReceived" inputmode="decimal" autocomplete="off" maxlength="15" placeholder="En blanco: importe exacto" />
        </div>
        <p id="paymentHint" class="status" role="status"></p>
      </div>
      <section id="qrPanel" hidden>
        <p id="qrNotice" class="muted"></p>
        <img id="qrImage" alt="QR de Mercado Pago" hidden />
        <p id="qrStatus" role="status"></p>
        <div class="actions">
          <button id="qrStart" hidden>Generar QR</button>
          <button id="qrCheck" class="secondary" hidden>Consultar QR</button>
          <button id="qrCancel" class="secondary" hidden>Cancelar QR</button>
        </div>
      </section>
      <label id="returnToDraftWrap" class="return-draft" hidden>
        <input id="returnToDraft" aria-label="Volver al pedido después de cobrar" type="checkbox" checked />
        <span>Volver al pedido después de cobrar <small id="returnDraftLabel"></small></span>
      </label>
      <div class="actions">
        <button id="checkoutPrintBill" class="secondary" hidden>Imprimir cuenta</button>
        <button id="minimizeCheckout" class="secondary">Minimizar cobro</button>
        <button id="cancelPayment" class="secondary">Cerrar</button>
        <button id="submitPayment" disabled>Confirmar cobro</button>
      </div>
    </dialog>
    <dialog id="quickSearchDialog" aria-labelledby="quickSearchTitle">
      <p class="eyebrow">Acceso rápido</p>
      <h2 id="quickSearchTitle">Buscar en caja</h2>
      <label for="quickSearchInput">Mesa, pedido o cliente</label>
      <input id="quickSearchInput" type="search" placeholder="m5, #12, nombre o teléfono" autocomplete="off" />
      <p id="quickSearchSelection" class="muted" aria-live="polite"></p>
      <div id="quickSearchResults" class="orders" aria-live="polite"></div>
      <p id="quickSearchHint" class="muted" role="status"></p>
      <button id="quickSearchClose" class="secondary">Cerrar</button>
    </dialog>
    <dialog id="refundDialog" aria-labelledby="refundTitle">
      <p class="eyebrow">Caja compartida</p>
      <h2 id="refundTitle">Devoluciones</h2>
      <p class="muted">Sólo pagos manuales de este turno. La devolución se registra en caja; no reintegra dinero electrónicamente. No incluye QR de Mercado Pago.</p>
      <label for="refundPayments">Pago a devolver</label>
      <select id="refundPayments"></select>
      <button id="refundMore" class="secondary" hidden>Ver más pagos</button>
      <label for="refundAmount">Importe a devolver (pesos)</label>
      <input id="refundAmount" inputmode="decimal" maxlength="15" />
      <label for="refundReason">Motivo</label>
      <textarea id="refundReason" minlength="3" maxlength="250"></textarea>
      <label for="refundPin">PIN del autorizante</label>
      <input id="refundPin" type="password" inputmode="numeric" autocomplete="off" maxlength="8" />
      <p id="refundHint" class="status" role="status"></p>
      <div class="actions">
        <button id="refundClose" class="secondary">Cerrar</button>
        <button id="refundSubmit" disabled>Confirmar devolución</button>
      </div>
    </dialog>
    <dialog id="itemDialog">
      <h2 id="itemTitle">Producto</h2>
      <label for="quantity">Cantidad</label>
      <input id="quantity" type="number" value="1" min="1" max="99" inputmode="numeric" />
      <div id="halfWrap" hidden>
        <label for="secondProduct">Pizza entera o mitad y mitad</label>
        <select id="secondProduct"></select>
      </div>
      <div id="comboChoices"></div>
      <div id="itemModifiers"></div>
      <label for="itemNotes">Nota para cocina</label>
      <textarea id="itemNotes" maxlength="300"></textarea>
      <div class="actions">
        <button id="addItem">Agregar</button>
        <button id="cancelItem" class="secondary">Cancelar</button>
      </div>
    </dialog>
    <script>${cashierClient}</script>
  </body>
</html>
`;
