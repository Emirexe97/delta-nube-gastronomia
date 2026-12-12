import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter } from "react-router-dom";
import { sharedThemeCss } from "@gastronomy/ui/theme";
import { App } from "./app";
import { PosConfirmationHost } from "./components/pos-confirmation-host";
import { InitialAdminPinGate } from "./components/initial-admin-pin-gate";
import { OperatorSessionGate } from "./components/operator-session";
import { BusinessSessionGate, BusinessSignOut, ResetBusinessWorkspace } from "./components/business-session";
import { AppState } from "./components/app-state";
import { installDemoApi } from "./demo/install-demo";
import { initializeRenderer } from "./demo/startup";
import "./styles.css";

const createQueryClient = () => new QueryClient({
  defaultOptions: {
    // The POS talks to the local desktop bridge, not directly to the network.
    // Never queue a payment or restore to run later when connectivity returns.
    queries: { staleTime: 5_000, refetchOnWindowFocus: false, networkMode: "always" },
    mutations: { retry: false, networkMode: "always" },
  },
});

const root = ReactDOM.createRoot(document.getElementById("root")!);
function PosRoot() {
  const [generation, reset] = React.useReducer((n: number) => n + 1, 0);
  const queryClient = React.useMemo(createQueryClient, [generation]);
  return <ResetBusinessWorkspace.Provider value={reset}>
    <style>{sharedThemeCss}</style>
    <QueryClientProvider key={generation} client={queryClient}>
      <HashRouter>
        <BusinessSessionGate>
          <InitialAdminPinGate accountControls={<BusinessSignOut />}>
            <OperatorSessionGate><App /></OperatorSessionGate>
          </InitialAdminPinGate>
        </BusinessSessionGate>
        <PosConfirmationHost />
      </HashRouter>
    </QueryClientProvider>
  </ResetBusinessWorkspace.Provider>;
}
const renderApp = () => root.render(<React.StrictMode><PosRoot /></React.StrictMode>);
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
