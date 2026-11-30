import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter } from "react-router-dom";
import { sharedThemeCss } from "@gastronomy/ui/theme";
import { App } from "./app";
import { PosConfirmationHost } from "./components/pos-confirmation-host";
import { InitialAdminPinGate } from "./components/initial-admin-pin-gate";
import { AppState } from "./components/app-state";
import { installDemoApi } from "./demo/install-demo";
import { initializeRenderer } from "./demo/startup";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5_000, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});

const root = ReactDOM.createRoot(document.getElementById("root")!);
const renderApp = () => root.render(
  <React.StrictMode>
    <style>{sharedThemeCss}</style>
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <InitialAdminPinGate><App /></InitialAdminPinGate>
        <PosConfirmationHost />
      </HashRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
const start = () => initializeRenderer({
  installApi: installDemoApi,
  renderApp,
  renderError: () => root.render(
    <AppState
      kind="error"
      eyebrow="Inicio seguro"
      title="No se pudo iniciar Gastronomía"
      message="Falló la preparación del modo demostración. Revisá la conexión y volvé a intentar."
      onRetry={start}
    />,
  ),
});
// Si la preparación de la API tarda, no dejar una ventana vacía antes del PIN.
root.render(<AppState kind="loading" eyebrow="Inicio seguro" title="Preparando el punto de venta" message="Iniciando la aplicación…" />);
void start();
