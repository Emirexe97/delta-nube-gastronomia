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
    dining = null,
    checkout = null,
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
    dining = null;
    checkout = null;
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
    if (!error.local) el('connection').textContent = error.code === 'rejected' ? 'Conectado' : 'Revisá la conexión';
    if (!state) {
      el('retry').hidden = false;
      say('No pudimos conectar con caja. Volvé a intentar.', 'warn', 'pairMessage');
      return;
    }
    const text = pending?.params.action === 'REFUND'
      ? 'Devolución sin verificar. No la repitas. Verificá el último cambio con la caja.'
      : pending?.params.action === 'COLLECT'
      ? 'Cobro sin verificar. No vuelvas a cobrar este pedido. Verificá el último cambio con la caja.'
      : pending?.params.action === 'TABLE_PRINT'
      ? 'Impresión sin verificar. Verificá el último cambio antes de pedir otra copia.'
      : pending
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
    if (dining) {
      const latest = await rpc('cashier.getTables');
      if (generation !== serial || !dining) return;
      el('connection').textContent = 'Conectado';
      if (JSON.stringify(latest) !== JSON.stringify(dining.room)) {
        dining.room = latest;
        renderTables();
      }
      return;
    }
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
    el('tabTables').hidden = !state.diningRoom;
    el('refundOpen').hidden = !state.canCollect;
    el('expiry').textContent = state.cashier.name + (state.canCollect ? ' · Pedidos y cobros' : ' · Sólo pedidos') + ' · Hasta el cierre de caja';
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
  let orderFilter = 'all';
  el('orderSearch').oninput = () => renderBoard();
  el('orderFilters').onclick = (event) => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    orderFilter = button.dataset.filter;
    renderBoard();
  };
  function renderBoard() {
    if (!state.canCollect && orderFilter === 'collect') orderFilter = 'all';
    const q = normalize(value('orderSearch'));
    const digits = q.replace(/\D/g, '');
    const matching = state.orders.filter(o => !q ||
      ('#' + o.number).includes(q) || normalize(o.customerNameSnapshot || '').includes(q) ||
      (digits && /^[\d\s()+.-]+$/.test(q) && (o.customerPhoneSnapshot || '').replace(/\D/g, '').includes(digits)));
    const groups = {
      all: matching,
      draft: matching.filter(o => o.lifecycleStatus === 'DRAFT'),
      collect: matching.filter(o => o.lifecycleStatus === 'CONFIRMED' && o.balanceMinor > 0),
    };
    for (const button of el('orderFilters').querySelectorAll('[data-filter]')) {
      const key = button.dataset.filter;
      button.hidden = key === 'collect' && !state.canCollect;
      button.setAttribute('aria-pressed', String(key === orderFilter));
      button.querySelector('span').textContent = groups[key].length;
    }
    const orders = groups[orderFilter];
    el('empty').hidden = !!orders.length;
    el('empty').textContent = q || orderFilter !== 'all' ? 'No hay pedidos que coincidan con estos filtros.' : 'No hay pedidos para atender.';
    el('orders').innerHTML = orders
      .map((order) => {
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
          esc(order.id) +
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
            : state.canCollect && order.balanceMinor > 0
              ? '<div class="actions">' + button('COLLECT', 'Cobrar · ' + money(order.balanceMinor)) + '</div>'
              : state.canCollect && order.balanceMinor === 0 ? '<span class="pill">Sin saldo pendiente</span>' : '') +
          '</article>'
        );
      })
      .join('');
    el('newBar').hidden = !el('composer').hidden;
  }
  // Only the same command may be retried after a timeout. The POS owns the
  // receipt and print job. Refreshing a page never resends mutations.
  async function deliver(returnReceipt = false, authorizerPin) {
    const job = pending;
    let result;
    try {
      result = await rpc('cashier.command', authorizerPin ? { ...job.params, authorizerPin } : job.params);
    } catch (e) {
      if (job.params.action === 'REFUND' && e.code === 'rate_limited' && authorizerPin) {
        pending = null;
        save(operationKey, null);
        throw problem('Demasiados intentos de autorización. Esperá un minuto antes de volver a ingresar el PIN.');
      }
      if (['rejected', 'invalid_request', 'invalid_batch'].includes(e.code)) {
        pending = null;
        save(operationKey, null);
        await refresh().catch(() => {});
      }
      throw e;
    }
    // A confirmed receipt must not depend on a second successful network read.
    const standalone = ['TABLE_BATCH', 'TABLE_PRINT', 'COLLECT', 'REFUND'].includes(job.params.action);
    el('connection').textContent = 'Conectado';
    if (result.order && result.order.id === result.orderId) {
      const index = state.orders.findIndex((o) => o.id === result.orderId);
      if (index >= 0) state.orders[index] = result.order;
      else state.orders.unshift(result.order);
      renderBoard();
    } else if (!standalone) await refresh();
    pending = null;
    save(operationKey, null);
    el('recover').hidden = true;
    return returnReceipt || standalone ? result : byId(result.orderId);
  }
  async function command(action, fields = {}, order = current) {
    if (pending) throw problem('Primero verificá la operación anterior.');
    const params = {
      requestId: id(),
      action,
      ...fields,
      ...(order ? { orderId: order.id, revision: order.intake.revision } : {}),
    };
    if (action === 'TABLE_BATCH' && new Blob([JSON.stringify(params)]).size > 60 * 1024)
      throw problem('La tanda es muy grande. Mandala en dos partes.');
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
    const busy = setTimeout(() => { el('busy').hidden = false; }, 300);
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
      clearTimeout(busy);
      el('busy').hidden = true;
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
      if (job.params.action === 'COLLECT') return finishCollection(order);
      if (job.params.action === 'REFUND') return finishRefund(order);
      if (job.params.action === 'TABLE_PRINT') return finishTablePrint(job.params, order);
      if (job.params.action === 'TABLE_BATCH') {
        finishTable(order, job.params.print);
        return;
      }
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
    const order = byId(button.dataset.order);
    if (!order) return;
    const action = button.dataset.action;
    if (action === 'COLLECT') return openCheckout(order.id);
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
    dining = null;
    customer = null;
    dirty = false;
    clearTimeout(auto);
    el('composer').hidden = true;
    el('composer').classList.remove('dining');
    el('inbox').hidden = el('newBar').hidden = false;
    el('tabNew').textContent = 'Nuevo pedido';
    el('tabNew').classList.remove('active');
    el('tabTables').classList.remove('active');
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
    dining = null;
    el('composer').classList.remove('dining');
    el('tabTables').classList.remove('active');
    el('tablePanel').hidden = true;
    el('customerPanel').hidden = false;
    showTicket(true);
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
    shown = 10;
    el('products').scrollTop = 0;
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
  async function leaveComposer() {
    if (dining) return !dining.items.length || confirm('¿Salir sin enviar los productos de esta mesa?');
    if (!el('composer').hidden) await persist();
    return true;
  }
  el('tabInbox').onclick = () =>
    run(async () => {
      if (!(await leaveComposer())) return;
      const wasDining = !!dining;
      board();
      if (wasDining) await refresh();
    });
  el('tabNew').onclick = el('startOrder').onclick = () =>
    run(async () => {
      if (!(await leaveComposer())) return;
      open();
    });
  el('refresh').onclick = () => run(refresh);

  // A round stays local until confirmation. Never open an empty table or
  // turn a customer's delivery draft into a dining order.
  el('tabTables').onclick = () =>
    run(async () => {
      if (dining) return el('tablePanel').scrollIntoView({ block: 'center' });
      if (!el('composer').hidden) await persist();
      const room = await rpc('cashier.getTables');
      board();
      el('connection').textContent = 'Conectado';
      dining = { room, table: null, waiterId: '', items: [], picking: true };
      el('composer').classList.add('dining');
      el('inbox').hidden = el('newBar').hidden = el('customerPanel').hidden = true;
      el('composer').hidden = el('tablePanel').hidden = false;
      el('tabInbox').classList.remove('active');
      el('tabTables').classList.add('active');
      el('search').value = el('tableSearch').value = '';
      el('products').scrollTop = el('tableTiles').scrollTop = 0;
      shown = 10;
      renderTables();
      renderProducts();
      void loadMenu().catch(failure);
    });
  function showTicket(visible) {
    el('menuPanel').hidden = el('ticketPanel').hidden = el('ticketActions').hidden = !visible;
    el('goCustomer').parentElement.hidden = !visible;
    el('goCustomer').textContent = dining ? 'Mesa' : 'Cliente';
  }
  const tableName = (t) => 'Mesa ' + t.number + (t.name && t.name !== 'Mesa ' + t.number ? ' · ' + t.name : '');
  const selectable = (t) => t && (t.available || t.chargeOrderId || t.printOrderId);
  function tableStatus(t, waiters) {
    if (t.paid) return 'Pagada';
    if (!t.available) return t.chargeOrderId ? 'Para cobrar' : t.printOrderId ? 'Sólo impresión' : 'Ver en caja';
    return t.orderId ? waiters.find(w => w.id === t.waiterUserId)?.name || 'Ocupada' : 'Libre';
  }
  function renderTablePicker() {
    const { tables, waiters } = dining.room;
    const show = dining.picking || !el('table').value;
    el('toggleTables').hidden = !el('table').value;
    el('toggleTables').textContent = show ? 'Volver' : 'Cambiar mesa';
    el('toggleTables').setAttribute('aria-expanded', String(show));
    el('tablePicker').hidden = !show;
    if (!show) return;
    const q = normalize(value('tableSearch'));
    const tiles = [];
    for (const t of tables) {
      const label = tableName(t), status = tableStatus(t, waiters);
      if (q && !normalize(label + ' ' + status).includes(q)) continue;
      const style = t.paid ? 'paid' : t.orderId || t.chargeOrderId || t.printOrderId ? 'occupied' : '';
      const disabled = !selectable(t) || (dining.items.length && !t.available);
      tiles.push('<button class="secondary ' + style + '" data-table-id="' + esc(t.id) + '"' +
        (disabled ? ' disabled' : '') + '>' + esc(label) + '<small>' + esc(status) + '</small></button>');
    }
    el('tableTiles').innerHTML = tiles.join('') || '<p class="muted">No se encontraron mesas.</p>';
  }
  el('tableSearch').oninput = () => {
    el('tableTiles').scrollTop = 0;
    renderTablePicker();
  };
  el('toggleTables').onclick = () => {
    dining.picking = !dining.picking;
    el('tableSearch').value = '';
    renderTablePicker();
  };
  el('tableTiles').onclick = (event) => {
    const button = event.target.closest('[data-table-id]');
    if (!button || button.disabled) return;
    el('table').value = button.dataset.tableId;
    el('table').onchange();
  };
  const documents = [
    { kind: 'KITCHEN_ORDER', button: 'printKitchen', label: 'comanda', job: 'kitchenJob', printer: 'canPrint' },
    { kind: 'CUSTOMER_BILL', button: 'printBill', label: 'cuenta', job: 'billJob', printer: 'canPrintBill' },
  ];
  function renderTablePrint(table) {
    const hint = el('tablePrintHint');
    const visible = !!table?.printOrderId && !dining.items.length;
    const warnings = [], missing = [];
    let feedback = '';
    for (const doc of documents) {
      const button = el(doc.button);
      button.hidden = !visible;
      if (!visible) continue;
      const job = table[doc.job], status = job?.status;
      const printing = status === 'QUEUED' || status === 'RECOVERING';
      const configured = dining.room[doc.printer];
      button.disabled = printing || !configured;
      button.textContent = printing ? 'Imprimiendo ' + doc.label + '…'
        : (status === 'PRINTED' ? 'Reimprimir ' : 'Imprimir ') + doc.label;
      if (!configured) missing.push(doc.kind === 'KITCHEN_ORDER' ? 'cocina' : 'cuentas');
      if (status === 'FAILED') warnings.push('Falló la impresión de la ' + doc.label + '. Revisala en caja.');
      if (job && job.id === dining.lastPrintId) {
        if (printing) feedback = 'Caja recibió la solicitud de impresión.';
        if (status === 'PRINTED') feedback = doc.kind === 'KITCHEN_ORDER' ? 'Comanda impresa.' : 'Cuenta impresa.';
      }
    }
    if (missing.length) warnings.push('Configurá la impresión directa de ' + missing.join(' y ') + ' en la caja principal.');
    hint.hidden = !table?.printOrderId;
    hint.className = warnings.length ? 'status warn' : feedback ? 'status' : 'muted';
    hint.textContent = !visible ? 'Confirmá o descartá la tanda para imprimir.'
      : [feedback, ...warnings].filter(Boolean).join(' ') || 'La comanda incluye todas las tandas confirmadas.';
    el('tableActions').hidden = !visible && el('chargeTable').hidden;
  }
  function renderTables() {
    const { room, table, waiterId, items } = dining;
    const waiter = room.waiters.find(w => w.id === waiterId);
    const live = room.tables.find(t => t.id === table?.id);
    const stale = table && (!selectable(live) || live.orderId !== table.orderId ||
      live.chargeOrderId !== table.chargeOrderId || live.printOrderId !== table.printOrderId ||
      live.version !== table.version || live.waiterUserId !== table.waiterUserId || (waiterId && !waiter));
    const target = el('table'), owner = el('waiter');
    target.innerHTML = '<option value="">Elegí una mesa</option>';
    for (const t of room.tables) {
      const option = new Option(tableName(t) + ' · ' + tableStatus(t, room.waiters), t.id);
      option.disabled = !selectable(t);
      target.add(option);
    }
    target.value = stale ? '' : table?.id || '';
    renderTablePicker();
    owner.innerHTML = '<option value="">' + (table && !stale && !table.available ? 'No editable' : 'Elegí un mozo') + '</option>';
    for (const w of room.waiters)
      owner.add(new Option(w.name + (w.staffNumber ? ' · N.º ' + w.staffNumber : ''), w.id));
    owner.value = stale ? '' : waiterId;
    owner.disabled = !table?.available || !!stale || !!table.orderId;
    dining.ready = !!table?.available && !stale && !!waiter;
    el('chargeTable').hidden = !table?.chargeOrderId || !!stale || !!items.length;
    el('chargeTable').textContent = table ? 'Cobrar mesa ' + table.number : 'Cobrar mesa';
    renderTablePrint(stale ? null : live);
    dining.target = dining.ready ? tableName(table) + ' · ' + waiter.name : '';
    el('tableHint').className = stale ? 'status warn' : 'muted';
    el('tableHint').textContent = !room.tables.length ? 'No hay mesas activas en Salón.'
      : stale ? tableName(table) + ' cambió. Volvé a elegirla antes de continuar.'
      : table?.paid ? 'Mesa pagada. Podés imprimir hasta que se cierre.'
      : table?.chargeOrderId && !table.available ? 'Podés cobrar esta mesa. Para modificarla, revisala en la caja principal.'
      : table?.printOrderId && !table.available ? 'Mesa abierta sólo para impresión desde este puesto.'
      : !room.waiters.length ? 'No hay mozos activos. Pedí que los habiliten en caja.'
      : !table ? 'Elegí una mesa libre o agregá productos a una abierta.'
      : table.orderId ? 'Consumo actual: ' + money(table.totalMinor) + ' · Se suma sólo lo nuevo.'
      : !waiter ? 'Elegí a nombre de quién abrir la mesa.'
      : 'La mesa se abrirá a nombre de ' + waiter.name + ' al confirmar.';
    showTicket(dining.ready || !!items.length);
    renderDraft();
  }
  el('refreshTables').onclick = () => run(refresh);
  el('table').onchange = () => {
    const next = dining.room.tables.find(t => t.id === value('table') && selectable(t));
    if (dining.items.length && !next?.available) {
      renderTables();
      return;
    }
    if (!dining.items.length || (next && confirm('¿Usar los productos cargados para ' + tableName(next) + '?'))) {
      dining.table = next || null;
      dining.waiterId = next?.waiterUserId || '';
      dining.lastPrintId = null;
      dining.picking = !next;
      el('tableSearch').value = '';
    }
    renderTables();
  };
  el('waiter').onchange = () => {
    dining.waiterId = value('waiter');
    renderTables();
  };
  function setQuantity(item, quantity) {
    item.quantity = item.input.quantity = quantity;
    item.lineTotalMinor = item.unit * quantity;
  }
  function addTableItem(p, input, quick) {
    if (quick) {
      const same = dining.items.find(i => i.quick && i.input.productId === p.id && i.quantity < 99);
      if (same) return setQuantity(same, same.quantity + 1);
    }
    if (dining.items.length >= 80) throw problem('Confirmá esta tanda antes de sumar más productos.');
    let name = p.name, unit = price(p);
    if (input.secondProductId) {
      const second = menu.find(x => x.id === input.secondProductId);
      name += ' / ' + second.name;
      unit = p.halfPricing === 'MOST_EXPENSIVE' ? Math.max(unit, price(second)) : Math.round((unit + price(second)) / 2);
    }
    function extras(ids = [], count = 1) {
      for (const key of ids) {
        const m = modifiers.find(x => x.id === key);
        name += ' + ' + m.name;
        unit += m.priceMinor * count;
      }
    }
    extras(input.modifierIds);
    for (const selection of input.selections || []) {
      const slot = p.comboDefinition.slots.find(s => s.id === selection.slotId);
      const chosen = menu.find(x => x.id === selection.productId);
      if (!chosen) throw problem('Revisá las opciones disponibles del combo.');
      name += ' · ' + slot.quantity + ' × ' + chosen.name;
      extras(selection.modifierIds, slot.quantity);
    }
    dining.items.push({ input, quick, unit, productNameSnapshot: name, notes: input.notes,
      quantity: input.quantity, lineTotalMinor: unit * input.quantity });
  }
  function finishTable(receipt, print) {
    const target = dining?.target;
    board();
    const message = receipt.printJobId ? 'Tanda confirmada. Revisá la impresión en caja.'
      : print ? 'Tanda confirmada sin productos para imprimir en cocina.' : 'Tanda confirmada sin imprimir.';
    say(target ? target + '. ' + message : message);
  }
  async function confirmTable(print) {
    if (!dining.ready || !dining.items.length) throw problem('Revisá la mesa, el mozo y los productos.');
    const { table, waiterId, items } = dining;
    const receipt = await command('TABLE_BATCH', {
      tableId: table.id, waiterUserId: waiterId, expectedOrderId: table.orderId,
      expectedVersion: table.version, lines: items.map(i => i.input), print,
    }, null);
    finishTable(receipt, print);
  }

  function finishTablePrint(params, receipt) {
    const live = dining?.room.tables.find(t => t.id === params.tableId);
    if (dining?.table?.id !== params.tableId || live?.printOrderId !== params.expectedOrderId)
      return say('Solicitud de impresión verificada. Revisá el resultado en caja.');
    const doc = documents.find(d => d.kind === params.kind);
    // A second terminal can print another copy before the next poll.
    // Only confirm success for the job acknowledged to this terminal.
    live[doc.job] = { id: receipt.printJobId, status: 'QUEUED' };
    dining.lastPrintId = receipt.printJobId;
    renderTables();
  }
  for (const doc of documents) {
    el(doc.button).onclick = () => run(async () => {
      const table = dining?.table;
      if (!table?.printOrderId || dining.items.length || el(doc.button).hidden || el(doc.button).disabled) return;
      const fields = {
        tableId: table.id, expectedOrderId: table.printOrderId, expectedVersion: table.version, kind: doc.kind,
      };
      el(doc.button).textContent = 'Enviando ' + doc.label + '…';
      try {
        const receipt = await command('TABLE_PRINT', fields, null);
        finishTablePrint(fields, receipt);
      } catch (error) {
        if (dining) renderTables();
        throw error;
      }
    });
  }
  el('chargeTable').onclick = () => {
    if (dining?.table?.chargeOrderId && !dining.items.length) openCheckout(dining.table.chargeOrderId);
  };
  const parseMinor = (raw) => {
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(raw)) return null;
    const [whole, cents = ''] = raw.split(/[.,]/);
    const n = Number(whole) * 100 + Number(cents.padEnd(2, '0'));
    return Number.isSafeInteger(n) ? n : null;
  };
  let qrIntent = null, qrTimer, qrBusy = false;
  const manualMethods = () => checkout.methods.filter(m => m.code !== 'MP_QR');
  function addPart() {
    const row = document.createElement('div');
    row.className = 'line';
    row.innerHTML = '<label>Medio<select data-part-method><option value="">Elegí un medio</option></select></label>' +
      '<label>Importe (pesos)<input data-part-amount inputmode="decimal" maxlength="15"></label>' +
      '<button type="button" class="secondary" data-remove-part>Quitar</button>';
    for (const m of manualMethods()) row.querySelector('select').add(new Option(m.name, m.code));
    el('mixedParts').append(row);
  }
  function parts() {
    return Array.from(el('mixedParts').querySelectorAll('.line')).map(row => ({
      methodCode: row.querySelector('select').value,
      amountMinor: parseMinor(row.querySelector('input').value.trim()),
    }));
  }
  function updateTender() {
    if (!checkout) return;
    const qr = value('paymentMode') === 'QR';
    el('manualPayment').hidden = el('submitPayment').hidden = qr;
    el('qrPanel').hidden = !qr;
    if (qr) return;
    const mixed = value('paymentMode') === 'MIXED';
    const code = value('paymentMethod'), list = parts();
    const cash = mixed ? list.find(p => p.methodCode === 'CASH') : code === 'CASH';
    el('singlePayment').hidden = mixed;
    el('mixedParts').hidden = !mixed;
    el('addPart').hidden = !mixed || list.length >= Math.min(8, manualMethods().length);
    el('cashTender').hidden = !cash;
    const cashAmount = mixed ? cash?.amountMinor : checkout.balanceMinor;
    const raw = value('cashReceived');
    const received = raw ? parseMinor(raw) : cashAmount;
    const sum = list.reduce((n,p) => n + (p.amountMinor || 0), 0);
    const invalidParts = mixed && (list.length < 2 || list.length > 8 ||
      list.some(p => !p.methodCode || !p.amountMinor || p.amountMinor < 0) ||
      new Set(list.map(p => p.methodCode)).size !== list.length || sum !== checkout.balanceMinor);
    const invalidCash = !!cash && (received === null || !cashAmount || received < cashAmount);
    el('submitPayment').disabled = (!mixed && !code) || invalidParts || invalidCash || !manualMethods().length;
    const hint = mixed && invalidParts ? 'Elegí medios distintos e importes positivos. ' +
      (sum <= checkout.balanceMinor ? 'Faltan ' + money(checkout.balanceMinor - sum) : 'Sobran ' + money(sum - checkout.balanceMinor))
      : invalidCash ? 'El efectivo recibido no alcanza o no es válido.'
      : cash ? 'Vuelto: ' + money(received - cashAmount) + (mixed ? ' · Verificá los demás pagos antes de confirmar.' : '')
      : 'Confirmá sólo si ya recibiste el pago. Este botón no procesa la operación en el banco.';
    say(hint, invalidParts || invalidCash ? 'warn' : '', 'paymentHint');
  }
  function renderQr(intent) {
    qrIntent = intent;
    const active = !!intent && ['CREATING','PENDING'].includes(intent.state);
    const image = intent?.qrImage;
    el('qrImage').hidden = !image || !/^data:image\/png;base64,/.test(image);
    if (!el('qrImage').hidden) el('qrImage').src = image;
    else el('qrImage').removeAttribute('src');
    el('qrStatus').textContent = intent ? ({
      CREATING: 'Verificando la creación del QR…', PENDING: 'Esperando pago…',
      PAID: 'Pago confirmado en caja · ' + money(intent.amountMinor),
      TEST_APPROVED: 'Prueba aprobada. No se movió dinero.', CANCELED: 'QR cancelado.',
      EXPIRED: 'QR vencido.', REJECTED: 'Pago rechazado.',
    }[intent.state] || 'Verificá el cobro en caja.') : '';
    el('qrStart').hidden = !!intent;
    el('qrCheck').hidden = !active;
    el('qrCancel').hidden = !active || intent.state === 'CREATING';
    el('paymentMode').disabled = active || intent?.state === 'PAID';
    if (intent?.state === 'PAID') {
      el('checkoutBalance').textContent = money(0);
      el('checkoutPaid').textContent = 'Pagado ' + money(checkout.totalMinor);
      const row = byId(checkout.orderId);
      if (row) row.balanceMinor = 0;
      renderBoard();
    }
    updateTender();
  }
  function queueQrCheck() {
    clearTimeout(qrTimer);
    if (el('checkoutDialog').open && qrIntent && ['CREATING','PENDING'].includes(qrIntent.state))
      qrTimer = setTimeout(() => qrAction('CHECK'), 3000);
  }
  async function qrAction(action) {
    if (!checkout || qrBusy || pending || !el('checkoutDialog').open || value('paymentMode') !== 'QR') return;
    if (action === 'START' ? (qrIntent || !checkout.qrMode) : !qrIntent) return;
    const currentCheckout = checkout;
    const { orderId, version, balanceMinor, qrMode } = checkout;
    const controls = ['qrStart','qrCheck','qrCancel','cancelPayment'];
    qrBusy = true;
    clearTimeout(qrTimer);
    for (const b of controls) el(b).disabled = true;
    el('paymentMode').disabled = true;
    if (action === 'START') el('qrStatus').textContent = 'Generando QR…';
    if (action === 'CANCEL') el('qrImage').hidden = true;
    try {
      const params = action === 'START'
        ? { action, orderId, expectedVersion: version, expectedBalanceMinor: balanceMinor, test: qrMode === 'TEST' }
        : { action, orderId, intentId: qrIntent.id };
      const result = await rpc('cashier.qr', params);
      if (checkout === currentCheckout) renderQr(result);
    } catch (error) {
      if (checkout !== currentCheckout) return;
      if (error.status === 401 || ['unauthorized','session_revoked'].includes(error.code)) return failure(error);
      el('qrStatus').textContent = 'Sin confirmación. No vuelvas a cobrar. Consultá el mismo QR o revisalo en la PC principal.';
      if (action === 'START') {
        // A lost response may hide a reservation. Never resubmit START or
        // replace the reviewed order with a new balance behind the dialog.
        el('qrStart').hidden = true;
        try {
          const data = await rpc('cashier.getCheckout', { orderId });
          if (checkout !== currentCheckout) return;
          if (data.activeQrId && data.version === version && data.balanceMinor === balanceMinor) {
            renderQr({ id: data.activeQrId, state: 'CREATING' });
            return;
          }
        } catch { /* Reopen the order to reconcile with the POS. */ }
        el('qrStatus').textContent = 'No se confirmó el inicio. Cerrá y revisá el pedido en caja antes de volver a cobrar.';
      }
    } finally {
      qrBusy = false;
      for (const b of controls) el(b).disabled = false;
      queueQrCheck();
    }
  }
  function openCheckout(orderId) {
    run(async () => {
      const data = await rpc('cashier.getCheckout', { orderId });
      if (!data.methods.length && !data.qrMode && !data.activeQrId) throw problem('No hay medios de pago habilitados para este puesto.');
      checkout = data;
      qrIntent = null;
      const subject = data.type === 'DINE_IN' ? 'Mesa ' + data.tableNumber : data.type === 'DELIVERY' ? 'Envío' : 'Retiro';
      el('checkoutTitle').textContent = [subject, '#' + data.number, data.waiterName || data.customerName].filter(Boolean).join(' · ');
      el('checkoutItems').innerHTML = data.items.map(i =>
        '<div class="line row spread"><span>' + i.quantity + ' × ' + esc(i.name) + '</span><span>' +
        money(i.amountMinor) + '</span></div>').join('');
      el('checkoutPaid').textContent = 'Total ' + money(data.totalMinor) + ' · Pagado ' + money(data.paidMinor);
      el('checkoutBalance').textContent = money(data.balanceMinor);
      el('paymentMethod').innerHTML = '<option value="">Elegí el medio de pago</option>';
      for (const method of manualMethods()) el('paymentMethod').add(new Option(method.name, method.code));
      const qrOption = el('paymentMode').querySelector('[value="QR"]');
      qrOption.disabled = qrOption.hidden = !data.qrMode && !data.activeQrId;
      el('paymentMode').querySelector('[value="SINGLE"]').disabled = !manualMethods().length;
      el('paymentMode').value = data.activeQrId || !manualMethods().length ? 'QR' : 'SINGLE';
      el('paymentMode').querySelector('[value="MIXED"]').disabled = manualMethods().length < 2;
      el('mixedParts').innerHTML = '';
      addPart(); addPart();
      el('cashReceived').value = '';
      el('qrNotice').textContent = data.qrMode === 'TEST' ? 'Mercado Pago · Modo de prueba: no mueve dinero.' : 'Mercado Pago · Modo real. Esperá la confirmación. Cerrar esta ventana no cancela el QR.';
      renderQr(data.activeQrId ? { id: data.activeQrId, state: 'CREATING' } : null);
      el('checkoutDialog').showModal();
      if (data.activeQrId) await qrAction('CHECK');
    });
  }
  el('paymentMode').onchange = () => { el('cashReceived').value = ''; updateTender(); };
  el('paymentMethod').onchange = updateTender;
  el('cashReceived').oninput = updateTender;
  el('mixedParts').oninput = el('mixedParts').onchange = updateTender;
  el('mixedParts').onclick = e => {
    const b = e.target.closest('[data-remove-part]');
    if (b && parts().length > 2) { b.parentElement.remove(); updateTender(); }
  };
  el('addPart').onclick = () => { if (checkout && parts().length < Math.min(8, manualMethods().length)) { addPart(); updateTender(); } };
  el('qrStart').onclick = () => qrAction('START');
  el('qrCheck').onclick = () => qrAction('CHECK');
  el('qrCancel').onclick = () => { if (confirm('¿Cancelar este QR?')) qrAction('CANCEL'); };
  el('checkoutDialog').onclose = () => { clearTimeout(qrTimer); checkout = null; qrIntent = null; };
  el('checkoutDialog').addEventListener('cancel', e => { if (qrBusy) e.preventDefault(); });
  el('cancelPayment').onclick = () => { if (!qrBusy) el('checkoutDialog').close(); };
  el('submitPayment').onclick = () => {
    if (!checkout || saving || pending || qrBusy || !el('checkoutDialog').open) return;
    updateTender();
    if (el('submitPayment').disabled || el('submitPayment').hidden) return;
    const mixed = value('paymentMode') === 'MIXED';
    const list = parts(), code = value('paymentMethod');
    const cash = mixed ? list.some(p => p.methodCode === 'CASH') : code === 'CASH';
    const received = value('cashReceived') ? parseMinor(value('cashReceived')) : null;
    const fields = {
      orderId: checkout.orderId, expectedVersion: checkout.version, expectedBalanceMinor: checkout.balanceMinor,
      ...(mixed ? { parts: list } : { methodCode: code }),
      ...(cash ? { receivedMinor: received ?? (mixed ? list.find(p => p.methodCode === 'CASH').amountMinor : checkout.balanceMinor) } : {}),
    };
    el('checkoutDialog').close();
    run(async () => {
      say('Registrando el cobro en caja…');
      finishCollection(await command('COLLECT', fields, null));
    });
  };
  function finishCollection(receipt) {
    const payment = receipt.payment;
    const row = byId(receipt.orderId);
    if (row) row.balanceMinor = 0;
    board();
    renderBoard();
    say('Cobro confirmado · Pedido #' + payment.number + ' · ' + money(payment.amountMinor) + ' · ' +
      payment.method + (payment.changeMinor ? ' · Vuelto: ' + money(payment.changeMinor) : ''));
  }

  let refundRows = [], refundNext = null, refundBusy = false;
  function selectedRefund() {
    const selected = value('refundPayments');
    return selected ? refundRows[Number(selected)] : null;
  }
  function updateRefund(fill = false) {
    const row = selectedRefund();
    if (fill) el('refundAmount').value = row ? (row.refundableMinor / 100).toFixed(2) : '';
    const amount = parseMinor(value('refundAmount'));
    const valid = row && amount > 0 && amount <= row.refundableMinor &&
      value('refundReason').length >= 3 && value('refundReason').length <= 250 &&
      /^\d{4,8}$/.test(value('refundPin'));
    el('refundSubmit').disabled = !valid || refundBusy || saving || !!pending;
    say(row ? 'Disponible: ' + money(row.refundableMinor) : refundRows.length ? 'Elegí el pago que querés devolver.' :
      'No hay pagos disponibles para devolver.', '', 'refundHint');
  }
  async function loadRefunds(offset) {
    const page = await rpc('cashier.getRefunds', { offset });
    if (offset === 0) {
      refundRows = [];
      el('refundPayments').innerHTML = '<option value="">Elegí un pago del turno</option>';
    }
    const previous = refundRows.length;
    refundRows.push(...page.payments);
    page.payments.forEach((p, i) => {
      el('refundPayments').add(new Option('#' + p.number + ' · ' + (p.customerName || (p.tableNumber ? 'Mesa ' + p.tableNumber : 'Pedido')) +
        ' · ' + p.method + ' · ' + money(p.refundableMinor), String(previous + i)));
    });
    refundNext = page.nextOffset;
    el('refundMore').hidden = refundNext == null;
    updateRefund(offset === 0);
  }
  el('refundOpen').onclick = () => run(async () => {
    el('refundPin').value = el('refundReason').value = '';
    await loadRefunds(0);
    el('refundDialog').showModal();
  });
  el('refundMore').onclick = () => run(async () => {
    if (refundNext != null) await loadRefunds(refundNext);
  });
  el('refundPayments').onchange = () => {
    el('refundPin').value = el('refundReason').value = '';
    updateRefund(true);
  };
  for (const name of ['refundAmount','refundReason','refundPin']) el(name).oninput = () => {
    if (name !== 'refundPin') el('refundPin').value = '';
    updateRefund();
  };
  el('refundClose').onclick = () => { if (!refundBusy) el('refundDialog').close(); };
  el('refundDialog').addEventListener('cancel', e => { if (refundBusy) e.preventDefault(); });
  el('refundDialog').onclose = () => { el('refundPin').value = ''; };
  el('refundSubmit').onclick = () => {
    if (saving || pending || refundBusy) return;
    updateRefund();
    if (el('refundSubmit').disabled) return;
    const row = selectedRefund();
    const pin = value('refundPin');
    el('refundPin').value = '';
    const params = {
      requestId: id(), action: 'REFUND', orderId: row.orderId, expectedVersion: row.version,
      paymentId: row.paymentId, expectedRefundableMinor: row.refundableMinor,
      amountMinor: parseMinor(value('refundAmount')), reason: value('refundReason'),
    };
    refundBusy = true;
    el('refundDialog').close();
    run(async () => {
      // Persist only the replayable command; the PIN exists solely for this first attempt.
      pending = { params, shift: state.cashSessionId, operator: state.cashier.id };
      save(operationKey, pending);
      try { finishRefund(await deliver(true, pin)); }
      finally { refundBusy = false; }
    });
  };
  function finishRefund(receipt) {
    const refund = receipt.refund;
    board();
    say('Devolución registrada · Pedido #' + refund.number + ' · ' + money(refund.amountMinor) +
      ' · ' + refund.method + '. No se realizó un reintegro electrónico.');
    void refresh().catch(() => {});
  }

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
  el('phone').onkeydown = (event) => {
    if (event.key === 'Enter' && !event.repeat && !event.isComposing) {
      event.preventDefault();
      el('findCustomer').click();
    }
  };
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
    el('retryMenu').hidden = true;
    menuRequest = (async () => {
      while (menuOffset != null) {
        const data = await rpc('cashier.getMenu', { offset: menuOffset });
        if (data.nextOffset != null && data.nextOffset <= menuOffset)
          throw problem('La carta cambió. Volvé a cargarla.');
        for (const p of data.products)
          menu.push({ ...p, searchText: normalize([p.name, p.code, p.categoryName].join(' ')) });
        if (data.modifiers?.length) modifiers = data.modifiers;
        menuOffset = data.nextOffset;
        renderProducts();
      }
    })();
    try {
      await menuRequest;
    } catch (error) {
      el('retryMenu').hidden = false;
      renderProducts();
      throw error;
    } finally {
      menuRequest = null;
    }
  }
  el('retryMenu').onclick = () => run(loadMenu);
  const price = (p) => dining ? p.salonPriceMinor : value('type') === 'DELIVERY' ? p.deliveryPriceMinor : p.priceMinor;
  const normalize = (s) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  let shown = 10;
  const simpleProduct = p => !p.halfGroup && !p.comboDefinition;
  function chooseProduct(product, quick) {
    run(async () => {
      if (dining && !dining.ready) throw problem('Revisá la mesa y el mozo antes de agregar productos.');
      if (quick && simpleProduct(product))
        return addProduct(product, { productId: product.id, quantity: 1, notes: '' }, true);
      if (!simpleProduct(product)) await loadMenu();
      itemDialog(product);
    });
  }
  function renderProducts() {
    const q = normalize(value('search'));
    const matches = menu.filter(p => price(p) != null && p.searchText.includes(q));
    el('menuStatus').hidden = menuOffset == null;
    el('menuStatus').textContent = !el('retryMenu').hidden ? 'No se pudo completar la carta.'
      : menu.length ? 'Cargando más productos…' : 'Cargando la carta…';
    el('products').innerHTML =
      matches
        .slice(0, shown)
        .map((p, i) => {
          const name = esc(p.name);
          return '<div class="product row spread"><button class="product-detail" data-product="' + i +
            '" aria-label="Personalizar ' + name + '">' + name + '<small class="muted">' +
            esc(p.categoryName) + ' · ' + money(price(p)) + '</small></button>' +
            (simpleProduct(p) ? '<button data-quick-add="' + i + '" aria-label="Sumar una unidad de ' + name + '">+1</button>'
              : '<button class="secondary" data-options="' + i + '" aria-label="Elegir opciones de ' + name + '">Elegir</button>') +
            '</div>';
        }).join('') || (menuOffset == null ? '<p class="muted">Sin coincidencias.</p>' : '');
    el('more').hidden = matches.length <= shown;
    el('products').onclick = (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const { product, options, quickAdd } = button.dataset;
      chooseProduct(matches[Number(product ?? options ?? quickAdd)], quickAdd !== undefined);
    };
    el('search').onkeydown = (event) => {
      if (event.key !== 'Enter' || event.repeat || event.isComposing || !q || menuOffset != null) return;
      event.preventDefault();
      if (matches.length === 1) chooseProduct(matches[0], true);
    };
  }
  el('search').oninput = () => {
    shown = 10;
    el('products').scrollTop = 0;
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
      await addProduct(catalogItem, input, false);
    });
  async function addProduct(product, input, quick) {
    if (dining) {
      if (!dining.ready) throw problem('La mesa cambió. Revisá la selección antes de agregar productos.');
      addTableItem(product, input, quick);
      renderTables();
    } else {
      await persist(true);
      current = await command('ADD', input);
      renderDraft();
      say('Agregado · ' + money(current.totalMinor) + ' en el pedido');
    }
    if (el('itemDialog').open) el('itemDialog').close();
    if (quick && matchMedia('(pointer: fine)').matches) requestAnimationFrame(() => {
      if (el('menuPanel').hidden || el('composer').hidden || saving) return;
      el('search').focus({ preventScroll: true });
      el('search').select();
    });
  }
  function renderDraft() {
    el('composeTitle').textContent = current ? 'Pedido #' + current.number : 'Nuevo pedido';
    el('tabNew').textContent = current ? '＋ Otro pedido' : 'Nuevo pedido';
    const items = dining?.items || current?.items || [];
    const total = dining ? items.reduce((sum, i) => sum + i.lineTotalMinor, 0) : current?.totalMinor || 0;
    el('discard').hidden = dining ? !items.length : !current;
    el('discard').textContent = dining ? 'Descartar tanda' : 'Descartar pedido';
    el('ticketTitle').textContent = dining ? 'Tanda · Estimado' : 'Pedido';
    el('roundTarget').hidden = !dining;
    el('roundTarget').textContent = dining?.target || 'Revisá la mesa y el mozo antes de enviar.';
    el('total').textContent = money(total);
    const units = items.reduce((n, i) => n + i.quantity, 0);
    el('goTicket').textContent = (dining ? 'Tanda' : 'Pedido') + (units ? ' (' + units + ')' : '') + ' · ' + money(total);
    el('goCustomer').textContent = dining?.table ? 'Mesa ' + dining.table.number : 'Cliente';
    el('confirmOnly').textContent = dining ? (dining.table?.orderId ? 'Agregar a la mesa' : 'Abrir mesa') : 'Confirmar pedido';
    el('confirmPrint').hidden = !!dining && !dining.room.canPrint;
    el('confirmPrint').textContent = dining ? 'Confirmar e imprimir tanda' : 'Confirmar e imprimir comanda';
    el('draft').innerHTML =
      items
        .map(
          (item, index) =>
            '<div class="line"><div class="row spread"><strong>' +
            item.quantity +
            ' × ' +
            esc(item.productNameSnapshot) +
            '</strong><span class="amount">' + money(item.lineTotalMinor) + '</span>' +
            (dining ? '</div><div class="quantity-controls">' +
              '<button class="secondary" data-index="' + index + '" data-step="-1" aria-label="Restar una unidad de ' +
              esc(item.productNameSnapshot) + '"' + (item.quantity <= 1 ? ' disabled' : '') + '>−</button>' +
              '<button class="secondary" data-index="' + index + '" data-step="1" aria-label="Sumar otra unidad de ' +
              esc(item.productNameSnapshot) + '"' + (item.quantity >= 99 ? ' disabled' : '') + '>+</button>' : '') +
            '<button class="secondary" data-remove="' +
            index +
            '" aria-label="Quitar ' +
            esc(item.productNameSnapshot) +
            '">×</button></div>' +
            (item.notes ? '<small>' + esc(item.notes) + '</small>' : '') +
            '</div>',
        )
        .join('') || 'Todavía no agregaste productos.';
    el('confirmOnly').disabled = el('confirmPrint').disabled = !items.length || (!!dining && !dining.ready);
    el('draft').onclick = (event) => {
      const step = event.target.closest('[data-step]');
      if (step && dining && !step.disabled) {
        const item = items[Number(step.dataset.index)];
        setQuantity(item, item.quantity + Number(step.dataset.step));
        renderDraft();
        return;
      }
      const button = event.target.closest('[data-remove]');
      if (!button) return;
      const index = Number(button.dataset.remove);
      if (dining) {
        items.splice(index, 1);
        renderTables();
        return;
      }
      const itemId = items[index].id;
      run(async () => {
        await persist();
        current = await command('REMOVE', { itemId });
        renderDraft();
      });
    };
  }
  function confirmOrder(print) {
    run(async () => {
      if (dining) return confirmTable(print);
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
  el('goCustomer').onclick = () => el(dining ? 'tablePanel' : 'composeTitle').scrollIntoView({ block: 'center' });
  el('goTicket').onclick = () => el('draft').scrollIntoView({ block: 'center' });
  el('confirmPrint').onclick = () => confirmOrder(true);
  el('discard').onclick = () => {
    if (dining) {
      if (confirm('¿Descartar los productos de esta tanda sin modificar la mesa?')) {
        dining.items = [];
        renderTables();
      }
      return;
    }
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
    if (!confirm('¿Desvincular este dispositivo y dejar los borradores disponibles en caja?')) return;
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
