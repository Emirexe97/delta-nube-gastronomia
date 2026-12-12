import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { deliveryQuote, matchesCatalog, orderAcceptance } from "./storefront-rules.js";
import type { StoreConfig } from "./config.js";
import type { TenantSite } from "./tenant-storefront.js";
import {
  parseWebOrderSubmission,
  quotedTotalMinor,
  createWhatsAppUrl,
  parseWebCatalogSnapshot,
  WebOrderValidationError,
  type WebCatalogSnapshot,
  type WebOrderRecord,
  type WebOrderUpdate,
  type CreateWebOrderResult,
} from "@gastronomy/web-orders";

type AuthScope = {
  storeId: string;
  receiveInstallationId?: string;
  siteId: string | null;
  role: "submit" | "receive";
};
type Row = {
  id: string;
  reference: string;
  store_id: string;
  site_id: string;
  sequence: number;
  created_at: string;
  received_at: string | null;
  submission: string;
  quoted_total_minor: number;
};
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");

export class OrdersStore {
  // A restart must not make a disconnected POS appear online.
  private readonly lastConnection = new Map<string, number>();
  readonly db: DatabaseSync;
  readonly scopes = new Map<string, AuthScope>();
  private readonly catalogCache = new Map<
    string,
    { revision: number; updatedAt: string; snapshot: WebCatalogSnapshot }
  >();
  constructor(dbPath: string, stores: StoreConfig[]) {
    this.db = new DatabaseSync(dbPath);
    const version = Number(
      (this.db.prepare("PRAGMA user_version").get() as { user_version: number })
        .user_version,
    );
    if (version > 2) {
      this.db.close();
      throw new Error("Unsupported orders database version");
    }
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
    );
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS stores (id TEXT PRIMARY KEY, whatsapp_number TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sites (store_id TEXT NOT NULL REFERENCES stores(id), id TEXT NOT NULL, PRIMARY KEY(store_id,id));
      CREATE TABLE IF NOT EXISTS orders (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, reference TEXT NOT NULL UNIQUE,
        store_id TEXT NOT NULL REFERENCES stores(id), site_id TEXT NOT NULL, idempotency_key TEXT NOT NULL,
        body_hash TEXT NOT NULL, submission TEXT NOT NULL, quoted_total_minor INTEGER NOT NULL,
        created_at TEXT NOT NULL, received_at TEXT,
        UNIQUE(store_id,site_id,idempotency_key), FOREIGN KEY(store_id,site_id) REFERENCES sites(store_id,id)
      );
      CREATE INDEX IF NOT EXISTS orders_store_sequence ON orders(store_id,sequence);
      CREATE TABLE IF NOT EXISTS order_decisions (
        order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK(status IN ('CONFIRMED','REJECTED')),
        total_minor INTEGER
      );
      CREATE TABLE IF NOT EXISTS web_catalogs (store_id TEXT PRIMARY KEY REFERENCES stores(id), snapshot TEXT NOT NULL, revision INTEGER NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tenant_sites (
        license_id TEXT PRIMARY KEY, installation_id TEXT NOT NULL UNIQUE,
        store_id TEXT NOT NULL UNIQUE REFERENCES stores(id), slug TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL, tagline TEXT NOT NULL DEFAULT '', accent TEXT NOT NULL DEFAULT '#1f6f50',
        design_mode TEXT NOT NULL DEFAULT 'STANDARD' CHECK(design_mode IN ('STANDARD','CUSTOM')),
        template_key TEXT, receive_hash TEXT NOT NULL UNIQUE,
        access_until TEXT, banner_data BLOB, has_banner INTEGER NOT NULL DEFAULT 0 CHECK(has_banner IN (0,1)),
        logo_data BLOB, has_logo INTEGER NOT NULL DEFAULT 0 CHECK(has_logo IN (0,1))
      );
      CREATE TABLE IF NOT EXISTS tenant_product_photos (
        store_id TEXT NOT NULL REFERENCES tenant_sites(store_id) ON DELETE CASCADE,
        product_ref TEXT NOT NULL, image_data BLOB NOT NULL, version TEXT NOT NULL,
        is_visible INTEGER NOT NULL DEFAULT 0 CHECK(is_visible IN (0,1)),
        PRIMARY KEY(store_id,product_ref)
      );
      CREATE TABLE IF NOT EXISTS waiter_connections (
        license_id TEXT PRIMARY KEY,
        installation_id TEXT NOT NULL UNIQUE,
        store_id TEXT NOT NULL REFERENCES stores(id),
        waiter_hash TEXT NOT NULL UNIQUE,
        expires_at INTEGER NOT NULL DEFAULT 0
      );
    `);
    const tenantCols = this.db.prepare("PRAGMA table_info(tenant_sites)").all() as { name: string }[];
    if (!tenantCols.some(c => c.name === "access_until")) this.db.exec("ALTER TABLE tenant_sites ADD COLUMN access_until TEXT");
    if (!tenantCols.some(c => c.name === "banner_data")) this.db.exec("ALTER TABLE tenant_sites ADD COLUMN banner_data BLOB");
    if (!tenantCols.some(c => c.name === "has_banner")) this.db.exec("ALTER TABLE tenant_sites ADD COLUMN has_banner INTEGER NOT NULL DEFAULT 0 CHECK(has_banner IN (0,1))");
    if (!tenantCols.some(c => c.name === "logo_data")) this.db.exec("ALTER TABLE tenant_sites ADD COLUMN logo_data BLOB");
    if (!tenantCols.some(c => c.name === "has_logo")) this.db.exec("ALTER TABLE tenant_sites ADD COLUMN has_logo INTEGER NOT NULL DEFAULT 0 CHECK(has_logo IN (0,1))");
    const syncStore = this.db.prepare(
      "INSERT INTO stores(id,whatsapp_number) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET whatsapp_number=excluded.whatsapp_number",
    );
    const syncSite = this.db.prepare(
      "INSERT OR IGNORE INTO sites(store_id,id) VALUES(?,?)",
    );
    for (const store of stores) {
      syncStore.run(store.id, store.whatsappNumber);
      for (const site of store.sites) syncSite.run(store.id, site.id);
      this.scopes.set(store.receiveTokenHash.toLowerCase(), {
        storeId: store.id,
        ...(store.receiveInstallationId
          ? { receiveInstallationId: store.receiveInstallationId }
          : {}),
        siteId: null,
        role: "receive",
      });
      for (const site of store.sites)
        this.scopes.set(site.submitTokenHash.toLowerCase(), {
          storeId: store.id,
          siteId: site.id,
          role: "submit",
        });
    }
    this.db.exec("PRAGMA user_version=2;");
  }
  authenticate(token: string): AuthScope | undefined {
    const hash = digest(token);
    const configured = this.scopes.get(hash);
    if (configured) return configured;
    const tenant = this.db
      .prepare(
        "SELECT store_id,installation_id FROM tenant_sites WHERE receive_hash=?",
      )
      .get(hash) as { store_id: string; installation_id: string } | undefined;
    return tenant
      ? {
          storeId: tenant.store_id,
          receiveInstallationId: tenant.installation_id,
          siteId: null,
          role: "receive",
        }
      : undefined;
  }
  authenticateWaiter(token: string): AuthScope | undefined {
    const row = this.db.prepare(
      "SELECT store_id,installation_id FROM waiter_connections WHERE waiter_hash=? AND expires_at>?",
    ).get(digest(token), Date.now()) as { store_id: string; installation_id: string } | undefined;
    return row ? { storeId: row.store_id, receiveInstallationId: row.installation_id, siteId: null, role: "receive" } : undefined;
  }
  provisionWaiterConnection(input: { licenseId: string; installationId: string; waiterToken: string; expiresAt: number }): { storeId: string } | undefined {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const tenant = this.db.prepare(
        "SELECT license_id,installation_id,store_id FROM tenant_sites WHERE license_id=? OR installation_id=?",
      ).get(input.licenseId, input.installationId) as { license_id: string; installation_id: string; store_id: string } | undefined;
      const waiterExisting = this.db.prepare(
        "SELECT license_id,installation_id,store_id FROM waiter_connections WHERE license_id=? OR installation_id=?",
      ).get(input.licenseId, input.installationId) as { license_id: string; installation_id: string; store_id: string } | undefined;
      if (tenant && (tenant.license_id !== input.licenseId || tenant.installation_id !== input.installationId)) {
        this.db.exec("ROLLBACK");
        return undefined;
      }
      const existing = waiterExisting;
      if (existing && (existing.license_id !== input.licenseId || existing.installation_id !== input.installationId || (tenant && existing.store_id !== tenant.store_id)))
        throw Object.assign(new Error("conflict"), { status: 409 });
      let storeId: string;
      if (!existing) {
        storeId = tenant?.store_id ?? `waiter_${randomUUID().replaceAll("-", "")}`;
        if (!tenant) this.db.prepare("INSERT INTO stores(id,whatsapp_number) VALUES(?,?)").run(storeId, "");
        this.db.prepare(
          "INSERT INTO waiter_connections(license_id,installation_id,store_id,waiter_hash,expires_at) VALUES(?,?,?,?,?)",
        ).run(input.licenseId, input.installationId, storeId, digest(input.waiterToken), input.expiresAt);
      } else if (tenant && existing.store_id !== tenant.store_id) throw Object.assign(new Error("conflict"), { status: 409 });
      else {
        storeId = existing.store_id;
        this.db.prepare("UPDATE waiter_connections SET waiter_hash=?,expires_at=? WHERE license_id=?").run(digest(input.waiterToken), input.expiresAt, input.licenseId);
      }
      this.db.exec("COMMIT");
      return { storeId };
    } catch (e) {
      try { this.db.exec("ROLLBACK"); } catch {}
      throw e;
    }
  }
  provisionTenant(input: {
    licenseId: string;
    installationId: string;
    businessName: string;
    accessUntil?: string;
    slug: string;
    whatsappNumber: string;
    receiveToken: string;
  }): {
    storeId: string;
    slug: string;
    displayName: string;
    tagline: string;
    accent: string;
    designMode: "STANDARD" | "CUSTOM";
  } {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.db
        .prepare(
          "SELECT license_id,installation_id,store_id,slug,display_name,tagline,accent,design_mode,access_until FROM tenant_sites WHERE license_id=? OR installation_id=?",
        )
        .get(input.licenseId, input.installationId) as
        | (Omit<TenantSite, "template_key"> & {
            license_id: string;
            installation_id: string;
          })
        | undefined;
      if (existing) {
        if (
          existing.license_id !== input.licenseId ||
          existing.installation_id !== input.installationId
        )
          throw Object.assign(new Error("conflict"), { status: 409 });
        const nextReceiveHash = digest(input.receiveToken);
        if (input.accessUntil) this.db.prepare("UPDATE tenant_sites SET access_until=? WHERE license_id=? AND (access_until IS NULL OR access_until < ?)").run(input.accessUntil, input.licenseId, input.accessUntil);
        this.db
          .prepare(
            "UPDATE tenant_sites SET receive_hash=? WHERE store_id=? AND receive_hash<>?",
          )
          .run(nextReceiveHash, existing.store_id, nextReceiveHash);
        this.db.exec("COMMIT");
        return {
          storeId: existing.store_id,
          slug: existing.slug,
          displayName: existing.display_name,
          tagline: existing.tagline,
          accent: existing.accent,
          designMode: existing.design_mode,
        };
      }
      if (
        this.db
          .prepare("SELECT 1 FROM tenant_sites WHERE slug=?")
          .get(input.slug)
      )
        throw Object.assign(new Error("conflict"), { status: 409 });
      const waiter = this.db.prepare(
        "SELECT license_id,installation_id,store_id FROM waiter_connections WHERE license_id=? OR installation_id=?",
      ).get(input.licenseId, input.installationId) as { license_id: string; installation_id: string; store_id: string } | undefined;
      if (waiter && (waiter.license_id !== input.licenseId || waiter.installation_id !== input.installationId))
        throw Object.assign(new Error("conflict"), { status: 409 });
      const storeId = waiter?.store_id ?? `tenant_${randomUUID().replaceAll("-", "")}`;
      if (
        this.db
          .prepare("SELECT 1 FROM stores WHERE lower(id)=?")
          .get(input.slug)
      )
        throw Object.assign(new Error("conflict"), { status: 409 });
      const displayName = input.businessName.trim().slice(0, 80) || input.slug;
      this.db
        .prepare("INSERT INTO stores(id,whatsapp_number) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET whatsapp_number=excluded.whatsapp_number")
        .run(storeId, input.whatsappNumber);
      this.db
        .prepare("INSERT INTO sites(store_id,id) VALUES(?,?)")
        .run(storeId, "web");
      this.db
        .prepare(
          "INSERT INTO tenant_sites(license_id,installation_id,store_id,slug,display_name,receive_hash,access_until) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          input.licenseId,
          input.installationId,
          storeId,
          input.slug,
          displayName,
          digest(input.receiveToken),
          input.accessUntil ?? null,
        );
      this.db.exec("COMMIT");
      return {
        storeId,
        slug: input.slug,
        displayName,
        tagline: "",
        accent: "#1f6f50",
        designMode: "STANDARD",
      };
    } catch (e) {
      try {
        this.db.exec("ROLLBACK");
      } catch {}
      throw e;
    }
  }
  getTenantBySlug(slug: string): TenantSite | undefined {
    return this.db
      .prepare(
        "SELECT store_id,slug,display_name,tagline,accent,design_mode,template_key,access_until,has_banner,has_logo FROM tenant_sites WHERE slug=?",
      )
      .get(slug) as TenantSite | undefined;
  }
  tenantAccessExpired(storeId: string, now = Date.now()): boolean {
    const row = this.db.prepare("SELECT access_until FROM tenant_sites WHERE store_id=?").get(storeId) as { access_until: string | null } | undefined;
    return !!row?.access_until && now >= Date.parse(row.access_until);
  }
  extendTenantAccess(licenseId: string, installationId: string, accessUntil: string): boolean {
    const r = this.db.prepare("UPDATE tenant_sites SET access_until=? WHERE license_id=? AND installation_id=? AND (access_until IS NULL OR access_until < ?)").run(accessUntil, licenseId, installationId, accessUntil);
    return Number(r.changes) > 0;
  }
  updateTenantBranding(
    storeId: string,
    value: { displayName: string; tagline: string; accent: string; banner?: Buffer | null; logo?: Buffer | null; productPhoto?: { productRef: string; image: Buffer | null } },
  ): boolean {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const setters = ["display_name=?", "tagline=?", "accent=?"];
      const params: (string | Buffer | null | number)[] = [value.displayName, value.tagline, value.accent];
      if (value.banner !== undefined) { setters.push("banner_data=?", "has_banner=?"); params.push(value.banner, value.banner ? 1 : 0); }
      if (value.logo !== undefined) { setters.push("logo_data=?", "has_logo=?"); params.push(value.logo, value.logo ? 1 : 0); }
      params.push(storeId);
      const result = this.db.prepare(`UPDATE tenant_sites SET ${setters.join(",")} WHERE store_id=? AND design_mode='STANDARD' AND (access_until IS NULL OR julianday(access_until)>julianday('now'))`).run(...params);
      if (Number(result.changes) !== 1) { this.db.exec("ROLLBACK"); return false; }
      if (value.productPhoto) {
        const { productRef, image } = value.productPhoto;
        const existing = this.db.prepare("SELECT 1 FROM tenant_product_photos WHERE store_id=? AND product_ref=?").get(storeId, productRef);
        if (image) {
          if (!existing) {
            const count = Number((this.db.prepare("SELECT count(*) AS n FROM tenant_product_photos WHERE store_id=?").get(storeId) as { n: number }).n);
            if (count >= 5000) { this.db.exec("ROLLBACK"); throw Object.assign(new Error("product_photo_limit"), { status: 409, code: "product_photo_limit" }); }
          }
          const visible = Boolean(this.db.prepare("SELECT 1 FROM web_catalogs c,json_each(c.snapshot,'$.products') p WHERE c.store_id=? AND json_extract(p.value,'$.productRef')=? LIMIT 1").get(storeId, productRef));
          const version = createHash("sha256").update(image).digest("hex");
          this.db.prepare("INSERT INTO tenant_product_photos(store_id,product_ref,image_data,version,is_visible) VALUES(?,?,?,?,?) ON CONFLICT(store_id,product_ref) DO UPDATE SET image_data=excluded.image_data,version=excluded.version,is_visible=excluded.is_visible").run(storeId, productRef, image, version, visible ? 1 : 0);
        } else if (existing) this.db.prepare("DELETE FROM tenant_product_photos WHERE store_id=? AND product_ref=?").run(storeId, productRef);
      }
      this.db.exec("COMMIT");
      return true;
    } catch (e) { try { this.db.exec("ROLLBACK"); } catch {} throw e; }
  }
  getTenantBanner(storeId: string): Buffer | null | undefined {
    const row = this.db.prepare("SELECT banner_data FROM tenant_sites WHERE store_id=?").get(storeId) as { banner_data: Uint8Array | null } | undefined;
    return row ? (row.banner_data ? Buffer.from(row.banner_data) : null) : undefined;
  }
  getTenantLogo(storeId: string): Buffer | null | undefined {
    const row = this.db.prepare("SELECT logo_data FROM tenant_sites WHERE store_id=?").get(storeId) as { logo_data: Uint8Array | null } | undefined;
    return row ? (row.logo_data ? Buffer.from(row.logo_data) : null) : undefined;
  }
  getTenantProductPhoto(storeId: string, productRef: string, visibleOnly = false): { data: Buffer; version: string; visible: boolean } | undefined {
    const row = this.db.prepare(`SELECT image_data,version,is_visible FROM tenant_product_photos WHERE store_id=? AND product_ref=?${visibleOnly ? " AND is_visible=1" : ""}`).get(storeId, productRef) as { image_data: Uint8Array; version: string; is_visible: number } | undefined;
    return row ? { data: Buffer.from(row.image_data), version: row.version, visible: row.is_visible === 1 } : undefined;
  }
  getVisibleTenantProductPhotos(storeId: string): Array<{ productRef: string; version: string }> {
    return this.db.prepare("SELECT product_ref,version FROM tenant_product_photos WHERE store_id=? AND is_visible=1 ORDER BY product_ref").all(storeId).map((r) => { const row=r as { product_ref:string; version:string }; return { productRef: row.product_ref, version: row.version }; });
  }
  /** A bounded, read-only sample of the PUBLIC catalog; never load image BLOBs here. */
  getPreviewMenuContext(storeId: string, selectedRef: string | null) {
    return this.db.prepare(`SELECT json_extract(p.value,'$.name') AS name,
          json_extract(p.value,'$.category') AS category, json_extract(p.value,'$.takeawayPriceMinor') AS priceMinor,
          json_extract(p.value,'$.productRef') AS productRef, f.version
        FROM web_catalogs c, json_each(c.snapshot,'$.products') p
        LEFT JOIN tenant_product_photos f ON f.store_id=c.store_id AND f.is_visible=1 AND f.product_ref=json_extract(p.value,'$.productRef')
        WHERE c.store_id=? AND json_extract(p.value,'$.productRef')!=? LIMIT 3`)
      .all(storeId, selectedRef ?? "").map(row => ({
        name: String(row.name), category: String(row.category), priceMinor: Number(row.priceMinor),
        photoSrc: row.version ? "/media/products/" + encodeURIComponent(String(row.productRef)) + ".jpg?v=" + row.version : null,
      }));
  }
  getTenantBranding(
    storeId: string,
    includeBanner = false,
    includeLogo = false,
  ):
    | {
        displayName: string;
        tagline: string;
        accent: string;
        designMode: "STANDARD" | "CUSTOM";
        bannerDataUrl?: string | null;
        logoDataUrl?: string | null;
      }
    | undefined {
    const row = this.db
      .prepare(
        `SELECT display_name,tagline,accent,design_mode${includeBanner ? ",banner_data" : ""}${includeLogo ? ",logo_data" : ""} FROM tenant_sites WHERE store_id=?`,
      )
      .get(storeId) as
      | {
          display_name: string;
          tagline: string;
          accent: string;
          design_mode: "STANDARD" | "CUSTOM";
          banner_data?: Uint8Array | null;
          logo_data?: Uint8Array | null;
        }
      | undefined;
    return row
      ? {
          displayName: row.display_name,
          tagline: row.tagline,
          accent: row.accent,
          designMode: row.design_mode,
        ...(includeBanner ? { bannerDataUrl: row.banner_data ? `data:image/jpeg;base64,${Buffer.from(row.banner_data).toString("base64")}` : null } : {}),
        ...(includeLogo ? { logoDataUrl: row.logo_data ? `data:image/jpeg;base64,${Buffer.from(row.logo_data).toString("base64")}` : null } : {}),
        }
      : undefined;
  }
  publishCatalog(storeId: string, value: unknown): { revision: number } {
    const snapshot = parseWebCatalogSnapshot(value);
    const updatedAt = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const old = this.db
        .prepare("SELECT revision FROM web_catalogs WHERE store_id=?")
        .get(storeId) as { revision: number } | undefined;
      const revision = (old?.revision ?? 0) + 1;
      this.db
        .prepare(
          "INSERT INTO web_catalogs(store_id,snapshot,revision,updated_at) VALUES(?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET snapshot=excluded.snapshot,revision=excluded.revision,updated_at=excluded.updated_at",
        )
        .run(
          storeId,
          JSON.stringify(snapshot),
          revision,
          updatedAt,
        );
      const visibleRefs=JSON.stringify(snapshot.products.map(product=>product.productRef));
      this.db.prepare("UPDATE tenant_product_photos SET is_visible=CASE WHEN product_ref IN (SELECT value FROM json_each(?)) THEN 1 ELSE 0 END WHERE store_id=?").run(visibleRefs,storeId);
      this.db.exec("COMMIT");
      this.catalogCache.set(storeId, { revision, updatedAt, snapshot });
      this.noteConnection(storeId);
      return { revision };
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {}
      throw error;
    }
  }
  getCatalog(
    storeId: string,
  ):
    | {
        snapshot: ReturnType<typeof parseWebCatalogSnapshot>;
        revision: number;
        updatedAt: string;
      }
    | undefined {
    const meta = this.db
      .prepare(
        "SELECT revision,updated_at FROM web_catalogs WHERE store_id=?",
      )
      .get(storeId) as { revision: number; updated_at: string } | undefined;
    if (!meta) {
      this.catalogCache.delete(storeId);
      return undefined;
    }
    const cached = this.catalogCache.get(storeId);
    if (
      cached &&
      cached.revision === meta.revision &&
      cached.updatedAt === meta.updated_at
    ) {
      return {
        snapshot: cached.snapshot,
        revision: cached.revision,
        updatedAt: cached.updatedAt,
      };
    }
    const row = this.db
      .prepare(
        "SELECT snapshot,revision,updated_at FROM web_catalogs WHERE store_id=?",
      )
      .get(storeId) as
      { snapshot: string; revision: number; updated_at: string } | undefined;
    if (!row) {
      this.catalogCache.delete(storeId);
      return undefined;
    }
    const snapshot = parseWebCatalogSnapshot(JSON.parse(row.snapshot));
    this.catalogCache.set(storeId, {
      revision: row.revision,
      updatedAt: row.updated_at,
      snapshot,
    });
    return {
      snapshot,
      revision: row.revision,
      updatedAt: row.updated_at,
    };
  }
  noteConnection(storeId: string) {
    this.lastConnection.set(storeId, Date.now());
  }
  acceptance(storeId: string, snapshot: WebCatalogSnapshot) {
    return orderAcceptance(snapshot.policy, this.lastConnection.get(storeId) ?? 0);
  }
  recordDecisions(storeId: string, input: unknown) {
    const bad = () => { throw Object.assign(new Error("invalid updates"), { status: 400 }); };
    if (!Array.isArray(input) || !input.length || input.length > 40) return bad();
    const updates: WebOrderUpdate[] = input.map(v => {
      if (!v || typeof v.id !== "string" || !/^[0-9a-f-]{36}$/i.test(v.id) ||
          !["CONFIRMED", "REJECTED"].includes(v.status) ||
          (v.status === "CONFIRMED" ? !Number.isSafeInteger(v.totalMinor) || v.totalMinor < 0 : v.totalMinor !== undefined)) return bad();
      return { id: v.id, status: v.status, totalMinor: v.totalMinor };
    });
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const insert = this.db.prepare(`INSERT INTO order_decisions(order_id,status,total_minor)
        SELECT id,?,? FROM orders WHERE store_id=? AND id=?
        ON CONFLICT(order_id) DO NOTHING`);
      const check = this.db.prepare(`SELECT 1 FROM orders o JOIN order_decisions d ON o.id=d.order_id
        WHERE o.store_id=? AND o.id=? AND d.status=? AND d.total_minor IS ?`);
      for (const update of updates) {
        insert.run(update.status, update.totalMinor ?? null, storeId, update.id);
        if (!check.get(storeId, update.id, update.status, update.totalMinor ?? null))
          throw Object.assign(new Error("invalid decision"), { status: 409 });
      }
      this.db.exec("COMMIT");
      return updates.map(u => u.id);
    } catch (err) { this.db.exec("ROLLBACK"); throw err; }
  }
  // Client holds the random UUID from its own receipt; never return customer data.
  track(storeId: string, id: string) {
    return this.db.prepare(`SELECT COALESCE(d.status, CASE WHEN o.received_at IS NULL THEN 'PENDING' ELSE 'RECEIVED' END) AS status,
      d.total_minor AS totalMinor FROM orders o LEFT JOIN order_decisions d ON d.order_id=o.id
      WHERE o.store_id=? AND o.site_id='web' AND o.id=? AND o.created_at>=?`)
      .get(storeId, id, new Date(Date.now() - 86400000).toISOString());
  }
  private record(row: Row): WebOrderRecord {
    return {
      id: row.id,
      reference: row.reference,
      storeId: row.store_id,
      siteId: row.site_id,
      sequence: row.sequence,
      createdAt: row.created_at,
      receivedAt: row.received_at,
      status: "PENDING_CONFIRMATION",
      paymentStatus: "UNVERIFIED",
      quotedTotalMinor: row.quoted_total_minor,
      submission: parseWebOrderSubmission(JSON.parse(row.submission)),
    };
  }
  submit(
    storeId: string,
    siteId: string,
    key: string,
    value: unknown,
    requirePublishedCatalog = false,
  ): { status: 200 | 201; result: CreateWebOrderResult } {
    let submission;
    try {
      submission = parseWebOrderSubmission(value);
    } catch (error) {
      if (error instanceof WebOrderValidationError)
        throw Object.assign(new Error("invalid_submission"), {
          status: 400,
          code: "bad_request",
        });
      throw error;
    }
    const serialized = JSON.stringify(submission);
    const bodyHash = digest(serialized);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const old = this.db
        .prepare(
          "SELECT * FROM orders WHERE store_id=? AND site_id=? AND idempotency_key=?",
        )
        .get(storeId, siteId, key) as (Row & { body_hash: string }) | undefined;
      if (old) {
        if (old.body_hash !== bodyHash) {
          this.db.exec("ROLLBACK");
          throw Object.assign(new Error("conflict"), { status: 409 });
        }
        this.db.exec("COMMIT");
        const phone = (
          this.db
            .prepare("SELECT whatsapp_number FROM stores WHERE id=?")
            .get(storeId) as { whatsapp_number: string }
        ).whatsapp_number;
        return {
          status: 200,
          result: {
            order: this.record(old),
            whatsappUrl: createWhatsAppUrl(
              phone,
              this.record(old).submission,
              old.reference,
            ),
          },
        };
      }
      const access = this.db.prepare("SELECT access_until FROM tenant_sites WHERE store_id=?").get(storeId) as { access_until: string | null } | undefined;
      if (access?.access_until && Date.now() >= Date.parse(access.access_until)) {
        this.db.exec("ROLLBACK");
        throw Object.assign(new Error("site_expired"), { status: 403, code: "site_expired" });
      }
      const currentCatalog = this.getCatalog(storeId);
      if (!currentCatalog && (requirePublishedCatalog || submission.items.some(item => item.secondHalfRef || item.selections))) {
        this.db.exec("ROLLBACK");
        throw Object.assign(new Error("catalog_not_published"), {
          status: 409,
          code: "catalog_not_published",
        });
      }
      if (currentCatalog) {
        const changed = (): never => { throw Object.assign(new Error("catalog_changed"), { status: 409, code: "catalog_changed" }); };
        if (!this.acceptance(storeId, currentCatalog.snapshot).accepting) changed();
        const policy = currentCatalog.snapshot.policy?.delivery;
        if (submission.fulfillment.type === "DELIVERY") {
          const point = submission.fulfillment.location;
          if (policy) {
            if (!point) return changed();
            const subtotal = quotedTotalMinor(submission) - submission.deliveryFeeMinor;
            const quote = deliveryQuote(policy, point, subtotal);
            if (!quote.valid || quote.feeMinor !== submission.deliveryFeeMinor) changed();
          } else if (point || (requirePublishedCatalog && submission.deliveryFeeMinor !== 0)) {
            throw Object.assign(new Error("unsupported_checkout"), { status: 400, code: "unsupported_checkout" });
          }
        }
        if (!matchesCatalog(currentCatalog.snapshot, submission, requirePublishedCatalog)) changed();
      }
      const id = randomUUID();
      const reference = `WEB-${randomUUID()}`;
      const createdAt = new Date().toISOString();
      this.db
        .prepare(
          "INSERT INTO orders(id,reference,store_id,site_id,idempotency_key,body_hash,submission,quoted_total_minor,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
        )
        .run(
          id,
          reference,
          storeId,
          siteId,
          key,
          bodyHash,
          serialized,
          quotedTotalMinor(submission),
          createdAt,
        );
      const row = this.db
        .prepare("SELECT * FROM orders WHERE id=?")
        .get(id) as Row;
      this.db.exec("COMMIT");
      const phone = (
        this.db
          .prepare("SELECT whatsapp_number FROM stores WHERE id=?")
          .get(storeId) as { whatsapp_number: string }
      ).whatsapp_number;
      return {
        status: 201,
        result: {
          order: this.record(row),
          whatsappUrl: createWhatsAppUrl(phone, submission, reference),
        },
      };
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        /* transaction already ended */
      }
      throw error;
    }
  }
  list(
    storeId: string,
    after: number,
    limit: number,
  ): { orders: WebOrderRecord[]; nextCursor: number; hasMore: boolean } {
    const rows = this.db
      .prepare(
        "SELECT * FROM orders WHERE store_id=? AND sequence>? ORDER BY sequence ASC LIMIT ?",
      )
      .all(storeId, after, limit + 1) as Row[];
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).map((row) => this.record(row));
    return {
      orders: page,
      nextCursor: page.at(-1)?.sequence ?? after,
      hasMore,
    };
  }
  acknowledge(storeId: string, id: string): WebOrderRecord | undefined {
    this.db
      .prepare(
        "UPDATE orders SET received_at=COALESCE(received_at,?) WHERE id=? AND store_id=?",
      )
      .run(new Date().toISOString(), id, storeId);
    const row = this.db
      .prepare("SELECT * FROM orders WHERE id=? AND store_id=?")
      .get(id, storeId) as Row | undefined;
    return row ? this.record(row) : undefined;
  }
  close(): void {
    this.catalogCache.clear();
    this.db.close();
  }
}
