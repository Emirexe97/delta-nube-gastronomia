import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppState } from "./app-state";
import { SectionLoadError } from "./route-error-boundary";
import { initializeRenderer } from "../demo/startup";

describe("AppState", () => {
  it("renders an accessible loading announcement", () => {
    const html = renderToStaticMarkup(createElement(AppState, {
      kind: "loading", title: "Preparando el punto de venta", message: "Cargando los datos reales…",
    }));
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Cargando los datos reales…");
  });

  it("keeps the actual failure detail and recovery actions visible", () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(AppState, {
        kind: "error", title: "No se pudo cargar esta sección", message: "Las otras secciones siguen disponibles.",
        detail: "IPC_CHANNEL_UNAVAILABLE", onRetry: vi.fn(), returnToSummary: true,
      }),
    ));
    expect(html).toContain('role="alert"');
    expect(html).toContain("IPC_CHANNEL_UNAVAILABLE");
    expect(html).toContain(">Reintentar</button>");
    expect(html).toContain("Volver al Resumen");
  });

  it("never offers a return link to the same failed summary", () => {
    const renderError = (path: string) => renderToStaticMarkup(createElement(
      MemoryRouter, { initialEntries: [path] }, createElement(SectionLoadError),
    ));
    expect(renderError("/resumen")).toContain("Elegí otra sección en el menú lateral");
    expect(renderError("/resumen")).not.toContain("Volver al Resumen");
    expect(renderError("/auditoria")).toContain("Volver al Resumen");
  });

  it("allows startup to retry after renderer preparation fails", async () => {
    const install = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
    const render = vi.fn();
    const renderError = vi.fn();
    expect(await initializeRenderer({ installApi: install, renderApp: render, renderError })).toBe(false);
    expect(renderError).toHaveBeenCalledWith(expect.objectContaining({ message: "offline" }));
    expect(await initializeRenderer({ installApi: install, renderApp: render, renderError })).toBe(true);
    expect(render).toHaveBeenCalledOnce();
  });
});
