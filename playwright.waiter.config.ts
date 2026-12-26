import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Opt-in: the normal suite doesn't require branded browsers to be installed.
export default defineConfig({
  ...base,
  testMatch: [
    /waiter-(?:backup-repair|live-repair|pos-restart|interrupted-network|half-and-half-qr)\.spec\.ts$/,
    /waiter-(?:return-recovery|staff-continuity)\.spec\.ts$/,
    /waiter-(?:browser-profile|session-lifecycle|tabs-continuity|reconnect-session|stability|pwa|shift-continuity|offline-pos|mobile|network-handoff|outage-edges|clock-resume|storage-pressure|relay-restart|shared-phone|pin-submit|table-workflow|redesign|heartbeat-delay|storage-rebuild|pos-clock|pair-delivery)\.spec\.ts$/,
    /(?:table-collection-mozo|shared-visual-style)\.spec\.ts$/,
  ],
  // shared-visual-style also has an unrelated desktop-only appearance test.
  grep: /waiter-[\w-]+\.spec\.ts|table-collection-mozo\.spec\.ts|Modo Mozo móvil/,
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "chrome", use: { browserName: "chromium", channel: "chrome" } },
    { name: "edge", use: { browserName: "chromium", channel: "msedge" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
