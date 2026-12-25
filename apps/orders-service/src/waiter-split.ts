export const waiterSplitHtml = `
    <dialog id="splitDialog" aria-labelledby="splitTitle">
      <h2 id="splitTitle">Dividir cuenta</h2>
      <p id="splitTotals"></p>
      <p id="splitMessage" role="status" aria-live="polite"></p>
      <div id="splitEditor">
        <label for="splitMode">Dividir por</label>
        <select id="splitMode">
          <option value="ITEMS">Consumo</option>
          <option value="EQUAL">Partes iguales</option>
          <option value="AMOUNT">Importe libre</option>
        </select>
        <div id="splitItems"></div>
        <div id="splitEqual" hidden><label for="splitParts">Cantidad de partes</label><input id="splitParts" type="number" min="2" max="99" value="2" /></div>
        <div id="splitFree" hidden><label for="splitAmount">Importe</label><input id="splitAmount" inputmode="decimal" placeholder="0,00" /></div>
        <button type="button" id="splitPayBalance" class="secondary">Cobrar saldo completo</button>
        <label for="splitMethod">Medio de pago</label><select id="splitMethod"></select>
        <p id="splitPreview"></p>
        <button type="button" id="splitReview">Revisar pago</button>
      </div>
      <div id="splitConfirmation" hidden>
        <p id="splitConfirmText"></p>
        <button type="button" id="splitConfirm">Confirmar pago</button>
        <button type="button" id="splitEdit" class="secondary">Volver a editar</button>
      </div>
      <div id="splitRecovery" hidden>
        <button type="button" id="splitRetry">Consultar o reintentar la misma operación</button>
      </div>
      <details id="splitHistoryDetails"><summary>Historial de pagos</summary><div id="splitHistory"></div></details>
      <div class="split-footer">
        <button type="button" id="splitAddProducts" class="secondary">Sumar productos</button>
        <button type="button" id="splitClose" class="secondary">Cerrar</button>
      </div>
    </dialog>`;

export const waiterSplitScript = String.raw`
        function splitMinor(value) {
          const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(String(value).trim());
          if (!match) return null;
          const minor = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
          return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
        }
        function splitItemAmount(item, quarters) {
          if (!Number.isSafeInteger(item.totalMinor) || !Number.isSafeInteger(item.totalQuarters) ||
              !Number.isSafeInteger(item.paidQuarters) || !Number.isSafeInteger(quarters) ||
              item.totalQuarters <= 0 || item.paidQuarters < 0 || quarters < 0 ||
              item.paidQuarters + quarters > item.totalQuarters) return null;
          const remaining = item.totalQuarters - item.paidQuarters;
          const paidMinor = item.paidItemsMinor ?? 0;
          if (!Number.isSafeInteger(paidMinor) || paidMinor < 0 || paidMinor > item.totalMinor || remaining <= 0) return null;
          return Number((BigInt(item.totalMinor - paidMinor) * BigInt(quarters) + BigInt(Math.floor(remaining / 2))) / BigInt(remaining));
        }
        function splitEqualAmount(balance, parts) {
          return Number.isSafeInteger(balance) && balance > 0 && Number.isInteger(parts) && parts >= 2 && parts <= 99 && parts <= balance
            ? Math.ceil(balance / parts) : null;
        }
        let splitContext = null, splitSending = false, splitLoading = false, splitVerified = false, splitReviewPayload = null, splitPending = null;
        function splitStorageKey(ctx) {
          return 'waiter:split:v1:' + [tenantId, terminalId, state?.waiter?.id, state?.cashSessionId, ctx.orderId]
            .map(v => encodeURIComponent(String(v || ''))).join(':');
        }
        function splitRead(ctx) {
          try { return JSON.parse(safeGet(localStorage, splitStorageKey(ctx)) || 'null'); }
          catch { return null; }
        }
        function splitMessage(text) { el('splitMessage').textContent = text; }
        function splitValidContext(ctx) {
          return !!ctx && !!state && ctx.accessVersion === accessVersion && ctx.waiterId === state.waiter?.id &&
            ctx.cashSessionId === state.cashSessionId && !checkingAccess && boxReachable && !busy && !pending() && !splitLoading && splitVerified &&
            !draft.lines.length && draft.tableId === ctx.tableId && tableDetail?.orderId === ctx.orderId &&
            !!tableDetail?.split;
        }
        function splitSelection() {
          const ctx = splitContext, data = ctx?.split;
          if (!data || !Number.isSafeInteger(data.balanceMinor) || data.balanceMinor <= 0) return null;
          const mode = el('splitMode').value, methodCode = el('splitMethod').value;
          let amountMinor = null, selection;
          if (mode === 'ITEMS') {
            const items = [];
            amountMinor = 0;
            for (const select of el('splitItems').querySelectorAll('select[data-item-id]')) {
              const quarters = Number(select.value);
              if (!quarters) continue;
              const item = data.items.find(i => i.itemId === select.dataset.itemId);
              const amount = item && splitItemAmount(item, quarters);
              if (amount == null || amount <= 0) return null;
              amountMinor += amount; items.push({itemId: item.itemId, quarters});
            }
            selection = {expectedVersion: data.version, mode, items};
          } else if (mode === 'EQUAL') {
            const parts = Number(el('splitParts').value);
            amountMinor = splitEqualAmount(data.balanceMinor, parts);
            selection = {expectedVersion: data.version, mode, parts};
          } else if (mode === 'AMOUNT') {
            amountMinor = splitMinor(el('splitAmount').value);
            selection = {expectedVersion: data.version, mode, amountMinor};
          } else return null;
          if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > data.balanceMinor ||
              !data.methods.some(m => m.code === methodCode)) return null;
          return {action:'PAY', tableId:ctx.tableId, orderId:ctx.orderId, methodCode, amountMinor, split:selection};
        }
        function splitUpdatePreview() {
          const mode = el('splitMode').value;
          el('splitItems').hidden = mode !== 'ITEMS';
          el('splitEqual').hidden = mode !== 'EQUAL';
          el('splitFree').hidden = mode !== 'AMOUNT';
          const selection = splitSelection();
          el('splitPreview').textContent = selection ? 'A cobrar: ' + collectionMoney(selection.amountMinor) +
            ' · Restante: ' + collectionMoney(splitContext.split.balanceMinor - selection.amountMinor) : 'Seleccioná un importe válido.';
          el('splitReview').disabled = !selection || splitSending || splitLoading || !splitVerified || !!splitPending;
        }
        function splitDraw() {
          const data = splitContext?.split;
          if (!data) return;
          el('splitTotals').textContent = 'Total ' + collectionMoney(data.totalMinor) + ' · Cobrado ' +
            collectionMoney(data.paidMinor) + ' · Saldo ' + collectionMoney(data.balanceMinor);
          el('splitItems').replaceChildren(...data.items.map(item => {
            const row = document.createElement('label'), name = document.createElement('span'), select = document.createElement('select');
            name.textContent = item.name + ' · ' + collectionMoney(item.totalMinor) +
              (item.paidQuarters === item.totalQuarters ? ' · Ya cobrado' : ' · Pagado: ' + (item.paidQuarters / 4).toLocaleString('es-AR') + ' de ' + item.totalQuarters / 4);
            select.dataset.itemId = item.itemId;
            select.setAttribute('aria-label', 'Cuartos de ' + item.name);
            const left = Math.max(0, Math.min(396, item.totalQuarters - item.paidQuarters));
            select.disabled = !left;
            for (let q = 0; q <= left; q++) {
              const units = q ? [Math.floor(q / 4) || '', ['', '¼', '½', '¾'][q % 4]].filter(Boolean).join(' ') : '0';
              select.add(new Option(units, String(q)));
            }
            row.append(name, select); return row;
          }));
          el('splitMethod').replaceChildren(...data.methods.map(m => new Option(m.name, m.code)));
          el('splitHistory').replaceChildren(...data.history.map(h => {
            const row = document.createElement('div'), text = document.createElement('p');
            const modeLabel = h.items?.length
              ? h.items.map(i => (i.quarters / 4).toLocaleString('es-AR') + ' × ' + i.name).join(', ')
              : h.parts ? '1 de ' + h.parts + ' partes'
              : {ITEMS:'Consumos', AMOUNT:'Importe libre', EQUAL:'Partes iguales', FULL:'Cobro general'}[h.mode];
            text.textContent = [new Date(h.createdAt).toLocaleString('es-AR', {dateStyle:'short', timeStyle:'short'}), h.operatorName, h.methodName, modeLabel, collectionMoney(h.amountMinor),
              h.refundedMinor ? 'Anulado ' + collectionMoney(h.refundedMinor) : '', h.voidRequested ? 'Anulación solicitada' : ''].filter(Boolean).join(' · ');
            row.append(text);
            if (h.mode !== 'FULL' && h.refundedMinor < h.amountMinor) for (const [action, label] of [['PRINT','Imprimir ticket'], ['REQUEST_VOID','Solicitar anulación']]) {
              if (action === 'PRINT' && !data.canPrint || action === 'REQUEST_VOID' && (h.voidRequested || h.refundedMinor >= h.amountMinor)) continue;
              const button = document.createElement('button');
              button.type = 'button'; button.className = 'secondary'; button.dataset.splitAction = action;
              button.textContent = label;
              button.onclick = () => {
                if (splitPending || splitSending || !splitValidContext(splitContext)) return;
                splitReviewPayload = {action, tableId:splitContext.tableId, orderId:splitContext.orderId, paymentId:h.paymentId};
                el('splitConfirmText').textContent = label + ' · ' + collectionMoney(h.amountMinor) + '?';
                el('splitConfirm').textContent = action === 'PRINT' ? 'Solicitar impresión' : 'Solicitar anulación';
                splitShowStep('confirm');
              };
              row.append(button);
            }
            return row;
          }));
          if (!data.history.length) el('splitHistory').textContent = 'Todavía no hay pagos.';
          splitShowStep(splitPending ? 'recovery' : 'edit');
          splitUpdatePreview();
        }
        function splitShowStep(step) {
          el('splitEditor').hidden = step !== 'edit' || !splitContext?.split.balanceMinor;
          el('splitConfirmation').hidden = step !== 'confirm';
          el('splitRecovery').hidden = step !== 'recovery';
        }
        async function openSplit() {
          if (!tableDetail?.split || draft.lines.length || busy || pending() || checkingAccess || !boxReachable) return;
          const ctx = {tableId:draft.tableId, orderId:tableDetail.orderId, split:tableDetail.split,
            accessVersion, waiterId:state?.waiter?.id, cashSessionId:state?.cashSessionId};
          if (!ctx.orderId) return;
          el('splitMode').value = 'ITEMS'; el('splitAmount').value = ''; el('splitParts').value = '2';
          el('splitHistoryDetails').open = false;
          splitContext = ctx; splitPending = splitRead(ctx); splitReviewPayload = null; splitLoading = true; splitVerified = false;
          splitMessage(splitPending ? 'Hay una operación sin confirmar. Reintentá con la misma clave.' : '');
          splitDraw(); el('splitDialog').showModal();
          // Refresh before accepting a new payment; never replace an in-flight operation.
          try {
            const fresh = await rpc('waiter.getTable', {tableId:ctx.tableId});
            if (splitContext !== ctx || !el('splitDialog').open || splitSending || ctx.accessVersion !== accessVersion ||
                ctx.waiterId !== state?.waiter?.id || ctx.cashSessionId !== state?.cashSessionId) return;
            if (fresh?.orderId !== ctx.orderId || !fresh.split) {
              splitMessage('La cuenta cambió. Volvé a la mesa y actualizá los datos.');
              el('splitEditor').hidden = true; return;
            }
            tableDetail = fresh; ctx.split = fresh.split; splitLoading = false; splitVerified = true; splitDraw();
          } catch {
            if (splitContext === ctx) {
              splitMessage('No pudimos actualizar la cuenta. Cerrá y volvé a intentar.');
              el('splitEditor').hidden = true;
            }
          } finally { if (splitContext === ctx) splitLoading = false; }
        }
        async function splitSend(retry) {
          const ctx = splitContext;
          if (!splitValidContext(ctx) || splitSending) return;
          let payload = retry ? splitPending : splitReviewPayload;
          if (!payload) return;
          if (!retry) {
            if (splitPending || splitRead(ctx)) {
              splitPending = splitRead(ctx);
              splitMessage('Hay una operación sin confirmar. Reintentá la misma operación.');
              splitShowStep('recovery'); return;
            }
            payload = {...payload, requestId:newRequestId()};
            if (!safeSet(localStorage, splitStorageKey(ctx), JSON.stringify(payload))) {
              splitMessage('No se puede guardar la operación en este teléfono. Consultá en caja.'); return;
            }
            splitPending = payload;
          }
          splitSending = true;
          el('splitConfirm').disabled = el('splitRetry').disabled = true;
          splitMessage('Enviando a caja…');
          try {
            const result = await rpc('waiter.tablePayment', payload, payload.requestId);
            if (!result?.split || !result.paymentId) throw new Error('Respuesta incompleta');
            safeRemove(localStorage, splitStorageKey(ctx));
            if (splitContext !== ctx || !splitValidContext(ctx)) return;
            splitPending = null; splitReviewPayload = null;
            ctx.split = result.split; tableDetail.split = result.split;
            if (payload.action === 'PAY') {
              el('splitAmount').value = '';
              if (payload.split.mode === 'EQUAL') {
                if (payload.split.parts > 2) el('splitParts').value = String(payload.split.parts - 1);
                else el('splitMode').value = 'AMOUNT';
              }
            }
            splitMessage(payload.action === 'PAY' ? 'Pago registrado · ' + collectionMoney(payload.amountMinor) :
              payload.action === 'PRINT' ? 'Impresión solicitada a caja.' : 'Anulación solicitada a caja.');
            splitDraw(); el('splitHistoryDetails').open = true;
          } catch (err) {
            if (err.definitive || err.code === 'rejected') {
              safeRemove(localStorage, splitStorageKey(ctx)); splitPending = null;
              splitMessage('Caja rechazó la operación. Cerrá y actualizá la cuenta antes de continuar.');
              splitShowStep('none');
            } else {
              splitMessage('No se confirmó la operación. No hagas otro pago: reintentá la misma operación.');
              splitShowStep('recovery');
            }
          } finally {
            splitSending = false; el('splitConfirm').disabled = el('splitRetry').disabled = false;
          }
        }
        el('openSplit').onclick = () => void openSplit();
        el('splitMode').onchange = el('splitParts').oninput = el('splitAmount').oninput =
          el('splitMethod').onchange = el('splitItems').onchange = splitUpdatePreview;
        el('splitPayBalance').onclick = () => {
          if (!splitContext) return;
          el('splitMode').value = 'AMOUNT';
          const n = splitContext.split.balanceMinor;
          el('splitAmount').value = Math.floor(n / 100) + ',' + String(n % 100).padStart(2, '0');
          splitUpdatePreview();
        };
        el('splitReview').onclick = () => {
          if (!splitValidContext(splitContext) || splitSending || splitPending) return;
          splitReviewPayload = splitSelection();
          if (!splitReviewPayload) return;
          const method = splitContext.split.methods.find(m => m.code === splitReviewPayload.methodCode);
          el('splitConfirmText').textContent = 'Confirmar ' + collectionMoney(splitReviewPayload.amountMinor) + ' con ' + method.name + '?';
          el('splitConfirm').textContent = 'Confirmar pago'; splitShowStep('confirm');
        };
        el('splitConfirm').onclick = () => void splitSend(false);
        el('splitRetry').onclick = () => void splitSend(true);
        el('splitEdit').onclick = () => { splitReviewPayload = null; splitShowStep('edit'); };
        el('splitClose').onclick = () => { if (!splitSending) el('splitDialog').close(); };
        el('splitAddProducts').onclick = () => { if (!splitSending) el('splitDialog').close(); };
        el('splitDialog').addEventListener('cancel', e => { if (splitSending) e.preventDefault(); });
        el('splitDialog').addEventListener('close', () => {
          if (splitSending) return;
          const ctx = splitContext;
          splitContext = null; splitReviewPayload = null; splitPending = null; splitLoading = false; splitVerified = false;
          if (ctx && state && draft.tableId === ctx.tableId && !draft.lines.length && !busy && !pending()) void loadTable();
        });
`;
