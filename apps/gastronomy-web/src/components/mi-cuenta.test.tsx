import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LicenseStatusDto } from "@gastronomy/contracts";
import { SubscriptionTransfer } from "./subscription-transfer";
import { MyAccountPage, SubscriptionNotice } from "./mi-cuenta";
import { licenseQueryKey } from "../hooks/use-license-status";

const status = (overrides: Partial<LicenseStatusDto> = {}): LicenseStatusDto => ({ state: "ACTIVE", canOperate: true, installationId: "private", businessName: "La Esquina", paidThrough: new Date(Date.now() + 7 * 86_400_000).toISOString(), graceUntil: null, trial: null, lastVerifiedAt: null, verificationOverdue: false, message: "", account: { email: "hola@ejemplo.com" }, ...overrides });
function render(component: React.ReactNode, client = new QueryClient()) { return renderToStaticMarkup(<QueryClientProvider client={client}>{component}</QueryClientProvider>); }

describe("Mi cuenta", () => {
  it("presenta los datos comerciales y evita identificadores de instalación", () => {
    const client = new QueryClient(); client.setQueryData(licenseQueryKey, status());
    const html = render(<MyAccountPage />, client);
    expect(html).toContain("Mi cuenta"); expect(html).toContain("La Esquina"); expect(html).toContain("hola@ejemplo.com");
    expect(html).toContain("Activa"); expect(html).not.toContain("private"); expect(html).toContain("Actualizar estado");
  });
  it("respeta el plan sin vencimiento del panel sin ofrecer una renovación innecesaria", () => {
    const client = new QueryClient();
    const plan = status({ paidThrough: "9999-01-01T00:00:00.000Z" });
    client.setQueryData(licenseQueryKey, plan);
    const html = render(<MyAccountPage />, client);
    expect(html).toContain("Sin vencimiento");
    expect(html).not.toContain("9999");
    expect(html).not.toContain("días restantes");
    expect(html).not.toContain("Renovar suscripción");
    expect(render(<SubscriptionNotice status={plan} cashOpen={false} />)).toBe("");
  });
  it.each([7, 3, 1])("muestra aviso previo a %i días", (days) => {
    const notice = render(<SubscriptionNotice status={status({ paidThrough: new Date(Date.now() + days * 86_400_000).toISOString() })} cashOpen={false} />);
    expect(notice).toContain(`subscription-notice-${days}`); expect(notice).toContain("Renovar suscripción");
  });
  it.each([7, 3, 1])("calcula el aviso de prueba con su propia fecha a %i días", (days) => {
    const trial = { startedAt: new Date().toISOString(), endsAt: new Date(Date.now() + days * 86_400_000).toISOString() };
    const notice = render(<SubscriptionNotice status={status({ trial, paidThrough: null })} cashOpen={false} />);
    expect(notice).toContain("Tu prueba gratuita vence en " + days);
    expect(notice).toContain("Contratar suscripción");
    expect(notice).not.toContain("Renovar suscripción");
  });
  it("no duplica acciones ni oculta la demora de verificación", () => {
    const outside = status({ paidThrough: new Date(Date.now() + 12 * 86_400_000).toISOString() });
    expect(render(<SubscriptionNotice status={outside} cashOpen={false} />)).toBe("");
    expect(render(<SubscriptionNotice status={{...outside, verificationOverdue: true}} cashOpen={false} />)).toContain("demorada");
    const notice = render(<SubscriptionNotice status={status({state:"GRACE"})} cashOpen onAccountPage />);
    expect(notice).toContain("período de gracia");
    expect(notice).not.toContain("href=");
  });
  it("distingue expiración con caja abierta de suspensión", () => {
    const expired = render(<SubscriptionNotice status={status({ state: "EXPIRED" })} cashOpen />);
    const suspended = render(<SubscriptionNotice status={status({ state: "SUSPENDED" })} cashOpen />);
    expect(expired).toContain("No se permiten ventas nuevas"); expect(expired).toContain("finalizar pedidos");
    expect(suspended).toContain("subscription-notice-suspended"); expect(suspended).not.toContain("finalizar pedidos");
    const moved = render(<SubscriptionNotice status={status({ state: "SUSPENDED", deviceTransferred: true })} cashOpen={false} />);
    expect(moved).toContain("La cuenta se trasladó a otra PC.");
    expect(moved).not.toContain("La cuenta está suspendida");
  });
});


const transferSettings = { amountCents: 1250050, holder: "Cuenta de prueba", bank: "Banco de prueba",
  alias: "local.prueba", accountNumber: "0000000000000000000001" };
const accountPage = (overrides: Partial<LicenseStatusDto> = {}) => {
  const client = new QueryClient();
  client.setQueryData(licenseQueryKey, status({ businessSession: "SIGNED_IN", transferSettings, ...overrides }));
  return render(<MyAccountPage />, client);
};

describe("Precio y transferencia en Mi cuenta", () => {
  it.each(["ACTIVE", "GRACE", "EXPIRED"] as const)("ofrece el precio de %s pero no expone el destino guardado", (state) => {
    const html = accountPage({ state });
    expect(html).toContain("12.500,50");
    expect(html).toContain("Ver datos para transferir");
    expect(html).not.toContain(transferSettings.alias);
    expect(html).not.toContain(transferSettings.accountNumber);
  });
  it("no invita a transferir sin oferta vigente ni revela el destino en una cuenta suspendida", () => {
    for (const config of [{ state: "SUSPENDED" as const }, { businessSession: "SIGNED_OUT" as const },
      { verificationFailed: true }, { verificationOverdue: true }, { state: "CLOCK_ROLLBACK" as const },
      { paidThrough: "9999-01-01T00:00:00.000Z" }, { transferSettings: undefined }]) {
      expect(accountPage(config)).not.toContain("Ver datos para transferir");
      expect(accountPage(config)).not.toContain("12.500,50");
    }
  });
  it("respeta el alias o el número y preserva ceros, sin acreditar un pago desde el POS", () => {
    const html = render(<SubscriptionTransfer offer={{ ...transferSettings, alias: null }} onHide={() => {}} />);
    expect(html).toContain("Copiar CBU/CVU");
    expect(html).toContain(transferSettings.accountNumber);
    expect(html).not.toContain("Copiar Alias");
    expect(html).not.toContain("Registrar pago");
  });
  it("lleva el aviso a Mi cuenta cuando existe una oferta", () => {
    const html = render(<SubscriptionNotice status={status({businessSession: "SIGNED_IN", transferSettings})} cashOpen />);
    expect(html).toContain('href="#/mi-cuenta"');
  });
});
