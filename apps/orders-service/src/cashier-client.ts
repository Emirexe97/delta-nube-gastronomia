// Embedded in /cashier; the relay computes a CSP hash for this exact script.
export const cashierClient = String.raw`
(() => {
  'use strict';
  const el = (id) => document.getElementById(id);
  const value = (id) => el(id).value.trim();
  const id = () =>
    crypto.randomUUID
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  const money = (n) =>
    new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(
      n / 100,
    );
  const esc = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const channelNames = { PHONE: 'Teléfono', MOBILE: 'Celular', WHATSAPP: 'WhatsApp', COUNTER: 'Mostrador' };
  const states = {
    PENDING: 'Confirmado',
    IN_PREPARATION: 'En preparación',
    READY: 'Listo',
    OUT_FOR_DELIVERY: 'En reparto',
  };
  const save = (key, data) => {
    try {
      if (data) sessionStorage.setItem(key, JSON.stringify(data));
      else sessionStorage.removeItem(key);
    } catch {}
  };
  const read = (key) => {
    try {
      return JSON.parse(sessionStorage.getItem(key));
    } catch {
      return null;
    }
  };
  const sessionKey = 'cashier:session:v1',
    operationKey = 'cashier:pending:v1';
  const fragment = new URLSearchParams(location.hash.slice(1));
  let challenge = fragment.get('challenge'),
    tenantId = fragment.get('tenant'),
    terminalId = fragment.get('terminal');
  if (location.hash) history.replaceState(null, '', location.pathname);
  window.addEventListener('hashchange', () => {
    if (location.hash) location.reload();
  });
  let token = challenge ? null : read(sessionKey),
    pairReceipt,
    state,
    pending,
    menu = [],
    modifiers = [],
    menuRequest;
  let current = null,
    customer = null,
    dirty = false,
    saving = false,
    poll,
    auto,
    autoTask,
    menuOffset = 0,
    catalogItem,
    serial = 0;
  const say = (text, kind = '', target = 'message') => {
    el(target).textContent = text;
    el(target).className = 'status ' + kind;
    el(target).hidden = !text;
  };
  function unauthenticated(text) {
    clearTimeout(poll);
    clearTimeout(auto);
    token = null;
    state = null;
    pending = null;
    save(sessionKey, null);
    save(operationKey, null);
    el('app').hidden = el('session').hidden = el('newBar').hidden = true;
    el('pairing').hidden = false;
    el('connection').textContent = 'Sin vincular';
    for (const modal of document.querySelectorAll('dialog[open]')) modal.close();
    say(text, 'warn', 'pairMessage');
  }
  async function request(path, body, headers = {}) {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch('/v1/waiter' + path, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
        cache: 'no-store',
        headers: {
          'X-Staff-Mode': 'cashier',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...headers,
        },
      });
      const data = await res.json();
      if (!res.ok)
        throw Object.assign(new Error(data.error?.message || 'Caja no respondió.'), {
          code: data.error?.code || data.error,
          status: res.status,
        });
      return data;
    } finally {
      clearTimeout(timer);
    }
  }
  async function waitForResult(receipt, isPair = false) {
    for (let i = 0; i < 32; i++) {
      const result = await request(
        (isPair ? '/pair/' : '/requests/') + encodeURIComponent(receipt),
        null,
        isPair ? { 'X-Waiter-Challenge': challenge } : { Prefer: 'wait=3' },
      );
      if (result.status === 'completed') return result.result;
      if (result.status !== 'pending')
        throw Object.assign(new Error(result.error?.message || 'Caja no aceptó la operación.'), {
          code: result.error?.code || result.status,
        });
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    throw new Error('No hubo respuesta de caja.');
  }
  async function rpc(method, params = {}) {
    const queued = await request('/rpc', { requestId: id(), method, params });
    return waitForResult(queued.requestId);
  }
  function failure(error) {
    if (error.status === 401 || ['unauthorized', 'session_revoked'].includes(error.code)) {
      unauthenticated('El acceso ya no está disponible. Escaneá un QR nuevo en caja.');
      return;
    }
    el('connection').textContent = error.code === 'rejected' ? 'Conectado' : 'Revisá la conexión';
    if (!state) {
      el('retry').hidden = false;
      say('No pudimos conectar con caja. Volvé a intentar.', 'warn', 'pairMessage');
      return;
    }
    const text = pending
      ? 'Falta verificar el último cambio. Consultalo antes de seguir.'
      : error.code === 'rejected' || error.local
        ? error.message
        : 'No pudimos actualizar la bandeja. Intentá de nuevo.';
    say(text, 'warn');
    el('recover').hidden = !pending;
    if (el('itemDialog').open) el('itemDialog').close();
    el('message').scrollIntoView({ block: 'center' });
  }
  const problem = (text) => Object.assign(new Error(text), { local: true });
  function schedule() {
    clearTimeout(poll);
    if (!document.hidden && state)
      poll = setTimeout(async () => {
        try {
          if (!saving && !autoTask) await refresh();
        } catch (e) {
          failure(e);
        } finally {
          schedule();
        }
      }, 5000);
  }
  async function connect() {
    try {
      if (!token) await request('/session');
      await refresh();
      const saved = read(operationKey);
      pending = saved?.shift === state.cashSessionId && saved?.operator === state.cashier.id ? saved : null;
      if (pending) failure(new Error());
      schedule();
    } catch (e) {
      failure(e);
    }
  }
  el('pairForm').onsubmit = async (event) => {
    event.preventDefault();
    if (!challenge || el('pairSubmit').disabled) return;
    el('pairSubmit').disabled = true;
    try {
      say('Verificando con caja…', '', 'pairMessage');
      if (!pairReceipt) {
        pairReceipt = (await request('/pair', { tenantId, terminalId, challengeId: challenge, pin: value('pin') }))
          .requestId;
        el('pin').value = '';
      }
      const result = await waitForResult(pairReceipt, true);
      token = result.sessionToken;
      save(sessionKey, token);
      save(operationKey, null);
      challenge = null;
      await connect();
    } catch (e) {
      say(
        e.code === 'invalid_pin'
          ? 'PIN incorrecto. Generá un QR nuevo en caja.'
          : e.code === 'pairing_expired'
            ? 'El QR venció. Generá otro en caja.'
            : 'No se completó el vínculo. Volvé a intentar.',
        'warn',
        'pairMessage',
      );
      if (pairReceipt) el('pin').required = false;
    } finally {
      el('pairSubmit').disabled = false;
    }
  };
  el('retry').onclick = connect;
  async function refresh() {
    const generation = ++serial;
    const first = await rpc('cashier.getState', { offset: 0 });
    let next = first.nextOffset;
    while (next != null) {
      const page = await rpc('cashier.getState', { offset: next });
      first.orders.push(...page.orders);
      if (page.nextOffset != null && page.nextOffset <= next)
        throw problem('La bandeja cambió. Actualizá para continuar.');
      next = page.nextOffset;
    }
    if (generation !== serial) return;
    state = first;
    el('app').hidden = el('session').hidden = false;
    el('pairing').hidden = true;
    el('connection').textContent = 'Conectado';
    el('cashierName').textContent = 'Bandeja · ' + state.cashier.name;
    el('expiry').textContent = state.cashier.name + ' · Hasta el cierre de caja';
    renderBoard();
    if (!saving && !autoTask && !pending && current) {
      const row = byId(current.id);
      if (!row?.intake.mine || row.intake.revision !== current.intake.revision) {
        board();
        say('Cambió la asignación o el contenido del pedido. Revisá la bandeja antes de continuar.', 'warn');
      }
    }
  }
  const byId = (orderId) => state.orders.find((o) => o.id === orderId);
  function renderBoard() {
    const orders = state.orders;
    el('empty').hidden = !!orders.length;
    el('orders').innerHTML = orders
      .map((order, index) => {
        const i = order.intake,
          draft = order.lifecycleStatus === 'DRAFT',
          minutes = Math.max(0, Math.floor((Date.now() - Date.parse(order.createdAt)) / 60000));
        const status = draft
          ? i.state === 'WAITING'
            ? 'En espera'
            : 'En carga'
          : states[order.operationalStatus] || 'Confirmado';
        const label = order.customerNameSnapshot || order.customerPhoneSnapshot || 'Sin nombre';
        const button = (action, text) =>
          '<button class="secondary" data-order="' +
          index +
          '" data-action="' +
          action +
          '">' +
          text +
          '</button>';
        return (
          '<article class="order"><div class="row spread"><h3>#' +
          esc(order.number) +
          ' · ' +
          esc(label) +
          '</h3><span class="pill ' +
          (draft && minutes >= 10 ? 'wait' : '') +
          '">' +
          status +
          '</span></div>' +
          '<p>' +
          (order.type === 'DELIVERY' ? 'Envío' : 'Retiro') +
          ' · ' +
          esc(channelNames[i.channel]) +
          ' · <strong>' +
          money(order.totalMinor) +
          '</strong></p>' +
          '<p class="muted">' +
          esc(i.mine ? 'Vos' : i.ownerName || 'Disponible') +
          ' · ' +
          (minutes ? minutes + ' min' : 'Recién') +
          '</p>' +
          (draft
            ? '<div class="actions">' +
              (i.mine
                ? button('OPEN', 'Continuar') +
                  button('EDIT', i.state === 'WAITING' ? 'Reanudar' : 'En espera') +
                  button('RELEASE', 'Transferir')
                : i.owner === 'FREE'
                  ? button('CLAIM', 'Tomar pedido')
                  : '') +
              '</div>'
            : '') +
          '</article>'
        );
      })
      .join('');
    el('newBar').hidden = !el('composer').hidden;
  }
  // Only the same command may be retried after a timeout. The POS owns the
  // receipt and print job. Refreshing a page never resends mutations.
  async function deliver(returnReceipt = false) {
    const job = pending;
    let result;
    try {
      result = await rpc('cashier.command', job.params);
    } catch (e) {
      if (['rejected', 'invalid_request', 'invalid_batch'].includes(e.code)) {
        pending = null;
        save(operationKey, null);
        await refresh().catch(() => {});
      }
      throw e;
    }
    if (result.order && result.order.id === result.orderId) {
      const index = state.orders.findIndex((o) => o.id === result.orderId);
      if (index >= 0) state.orders[index] = result.order;
      else state.orders.unshift(result.order);
      renderBoard();
    } else await refresh();
    pending = null;
    save(operationKey, null);
    el('recover').hidden = true;
    return returnReceipt ? result : byId(result.orderId);
  }
  async function command(action, fields = {}, order = current) {
    if (pending) throw problem('Primero verificá la operación anterior.');
    const params = {
      requestId: id(),
      action,
      ...fields,
      ...(order ? { orderId: order.id, revision: order.intake.revision } : {}),
    };
    pending = { params, shift: state.cashSessionId, operator: state.cashier.id };
    // CREATE initially sends only type/channel. Keep the unsent fields in
    // this tab until the POS acknowledges the draft, even across a reload.
    if (action === 'CREATE' && dirty) pending.form = details();
    save(operationKey, pending);
    return deliver(action === 'CONFIRM');
  }
  async function run(task, recovery = false) {
    if (saving) return;
    if (pending && !autoTask && !recovery) {
      failure(new Error());
      return;
    }
    clearTimeout(auto);
    clearTimeout(poll);
    saving = true;
    el('app').inert = true;
    el('newBar').inert = true;
    el('addItem').disabled = true;
    try {
      if (autoTask && !(await autoTask)) return;
      if (!state) return;
      serial++;
      say('');
      await task();
    } catch (e) {
      failure(e);
    } finally {
      saving = false;
      el('app').inert = false;
      el('newBar').inert = false;
      el('addItem').disabled = false;
      schedule();
    }
  }
  el('recover').onclick = () =>
    run(async () => {
      if (!pending) return;
      const job = pending;
      const order = await deliver();
      if (job.form) {
        // A replay can return the current summary, not the original revision.
        // Never restore local input over a handoff or a later edit.
        const expected = (job.params.revision ?? 0) + 1;
        if (!order?.intake.mine || order.intake.revision !== expected) {
          board();
          say('La carga cambió de responsable o fue modificada. Revisá el pedido en la bandeja.', 'warn');
          return;
        }
        open(order, job.form);
        await persist();
      } else if (order?.intake.mine) open(order);
      else board();
      say('Último cambio verificado en caja.');
    }, true);
  el('orders').onclick = (event) => {
    const button = event.target.closest('[data-order]');
    if (!button) return;
    const order = state.orders[Number(button.dataset.order)];
    const action = button.dataset.action;
    if (action === 'OPEN' && order.intake.state !== 'WAITING') return run(() => open(order));
    if (action === 'RELEASE' && !confirm('¿Dejar este pedido disponible para otra persona?')) return;
    run(async () => {
      const resume = action === 'OPEN' || action === 'CLAIM';
      const fields = resume ? { state: 'EDITING' }
        : action === 'EDIT' ? { state: order.intake.state === 'WAITING' ? 'EDITING' : 'WAITING' } : {};
      const updated = await command(action === 'OPEN' ? 'EDIT' : action, fields, order);
      if (resume) open(updated);
    });
  };
  function board() {
    current = null;
    customer = null;
    dirty = false;
    clearTimeout(auto);
    el('composer').hidden = true;
    el('inbox').hidden = el('newBar').hidden = false;
    el('tabNew').textContent = 'Nuevo pedido';
    el('tabNew').classList.remove('active');
    el('tabInbox').classList.add('active');
    if (el('itemDialog').open) el('itemDialog').close();
    window.scrollTo(0, 0);
  }
  function dateValue(date) {
    if (!date) return '';
    const d = new Date(date);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  function setLinkedCustomer(selected) {
    customer = selected;
    el('customerName').readOnly = el('customerPhone').readOnly = !!selected;
    el('linkedCustomer').hidden = !selected;
  }
  function open(order, unsaved) {
    if (order && !order.intake.mine) return board();
    say('');
    current = order || null;
    dirty = !!unsaved;
    const customerId = unsaved ? unsaved.customerId : order?.customerId;
    setLinkedCustomer(customerId ? { id: customerId } : null);
    el('composer').hidden = false;
    el('inbox').hidden = el('newBar').hidden = true;
    el('tabInbox').classList.remove('active');
    el('tabNew').classList.add('active');
    el('phone').value = el('search').value = el('customerResults').textContent = '';
    el('address').innerHTML = '<option value="">Ingresar dirección</option>';
    if (unsaved?.customerAddressId) {
      el('address').add(new Option(unsaved.deliveryAddress, unsaved.customerAddressId, true, true));
    }
    el('type').value = unsaved?.type ?? order?.type ?? 'TAKEAWAY';
    el('channel').value = unsaved?.channel ?? order?.intake.channel ?? 'PHONE';
    el('customerName').value = unsaved?.customerName ?? order?.customerNameSnapshot ?? '';
    el('customerPhone').value = unsaved?.customerPhone ?? order?.customerPhoneSnapshot ?? '';
    el('deliveryAddress').value = (unsaved ? unsaved.deliveryAddress : order?.deliveryAddressSnapshot) ?? '';
    el('deliveryFee').value = (unsaved?.deliveryFeeMinor ?? order?.deliveryFeeMinor ?? 0) / 100;
    el('promised').value = dateValue(unsaved ? unsaved.promisedAt : order?.promisedAt);
    el('scheduled').value = String(unsaved?.scheduled ?? !!order?.scheduled);
    el('notes').value = unsaved?.notes ?? order?.notes ?? '';
    el('addressWrap').hidden = value('type') !== 'DELIVERY';
    renderDraft();
    renderProducts();
    void loadMenu().catch(failure);
    window.scrollTo(0, 0);
  }
  function details() {
    const delivery = value('type') === 'DELIVERY';
    return {
      type: value('type'),
      channel: value('channel'),
      customerName: value('customerName'),
      customerPhone: value('customerPhone'),
      customerId: customer?.id || null,
      customerAddressId: delivery ? value('address') || null : null,
      deliveryAddress: delivery ? value('deliveryAddress') : null,
      deliveryFeeMinor: delivery ? Math.round(Number(value('deliveryFee')) * 100) : 0,
      promisedAt: value('promised') ? new Date(value('promised')).toISOString() : null,
      scheduled: value('scheduled') === 'true',
      notes: value('notes'),
    };
  }
  async function persist(force = false) {
    if (!current && !dirty && !force) return;
    if (!current) {
      // Merely selecting a channel or modality is not a new order. An empty
      // draft would block closing the shift and hide the repeat-order options.
      if (!force && !customer && !value('customerName') && !value('customerPhone') &&
          !value('notes') && !value('promised') &&
          !(value('type') === 'DELIVERY' && (value('deliveryAddress') || Number(value('deliveryFee'))))) {
        dirty = false;
        return;
      }
      current = await command('CREATE', { type: value('type'), channel: value('channel') }, null);
      if (!current?.intake.mine) throw problem('Verificá el borrador en la bandeja.');
    }
    if (dirty) {
      const data = details();
      current = await command('DETAILS', data);
      // Text typed during the round trip still needs a second save.
      dirty = JSON.stringify(data) !== JSON.stringify(details());
    }
    renderDraft();
  }
  function changed() {
    dirty = true;
    // The request must remain byte-for-byte identical on retry. Keep newer
    // edits outside its payload and submit them only after reconciliation.
    if (pending && ['CREATE', 'DETAILS'].includes(pending.params.action)) {
      pending.form = details();
      save(operationKey, pending);
    }
    clearTimeout(auto);
    auto = setTimeout(() => {
      if (saving || autoTask || pending || !dirty || el('composer').hidden || el('itemDialog').open) return;
      // A silent save must not blur the focused input or close the keyboard.
      serial++;
      clearTimeout(poll);
      autoTask = persist().then(
        () => true,
        (error) => {
          failure(error);
          return false;
        },
      );
      autoTask.then((ok) => {
        autoTask = null;
        if (saving || !state) return;
        if (ok && dirty) changed();
        schedule();
      });
    }, 1800);
  }
  for (const key of [
    'type',
    'channel',
    'customerName',
    'customerPhone',
    'deliveryAddress',
    'deliveryFee',
    'promised',
    'scheduled',
    'notes',
  ]) {
    el(key).addEventListener('input', () => {
      if (key === 'deliveryAddress') el('address').value = '';
      if (key === 'type') {
        el('addressWrap').hidden = value(key) !== 'DELIVERY';
        renderProducts();
      }
      if (key === 'promised') el('scheduled').value = value(key) ? 'true' : 'false';
      changed();
    });
  }
  el('saveDraft').onclick = () =>
    run(async () => {
      await persist(true);
      board();
      say('Borrador guardado. Podés retomarlo desde la bandeja.');
    });
  el('tabInbox').onclick = () =>
    run(async () => {
      if (!el('composer').hidden) await persist();
      board();
    });
  el('tabNew').onclick = el('startOrder').onclick = () =>
    run(async () => {
      if (!el('composer').hidden) await persist();
      open();
    });
  el('refresh').onclick = () => run(refresh);

  function repeatOptions(c, i) {
    if (current || !c.orders.length) return '';
    const address =
      c.orders.some((o) => o.type === 'DELIVERY') && c.addresses.length
        ? '<label>Dirección para repetir el envío<select data-repeat-address="' +
          i +
          '">' +
          (c.addresses.length > 1 ? '<option value="">Elegí una dirección</option>' : '') +
          c.addresses
            .map(
              (a) =>
                '<option value="' +
                esc(a.id) +
                '">' +
                esc(a.address) +
                ' · ' +
                money(a.deliveryFeeMinor) +
                '</option>',
            )
            .join('') +
          '</select></label>'
        : '';
    return (
      address +
      c.orders
        .map((order, n) => {
          const delivery = order.type === 'DELIVERY';
          const label =
            delivery && !c.addresses.length
              ? 'Repetir para retirar'
              : delivery
                ? 'Repetir envío'
                : 'Repetir retiro';
          return (
            '<p class="muted">' +
            esc(order.summary) +
            ' · ' +
            money(order.totalMinor) +
            '</p>' +
            '<button class="secondary" data-repeat="' +
            i +
            '" data-index="' +
            n +
            '">' +
            label +
            ' #' +
            esc(order.number) +
            '</button>'
          );
        })
        .join('')
    );
  }
  el('findCustomer').onclick = () =>
    run(async () => {
      const phone = value('phone').replace(/\D/g, '');
      if (phone.length < 4) throw problem('Ingresá al menos 4 dígitos.');
      const { customers } = await rpc('cashier.getCustomers', { phone });
      const results = el('customerResults');
      results.innerHTML =
        customers
          .map(
            (c, i) =>
              '<article class="order"><strong>' +
              esc(c.name) +
              '</strong> · ' +
              esc(c.phone) +
              '<div class="actions"><button data-choose="' +
              i +
              '">Usar cliente</button></div>' +
              repeatOptions(c, i) +
              '</article>',
          )
          .join('') || '<p class="muted">Sin coincidencias. Podés completar los datos abajo.</p>';
      if (!customers.length && !value('customerPhone')) {
        el('customerPhone').value = value('phone');
        changed();
      }
      results.onclick = (event) => {
        const b = event.target.closest('button');
        if (!b) return;
        if (b.dataset.choose !== undefined) {
          setLinkedCustomer(customers[Number(b.dataset.choose)]);
          el('customerName').value = customer.name;
          el('customerPhone').value = customer.phone;
          el('address').innerHTML =
            '<option value="">Ingresar dirección</option>' +
            customer.addresses
              .map((a) => '<option value="' + esc(a.id) + '">' + esc(a.address) + '</option>')
              .join('');
          el('deliveryAddress').value = '';
          el('deliveryFee').value = '0';
          results.textContent = '';
          changed();
          return;
        }
        const c = customers[Number(b.dataset.repeat)],
          source = c.orders[Number(b.dataset.index)];
        const type = source.type === 'DELIVERY' && c.addresses.length ? 'DELIVERY' : 'TAKEAWAY';
        const select = results.querySelector('[data-repeat-address="' + b.dataset.repeat + '"]');
        if (type === 'DELIVERY' && !select?.value) {
          select?.focus();
          say('Elegí la dirección del envío.', 'warn');
          return;
        }
        const args = {
          sourceOrderId: source.id,
          customerId: c.id,
          type,
          channel: value('channel'),
          customerAddressId: type === 'DELIVERY' ? select.value : null,
        };
        if (
          !confirm(
            '¿Crear un borrador con los productos del pedido #' + source.number + ' y los precios actuales?',
          )
        )
          return;
        run(async () => {
          if (
            current ||
            value('customerName') ||
            value('customerPhone') ||
            value('notes') ||
            value('deliveryAddress')
          )
            await persist();
          const draft = await command('REPEAT', args, null);
          open(draft);
        });
      };
    });
  el('address').onchange = () => {
    const address = customer?.addresses?.find((a) => a.id === value('address'));
    el('deliveryAddress').value = address?.address || '';
    el('deliveryFee').value = (address?.deliveryFeeMinor || 0) / 100;
    changed();
  };
  async function loadMenu() {
    if (menuRequest) return menuRequest;
    menuRequest = (async () => {
      while (menuOffset != null) {
        const data = await rpc('cashier.getMenu', { offset: menuOffset });
        menu.push(...data.products);
        if (data.modifiers?.length) modifiers = data.modifiers;
        menuOffset = data.nextOffset;
        renderProducts();
      }
    })();
    try {
      await menuRequest;
    } finally {
      menuRequest = null;
    }
  }
  const price = (p) => (value('type') === 'DELIVERY' ? p.deliveryPriceMinor : p.priceMinor);
  const normalize = (s) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  let shown = 10;
  function renderProducts() {
    const q = normalize(value('search'));
    const matches = menu.filter(
      (p) => price(p) != null && normalize([p.name, p.code, p.categoryName].join(' ')).includes(q),
    );
    el('products').innerHTML =
      matches
        .slice(0, shown)
        .map(
          (p, i) =>
            '<div class="product row spread"><div><strong>' +
            esc(p.name) +
            '</strong><div class="muted">' +
            esc(p.categoryName) +
            ' · ' +
            money(price(p)) +
            '</div></div>' +
            '<button data-product="' +
            i +
            '" aria-label="Agregar ' +
            esc(p.name) +
            '">＋</button></div>',
        )
        .join('') ||
      '<p class="muted">' + (menuOffset == null ? 'Sin coincidencias.' : 'Cargando la carta…') + '</p>';
    el('more').hidden = matches.length <= shown;
    el('products').onclick = (event) => {
      const button = event.target.closest('[data-product]');
      if (!button) return;
      const product = matches[Number(button.dataset.product)];
      clearTimeout(auto);
      run(async () => {
        if (product.halfGroup || product.comboDefinition) await loadMenu();
        itemDialog(product);
      });
    };
  }
  el('search').oninput = () => {
    shown = 10;
    renderProducts();
  };
  el('more').onclick = () => {
    shown += 20;
    renderProducts();
  };
  function itemDialog(p) {
    catalogItem = p;
    el('itemTitle').textContent = p.name;
    el('itemNotes').value = '';
    el('quantity').value = '1';
    const other = menu.filter(
      (x) => p.halfGroup && x.id !== p.id && x.halfGroup === p.halfGroup && !x.comboDefinition && price(x) != null,
    );
    const option = (x) => '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>';
    el('halfWrap').hidden = !other.length || !!p.comboDefinition;
    el('secondProduct').innerHTML = '<option value="">Entera</option>' + other.map(option).join('');
    const extras = modifiers
      .map(
        (m) =>
          '<label><input type="checkbox" value="' +
          esc(m.id) +
          '"> ' +
          esc(m.name) +
          ' · +' +
          money(m.priceMinor) +
          '</label>',
      )
      .join('');
    el('comboChoices').innerHTML = (p.comboDefinition?.slots || [])
      .map(
        (slot) =>
          '<fieldset><legend>' +
          esc(slot.name) +
          ' × ' +
          slot.quantity +
          '</legend><select aria-label="' +
          esc(slot.name) +
          '" data-slot="' +
          esc(slot.id) +
          '">' +
          menu
            .filter((x) => slot.productIds.includes(x.id))
            .map(option)
            .join('') +
          '</select>' +
          (extras ? '<details><summary>Adicionales</summary>' + extras + '</details>' : '') +
          '</fieldset>',
      )
      .join('');
    el('itemModifiers').innerHTML =
      !p.comboDefinition && extras ? '<details><summary>Adicionales</summary>' + extras + '</details>' : '';
    el('itemDialog').showModal();
  }
  const checked = (root) => [...root.querySelectorAll('input:checked')].map((x) => x.value);
  el('cancelItem').onclick = () => el('itemDialog').close();
  el('addItem').onclick = () =>
    run(async () => {
      const quantity = Number(value('quantity'));
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99)
        throw problem('Revisá la cantidad: de 1 a 99.');
      const input = { productId: catalogItem.id, quantity, notes: value('itemNotes') };
      if (!el('halfWrap').hidden && value('secondProduct')) input.secondProductId = value('secondProduct');
      if (catalogItem.comboDefinition)
        input.selections = [...el('comboChoices').querySelectorAll('select')].map((s) => ({
          slotId: s.dataset.slot,
          productId: s.value,
          modifierIds: checked(s.closest('fieldset')),
        }));
      const extras = checked(el('itemModifiers'));
      if (extras.length) input.modifierIds = extras;
      await persist(true);
      current = await command('ADD', input);
      el('itemDialog').close();
      renderDraft();
      say('Agregado · ' + money(current.totalMinor) + ' en el pedido');
    });
  function renderDraft() {
    el('composeTitle').textContent = current ? 'Pedido #' + current.number : 'Nuevo pedido';
    el('tabNew').textContent = current ? '＋ Otro pedido' : 'Nuevo pedido';
    el('discard').hidden = !current;
    el('total').textContent = money(current?.totalMinor || 0);
    el('goTicket').textContent = 'Pedido · ' + money(current?.totalMinor || 0);
    const items = current?.items || [];
    el('draft').innerHTML =
      items
        .map(
          (item, index) =>
            '<div class="line"><div class="row spread"><strong>' +
            item.quantity +
            ' × ' +
            esc(item.productNameSnapshot) +
            '</strong>' +
            '<span>' +
            money(item.lineTotalMinor) +
            '</span><button class="secondary" data-remove="' +
            index +
            '" aria-label="Quitar ' +
            esc(item.productNameSnapshot) +
            '">×</button></div>' +
            (item.notes ? '<small>' + esc(item.notes) + '</small>' : '') +
            '</div>',
        )
        .join('') || 'Todavía no agregaste productos.';
    el('confirmOnly').disabled = el('confirmPrint').disabled = !items.length;
    el('draft').onclick = (event) => {
      const button = event.target.closest('[data-remove]');
      if (!button) return;
      const itemId = items[Number(button.dataset.remove)].id;
      run(async () => {
        await persist();
        current = await command('REMOVE', { itemId });
        renderDraft();
      });
    };
  }
  function confirmOrder(print) {
    run(async () => {
      const data = details();
      if (!data.customerName || !data.customerPhone || (data.type === 'DELIVERY' && !data.deliveryAddress))
        throw problem('Completá nombre, teléfono y, para envíos, dirección.');
      if (data.scheduled && (!data.promisedAt || Date.parse(data.promisedAt) <= Date.now()))
        throw problem('Elegí un horario futuro para el pedido programado.');
      await persist(true);
      const digits = data.customerPhone.replace(/\D/g, '');
      const same = state.orders.find(
        (o) =>
          o.id !== current.id &&
          o.lifecycleStatus === 'DRAFT' &&
          digits.length >= 4 &&
          o.customerPhoneSnapshot?.replace(/\D/g, '') === digits,
      );
      if (
        same &&
        !confirm('Ya hay otro borrador con este teléfono (#' + same.number + '). ¿Confirmar igualmente?')
      )
        return;
      const receipt = await command('CONFIRM', { print });
      board();
      say(receipt.printJobId ? 'Pedido confirmado. Revisá la impresión en caja.'
        : print ? 'Pedido confirmado sin productos para imprimir en cocina.' : 'Pedido confirmado sin imprimir.');
    });
  }
  el('confirmOnly').onclick = () => confirmOrder(false);
  el('goMenu').onclick = () => {
    el('search').scrollIntoView({ block: 'center' });
    el('search').focus({ preventScroll: true });
  };
  el('goCustomer').onclick = () => el('composeTitle').scrollIntoView({ block: 'center' });
  el('goTicket').onclick = () => el('draft').scrollIntoView({ block: 'center' });
  el('confirmPrint').onclick = () => confirmOrder(true);
  el('discard').onclick = () => {
    if (current && confirm('¿Descartar el pedido #' + current.number + ' con todos sus productos?'))
      run(async () => {
        await command('DISCARD');
        board();
      });
  };
  el('session').onclick = () => el('sessionDialog').showModal();
  el('closeDialog').onclick = () => el('sessionDialog').close();
  el('reconnect').onclick = () => {
    el('sessionDialog').close();
    run(refresh);
  };
  el('logout').onclick = async () => {
    if (!confirm('¿Desvincular este celular y dejar los borradores disponibles en caja?')) return;
    try {
      await rpc('waiter.revoke');
      unauthenticated('Dispositivo desvinculado.');
    } catch (e) {
      if (e.status === 401) unauthenticated('Dispositivo desvinculado.');
      else el('expiry').textContent = 'Sin confirmar. Reintentá o revocá el acceso en caja.';
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(poll);
    else if (state && !saving && !autoTask) {
      refresh().catch(failure).finally(schedule);
    }
  });
  window.addEventListener('online', () => {
    if (state && !saving && !autoTask) refresh().catch(failure).finally(schedule);
  });
  if (challenge) {
    el('pairGuide').hidden = el('pairForm').hidden = false;
  } else void connect();
})();
`;
