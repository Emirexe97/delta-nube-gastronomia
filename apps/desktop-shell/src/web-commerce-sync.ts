import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  WebOrdersClient,
  type WebCatalogSnapshot,
  type WebOrderRecord,
  type WebOrderUpdate,
} from "@gastronomy/web-orders";
import type { WebInboxReception, WebSyncStatus } from "@gastronomy/contracts";

type PersistedWebSyncState = {
  url: string;
  storeId: string;
  revision: number | string;
  hash: string;
  lastSyncedAt: string | null;
};

const PAGE_SIZE = 50;
const MAX_PAGES_PER_TICK = 5;
const MAX_BACKOFF_MS = 5 * 60_000;

export interface WebCommerceRepository {
  getWebCommerceCatalogSnapshot(): WebCatalogSnapshot;
  /** Monotonic local catalog revision; changes whenever the snapshot changes. */
  getWebCommerceCatalogRevision(): number | string;
  getWebOrderCursor(storeId: string): number;
  /** Must persist the order and advance its cursor atomically. */
  ingestWebOrder(storeId: string, record: WebOrderRecord): void;
  listWebPendingAcks(storeId: string): string[];
  markWebOrderAcked(storeId: string, id: string): void;
  getWebOrderUpdates?(storeId: string): WebOrderUpdate[];
  markWebOrderUpdatesSent?(storeId: string, ids: string[]): void;
}

export interface WebCommerceSyncOptions {
  getRepository: () => WebCommerceRepository;
  env?: NodeJS.ProcessEnv;
  getInstallationId?: () => string | undefined;
  /** Optional hard stop for every sync entry point. Defaults to enabled. */
  isEnabled?: () => boolean;
  makeClient?: (
    url: string,
    token: string,
    installationId?: string,
  ) => WebOrdersClient;
  now?: () => number;
  stateFilePath?: string;
}

/** Main-process worker only. Call run from the main process scheduler; no timers are created here. */
export function createWebCommerceSync(options: WebCommerceSyncOptions) {
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now;
  const enabled = () => options.isEnabled?.() !== false;
  let inFlight: Promise<WebSyncStatus> | null = null;
  let lastCatalogHash: string | null = null;
  let publishedCatalogRevision: number | string | null = null;
  let publishedRepository: WebCommerceRepository | null = null;
  let lastSuccessAt: string | null = null;
  // Catalog state survives a restart. A check of inbound orders must not.
  let inbox: { url: string; storeId: string; reception: WebInboxReception } | null = null;
  let lastError: string | null = null;
  let nextRetryAt = 0;
  let failures = 0;
  let publishedStore: string | null = null;
  let catalogGeneration = 0;
  let catalogDirty = true;
  let persistedStateLoaded = false;
  let invalidatedInSession = false;
  let stateFileChain: Promise<void> = Promise.resolve();

  const persistState = (state: PersistedWebSyncState): Promise<void> => {
    const filePath = options.stateFilePath;
    if (!filePath) return Promise.resolve();
    const write = async () => {
      try {
        await mkdir(dirname(filePath), { recursive: true });
        const tmp = `${filePath}.${randomUUID()}.tmp`;
        await writeFile(tmp, JSON.stringify(state), "utf8");
        await rename(tmp, filePath);
      } catch {
        // Ignore disk persistence errors silently; restart will republish safely.
      }
    };
    stateFileChain = stateFileChain.then(write, write);
    return stateFileChain;
  };

  const config = () => ({
    url: env.GASTRONOMY_WEB_ORDERS_URL?.trim() ?? "",
    token: env.GASTRONOMY_WEB_ORDERS_TOKEN?.trim() ?? "",
    storeId: env.GASTRONOMY_WEB_ORDERS_STORE_ID?.trim() ?? "",
  });
  const configured = () => {
    if (!enabled()) return false;
    const { url, token, storeId } = config();
    if (
      !/^[A-Za-z0-9_-]{43,128}$/.test(token) ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(storeId)
    )
      return false;
    try {
      const parsed = new URL(url);
      const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(
        parsed.hostname,
      );
      return (
        !parsed.username &&
        !parsed.password &&
        !parsed.search &&
        !parsed.hash &&
        (parsed.protocol === "https:" ||
          (parsed.protocol === "http:" && loopback))
      );
    } catch {
      return false;
    }
  };
  const inboxReception = (): WebInboxReception => {
    const { storeId, url } = config();
    return inbox && inbox.storeId === storeId && inbox.url === url && configured()
      ? inbox.reception
      : { state: "WAITING", lastCheckedAt: null };
  };
  const status = (includeRunning = true): WebSyncStatus => {
    if (!configured())
      return {
        state: "UNCONFIGURED",
        lastSyncedAt: null,
        message: "Conector web sin configurar",
      };
    if (includeRunning && inFlight)
      return {
        state: "SYNCING",
        lastSyncedAt: lastSuccessAt,
        message: "Sincronizando",
      };
    if (lastError)
      return {
        state: "ERROR",
        lastSyncedAt: lastSuccessAt,
        message: "No se pudo sincronizar; se reintentará automáticamente",
      };
    return {
      state: lastSuccessAt && !catalogDirty ? "SYNCED" : "PENDING",
      lastSyncedAt: lastSuccessAt,
      message:
        lastSuccessAt && !catalogDirty
          ? "Sincronización al día"
          : "Pendiente de sincronización",
    };
  };

  async function execute(): Promise<WebSyncStatus> {
    if (!enabled()) return { state: "UNCONFIGURED", lastSyncedAt: null, message: "Sincronización web deshabilitada para este perfil" };
    const { url, token, storeId } = config();
    if (!configured()) {
      lastError = "Conector web sin configurar";
      return status(false);
    }
    if (nextRetryAt > now()) return status(false);
    lastError = null;
    const generation = catalogGeneration;
    let checkedInbox = false;
    const recordInbox = (state: WebInboxReception["state"]) => {
      checkedInbox = true;
      if (generation !== catalogGeneration || config().storeId !== storeId || config().url !== url) return;
      const lastCheckedAt = state === "CURRENT"
        ? new Date(now()).toISOString()
        : inboxReception().lastCheckedAt;
      inbox = { url, storeId, reception: { state, lastCheckedAt } };
    };
    try {
      const installationId = options.getInstallationId?.();
      const client = (
        options.makeClient ??
        ((base, secret, id) => new WebOrdersClient(base, secret, id))
      )(url, token, installationId);
      const repository = options.getRepository(); // lazy: don't open the DB until explicitly configured and due

      // Publish before polling. A publish failure does not prevent inbound orders from being persisted.
      try {
        const revision = repository.getWebCommerceCatalogRevision();
        if (options.stateFilePath && !persistedStateLoaded) {
          persistedStateLoaded = true;
          if (!invalidatedInSession) {
            try {
              const raw = await readFile(options.stateFilePath, "utf8");
              const parsed = JSON.parse(raw) as Partial<PersistedWebSyncState>;
              if (
                !invalidatedInSession &&
                generation === catalogGeneration &&
                parsed &&
                typeof parsed === "object" &&
                parsed.url === url &&
                parsed.storeId === storeId &&
                typeof parsed.hash === "string" &&
                parsed.hash.length > 0 &&
                (typeof parsed.revision === "number" ||
                  typeof parsed.revision === "string") &&
                parsed.revision === revision
              ) {
                publishedCatalogRevision = revision;
                lastCatalogHash = parsed.hash;
                publishedStore = storeId;
                publishedRepository = repository;
                catalogDirty = false;
                if (typeof parsed.lastSyncedAt === "string") {
                  lastSuccessAt = parsed.lastSyncedAt;
                }
              }
            } catch {
              // Missing or unreadable state file simply falls back to normal publishing.
            }
          }
        }
        if (
          catalogDirty ||
          publishedStore !== storeId ||
          publishedRepository !== repository ||
          publishedCatalogRevision !== revision
        ) {
          // Only materialize the (potentially expensive) snapshot when the
          // cheap revision check says a PUT is actually needed.
          const snapshot = repository.getWebCommerceCatalogSnapshot();
          const hash = createHash("sha256")
            .update(JSON.stringify(snapshot))
            .digest("hex");
          const forcePublish =
            catalogDirty ||
            publishedStore !== storeId ||
            publishedRepository !== repository ||
            lastCatalogHash === null;
          if (forcePublish || hash !== lastCatalogHash)
            await client.publishCatalog(snapshot, storeId);
          const revisionStillCurrent =
            repository.getWebCommerceCatalogRevision() === revision;
          if (
            generation === catalogGeneration &&
            revisionStillCurrent &&
            config().storeId === storeId &&
            options.getRepository() === repository
          ) {
            publishedCatalogRevision = revision;
            lastCatalogHash = hash;
            publishedStore = storeId;
            publishedRepository = repository;
            catalogDirty = false;
            await persistState({
              url,
              storeId,
              revision,
              hash,
              lastSyncedAt: new Date(now()).toISOString(),
            });
          } else {
            catalogDirty = true;
          }
        }
      } catch {
        // A remote PUT may have been accepted before reporting failure. Keep
        // this dirty so a later tick retries even if the revision/hash returns
        // to a previously published value.
        catalogDirty = true;
        lastError = "No se pudo publicar el catálogo";
      }

      // Re-attempt unacknowledged durable records before fetching newer pages.
      try {
        for (const id of repository
          .listWebPendingAcks(storeId)
          .slice(0, PAGE_SIZE * MAX_PAGES_PER_TICK)) {
          const acknowledged = await client.acknowledgeReceived(id, storeId);
          if (acknowledged.storeId !== storeId)
            throw new Error("La orden recibida pertenece a otra tienda");
          repository.markWebOrderAcked(storeId, id);
        }

        let cursor = repository.getWebOrderCursor(storeId);
        let complete = false;
        for (
          let pageNumber = 0;
          pageNumber < MAX_PAGES_PER_TICK;
          pageNumber++
        ) {
          const page = await client.list(cursor, PAGE_SIZE, storeId);
          for (const order of page.orders) {
            if (order.storeId !== storeId)
              throw new Error("La orden recibida pertenece a otra tienda");
            repository.ingestWebOrder(storeId, order);
            if (order.receivedAt != null) continue;
            // ingestWebOrder commits order+cursor before any remote acknowledgement.
            const acknowledged = await client.acknowledgeReceived(
              order.id,
              storeId,
            );
            if (acknowledged.storeId !== storeId)
              throw new Error("La orden recibida pertenece a otra tienda");
            repository.markWebOrderAcked(storeId, order.id);
          }
          cursor = page.nextCursor;
          complete = !page.hasMore;
          if (complete || page.orders.length === 0) break;
        }
        recordInbox(complete ? "CURRENT" : "PARTIAL");
      } catch {
        recordInbox("ERROR");
        lastError = "No se pudieron recibir los pedidos web";
      }
      // A decision is independent of the original durable receipt. Never
      // acknowledge outbox rows locally on a timeout or partial response.
      try {
        const updates = repository.getWebOrderUpdates?.(storeId) ?? [];
        if (updates.length && repository.markWebOrderUpdatesSent) {
          await client.reportDecisions(storeId, updates);
          repository.markWebOrderUpdatesSent(storeId, updates.map(u => u.id));
        }
      } catch {
        // Keep receiving orders at the usual cadence if only the optional
        // tracking endpoint is unavailable (e.g. a rolling server upgrade).
        if (!lastError) {
          lastError = "Quedaron estados de pedidos por sincronizar";
          return status(false);
        }
      }
      if (lastError) throw new Error("sync failed");
      failures = 0;
      nextRetryAt = 0;
      lastError = null;
      lastSuccessAt = new Date(now()).toISOString();
    } catch (error) {
      if (!checkedInbox) recordInbox("ERROR");
      failures++;
      nextRetryAt =
        now() +
        Math.min(1_000 * 2 ** Math.min(failures - 1, 8), MAX_BACKOFF_MS);
      lastError =
        error instanceof Error
          ? error.message.slice(0, 240)
          : "Error de sincronización";
    }
    return status(false);
  }

  return {
    run(force = false): Promise<WebSyncStatus> {
      if (inFlight) return inFlight;
      if (force) nextRetryAt = 0;
      const promise = execute();
      inFlight = promise;
      void promise.finally(() => {
        if (inFlight === promise) inFlight = null;
      });
      return promise;
    },
    status,
    inboxReception,
    getStoreId(): string | null {
      return enabled() && configured() ? config().storeId : null;
    },
    invalidate(): void {
      catalogGeneration++;
      inbox = null;
      invalidatedInSession = true;
      persistedStateLoaded = true;
      publishedCatalogRevision = null;
      publishedRepository = null;
      lastCatalogHash = null;
      publishedStore = null;
      catalogDirty = true;
      const filePath = options.stateFilePath;
      if (filePath) {
        const removeFile = () => rm(filePath, { force: true }).catch(() => {});
        stateFileChain = stateFileChain.then(removeFile, removeFile);
      }
    },
  };
}
