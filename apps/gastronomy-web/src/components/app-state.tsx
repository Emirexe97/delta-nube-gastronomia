import { useId, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import "./app-state.css";

export type AppStateProps = {
  kind: "loading" | "error";
  eyebrow?: string;
  title: string;
  message: string;
  detail?: string;
  onRetry?: () => void | Promise<unknown>;
  retryLabel?: string;
  returnToSummary?: boolean;
  placement?: "page" | "inline";
  headingLevel?: "h1" | "h2";
};

/** Shared, accessible loading/error surface for renderer startup and sections. */
export function AppState({
  kind,
  eyebrow = "Gastronomía",
  title,
  message,
  detail,
  onRetry,
  retryLabel = "Reintentar",
  returnToSummary = false,
  placement = "page",
  headingLevel = "h1",
}: AppStateProps) {
  const loading = kind === "loading";
  const [retrying, setRetrying] = useState(false);
  const retryInFlight = useRef(false);
  const titleId = useId();
  const Heading = headingLevel;
  const Container = placement === "page" ? "main" : "section";
  const retry = async () => {
    if (!onRetry || retryInFlight.current) return;
    retryInFlight.current = true;
    setRetrying(true);
    try { await onRetry(); } finally { retryInFlight.current = false; setRetrying(false); }
  };
  return (
    <Container className={`dn-app-state${placement === "inline" ? " dn-app-state--inline" : ""}`} aria-live={loading ? "polite" : undefined}>
      <section
        className={`dn-app-state__card${loading ? " dn-app-state__card--loading" : ""}`}
        role={loading ? "status" : "alert"}
        aria-busy={loading || undefined}
        aria-labelledby={titleId}
      >
        {loading ? <span className="dn-app-state__spinner" aria-hidden="true" /> : null}
        <p className="dn-app-state__eyebrow">{eyebrow}</p>
        <Heading id={titleId}>{title}</Heading>
        <p className="dn-app-state__message">{message}</p>
        {detail ? <p className="dn-app-state__detail">{detail}</p> : null}
        <div className="dn-app-state__actions">
          {onRetry ? <button type="button" disabled={retrying} onClick={() => void retry()}>{retrying ? "Reintentando…" : retryLabel}</button> : null}
          {returnToSummary ? <NavLink to="/resumen">Volver al Resumen</NavLink> : null}
        </div>
      </section>
    </Container>
  );
}
