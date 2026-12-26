// Runs inside the same closure as the mobile page: no global credentials,
// background writes or shared cache with the customer/cashier applications.
export const waiterContinuityScript = String.raw`
        const OFFLINE_COPY = 'catalog-v1';
        const MAX_OFFLINE_AGE = 18 * 60 * 60 * 1000;
        let offlineMode = false, verifiedTurn = false, lastIssue = null, lastPrinter = null;
        let heartbeatRead = null, heartbeatTimer, syncRunning = false;
        let pendingBase = '', pendingPrefix = '', activeSend = '', activeCheck = '';
        let lastCatalog = null, lastCatalogAt = 0, offlineDeadline;
        const inStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
        el('inviteBox').hidden = !inStandalone || !!challengeId;
        el('startInstall').hidden = !!challengeId || !!inStandalone;
        el('inviteForm').onsubmit = (event) => {
          event.preventDefault();
          const link = el('inviteLink').value.trim();
          el('inviteLink').value = '';
          try {
            const url = new URL(link);
            const args = new URLSearchParams(url.hash.slice(1));
            if (url.origin !== location.origin || !['/waiter', '/waiter/'].includes(url.pathname) ||
                url.username || url.password || url.search || !/^[a-zA-Z0-9_-]{32,128}$/.test(args.get('challenge') || '') ||
                !['tenant','terminal'].every(k => /^[a-zA-Z0-9_-]{1,64}$/.test(args.get(k) || ''))) throw new Error();
            // Only the single-use invitation enters the existing pairing flow.
            location.replace('/waiter#' + new URLSearchParams({
              tenant: args.get('tenant'), terminal: args.get('terminal'), challenge: args.get('challenge')
            }));
          } catch { setMsg('pairMessage', 'El enlace no corresponde al QR de Mozo de este sitio. Pedí otro en caja.', 'warn'); }
        };
        function stopContinuity(forget) {
          clearTimeout(heartbeatTimer); clearTimeout(offlineDeadline);
          heartbeatRead?.abort(); heartbeatRead = null;
          verifiedTurn = offlineMode = false;
          activeCheck = activeSend = '';
          const generation = device?.generation;
          if (forget && generation) void receiptStore((store, current) => {
            if (current?.generation === generation) store.delete(OFFLINE_COPY);
          }, OFFLINE_COPY);
          el('pairing').append(el('retrySession'));
          el('inviteBox').hidden = !inStandalone;
          el('startInstall').hidden = !!inStandalone;
        }
        function incident(kind) {
          const at = estimateServerTimestamp(serverClockAnchor, performance.now(), Date.now());
          const item = { lastIssue: kind, lastIssueAt: at || new Date().toISOString() };
          lastIssue = item;
          if (device?.generation) safeSet(localStorage, 'waiter:issue:v1', JSON.stringify({ generation: device.generation, ...item }));
        }
        function recentIssue() {
          try {
            const saved = JSON.parse(safeGet(localStorage, 'waiter:issue:v1') || 'null');
            if (saved?.generation === device?.generation && saved?.lastIssue && typeof saved.lastIssueAt === 'string') {
              const elapsed = Date.parse(estimateServerTimestamp(serverClockAnchor, performance.now(), Date.now())) - Date.parse(saved.lastIssueAt);
              if (!Number.isFinite(elapsed) || elapsed < -60000 || elapsed > 6 * 86400000) return {};
              return { lastIssue: saved.lastIssue, lastIssueAt: saved.lastIssueAt };
            }
          } catch {}
          return lastIssue ? { lastIssue: lastIssue.lastIssue } : {};
        }
        function networkFailure(e) {
          return e?.status >= 500 || e?.name === 'AbortError' || e?.name === 'TypeError' ||
            ['offline','pos_unavailable','request_timeout','expired','request_interrupted'].includes(e?.code || e?.message);
        }
        function markUnavailable(error, retry = true) {
          const busyBox = isBusyResponse(error);
          const reason = busyBox ? 'busy' : error.code === 'offline' || !navigator.onLine ? 'network' :
            error.name === 'AbortError' || error.message === 'request_timeout' ? 'timeout' : 'box';
          incident(reason);
          const indicator = el('connection');
          indicator.dataset.state = busyBox ? 'retry' : 'offline';
          indicator.textContent = busyBox ? 'Caja ocupada' : 'Sin conexión';
          if (!busyBox) {
            if (boxReachable && verifiedTurn) expireOfflineAfter(MAX_OFFLINE_AGE);
            boxReachable = false;
            if (el('printDialog').open) el('printDialog').close();
          }
          if (state) {
            el('networkNotice').hidden = false;
            el('networkText').textContent = busyBox ? 'Caja ocupada. Volvemos a consultar automáticamente.' :
              'Sin conexión con caja. Podés armar pedidos con la última carta. No están enviados hasta que caja los confirme.';
          }
          if (retry) scheduleResume();
        }
        function markOnline() {
          if (!verifiedTurn || checkingAccess || offlineMode) return;
          clearTimeout(offlineDeadline);
          boxReachable = true;
          el('connection').textContent = 'En línea';
          el('connection').dataset.state = 'online';
          el('networkNotice').hidden = true;
          el('retrySession').hidden = true;
          el('pairing').append(el('retrySession'));
        }
        function startHeartbeat(delay = 0) {
          clearTimeout(heartbeatTimer);
          if (!verifiedTurn || !state?.waiterHeartbeat || document.hidden || !canResume()) return;
          heartbeatTimer = setTimeout(heartbeat, delay);
        }
        async function heartbeat() {
          if (heartbeatRead || !verifiedTurn || !state?.waiterHeartbeat || document.hidden || !canResume()) return;
          const read = new AbortController(), version = accessVersion, current = state;
          heartbeatRead = read;
          let owner = read;
          let next = 18000 + Math.random() * 4000;
          const timeout = setTimeout(() => read.abort(), 10000);
          try {
            const reply = await rpc('waiter.heartbeat', {
              pendingCount: pendingRecords().length, ...recentIssue(),
            }, undefined, read.signal);
            if (version !== accessVersion || current !== state || read !== heartbeatRead) return;
            if (reply?.cashSessionId !== current.cashSessionId || reply?.waiterId !== current.waiter?.id) {
              checkingAccess = true;
              incident('session'); reconnectNow(); return;
            }
            serverClockAnchor = createServerClockAnchor(reply.serverNow, performance.now(), Date.now()) || serverClockAnchor;
            if (!boxReachable || offlineMode) { reconnectNow(); return; }
            if (!checkingAccess) {
              if (el('connection').dataset.state !== 'online') markOnline();
              void verifyTurnBackup();
              void syncParked();
            }
          } catch (error) {
            if (version !== accessVersion || current !== state || read !== heartbeatRead || document.hidden) return;
            // A slow presence receipt is not proof that the POS is down. Check
            // the current session with a separate, read-only request. Never
            // replay the heartbeat or wait for this check in an order action.
            if (navigator.onLine && (read.signal.aborted || error.message === 'request_interrupted' ||
                error.message === 'request_timeout')) {
              const probe = new AbortController();
              owner = heartbeatRead = probe;
              const probeTimeout = setTimeout(() => probe.abort(), 10000);
              try {
                const session = await rpc('waiter.getState', { menuProtocol: 2, tablesOnly: true }, undefined, probe.signal);
                if (version !== accessVersion || current !== state || heartbeatRead !== probe || document.hidden) return;
                if (session?.cashSessionId !== current.cashSessionId || session?.waiter?.id !== current.waiter?.id) {
                  checkingAccess = true;
                  incident('session'); reconnectNow(); return;
                }
                serverClockAnchor = createServerClockAnchor(session.serverNow, performance.now(), Date.now()) || serverClockAnchor;
                if (!boxReachable || offlineMode) { reconnectNow(); return; }
                if (!checkingAccess) { markOnline(); void verifyTurnBackup(); void syncParked(); }
                return;
              } catch (probeError) {
                if (version !== accessVersion || current !== state || heartbeatRead !== probe || document.hidden) return;
                error = probeError;
              } finally { clearTimeout(probeTimeout); }
            }
            // A mixed rollout can include a relay without the optional verb.
            // Another tab or a just-closed page can still own the previous
            // heartbeat. This is not evidence of a failed POS operation.
            if (error.code === 'heartbeat_busy') { next = 4000 + Math.random() * 4000; return; }
            if (error.status === 400 || error.status === 404 && error.code === 'unsupported_method') {
              state.waiterHeartbeat = false; return;
            }
            if (httpUnauthorized(error) || accessEnded(error)) return;
            markUnavailable(error); render();
          } finally {
            clearTimeout(timeout);
            if (heartbeatRead === owner) { heartbeatRead = null; startHeartbeat(next); }
          }
        }
        function rememberCatalog(snapshot) {
          const marker = device;
          if (!marker?.generation || snapshot.validUntil !== 'CASH_CLOSE' || !snapshot.waiterTableWorkflow ||
              !Array.isArray(snapshot.menu?.products) || !Array.isArray(snapshot.tables)) return;
          if (snapshot.menu === lastCatalog && Date.now() - lastCatalogAt < 60000) return;
          const copy = {
            generation: marker.generation, tenantId, terminalId, savedAt: Date.now(), cashSessionId: snapshot.cashSessionId,
            waiterId: snapshot.waiter.id, menu: snapshot.menu,
            // Do not cache amounts, payments, table items, sessions or QR data.
            tables: snapshot.tables.map(({ id, number, name, openOrderId, servedByMe }) =>
              ({ id, number, name, openOrderId: openOrderId || null, servedByMe: !!servedByMe })),
          };
          void receiptStore(store => {
            if (readDevice()?.generation === marker.generation) store.put(copy, OFFLINE_COPY);
          }, OFFLINE_COPY).then(ok => {
            if (device?.generation !== marker.generation) return;
            el('offlineReady').textContent = ok ? 'Carta disponible sin conexión en este dispositivo.' :
              'No se pudo guardar la carta sin conexión. No cierres la app durante un corte.';
            if (ok) { lastCatalog = snapshot.menu; lastCatalogAt = copy.savedAt; }
            else incident('storage');
          });
        }
        async function restoreCatalog(live) {
          if (state || !device?.generation || !device.waiterId || !device.cashSessionId || !canResume() || checkingAccess) return false;
          const copy = await receiptStore(null, OFFLINE_COPY);
          if (!live() || !copy || state || copy.generation !== device?.generation || copy.generation !== readDevice()?.generation ||
              copy.tenantId !== tenantId || copy.terminalId !== terminalId || copy.waiterId !== device.waiterId ||
              copy.cashSessionId !== device.cashSessionId || !Array.isArray(copy.tables) || !Array.isArray(copy.menu?.products)) return false;
          const age = Date.now() - copy.savedAt;
          if (!Number.isFinite(age) || age < 0 || age >= MAX_OFFLINE_AGE) return false;
          // Offline data is a scratchpad, never evidence of a valid login.
          verifiedTurn = boxReachable = false; offlineMode = true;
          state = { waiterTableWorkflow: true, validUntil: 'CASH_CLOSE', cashSessionId: copy.cashSessionId,
            waiter: { id: copy.waiterId, name: 'Modo sin conexión' }, menu: copy.menu, tables: copy.tables };
          serverClockAnchor = null;
          bindStorage();
          tableDetail = offlineDetail();
          render();
          if (pending()) describePending(pending());
          el('networkNotice').append(el('retrySession'));
          el('retrySession').hidden = false;
          expireOfflineAfter(MAX_OFFLINE_AGE - age);
          return true;
        }
        function expireOfflineAfter(delay) {
          clearTimeout(offlineDeadline);
          offlineDeadline = setTimeout(() => {
            if (boxReachable && !offlineMode) return;
            // This deadline governs the cached menu, never the POS session.
            hideTurn(false);
            el('connection').textContent = 'Sin conexión';
            el('pairTitle').textContent = 'Recuperando tu sesión';
            el('retrySession').hidden = false;
            setMsg('pairMessage', 'La carta sin conexión venció. Vamos a verificar tu turno en cuanto vuelva la conexión.', 'warn');
            scheduleResume();
          }, delay);
        }
        function offlineDetail() {
          const table = state?.tables?.find(t => String(t.id) === draft.tableId);
          if (!table) return null;
          return { tableId: draft.tableId, orderId: table.openOrderId || null, items: [],
            canPrint: false, canReprint: false, localOnly: true };
        }
        // Read the old unqualified slot until its receipt is resolved.
        // New slots are deterministic per table, so a late receipt can only
        // release the matching table and never replace another submission.
        function storedRecord(key) {
          try {
            const value = JSON.parse(safeGet(localStorage, key) || 'null');
            return value && typeof value.requestId === 'string' && typeof value.tableId === 'string' &&
              Array.isArray(value.lines) ? value : null;
          } catch { return null; }
        }
        function pendingRecords() {
          if (!pendingBase) return [];
          const keys = [pendingBase];
          try {
            for (let i = 0; i < localStorage.length; i++) {
              const key = localStorage.key(i);
              if (key?.startsWith(pendingPrefix)) keys.push(key);
            }
          } catch {}
          return keys.map(key => ({ key, record: storedRecord(key) })).filter(item => item.record);
        }
        function selectPendingKey(tableId, initial = false) {
          if (!pendingBase) return;
          const entries = pendingRecords();
          const match = entries.find(item => item.record.tableId === tableId) ||
            (initial && !state?.waiterTableWorkflow ? entries[0] : null);
          PENDING_KEY = match?.key || pendingPrefix + encodeURIComponent(tableId);
        }
        // Serialize only the synchronous claim across tabs. Never hold the
        // lock waiting for the network. Older browsers still use stable IDs
        // and the POS's transactional line and batch deduplication.
        function claimSlot(action) {
          if (!navigator.locks?.request) return Promise.resolve(action());
          return navigator.locks.request(pendingBase, { mode: 'exclusive' }, action);
        }
        function pendingName(record) {
          const table = state.tables?.find(t => String(t.id) === record.tableId);
          return table?.name || table?.label || (table?.number != null ? 'Mesa ' + table.number : 'Mesa anterior');
        }
        function describePending(record) {
          el('retryPending').hidden = el('closeOldPending').hidden = true;
          if (record.queuedOffline) {
            showPending('Guardado en este teléfono', 'Aún no llegó a caja. Se enviará al reconectar con este turno y esta mesa. No lo cargues de nuevo.');
          } else showPending('Comprobando el envío', 'Consultá si llegó a caja. No vuelvas a cargar los productos.');
        }
        function renderFollowUps() {
          const entries = pendingRecords();
          const buttons = entries.map(({ record, key }, index) => {
            const b = index ? document.createElement('button') : el('resumePending');
            b.hidden = false; b.type = 'button';
            b.textContent = (record.queuedOffline ? 'Por enviar · ' : 'Ver seguimiento · ') + pendingName(record);
            b.onclick = () => viewPending(key);
            return b;
          });
          el('resumePending').hidden = !buttons.length;
          el('morePending').hidden = buttons.length < 2;
          el('morePending').replaceChildren(...buttons.slice(1));
          el('tablesHint').textContent = buttons.length ? 'Podés atender las demás mesas. No vuelvas a cargar los pedidos pendientes.' : '';
          el('tablesHint').hidden = !buttons.length;
        }
        function viewPending(key) {
          const record = storedRecord(key);
          if (!record || !state || draftUnsaved) return;
          if (PENDING_KEY !== key || !pending() || draft.tableId !== record.tableId) {
            detachPending();
            switchDraft(record.tableId);
            PENDING_KEY = key;
            describePending(record);
          }
          pendingOverview = false;
          render(); stageFocus('pendingCard');
          if (record.queuedOffline && verifiedTurn && boxReachable) void syncParked();
        }
        function detachPending() {
          clearTimeout(pendingTimer);
          activeCheck = activeSend = '';
          checkingPending = busy = false;
          pendingDelay = 1200;
          el('retryPending').hidden = el('closeOldPending').hidden = true;
          el('retryPending').disabled = false;
          oldShiftNotFoundId = oldShiftNotFoundSessionId = '';
        }
        function batchReply(record, reply) {
          if (!state || !record || reply?.requestId !== record.requestId) return;
          const entry = pendingRecords().find(x => x.record.requestId === record.requestId);
          if (!entry) return;
          if (pending()?.requestId === record.requestId && (!state.waiterTableWorkflow || draft.tableId === record.tableId)) {
            updateBatch(reply);
            return;
          }
          // A reply for a parked table must never navigate, alter an active
          // draft, or reuse its print action. Leave uncertain outcomes locked.
          const status = String(reply.status || reply.printStatus || '').toLowerCase();
          const name = pendingName(record);
          if (status === 'pending_review') {
            setMsg('deliveryNotice', name + ': espera revisión de caja. Todavía no llegó a cocina.', 'warn');
            return;
          }
          if (status === 'rejected' || reply.rejected) {
            safeRemove(localStorage, entry.key);
            setMsg('deliveryNotice', name + ': caja rechazó el envío. Revisá el borrador.', 'warn');
          } else if (['accepted','recorded','printed','printing','queued','recovering','receiving','failed'].includes(status) ||
                     reply.acceptedLineIds?.length) {
            if (draftChangedElsewhere() || draftUnsaved) return;
            const saved = parkedDrafts.get(record.tableId);
            if (record.expectedCashSessionId === state.cashSessionId && saved) {
              const accepted = new Set(reply.acceptedLineIds || record.lines.map(x => x.lineId));
              saved.lines = saved.lines.filter(x => !accepted.has(x.lineId));
              if (!saved.lines.length) parkedDrafts.delete(record.tableId);
              else if (reply.orderId) saved.expectedOrderId = reply.orderId;
              if (!saveDraft()) return;
            }
            if (record.expectedCashSessionId === state.cashSessionId && reply.orderId) {
              const table = state.tables.find(t => String(t.id) === record.tableId);
              if (table) { table.openOrderId = reply.orderId; table.servedByMe = true; }
            }
            safeRemove(localStorage, entry.key);
            const text = status === 'failed' ? 'pedido recibido, falló la impresión. Avisá en caja.' :
              status === 'printed' ? 'comanda enviada a la impresora.' : status === 'recorded' ?
                'pedido registrado sin impresión.' : 'pedido recibido. Verificá la impresión en caja.';
            setMsg('deliveryNotice', name + ': ' + text, status === 'failed' ? 'warn' : '');
          } else return;
          render();
        }
        // A queued record represents an explicit instruction, not a draft.
        // Move it to uncertain BEFORE the first network write. A crash after
        // this point is reconciled by getBatch, never an automatic resubmit.
        function queuedGenerationMatches(record) {
          const marker = readDevice();
          return !!record.queuedGeneration && !!device?.generation &&
            record.queuedGeneration === device.generation && marker?.generation === device.generation &&
            marker.waiterId === state?.waiter?.id && marker.cashSessionId === state?.cashSessionId;
        }
        async function dispatchQueued(key, record) {
          const version = accessVersion, current = state, scope = pendingBase;
          const sameAccess = () => version === accessVersion && current === state && scope === pendingBase &&
            verifiedTurn && !offlineMode && !checkingAccess && boxReachable && !document.hidden &&
            !deviceWasReplaced() && queuedGenerationMatches(record) &&
            !!record.expectedCashSessionId && state?.cashSessionId === record.expectedCashSessionId &&
            record.expectedCashSessionId === device?.cashSessionId;
          const unchanged = () => JSON.stringify(storedRecord(key)) === JSON.stringify(record);
          const live = () => verifiedTurn && !offlineMode && !checkingAccess && boxReachable && !document.hidden &&
            sameAccess() && unchanged() && storedRecord(key)?.queuedOffline;
          if (!live()) return;
          const table = await rpc('waiter.getTable', { tableId: record.tableId });
          if (!live()) return;
          if (!state.tables.some(t => String(t.id) === record.tableId) ||
              table?.tableId !== record.tableId || (table.orderId || null) !== record.expectedOrderId ||
              (record.menuVersion && state.menu?.version !== record.menuVersion) ||
              !Array.isArray(table.items) || (record.printMode && record.printMode !== 'NONE' && !table.canPrint) ||
              !record.lines.every(line => allProducts().some(p => productId(p) === line.productId) &&
                (!line.secondProductId || allProducts().some(p => productId(p) === line.secondProductId)))) {
            await claimSlot(() => {
              if (live()) cancelQueued(key, record, 'Cambió la mesa, la carta o la impresión. Revisá el borrador antes de enviar.');
            });
            return;
          }
          const prepared = { ...record, queuedOffline: false };
          const claimed = await claimSlot(() => live() ? safeSet(localStorage, key, JSON.stringify(prepared)) : null);
          if (claimed === null) return;
          if (!claimed) {
            incident('storage');
            setMsg('deliveryNotice', 'Falta espacio para registrar el envío. No se envió el pedido.', 'error');
            return;
          }
          if (!sameAccess() || JSON.stringify(storedRecord(key)) !== JSON.stringify(prepared)) return;
          if (pending()?.requestId === record.requestId) {
            showPending('Enviando pedido…', 'Esperá la confirmación de caja. No repitas el envío.');
            render();
          }
          try { await submit(prepared); }
          catch (error) {
            if (error.definitive) batchReply(prepared, { requestId: record.requestId, status: 'rejected' });
            else if (state) { recoverPending(prepared, error); scheduleResume(); }
          }
        }
        function cancelQueued(key, record, reason) {
          const stored = storedRecord(key);
          if (!stored?.queuedOffline || JSON.stringify(stored) !== JSON.stringify(record)) return;
          // The draft normally remains saved while queued. Recover missing lines
          // before releasing the queue slot, without replacing a newer draft.
          if (draftChangedElsewhere()) restoreDraft();
          const saved = draft.tableId === record.tableId ? draft : parkedDrafts.get(record.tableId);
          const target = saved || { tableId: record.tableId, expectedOrderId: record.expectedOrderId, lines: [] };
          const ids = new Set(target.lines.map(line => line.lineId));
          const missing = record.lines.filter(line => !ids.has(line.lineId));
          if (missing.length) {
            target.lines.push(...missing.map(line => ({ ...line })));
            if (!saved) parkedDrafts.set(record.tableId, target);
          }
          if ((missing.length || draftUnsaved) && !saveDraft()) {
            setMsg('deliveryNotice', 'No se pudo guardar el borrador. El pedido sigue en espera; no se enviará sin autorización.', 'error');
            return;
          }
          safeRemove(localStorage, key);
          setMsg('deliveryNotice', pendingName(record) + ': ' + reason, 'warn');
          if (key === PENDING_KEY && !pendingOverview) {
            workView = 'review';
            if (boxReachable) void loadTable();
          }
          render();
        }
        async function syncParked() {
          if (syncRunning || offlineMode || !verifiedTurn || !boxReachable || checkingAccess || document.hidden || !state) return;
          syncRunning = true;
          const version = accessVersion, scope = pendingBase;
          try {
            for (const { key, record } of pendingRecords()) {
              if (!state || accessVersion !== version || scope !== pendingBase || !boxReachable ||
                  checkingAccess || document.hidden || !verifiedTurn) break;
              if (storedRecord(key)?.requestId !== record.requestId) continue;
              if (record.queuedOffline && (!queuedGenerationMatches(record) ||
                  record.expectedCashSessionId !== state.cashSessionId)) {
                await claimSlot(() => {
                  if (state && accessVersion === version && scope === pendingBase && verifiedTurn &&
                      (!queuedGenerationMatches(record) || record.expectedCashSessionId !== state.cashSessionId))
                    cancelQueued(key, record, 'Cambió el vínculo o el turno. El pedido quedó como borrador; revisalo y autorizá un nuevo envío.');
                });
              } else if (record.queuedOffline) {
                try { await dispatchQueued(key, record); }
                catch (error) {
                  if (!state || version !== accessVersion) return;
                  if (error.definitive) await claimSlot(() => cancelQueued(key, record, 'No se pudo validar la mesa. El pedido quedó como borrador.'));
                  else { markUnavailable(error); render(); break; }
                }
              } else if (key !== PENDING_KEY) {
                try { batchReply(record, await rpc('waiter.getBatch', { requestId: record.requestId })); }
                catch { /* Never release the record on a failed read. */ }
              }
            }
          } finally { syncRunning = false; }
        }
`;
