import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import { describe, expect, it } from "vitest";
import type { LicenseStatusDto } from "@gastronomy/contracts";
import { BusinessSessionGate } from "./business-session";
import { licenseQueryKey } from "../hooks/use-license-status";

function render(businessSession: LicenseStatusDto["businessSession"], state: LicenseStatusDto["state"]) {
  const client = new QueryClient();
  client.setQueryData(licenseQueryKey, { businessSession, state, canOperate: state === "ACTIVE" });
  return renderToStaticMarkup(<QueryClientProvider client={client}><StaticRouter location="/caja">
    <BusinessSessionGate><p>Datos del turno</p></BusinessSessionGate>
  </StaticRouter></QueryClientProvider>);
}

describe("ingreso del negocio", () => {
  it("shows only login even if a signed-out machine still has a valid lease", () => {
    const html = render("SIGNED_OUT", "ACTIVE");
    expect(html).toContain("Iniciar sesión");
    expect(html).toContain("Recuperar contraseña");
    expect(html).toContain("Crear cuenta");
    expect(html).not.toContain("Datos del turno");
  });
  it("does not infer a session from an active license without identity data", () => {
    expect(render(undefined, "ACTIVE")).not.toContain("Datos del turno");
  });
  it("keeps expired signed-in accounts and grandfathered installations inside the POS", () => {
    expect(render("SIGNED_IN", "EXPIRED")).toContain("Datos del turno");
    expect(render("LEGACY", "ACTIVE")).toContain("Datos del turno");
  });
});
