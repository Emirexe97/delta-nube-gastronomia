import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { AppState } from "./app-state";

type RouteErrorBoundaryState = { error: boolean };

export function SectionLoadError() {
  const { pathname } = useLocation();
  const inSummary = pathname === "/resumen" || pathname === "/";
  return <AppState
    kind="error"
    placement="inline"
    headingLevel="h2"
    eyebrow="Sección"
    title="No se pudo cargar esta sección"
    message={inSummary ? "Elegí otra sección en el menú lateral para seguir trabajando." : "Tus demás secciones siguen disponibles."}
    returnToSummary={!inSummary}
  />;
}

export class RouteErrorBoundary extends Component<{ children: ReactNode }, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("Route rendering failed", error, info); }
  render() {
    if (this.state.error) return <SectionLoadError />;
    return this.props.children;
  }
}
