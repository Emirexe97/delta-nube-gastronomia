import type { ReactNode } from "react";
import { useId } from "react";
import { operationReviewCopy, type OperationReviewId } from "./operation-review-copy";
import "./operation-review.css";

export type { OperationReviewId } from "./operation-review-copy";

type ReviewFact = { label: string; value: ReactNode };

/** A presentation layer only. The calling form owns every control, validation and submit. */
export function OperationReview({
  id, facts = [], authorization, children,
}: {
  id: OperationReviewId;
  facts?: readonly ReviewFact[];
  authorization?: ReactNode;
  children: ReactNode;
}) {
  const { section, note, layout, tone } = operationReviewCopy[id];
  const title = useId();
  const authTitle = useId();
  const shownFacts = facts.filter(f => f.value != null && f.value !== "" && f.value !== false);
  return (
    <div className="op-review" data-operation-review={id} data-layout={layout} data-tone={tone}>
      <section className="op-section or-primary" aria-labelledby={title}>
        <div className="op-band"><span className="or-step" aria-hidden="true">01</span><h3 id={title}>{section}</h3></div>
        <div className="op-inner or-body">{children}</div>
      </section>
      <aside className="or-context" aria-label="Contexto de la operación">
        <p className="or-kicker">{tone === "warning" ? "Antes de confirmar" : layout === "report" ? "Cómo leer esta vista" : "Qué cambia"}</p>
        <p className="or-note">{note}</p>
        {shownFacts.length > 0 && <dl className="or-facts">
          {shownFacts.map(f => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
        </dl>}
      </aside>
      {authorization != null && authorization !== false && (
        <section className="op-section or-auth" aria-labelledby={authTitle}>
          <div className="op-band"><span className="or-step" aria-hidden="true">02</span><h3 id={authTitle}>Autorización y registro</h3></div>
          <div className="op-inner or-auth-fields">{authorization}</div>
        </section>
      )}
    </div>
  );
}
