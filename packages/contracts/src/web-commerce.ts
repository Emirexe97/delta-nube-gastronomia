import type { OrderDto } from "./index";
import type { WebOrderRecord, WebStorePolicy } from "@gastronomy/web-orders";
export {
  MAX_DAILY_RANGES,
  MAX_DATE_EXCEPTIONS,
  validateWebSchedule,
  type WebDateException,
  type WebTimeRange,
} from "@gastronomy/web-orders/schedule";
export type {
  WebOrderRecord,
  WebStorePolicy,
  WebOrderUpdate,
  WebDeliveryPolicy,
  WebCatalogSnapshot,
} from "@gastronomy/web-orders";

export interface WebOrderDraft {
  customerName: string;
  customerPhone: string;
  type: "TAKEAWAY" | "DELIVERY";
  deliveryAddress: string;
  deliveryFeeMinor: number;
  notes: string;
  items: Array<{
    productRef: string; quantity: number; notes: string;
    secondHalfRef?: string;
    selections?: Array<{ slotId: string; productId: string }>;
  }>;
}
export interface WebInboxEntry {
  original: WebOrderRecord;
  draft: WebOrderDraft;
  revision: number;
  status: "PENDING" | "CONFIRMED" | "REJECTED" | "REVIEW_RESTORE";
  orderId: string | null;
}
export interface WebSyncStatus {
  state: "UNCONFIGURED" | "PENDING" | "SYNCING" | "SYNCED" | "ERROR";
  lastSyncedAt: string | null;
  message: string;
}
export interface WebInboxReception {
  state: "WAITING" | "CURRENT" | "PARTIAL" | "ERROR";
  /** Last complete inbound poll, never the time of a catalog publish or a local read. */
  lastCheckedAt: string | null;
}
export type WebPendingReference = Pick<WebOrderRecord, "id" | "reference" | "createdAt">;
export interface WebInboxSnapshot {
  reception: WebInboxReception;
  pendingCount: number;
  /** Only when the shift's pending center is open. No customer or cart data. */
  pending?: WebPendingReference[];
  /** Omitted from count-only reads to avoid transferring customer details. */
  entries?: WebInboxEntry[];
}
export interface WebSiteStatus {
  state: "UNCONFIGURED" | "NOT_REGISTERED" | "PENDING" | "ACTIVE" | "ERROR";
  slug: string | null;
  url: string | null;
  displayName: string;
  tagline: string;
  accent: string;
  /** Published, normalized JPEG. Older servers may not report a cover. */
  bannerDataUrl?: string | null;
  logoDataUrl?: string | null;
  designMode: "STANDARD" | "CUSTOM";
  message: string;
}
export interface WebProductPhoto {
  productRef: string;
  dataUrl: string | null;
}
export interface WebSiteBrandingEdit {
  displayName: string;
  tagline: string;
  accent: string;
  /** Omitting an asset keeps the published copy; null explicitly removes it. */
  bannerDataUrl?: string | null;
  logoDataUrl?: string | null;
  productPhoto?: WebProductPhoto;
}
export interface WebSitePreviewDraft {
  displayName: string;
  tagline: string;
  accent: string;
  bannerDataUrl: string | null;
  logoDataUrl: string | null;
  product: {
    productRef: string;
    name: string;
    category: string;
    priceMinor: number;
    photoDataUrl: string | null;
  } | null;
}
export interface WebSitePreviewLink {
  url: string;
  expiresAt: string;
  qrDataUrl: string;
}
export interface WebCommerceApi {
  getWebStorePolicy(): Promise<WebStorePolicy>;
  saveWebStorePolicy(policy: WebStorePolicy): Promise<void>;
  getWebSnoozes(): Promise<string[]>;
  setWebSnooze(input: { productId: string; paused: boolean }): Promise<void>;
  getWebSiteStatus(): Promise<WebSiteStatus>;
  /** Acts on the canonical site of this installation, never a renderer-supplied URL. */
  shareWebSite(action: "open" | "copy" | "qr"): Promise<{ completed: boolean }>;
  registerWebSite(input: {
    slug: string;
    whatsappNumber: string;
  }): Promise<WebSiteStatus>;
  updateWebSiteBranding(input: WebSiteBrandingEdit): Promise<WebSiteStatus>;
  getWebProductPhoto(input: { productRef: string }): Promise<WebProductPhoto>;
  createWebSitePreview(input: WebSitePreviewDraft): Promise<WebSitePreviewLink>;
  setWebPublication(input: {
    productId: string;
    enabled: boolean;
  }): Promise<void>;
  getWebSyncStatus(): Promise<WebSyncStatus>;
  retryWebSync(): Promise<WebSyncStatus>;
  /** A null snapshot means no store is configured, not an empty remote inbox. */
  getWebInboxSnapshot(input: { includeEntries: boolean; includePending?: boolean }): Promise<WebInboxSnapshot | null>;
  listWebOrders(): Promise<WebInboxEntry[]>;
  saveWebOrderDraft(input: {
    id: string;
    revision: number;
    draft: WebOrderDraft;
  }): Promise<WebInboxEntry>;
  rejectWebOrder(input: {
    id: string;
    revision: number;
    reason: string;
  }): Promise<void>;
  confirmWebOrder(input: {
    id: string;
    revision: number;
    expectedTotalMinor: number;
  }): Promise<{ created: boolean; order: OrderDto }>;
}

// Safe for both the renderer and Electron main. Comparing the complete string
// also rejects URL-parser normalization tricks (userinfo, :443, dot segments).
export function getMerchantShareUrl(
  site: Pick<WebSiteStatus, "slug" | "url"> & { state: string },
): string | null {
  if (
    site.state !== "ACTIVE" ||
    typeof site.slug !== "string" ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(site.slug)
  )
    return null;
  const canonical = `https://${site.slug}.deltanubeweb.com`;
  return site.url === canonical || site.url === canonical + "/"
    ? canonical
    : null;
}
