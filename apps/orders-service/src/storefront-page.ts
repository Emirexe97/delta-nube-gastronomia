import { createHash } from "node:crypto";
import { renderStorefrontCover, storefrontAccentForeground, storefrontCoverCss, storefrontProductCss } from "@gastronomy/ui/storefront-cover";
import { storefrontLayoutCss } from "./storefront-layout.js";
import { storefrontDeliveryScript } from "./storefront-delivery.js";

/** A tenant-neutral storefront document. All catalogue/customer data is rendered as text, never HTML. */
const storefrontTemplate = String.raw`<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <title>Menú online</title>
    <style>
${storefrontLayoutCss}
    </style>
  </head>
  <body>
    <!-- STOREFRONT_COVER -->
    <section class="order-controls">
      <div class="wrap">
        <div class="topline">
          <div class="channel">
            <label for="channel">¿Cómo lo recibís?</label>
            <select id="channel">
              <option value="TAKEAWAY">Para retirar</option>
              <option value="DELIVERY">Delivery</option>
            </select>
          </div>
        </div>
        <p id="deliveryHint" class="subtle hidden">
          El costo y la zona de envío se confirman al aceptar tu solicitud.
        </p>
      </div>
    </section>
    <div class="wrap">
      <div id="success" class="success hidden" role="status"></div>
      <div id="catalogNotice" class="notice hidden" role="alert"></div>
      <div id="recoveryNotice" class="notice hidden" role="alert"></div>
      <div class="layout">
        <main>
          <div id="catalogTop" class="catalog-jump"></div>
          <section id="cartStep" class="journey-step" aria-labelledby="cartStepTitle">
          <div class="section-head">
            <div><h2 id="cartStepTitle">La carta</h2><span id="itemCount" class="subtle" role="status" aria-live="polite" aria-atomic="true"></span></div>
            <div class="catalog-tools" id="catalogTools" hidden>
              <label class="catalog-search"><span class="sr-only">Buscar en la carta</span><input id="catalogSearch" type="search" autocomplete="off" placeholder="Buscar por nombre o categoría" aria-controls="menu" /></label>
              <button id="catalogSearchClear" class="catalog-search-clear" type="button" hidden>Limpiar</button>
              <div id="categoryFilters" class="category-filters" role="group" aria-label="Filtros de categoría"></div>
              <label class="sr-only" for="categoryJump">Ir a una categoría</label><select id="categoryJump" class="catalog-nav" aria-label="Ir a una categoría" hidden><option value="">Ir a categoría…</option></select>
            </div>
          </div>
          <div id="menu" class="skeleton">Cargando carta…</div>
          </section>
          <section id="detailsStep" class="journey-step" aria-labelledby="detailsTitle" hidden>
            <div class="details-heading"><button id="backToCart" class="back-button" type="button">← Volver al pedido</button><h2 id="detailsTitle">Entrega y datos</h2><p>Paso 2 de 2 · Revisá el total antes de enviar.</p></div>
          </section>
        </main>
        <aside class="aside">
          <section class="cartbox" aria-labelledby="cartTitle">
            <h2 id="cartTitle" tabindex="-1">Tu pedido</h2>
            <a class="return-menu" href="#catalogTop">Volver a la carta</a>
            <p class="subtle">Precios en pesos argentinos</p>
            <div id="cart" aria-live="polite"></div>
            <section id="suggestions" class="suggestions" aria-label="Podría gustarte" hidden></section>
            <div class="total">
              <span>Total estimado</span>
              <span id="total">$ 0,00</span>
            </div>
            <p class="fee-note">
              El total no incluye el costo de envío.
            </p>
            <button id="continueCheckout" class="primary continue-checkout" type="button" disabled>Continuar con mis datos <span aria-hidden="true">→</span></button>
            <form id="checkout" class="checkout" hidden>
              <h3>Tus datos</h3>
              <div class="checkout-grid">
                <div class="field">
                  <label for="customerName">Nombre</label>
                  <input
                    id="customerName"
                    name="name"
                    autocomplete="name"
                    maxlength="120"
                    required
                  />
                </div>
                <div class="field">
                  <label for="customerPhone">Teléfono</label>
                  <input
                    id="customerPhone"
                    name="phone"
                    type="tel"
                    autocomplete="tel"
                    maxlength="30"
                    inputmode="tel"
                    required
                  />
                </div>
                <div id="addressField" class="field wide hidden">
                  <label for="address">Dirección de entrega</label>
                  <textarea
                    id="address"
                    name="address"
                    autocomplete="street-address"
                    maxlength="500"
                  ></textarea>
                </div>
                <div id="deliveryWidget" class="field wide hidden"></div>
                <div class="field wide">
                  <label for="notes">
                    Notas para el comercio
                    <span class="subtle">(opcional)</span>
                  </label>
                  <textarea id="notes" name="notes" maxlength="1000"></textarea>
                </div>
              </div>
              <p class="confirmation-note">La solicitud queda pendiente hasta que el comercio confirme disponibilidad e importe. Enviar no implica ningún pago.</p>
              <div id="checkoutTotal" class="total"></div>
              <button id="submit" class="primary" type="submit" disabled>Enviar solicitud</button>
            </form>
            <p id="status" class="status" role="status" aria-live="polite"></p>
          </section>
        </aside>
      </div>
    </div>
    <a id="cartJump" class="cart-jump" href="#cartTitle" hidden>Ver mi pedido</a>
    <dialog id="compositionDialog" class="composition-dialog" aria-labelledby="compositionTitle">
      <form id="compositionForm" method="dialog" novalidate>
        <h2 id="compositionTitle">Personalizá tu elección</h2>
        <p id="compositionIntro" class="subtle"></p>
        <div id="compositionFields"></div>
        <p id="compositionError" class="composition-error" role="alert"></p>
        <div class="composition-actions"><button id="compositionCancel" class="back-button" type="button">Cancelar</button><button id="compositionConfirm" class="primary" type="submit">Agregar al pedido</button></div>
      </form>
    </dialog>
    <script>
      (() => {
        "use strict";
        ${storefrontDeliveryScript}
        const byId = (id) => document.getElementById(id);
        const els = {
          menu: byId("menu"),
          cart: byId("cart"),
          total: byId("total"),
          count: byId("itemCount"),
          search: byId("catalogSearch"),
          searchClear: byId("catalogSearchClear"),
          categoryFilters: byId("categoryFilters"),
          categoryJump: byId("categoryJump"),
          tools: byId("catalogTools"),
          cartJump: byId("cartJump"),
          channel: byId("channel"),
          address: byId("addressField"),
          addressInput: byId("address"),
          deliveryHint: byId("deliveryHint"),
          form: byId("checkout"),
          submit: byId("submit"),
          status: byId("status"),
          notice: byId("catalogNotice"),
          recovery: byId("recoveryNotice"),
          success: byId("success"),
          cartStep: byId("cartStep"), detailsStep: byId("detailsStep"), suggestions: byId("suggestions"),
          continueCheckout: byId("continueCheckout"), backToCart: byId("backToCart"),
          deliveryWidget: byId("deliveryWidget"),
          compositionDialog: byId("compositionDialog"), compositionCancel: byId("compositionCancel"), compositionForm: byId("compositionForm"), compositionTitle: byId("compositionTitle"), compositionIntro: byId("compositionIntro"), compositionFields: byId("compositionFields"), compositionError: byId("compositionError"), compositionConfirm: byId("compositionConfirm"),
        };
        const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
        const money = (value) => pesos.format(value / 100);
        const state = {
          catalog: null,
          cart: new Map(),
          channel: "TAKEAWAY",
          pending: null,
          locked: false,
          priceApproval: false,
          catalogMismatch: false,
          cartIsVisible: false,
          productPhotos: new Map(),
          searchQuery: "",
          activeCategory: "",
          categories: [],
          filterIndex: [],
          step: "cart",
          accepting: true,
          catalogReason: "",
        };
        const deliveryWidget = createDeliveryWidget(els.deliveryWidget, () => { renderCart(); updateSubmit(); });
        els.detailsStep.append(els.form);
        const catalogUrl = "/api/catalog",
          checkoutUrl = "/api/checkout",
          storageKey = "web-commerce-checkout-v1";
        function priceOf(product) {
          return state.channel === "DELIVERY"
            ? product.deliveryPriceMinor
            : product.takeawayPriceMinor;
        }
        function announce(message) {
          els.status.textContent = message;
        }
        function make(tag, className, text) {
          const node = document.createElement(tag);
          if (className) node.className = className;
          if (text !== undefined) node.textContent = text;
          return node;
        }
        function lockEdits(locked) {
          state.locked = locked;
          els.channel.disabled = locked;
          els.form.querySelectorAll("input,textarea,button").forEach((control) => {
            if (control.id !== "submit") control.disabled = locked;
          });
          renderMenu();
          renderCart();
          updateSubmit();
        }
        function updateSubmit() {
          const deliveryRequired = state.channel === "DELIVERY" && Boolean(state.catalog?.policy?.delivery);
          const canAccept = state.accepting && !state.catalog?.policy?.paused;
          const invalidComposition = [...state.cart.values()].some(item => item.invalidConfig);
          els.continueCheckout.disabled = state.locked || state.catalogMismatch || invalidComposition || !state.cart.size || !state.catalog || !state.priceApproval || !canAccept;
          els.submit.disabled =
            state.locked ||
            state.catalogMismatch ||
            !state.cart.size ||
            !state.catalog ||
            !state.priceApproval || !canAccept || invalidComposition || (deliveryRequired && !deliveryWidget.read().valid);
        }
        function setStep(step) {
          state.step = step;
          els.cartStep.hidden = step !== "cart";
          els.detailsStep.hidden = step !== "details";
          els.form.hidden = step !== "details";
          els.continueCheckout.hidden = step !== "cart";
          document.querySelector(".return-menu").hidden = step !== "cart";
          renderSuggestions();
          if (step === "details") els.detailsStep.scrollIntoView({behavior:"smooth",block:"start"});
          else els.cartStep.scrollIntoView({behavior:"smooth",block:"start"});
        }
        function renderSuggestions() {
          const upsells = state.catalog?.policy?.upsells;
          els.suggestions.replaceChildren();
          if (state.step !== "cart" || !Array.isArray(upsells) || !upsells.length || !state.cart.size) { els.suggestions.hidden = true; return; }
          const selected = new Set();
          for (const item of state.cart.values()) {
            selected.add(item.productRef);
            if (item.config?.secondHalfRef) selected.add(item.config.secondHalfRef);
            for (const choice of item.config?.selections ?? []) selected.add(choice.productId);
          }
          const cartCategories = new Set([...state.cart.values()].map(item => state.catalog.products.find(product => product.productRef === item.productRef)?.category).filter(Boolean));
          const suggested = new Set();
          const candidates = [];
          for (const group of upsells) {
            if (!group || typeof group.category !== "string" || !Array.isArray(group.productRefs)) continue;
            if (!cartCategories.has(group.category)) continue;
            const products = group.productRefs.map(ref => state.catalog.products.find(p => p.productRef === ref)).filter(p => p && !p.comboSlots?.length && !selected.has(p.productRef) && !suggested.has(p.productRef) && !(Number.isFinite(p.availableQuantity) && p.availableQuantity <= 0));
            if (!products.length) continue;
            products.forEach(product => suggested.add(product.productRef));
            candidates.push({category:group.category, products});
          }
          if (!candidates.length) { els.suggestions.hidden = true; return; }
          els.suggestions.append(make("h3", "", "¿Sumamos algo más?"));
          for (const group of candidates.slice(0, 3)) {
            const section = make("div", "suggestion-group");
            for (const product of group.products) {
              const button = make("button", "suggestion-add", "＋ " + product.name + (product.half ? " (entera)" : "") + " · " + money(priceOf(product)));
              button.type = "button"; button.disabled = state.locked || !state.accepting || Boolean(state.catalog.policy?.paused);
              button.addEventListener("click", () => addProduct(product));
              section.append(button);
            }
            els.suggestions.append(section);
          }
          els.suggestions.hidden = false;
        }
        const fold = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
        function filterMenu() {
          const query = fold(state.searchQuery.trim());
          let visible = 0;
          for (const {section, category, items} of state.filterIndex) {
            const categoryMatch = !state.activeCategory || category === state.activeCategory;
            let sectionVisible = 0;
            if (categoryMatch) {
              for (const {card, text} of items) {
                const matches = !query || text.includes(query);
                if (card.hidden === matches) card.hidden = !matches;
                if (matches) sectionVisible++;
              }
            }
            visible += sectionVisible;
            section.hidden = sectionVisible === 0;
          }
          let empty = els.menu.querySelector(".catalog-no-results");
          if (!visible && state.catalog?.products.length) {
            if (!empty) { empty = make("p", "catalog-no-results", "No encontramos opciones con esos filtros."); els.menu.append(empty); }
            empty.hidden = false;
          } else if (empty) empty.hidden = true;
          els.count.textContent = visible + " " + (visible === 1 ? "opción" : "opciones");
          els.searchClear.hidden = !state.searchQuery;
        }
        function setCategory(value) {
          state.activeCategory = value;
          els.categoryFilters.querySelectorAll(".category-filter").forEach((chip) =>
            chip.setAttribute("aria-pressed", String(chip.dataset.category === value)));
          const index = state.categories.findIndex(([name]) => name === value);
          els.categoryJump.value = index < 0 ? "" : "category-" + index;
          filterMenu();
        }
        function renderCategoryFilters(categories) {
          const focused = els.categoryFilters.contains(document.activeElement) ? document.activeElement.dataset.category : undefined;
          els.categoryFilters.replaceChildren();
          const visibleCategories = categories.slice(0, 8);
          const addFilter = (label, value) => {
            const button = make("button", "category-filter", label);
            button.type = "button";
            button.dataset.category = value;
            button.setAttribute("aria-pressed", String(state.activeCategory === value));
            button.addEventListener("click", () => setCategory(value));
            els.categoryFilters.append(button);
          };
          addFilter("Todos", "");
          visibleCategories.forEach(([category]) => addFilter(category, category));
          if (focused !== undefined) [...els.categoryFilters.children].find(chip => chip.dataset.category === focused)?.focus({preventScroll:true});
        }
        function renderMenu() {
          els.menu.replaceChildren();
          state.filterIndex = [];
          if (!state.catalog) {
            els.menu.textContent = "No se pudo cargar la carta.";
            return;
          }
          const grouped = new Map();
          for (const product of state.catalog.products) {
            if (!grouped.has(product.category)) grouped.set(product.category, []);
            grouped.get(product.category).push(product);
          }
          const categories = [...grouped.entries()].sort((a, b) => a[0].localeCompare(b[0], "es"));
          state.categories = categories;
          els.menu.classList.remove("skeleton");
          const categoryPrompt = make("option", "", "Todas las categorías");
          categoryPrompt.value = "";
          els.categoryJump.replaceChildren(categoryPrompt);
          els.categoryJump.hidden = categories.length <= 8;
          els.tools.hidden = !categories.length;
          if (!categories.length) {
            els.count.textContent = "";
            els.menu.textContent = "La carta no tiene productos disponibles por el momento.";
            return;
          }
          if (state.activeCategory && !categories.some(([category]) => category === state.activeCategory)) state.activeCategory = "";
          renderCategoryFilters(categories);
          categories.forEach(([category], index) => {
            const option = make("option", "", category);
            option.value = "category-" + index;
            option.selected = state.activeCategory === category;
            els.categoryJump.append(option);
          });
          for (const [index, [category, products]] of categories.entries()) {
            const section = make("section", "category");
            section.id = "category-" + index;
            section.dataset.category = category;
            const heading = make("h3", "", category);
            heading.tabIndex = -1;
            section.append(heading);
            const grid = make("div", "menu-grid");
            const items = [];
            state.filterIndex.push({section, category, items});
            for (const product of products) {
              const outOfStock = Number.isFinite(product.availableQuantity) && product.availableQuantity <= 0;
              const photoVersion = state.productPhotos.get(product.productRef);
              const card = make("article", "item dn-product" + (photoVersion ? "" : " dn-product--text-only"));
              items.push({card, text:fold(product.name + " " + category)});
              if (photoVersion) {
                const image = make("img", "dn-product__photo");
                const segment = encodeURIComponent(product.productRef).replace(/[!'()*]/g, (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase());
                image.src = "/media/products/" + segment + ".jpg?v=" + photoVersion;
                image.width = 1200;
                image.height = 900;
                image.alt = "";
                image.sizes = "(max-width: 760px) 46vw, (max-width: 1120px) 32vw, 360px";
                image.loading = "lazy";
                image.decoding = "async";
                const frame = make("figure", "dn-product__photo-wrap");
                frame.append(image);
                image.addEventListener("error", () => {
                  frame.remove();
                  card.classList.add("dn-product--text-only");
                }, { once: true });
                card.append(frame);
              }
              const content = make("div", "dn-product__content");
              content.append(
                make("h4", "dn-product__name", product.name),
                make("p", "dn-product__price", (product.comboSlots?.length ? "Combo · " : "") + money(priceOf(product))),
              );
              const add = make("button", "add dn-product__add", "Agregar");
              add.type = "button";
              add.disabled = state.locked || outOfStock || !state.accepting || Boolean(state.catalog.policy?.paused);
              if (outOfStock) { add.textContent = "Agotado"; card.classList.add("is-sold-out"); }
              else if (product.half) add.textContent = "Elegir";
              else if (product.comboSlots?.length) add.textContent = "Armar combo";
              if (!state.accepting) add.title = state.catalogReason || "El comercio no está tomando pedidos.";
              add.setAttribute("aria-label", "Agregar " + product.name);
              add.addEventListener("click", () => product.half || product.comboSlots?.length ? openComposition(product) : addProduct(product));
              content.append(add);
              card.append(content);
              grid.append(card);
            }
            section.append(grid);
            els.menu.append(section);
          }
          filterMenu();
        }
        function compositionPrice(product, config) {
          if (config?.secondHalfRef) {
            const other = state.catalog.products.find(entry => entry.productRef === config.secondHalfRef);
            const firstPrice = priceOf(product), secondPrice = other ? priceOf(other) : 0;
            return product.half?.pricing === "MOST_EXPENSIVE" ? Math.max(firstPrice, secondPrice) : Math.round((firstPrice + secondPrice) / 2);
          }
          return priceOf(product);
        }
        function componentRefs(product, config) {
          const components = [];
          if (config?.secondHalfRef) components.push({ productRef: product.productRef, quantity: 0.5 }, { productRef: config.secondHalfRef, quantity: 0.5 });
          if (config?.selections) for (const selection of config.selections) {
            const slot = product.comboSlots?.find(entry => entry.id === selection.slotId);
            if (slot) components.push({ productRef: selection.productId, quantity: slot.quantity });
          }
          return components;
        }
        function quantityLimit(product, config, ignoreCartKey) {
          let limit = 100;
          if (config) limit = Math.min(99, limit);
          const needed = new Map();
          const components = componentRefs(product, config);
          if (!config || config.selections) components.push({ productRef: product.productRef, quantity: 1 });
          for (const component of components) needed.set(component.productRef, (needed.get(component.productRef) ?? 0) + component.quantity);
          const reserved = new Map();
          for (const [key, item] of state.cart) {
            if (key === ignoreCartKey) continue;
            const selectedProduct = state.catalog.products.find(entry => entry.productRef === item.productRef);
            let consumes = item.config && selectedProduct ? componentRefs(selectedProduct, item.config) : [{ productRef: item.productRef, quantity: 1 }];
            if (item.config?.selections) consumes.push({ productRef: item.productRef, quantity: 1 });
            for (const component of consumes) reserved.set(component.productRef, (reserved.get(component.productRef) ?? 0) + component.quantity * item.quantity);
          }
          for (const [ref, perOrder] of needed) {
            const available = state.catalog.products.find(entry => entry.productRef === ref)?.availableQuantity;
            if (Number.isFinite(available)) limit = Math.min(limit, Math.floor(Math.max(0, available - (reserved.get(ref) ?? 0)) / perOrder));
          }
          return Math.max(0, limit);
        }
        function compositionKey(productRef, config) {
          if (config?.secondHalfRef) return productRef + "|half:" + config.secondHalfRef;
          if (config?.selections) return productRef + "|combo:" + config.selections.map(value => value.slotId + "=" + value.productId).join(",");
          return productRef;
        }
        function openComposition(product, existing) {
          const isHalf = Boolean(product.half);
          const slots = product.comboSlots ?? [];
          if (!isHalf && !slots.length) return;
          els.compositionTitle.textContent = existing ? "Corregir configuración" : isHalf ? "¿Entera o mitad y mitad?" : "Armá tu combo";
          els.compositionIntro.textContent = isHalf ? product.name + " · Elegí otra variedad para combinar." : product.name + " · " + slots.map(slot => slot.name).join(" · ");
          els.compositionFields.replaceChildren();
          els.compositionError.textContent = "";
          const controls = [];
          const addSelect = (label, options, current) => {
            const field = make("div", "field composition-field");
            const id = "composition-choice-" + controls.length;
            const caption = make("label", "", label); caption.htmlFor = id;
            const select = make("select", "composition-select"); select.id = id; select.required = true;
            const placeholder = make("option", "", "Elegí una opción…"); placeholder.value = ""; placeholder.disabled = true; placeholder.selected = !current; select.append(placeholder);
            for (const option of options) { const entry = make("option", "", isHalf ? option.name + " · " + money(compositionPrice(product, { secondHalfRef: option.productRef })) : option.name); entry.value = option.productRef; entry.selected = option.productRef === current; select.append(entry); }
            field.append(caption, select); els.compositionFields.append(field); controls.push(select); select.addEventListener("change", () => updatePreview()); return select;
          };
          if (isHalf) {
            const eligible = state.catalog.products.filter(entry => entry.productRef !== product.productRef && entry.half?.groupRef === product.half.groupRef && quantityLimit(product, { secondHalfRef: entry.productRef }, existing?.cartKey) > 0);
            if (!eligible.length) {
              if (!existing) addProduct(product);
              else announce("No hay otra mitad disponible para combinar con " + product.name + ".");
              return;
            }
            if (!existing) {
              const whole = make("button", "back-button whole-product", "Pedir entera: " + product.name + " · " + money(priceOf(product)));
              whole.type = "button";
              whole.disabled = quantityLimit(product) < 1;
              whole.onclick = () => { els.compositionDialog.close("whole"); addProduct(product); };
              els.compositionFields.append(whole);
            }
            addSelect("Segunda mitad", eligible, existing?.config?.secondHalfRef);
          } else {
            for (const slot of slots) {
              const eligible = slot.productRefs.map(ref => state.catalog.products.find(entry => entry.productRef === ref)).filter(entry => entry && !(Number.isFinite(entry.availableQuantity) && entry.availableQuantity < slot.quantity));
              if (!eligible.length) { announce("El combo " + product.name + " no tiene opciones disponibles para " + slot.name + "."); return; }
              const current = existing?.config?.selections?.find(entry => entry.slotId === slot.id)?.productId;
              addSelect(slot.name + (slot.quantity > 1 ? " · " + slot.quantity + " unidades" : ""), eligible, current);
            }
          }
          const preview = make("p", "composition-preview", "Elegí todas las opciones para ver el precio."); els.compositionFields.append(preview);
          const updatePreview = () => {
            const config = isHalf ? { secondHalfRef: controls[0]?.value } : { selections: slots.map((slot, index) => ({ slotId: slot.id, productId: controls[index]?.value })) };
            const complete = isHalf ? Boolean(config.secondHalfRef) : config.selections.every(entry => entry.productId);
            preview.textContent = complete ? (isHalf ? "Total por mitad y mitad: " : "Precio del combo: ") + money(compositionPrice(product, config)) : "Elegí todas las opciones para ver el precio.";
          };
          updatePreview();
          els.compositionConfirm.textContent = existing ? "Guardar cambios" : "Agregar al pedido";
          els.compositionDialog.returnValue = "";
          els.compositionCancel.onclick = () => els.compositionDialog.close("cancel");
          els.compositionForm.onsubmit = event => {
            event.preventDefault();
            const config = isHalf ? { secondHalfRef: controls[0]?.value } : { selections: slots.map((slot, index) => ({ slotId: slot.id, productId: controls[index]?.value })) };
            const complete = isHalf ? Boolean(config.secondHalfRef) : config.selections.every(entry => entry.productId);
            if (!complete) { els.compositionError.textContent = "Completá todas las opciones para continuar."; return; }
            const limit = quantityLimit(product, config, existing?.cartKey);
            if (limit < (existing?.quantity ?? 1)) { els.compositionError.textContent = "No hay stock suficiente para esa combinación."; return; }
            const key = compositionKey(product.productRef, config);
            if (existing && existing.cartKey !== key && state.cart.has(key)) {
              els.compositionError.textContent = "Esa combinación ya está en tu pedido. Ajustá la cantidad en esa línea.";
              return;
            }
            els.compositionDialog.close("save");
            addProduct(product, config, existing);
          };
          els.compositionDialog.showModal();
        }
        function addProduct(product, config, existing) {
          if (state.locked || !state.accepting || state.catalog?.policy?.paused || (Number.isFinite(product.availableQuantity) && product.availableQuantity <= 0)) return;
          const cartKey = compositionKey(product.productRef, config);
          const old = existing ?? state.cart.get(cartKey);
          const cap = quantityLimit(product, config, existing?.cartKey ?? cartKey);
          if (existing ? existing.quantity > cap : (old?.quantity ?? 0) >= cap) { announce("Ya alcanzaste la cantidad disponible de " + product.name + "."); return; }
          if (existing) state.cart.delete(existing.cartKey ?? compositionKey(product.productRef, existing.config ?? existing));
          const selectedNames = config?.secondHalfRef ? [state.catalog.products.find(entry => entry.productRef === config.secondHalfRef)?.name] : config?.selections?.map(selection => {
            const slot = product.comboSlots?.find(entry => entry.id === selection.slotId);
            const selected = state.catalog.products.find(entry => entry.productRef === selection.productId);
            return (slot?.quantity > 1 ? slot.quantity + " × " : "") + (slot?.name || "Opción") + ": " + (selected?.name || "");
          });
          state.cart.set(cartKey, {
            cartKey,
            productRef: product.productRef,
            name: product.name,
            config: config ? structuredClone(config) : undefined,
            displayName: config?.secondHalfRef ? product.name + " / " + (selectedNames[0] || "") : config?.selections ? product.name + " · " + selectedNames.join(" · ") : product.name,
            quantity: existing ? existing.quantity : (old?.quantity ?? 0) + 1,
            notes: old?.notes ?? "",
          });
          if (!state.catalogMismatch) state.priceApproval = true;
          updateDeliveryWidget();
          renderCart();
          updateSubmit();
        }
        function changeQuantity(ref, delta) {
          if (state.locked) return;
          const item = state.cart.get(ref);
          if (!item) return;
          const quantity = item.quantity + delta;
          const product = state.catalog?.products.find((entry) => entry.productRef === item.productRef);
          if (delta > 0 && (!product || quantity > quantityLimit(product, item.config, item.cartKey ?? ref))) { announce("No hay más unidades disponibles para esa configuración de " + item.name + "."); return; }
          if (quantity <= 0) state.cart.delete(ref);
          else state.cart.set(ref, { ...item, quantity });
          if (!state.cart.size && state.step === "details") setStep("cart");
          updateDeliveryWidget();
          renderCart();
          updateSubmit();
        }
        function renderCart() {
          els.cart.replaceChildren();
          let total = 0;
          if (!state.cart.size)
            els.cart.append(make("p", "cart-empty", "Todavía no agregaste productos."));
          for (const item of state.cart.values()) {
            const product = state.catalog?.products.find(
              (entry) => entry.productRef === item.productRef,
            );
            const price = product ? item.config ? compositionPrice(product, item.config) : priceOf(product) : 0;
            total += price * item.quantity;
            const row = make("div", "cart-row");
            const info = make("div");
            info.append(
              make("div", "cart-title", item.displayName || item.name),
              make("div", "cart-price", product ? money(price) + " c/u" : "Ya no disponible"),
            );
            const controls = make("div", "quantity");
            const minus = make("button", "", "−");
            minus.type = "button";
            minus.disabled = state.locked;
            minus.setAttribute("aria-label", "Quitar una unidad de " + item.name);
            minus.addEventListener("click", () => changeQuantity(item.cartKey ?? item.productRef, -1));
            const quantity = make("span", "", String(item.quantity));
            const plus = make("button", "", "+");
            plus.type = "button";
            plus.disabled = state.locked || item.quantity >= (product ? quantityLimit(product, item.config, item.cartKey ?? item.productRef) : 0);
            plus.setAttribute("aria-label", "Agregar una unidad de " + item.name);
            plus.addEventListener("click", () => changeQuantity(item.cartKey ?? item.productRef, 1));
            controls.append(minus, quantity, plus);
            row.append(info, controls);
            const note = make("input", "cart-item-note");
            note.type = "text"; note.maxLength = 500; note.placeholder = "Nota para este producto (opcional)"; note.setAttribute("aria-label", "Nota para " + item.name); note.value = item.notes || ""; note.disabled = state.locked;
            note.addEventListener("input", () => { const current = state.cart.get(item.cartKey ?? item.productRef); if (current) current.notes = note.value; });
            row.append(note);
            if (item.config) {
              const edit = make("button", "composition-edit", "Cambiar opciones"); edit.type = "button"; edit.disabled = state.locked;
              edit.addEventListener("click", () => { if (product) openComposition(product, item); }); row.append(edit);
              if (item.invalidConfig) row.append(make("p", "cart-config-warning", "La carta cambió. Corregí las opciones o quitá esta línea."));
            }
            els.cart.append(row);
          }
          const delivery = state.channel === "DELIVERY" && state.catalog?.policy?.delivery ? deliveryWidget.read() : null;
          const fee = delivery?.feeMinor ?? 0;
          els.total.textContent = money(total + fee);
          byId("checkoutTotal").replaceChildren(make("span", "", delivery && !delivery.valid ? "Subtotal" : "Total estimado"), make("strong", "", money(total + fee)));
          const feeNote = document.querySelector(".fee-note");
          feeNote.textContent = delivery ? delivery.valid ? "Incluye envío · " + money(fee) : "Envío a calcular con tu ubicación." : "El total no incluye el costo de envío.";
          feeNote.classList.toggle("hidden", state.channel !== "DELIVERY");
          els.continueCheckout.textContent = "Continuar con mis datos →";
          const quantity = [...state.cart.values()].reduce((sum, item) => sum + item.quantity, 0);
          els.cartJump.hidden = quantity === 0 || state.cartIsVisible;
          els.cartJump.replaceChildren(make("span", "cart-jump__label", quantity ? "Ver mi pedido · " + quantity : "Ver mi pedido"),
            make("span", "cart-jump__total", money(total + fee)));
          updateSubmit();
          renderSuggestions();
        }
        function updateDeliveryWidget() {
          const subtotal = [...state.cart.values()].reduce((sum, item) => {
            const product = state.catalog?.products.find(p => p.productRef === item.productRef);
            return sum + (product ? (item.config ? compositionPrice(product, item.config) : priceOf(product)) * item.quantity : 0);
          }, 0);
          deliveryWidget.update(state.catalog?.policy?.delivery ?? null, state.channel === "DELIVERY", subtotal);
          els.deliveryHint.classList.toggle("hidden", state.channel !== "DELIVERY" || Boolean(state.catalog?.policy?.delivery));
          els.deliveryWidget.classList.toggle("hidden", state.channel !== "DELIVERY" || !state.catalog?.policy?.delivery);
        }
        function validateCatalog(snapshot) {
          if (!snapshot || !Array.isArray(snapshot.products))
            throw Error("La carta recibida no es válida.");
          for (const product of snapshot.products) {
            if (!product || typeof product.productRef !== "string" || typeof product.name !== "string" || typeof product.category !== "string" || !Number.isSafeInteger(product.takeawayPriceMinor) || !Number.isSafeInteger(product.deliveryPriceMinor) || (product.availableQuantity !== undefined && (!Number.isSafeInteger(product.availableQuantity) || product.availableQuantity < 0))) throw Error("La carta recibida no es válida.");
            if (product.half !== undefined && (!product.half || typeof product.half.groupRef !== "string" || !product.half.groupRef || !["HALF_PLUS_HALF", "MOST_EXPENSIVE"].includes(product.half.pricing))) throw Error("La carta recibida no es válida.");
            if (product.comboSlots !== undefined && (!Array.isArray(product.comboSlots) || product.comboSlots.some(slot => !slot || typeof slot.id !== "string" || !slot.id || typeof slot.name !== "string" || !Number.isSafeInteger(slot.quantity) || slot.quantity < 1 || !Array.isArray(slot.productRefs) || slot.productRefs.some(ref => typeof ref !== "string")) || new Set(product.comboSlots.map(slot => slot.id)).size !== product.comboSlots.length)) throw Error("La carta recibida no es válida.");
          }
          if (snapshot.policy !== undefined) {
            const policy = snapshot.policy;
            if (!policy || typeof policy.paused !== "boolean" || typeof policy.pauseOffline !== "boolean" || !Array.isArray(policy.weeklyHours) || !Array.isArray(policy.upsells)) throw Error("La carta recibida no es válida.");
            const invalidHours = hour => !hour || typeof hour.open !== "string" || typeof hour.close !== "string";
            if (policy.weeklyHours.some(hour => invalidHours(hour) || !Number.isInteger(hour.day) || hour.day < 0 || hour.day > 6)) throw Error("La carta recibida no es válida.");
            if (policy.dateExceptions !== undefined && (!Array.isArray(policy.dateExceptions) ||
                policy.dateExceptions.some(entry => !entry || typeof entry.date !== "string" || !Array.isArray(entry.hours) || entry.hours.some(invalidHours))))
              throw Error("La carta recibida no es válida.");
            if (policy.upsells.some(group => !group || typeof group.category !== "string" || !Array.isArray(group.productRefs) || group.productRefs.some(ref => typeof ref !== "string"))) throw Error("La carta recibida no es válida.");
            const delivery = policy.delivery;
            if (delivery !== null && (!delivery || ![delivery.latitude,delivery.longitude,delivery.radiusMeters,delivery.baseFeeMinor,delivery.includedMeters,delivery.perKmMinor,delivery.minimumMinor].every(Number.isFinite) || (delivery.freeFromMinor !== null && !Number.isFinite(delivery.freeFromMinor)))) throw Error("La carta recibida no es válida.");
          }
          return snapshot;
        }
        async function fetchCatalog(tag) {
          const response = await fetch(catalogUrl, {
            headers: { accept: "application/json", ...(tag ? { "if-none-match": tag } : {}) },
            cache: "no-store",
            ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
              ? { signal: AbortSignal.timeout(12000) }
              : {}),
          });
          if (tag && response.status === 304) return null;
          if (!response.ok) throw Error("No se pudo actualizar la carta.");
          const envelope = await response.json();
          if (!envelope || typeof envelope.published !== "boolean" || (envelope.accepting !== undefined && typeof envelope.accepting !== "boolean") || (envelope.reason !== undefined && typeof envelope.reason !== "string")) throw Error("La carta recibida no es válida.");
          const snapshot = validateCatalog(envelope.snapshot);
          const refs = new Set(snapshot.products.map((product) => product.productRef));
          const productPhotos = new Map();
          if (Array.isArray(envelope.productPhotos)) {
            for (const entry of envelope.productPhotos) {
              if (entry && typeof entry.productRef === "string" && refs.has(entry.productRef) && typeof entry.version === "string" && /^[a-f0-9]{64}$/i.test(entry.version)) {
                productPhotos.set(entry.productRef, entry.version.toLowerCase());
              }
            }
          }
          return { snapshot, productPhotos, tag: response.headers.get("etag"), accepting: envelope.accepting !== false && envelope.published && !snapshot.policy?.paused, reason: envelope.reason || (!envelope.published ? "La carta todavía no está publicada." : snapshot.policy?.paused ? "El comercio pausó temporalmente los pedidos." : "") };
        }
        function operationBody() {
          if (!state.accepting || state.catalog?.policy?.paused) throw Error(state.catalogReason || "El comercio no está tomando pedidos en este momento.");
          const form = new FormData(els.form);
          const name = String(form.get("name") || "").trim(),
            phone = String(form.get("phone") || "").trim(),
            address = String(form.get("address") || "").trim();
          if (!name || !phone) throw Error("Completá nombre y teléfono.");
          if (state.channel === "DELIVERY" && !address)
            throw Error("Completá la dirección de entrega.");
          const delivery = state.channel === "DELIVERY" && state.catalog.policy?.delivery ? deliveryWidget.read() : null;
          if (delivery && !delivery.valid) throw Error("Ingresá una ubicación válida dentro de la zona de entrega.");
          const items = [...state.cart.values()].map((item) => {
            const product = state.catalog.products.find(
              (entry) => entry.productRef === item.productRef,
            );
            if (!product) throw Error("Quitá los productos que ya no están disponibles.");
            if (item.invalidConfig) throw Error("Las opciones de " + item.displayName + " cambiaron. Corregí la configuración del pedido.");
            if (item.config?.secondHalfRef) {
              const other = state.catalog.products.find(entry => entry.productRef === item.config.secondHalfRef);
              if (!product.half || !other?.half || other.productRef === product.productRef || other.half.groupRef !== product.half.groupRef) throw Error("La selección de mitades cambió. Corregí la configuración del producto.");
            }
            if (item.config?.selections) {
              if (!Array.isArray(product.comboSlots) || item.config.selections.length !== product.comboSlots.length || product.comboSlots.some(slot => item.config.selections.filter(selection => selection.slotId === slot.id).length !== 1 || !slot.productRefs.includes(item.config.selections.find(selection => selection.slotId === slot.id)?.productId))) throw Error("Las opciones de " + product.name + " cambiaron. Corregí la configuración del combo.");
            }
            if (item.quantity > quantityLimit(product, item.config, item.cartKey ?? item.productRef)) throw Error("El stock de " + item.displayName + " cambió. Ajustá la cantidad antes de enviar.");
            return {
              productRef: item.productRef,
              name: product.name,
              quantity: item.quantity,
              unitPriceMinor: compositionPrice(product, item.config),
              ...(item.config?.secondHalfRef ? { secondHalfRef: item.config.secondHalfRef } : {}),
              ...(item.config?.selections ? { selections: item.config.selections } : {}),
              ...(item.notes?.trim() ? { notes: item.notes.trim().slice(0, 500) } : {}),
            };
          });
          if (!items.length) throw Error("Agregá al menos un producto.");
          return {
            schemaVersion: 1,
            currency: "ARS",
            customer: { name, phone },
            fulfillment:
              state.channel === "DELIVERY" ? { type: "DELIVERY", address, ...(delivery?.location ? { location: delivery.location } : {}) } : { type: "TAKEAWAY" },
            items,
            deliveryFeeMinor: delivery?.feeMinor ?? 0,
            paymentMethod: "OTHER",
            ...(String(form.get("notes") || "").trim()
              ? { notes: String(form.get("notes")).trim() }
              : {}),
          };
        }
        function savePending(operation) {
          state.pending = operation;
          try {
            sessionStorage.setItem(storageKey, JSON.stringify(operation));
          } catch {}
          lockEdits(true);
        }
        function clearPending() {
          state.pending = null;
          try {
            sessionStorage.removeItem(storageKey);
          } catch {}
          lockEdits(false);
        }
        function showRetry(message) {
          els.recovery.replaceChildren(
            make("h2", "", "Resultado pendiente"),
            make("p", "", message),
          );
          const retry = make("button", "add", "Reenviar la misma solicitud");
          retry.type = "button";
          retry.addEventListener("click", sendPending);
          els.recovery.append(retry);
          els.recovery.classList.remove("hidden");
        }
        function restorePending() {
          try {
            const value = sessionStorage.getItem(storageKey);
            if (!value) return;
            const operation = JSON.parse(value);
            if (
              operation &&
              typeof operation.key === "string" &&
              typeof operation.serialized === "string" &&
              operation.body &&
              typeof operation.body === "object"
            ) {
              state.pending = operation;
              lockEdits(true);
              showRetry(
                "No sabemos si el envío anterior se recibió. Para evitar duplicados, no edites el pedido: podés reenviar exactamente la misma solicitud con la misma clave.",
              );
              announce("Hay un envío cuyo resultado no se pudo confirmar.");
            }
          } catch {}
        }
        function renderCatalogConflict(latestResult) {
          const latest = latestResult.snapshot;
          state.accepting = latestResult.accepting;
          state.catalogReason = latestResult.reason;
          // A shift can end between loading the cart and submitting it. If the
          // quote hasn't changed, don't demand price approval or stop polling.
          if (!latestResult.accepting && state.catalog &&
              JSON.stringify(latest.products) === JSON.stringify(state.catalog.products) &&
              JSON.stringify(latest.policy?.delivery ?? null) === JSON.stringify(state.catalog.policy?.delivery ?? null)) {
            state.catalog = latest;
            state.catalogTag = latestResult.tag;
            state.productPhotos = latestResult.productPhotos;
            state.catalogMismatch = false;
            state.priceApproval = true;
            els.recovery.classList.add("hidden");
            els.notice.replaceChildren(
              make("h2", "", "Tu pedido no se envió"),
              make("p", "", state.catalogReason || "El comercio no está tomando pedidos."),
              make("p", "", "Guardamos tu selección en esta página. Cuando el local vuelva a abrir, revisala y enviá el pedido."),
            );
            els.notice.classList.remove("hidden");
            els.notice.scrollIntoView({block:"center"});
            renderMenu();
            renderCart();
            announce("El pedido no se envió. Tu selección se conserva.");
            return;
          }
          const available = new Map(
            latest.products.map((product) => [product.productRef, product]),
          );
          const changes = [];
          const originalCatalog = state.catalog;
          state.catalog = latest;
          for (const item of state.cart.values()) {
            const next = available.get(item.productRef);
            const old = originalCatalog?.products.find(
              (product) => product.productRef === item.productRef,
            );
            if (!next) changes.push(item.name + " ya no está disponible.");
            else if (old) {
              state.catalog = originalCatalog;
              const oldPrice = compositionPrice(old, item.config);
              state.catalog = latest;
              const newPrice = compositionPrice(next, item.config);
              if (oldPrice !== newPrice) changes.push(item.displayName + ": " + money(oldPrice) + " → " + money(newPrice) + ".");
            }
            if (next) {
              const missing = componentRefs(next, item.config).filter(component => !available.has(component.productRef));
              if (missing.length) changes.push(item.displayName + ": una o más opciones ya no están disponibles.");
              const limit = quantityLimit(next, item.config, item.cartKey ?? item.productRef);
              if (limit < item.quantity) changes.push(item.displayName + ": quedan " + limit + " configuraciones disponibles.");
            }
          }
          state.catalog = originalCatalog;
          if (state.channel === "DELIVERY" && JSON.stringify(state.catalog?.policy?.delivery) !== JSON.stringify(latest.policy?.delivery)) changes.push("Cambió la tarifa o la zona de envío. Revisá la ubicación y el total.");
          if (Boolean(state.catalog?.policy?.paused) !== Boolean(latest.policy?.paused)) changes.push(latest.policy?.paused ? "El comercio pausó temporalmente los pedidos." : "El comercio reanudó los pedidos.");
          els.notice.replaceChildren(
            make("h2", "", "La carta cambió"),
            make(
              "p",
              "",
              "Tu selección se conservó y no se envió. Revisá los cambios antes de continuar.",
            ),
          );
          if (!latestResult.accepting) els.notice.append(make("p", "", latestResult.reason || "El comercio no está tomando pedidos en este momento."));
          const list = make("ul");
          if (changes.length) for (const change of changes) list.append(make("li", "", change));
          else list.append(make("li", "", "Revisá la disponibilidad y los precios actuales."));
          els.notice.append(list);
          const accept = make("button", "add", "Aceptar nuevos precios y quitar no disponibles");
          accept.type = "button";
          accept.addEventListener("click", () => {
            state.catalog = latest;
            state.catalogTag = latestResult.tag;
            state.productPhotos = latestResult.productPhotos;
            for (const [ref, item] of state.cart) {
              const current = available.get(item.productRef);
              if (!current || (Number.isFinite(current.availableQuantity) && current.availableQuantity <= 0)) state.cart.delete(ref);
              else if (Boolean(item.config?.selections) !== Boolean(current.comboSlots)) state.cart.delete(ref);
              else if (item.config) {
                if ((item.config.secondHalfRef && !current.half) || (item.config.selections && !current.comboSlots?.length)) { state.cart.delete(ref); continue; }
                const missing = componentRefs(current, item.config).some(component => !available.has(component.productRef));
                const invalidHalf = item.config.secondHalfRef && (!current.half || !available.get(item.config.secondHalfRef)?.half || available.get(item.config.secondHalfRef)?.half.groupRef !== current.half.groupRef);
                const invalidCombo = item.config.selections && (!Array.isArray(current.comboSlots) || item.config.selections.length !== current.comboSlots.length || current.comboSlots.some(slot => item.config.selections.filter(selection => selection.slotId === slot.id).length !== 1 || !slot.productRefs.includes(item.config.selections.find(selection => selection.slotId === slot.id)?.productId)));
                const limit = quantityLimit(current, item.config, item.cartKey ?? ref);
                const nextItem = { ...item, invalidConfig: Boolean(missing || invalidHalf || invalidCombo || !limit) };
                if (limit > 0 && nextItem.quantity > limit) nextItem.quantity = limit;
                state.cart.set(ref, nextItem);
              } else if (Number.isFinite(current.availableQuantity) && item.quantity > current.availableQuantity) state.cart.set(ref, { ...item, quantity: current.availableQuantity });
            }
            updateDeliveryWidget();
            if (!state.cart.size && state.step === "details") setStep("cart");
            state.priceApproval = true;
            state.catalogMismatch = false;
            state.accepting = latestResult.accepting;
            state.catalogReason = latestResult.reason;
            els.notice.classList.add("hidden");
            els.notice.replaceChildren();
            if (!state.accepting || state.catalog?.policy?.paused) { els.notice.replaceChildren(make("h2", "", "Pedidos pausados"), make("p", "", state.catalogReason || "El comercio no está tomando pedidos.")); els.notice.classList.remove("hidden"); }
            renderMenu();
            renderCart();
            announce("Cambios aceptados. Revisá el total y enviá nuevamente si estás de acuerdo.");
          });
          els.notice.append(accept);
          els.notice.classList.remove("hidden");
          els.notice.scrollIntoView({block:"center"});
          renderCart();
        }
        async function refreshCatalogConflict() {
          try {
            const latestResult = await fetchCatalog();
            renderCatalogConflict(latestResult);
          } catch {
            els.notice.replaceChildren(
              make("h2", "", "La carta todavía no está disponible"),
              make(
                "p",
                "",
                "No se volvió a enviar tu solicitud. Tu carrito se conserva y no se puede enviar con precios antiguos. Cuando vuelva la conexión, actualizá la carta para revisar los cambios.",
              ),
            );
            const retry = make("button", "add", "Volver a consultar la carta");
            retry.type = "button";
            retry.addEventListener("click", refreshCatalogConflict);
            els.notice.append(retry);
            els.notice.classList.remove("hidden");
            updateSubmit();
          }
        }
        async function handleCatalogConflict() {
          state.pending = null;
          state.catalogMismatch = true;
          state.priceApproval = false;
          try {
            sessionStorage.removeItem(storageKey);
          } catch {}
          lockEdits(false);
          await refreshCatalogConflict();
        }
        async function sendPending() {
          if (!state.pending || state.sending) return;
          state.sending = true;
          els.submit.disabled = true;
          const operation = state.pending;
          announce("Enviando solicitud…");
          try {
            const response = await fetch(checkoutUrl, {
              method: "POST",
              headers: { "content-type": "application/json", "idempotency-key": operation.key },
              body: operation.serialized,
              cache: "no-store",
              ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
                ? { signal: AbortSignal.timeout(12000) }
                : {}),
            });
            let data = {};
            try {
              data = await response.json();
            } catch {}
            if (response.status === 409 && data.error === "catalog_changed") {
              state.sending = false;
              await handleCatalogConflict();
              return;
            }
            if (response.ok) {
              clearPending();
              state.sending = false;
              state.cart.clear();
              deliveryWidget.reset();
              setStep("cart");
              updateDeliveryWidget();
              renderCart();
              els.success.replaceChildren(
                make(
                  "strong",
                  "",
                  "Solicitud " + String(data.order?.reference || "recibida") + " recibida.",
                ),
                make(
                  "p",
                  "",
                  "El comercio debe confirmar disponibilidad e importe. No se realizó ningún cobro.",
                ),
              );
              if (typeof data.whatsappUrl === "string") {
                try {
                  const url = new URL(data.whatsappUrl);
                  if (url.protocol === "https:" && url.hostname === "wa.me") {
                    const link = make("a", "", "Abrir WhatsApp");
                    link.href = url.href;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    els.success.append(link);
                  }
                } catch {}
              }
              els.success.classList.remove("hidden");
              els.success.scrollIntoView({block:"center"});
              if (typeof trackOrder === "function" && typeof data.trackingToken === "string") trackOrder(els.success, data.trackingToken);
              els.recovery.classList.add("hidden");
              announce("Solicitud recibida.");
              return;
            }
            if (response.status >= 400 && response.status < 500) {
              clearPending();
              state.sending = false;
              els.recovery.classList.add("hidden");
              announce("No se pudo aceptar la solicitud. Revisá los datos y volvé a intentarlo.");
              return;
            }
            // A timeout/5xx may happen after durable creation. Keep body and key frozen for a safe retry.
            state.sending = false;
            lockEdits(true);
            showRetry(
              "No se pudo confirmar el resultado. El pedido está bloqueado para evitar duplicados. Reintentá exactamente el mismo envío.",
            );
            announce("No se pudo confirmar el resultado.");
          } catch {
            state.sending = false;
            lockEdits(true);
            showRetry(
              "Se perdió la conexión y no sabemos si el pedido llegó. Reintentá exactamente el mismo envío; no se harán cambios al cuerpo ni a la clave.",
            );
            announce("Se perdió la conexión y no sabemos si el pedido llegó.");
          } finally {
            state.sending = false;
            updateSubmit();
          }
        }
        els.channel.addEventListener("change", () => {
          if (state.locked) return;
          state.channel = els.channel.value;
          els.address.classList.toggle("hidden", state.channel !== "DELIVERY");
          els.addressInput.required = state.channel === "DELIVERY";
          els.deliveryHint.classList.toggle("hidden", state.channel !== "DELIVERY" || Boolean(state.catalog?.policy?.delivery));
          renderMenu();
          updateDeliveryWidget();
          renderCart();
        });
        els.continueCheckout.addEventListener("click", () => {
          if (state.cart.size && state.priceApproval && state.accepting && !state.catalog?.policy?.paused && !state.catalogMismatch) setStep("details");
        });
        els.backToCart.addEventListener("click", () => setStep("cart"));
        els.search.addEventListener("input", () => {
          state.searchQuery = els.search.value;
          filterMenu();
        });
        els.searchClear.addEventListener("click", () => {
          state.searchQuery = "";
          els.search.value = "";
          filterMenu();
          els.search.focus();
        });
        els.categoryJump.addEventListener("change", () => {
          if (!els.categoryJump.value) { setCategory(""); return; }
          const target = byId(els.categoryJump.value);
          if (target) {
            setCategory(target.dataset.category || "");
          }
        });
        const cartBox = document.querySelector(".cartbox");
        if (cartBox && "IntersectionObserver" in window) {
          new IntersectionObserver(([entry]) => {
            state.cartIsVisible = entry.isIntersecting;
            els.cartJump.hidden = !state.cart.size || state.cartIsVisible;
          }, { threshold: 0.15 }).observe(cartBox);
        }
        els.form.addEventListener("submit", (event) => {
          event.preventDefault();
          if (state.locked || state.sending) return;
          try {
            const body = operationBody();
            const serialized = JSON.stringify(body);
            const operation = {
              key: crypto.randomUUID().replaceAll("-", "_") + "abcdefgh",
              serialized,
              body,
              createdAt: new Date().toISOString(),
            };
            savePending(operation);
            sendPending();
          } catch (error) {
            announce(error.message || "Revisá los datos ingresados.");
          }
        });
        let refreshingCatalog = false,
          initialized = false;
        async function refreshIdleCatalog() {
          if (
            !initialized ||
            document.visibilityState !== "visible" ||
            state.pending ||
            state.locked ||
            state.catalogMismatch ||
            refreshingCatalog
          )
            return;
          refreshingCatalog = true;
          try {
            const latestResult = await fetchCatalog(state.catalogTag);
            if (!latestResult) return;
            const latest = latestResult.snapshot;
            if (
              document.visibilityState !== "visible" ||
              state.pending ||
              state.locked
            )
              return;
            if (state.catalogMismatch || els.compositionDialog.open) return;
            state.catalogTag = latestResult.tag;
            const productsChanged = JSON.stringify(latest.products) !== JSON.stringify(state.catalog?.products);
            const policyChanged = JSON.stringify(latest.policy) !== JSON.stringify(state.catalog?.policy);
            const acceptanceChanged = latestResult.accepting !== state.accepting || latestResult.reason !== state.catalogReason;
            const photos = latestResult.productPhotos;
            const photosChanged = photos.size !== state.productPhotos.size || [...photos].some(([ref, version]) => state.productPhotos.get(ref) !== version);
            if (!productsChanged && !policyChanged && !acceptanceChanged) {
              if (photosChanged) {
                state.productPhotos = photos;
                renderMenu();
              }
              return;
            }
            if (state.cart.size && (productsChanged || policyChanged)) {
              const previous = new Map(state.catalog.products.map(p => [p.productRef, p]));
              const updated = new Map(latest.products.map(p => [p.productRef, p]));
              const used = new Map();
              const spend = (ref, amount) => used.set(ref, (used.get(ref) ?? 0) + amount);
              for (const item of state.cart.values()) {
                spend(item.productRef, item.config?.secondHalfRef ? 0 : item.quantity);
                for (const component of componentRefs(previous.get(item.productRef), item.config))
                  spend(component.productRef, component.quantity * item.quantity);
              }
              const tariffChanged = state.channel === "DELIVERY" && JSON.stringify(latest.policy?.delivery) !== JSON.stringify(state.catalog.policy?.delivery);
              const orderChanged = [...used].some(([ref, units]) => {
                const before = previous.get(ref), after = updated.get(ref);
                return !before || !after || after.name !== before.name || priceOf(after) !== priceOf(before) ||
                  after.availableQuantity < units || JSON.stringify(after.comboSlots) !== JSON.stringify(before.comboSlots) ||
                  JSON.stringify(after.half) !== JSON.stringify(before.half);
              });
              if (orderChanged || tariffChanged) {
                state.catalogMismatch = true;
                state.priceApproval = false;
                renderCatalogConflict(latestResult);
                return;
              }
            }
            state.catalog = latest;
            state.productPhotos = photos;
            state.accepting = latestResult.accepting;
            state.catalogReason = latestResult.reason;
            els.notice.replaceChildren();
            if (!state.accepting) els.notice.append(make("h2", "", "Pedidos pausados"), make("p", "", state.catalogReason || "El comercio no está tomando pedidos en este momento."));
            els.notice.classList.toggle("hidden", state.accepting);
            renderMenu();
            updateDeliveryWidget();
            renderCart();
          } catch {
          } finally {
            refreshingCatalog = false;
          }
        }
        window.addEventListener("focus", refreshIdleCatalog);
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") refreshIdleCatalog();
        });
        window.setInterval(refreshIdleCatalog, 45_000);
        async function init() {
          restorePending();
          try {
            const initial = await fetchCatalog();
            state.catalog = initial.snapshot;
            state.catalogTag = initial.tag;
            state.productPhotos = initial.productPhotos;
            state.accepting = initial.accepting;
            state.catalogReason = initial.reason;
            updateDeliveryWidget();
            if (!initial.accepting) {
              els.notice.replaceChildren(make("h2", "", "Pedidos pausados"), make("p", "", initial.reason || "El comercio no está tomando pedidos en este momento."));
              els.notice.classList.remove("hidden");
            }
            renderMenu();
            renderCart();
          } catch {
            els.menu.textContent =
              "No pudimos cargar la carta. Revisá tu conexión e intentá recargar la página.";
            announce("Carta no disponible.");
          } finally {
            initialized = true;
          }
        }
        init();
      })();
    </script>
  </body>
</html>
`;

const defaultCover = `<div class="hero">${renderStorefrontCover({ displayName: "Menú online", tagline: "Elegí tus favoritos.", accent: "#9c4329" })}</div>`;
export const storefrontHtml = storefrontTemplate
  .replace("<!-- STOREFRONT_COVER -->", () => defaultCover)
  .replace("</style>", () => `${storefrontCoverCss}\n${storefrontProductCss}\n</style>`);

const inlineScript = [...storefrontHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
if (inlineScript.length !== 1) throw new Error("Expected exactly one bundled inline storefront script");
export const storefrontScriptCspHash = createHash("sha256").update(inlineScript[0]!).digest("base64");

/** Merchant-controlled branding is text-only; the only style input is a validated color. */
export function renderTenantStorefront(site: { display_name: string; tagline: string; accent: string; design_mode: string; template_key: string | null; has_banner?: boolean | number; has_logo?: boolean | number }, published: boolean): string {
  const esc = (value: string) => value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
  const color = /^#[0-9a-fA-F]{6}$/.test(site.accent) ? site.accent : "#1f6f50";
  const accentForeground = storefrontAccentForeground(color);
  const name = esc(site.display_name.slice(0, 80));
  const cover = `<div class="hero">${renderStorefrontCover({
    displayName: site.display_name.slice(0, 80),
    tagline: site.tagline.slice(0, 180) || "Elegí tus favoritos.",
    accent: color,
    bannerSrc: site.has_banner ? "/media/banner.jpg" : null,
    logoSrc: site.has_logo ? "/media/logo.jpg" : null,
    unpublished: !published,
  })}</div>`;
  let html = storefrontTemplate.replace("<title>Menú online</title>", () => `<title>${name} · Pedidos</title>`)
    .replace("--accent: #9c4329;", `--accent: ${color};`).replace("--accent-dark: #71301e;", `--accent-dark: ${color};`)
    .replace("--accent-foreground: #ffffff;", `--accent-foreground: ${accentForeground};`)
    .replace("<!-- STOREFRONT_COVER -->", () => cover)
    .replace("</style>", () => `${storefrontCoverCss}\n${storefrontProductCss}\n</style>`);
  // Do not vary the inline script: its digest is pinned in the CSP for every tenant.
  if (!published) html = html.replace("<h2>La carta</h2>", "<h2>La carta todavía no está publicada</h2>");
  // Developer-owned templates are allowlisted. The custom template key selects a fixed, bundled design.
  if (site.design_mode === "CUSTOM" && site.template_key === "midnight-market-v1") {
    html = html.replace("</style>", `.hero{background-color:#172321}[data-storefront-cover]{--dn-field:#172321;--dn-ivory:#f6f1e8;background:#172321}.item{border-radius:2px;box-shadow:none}.cartbox{border-radius:2px}\n      </style>`);
  }
  return html;
}
