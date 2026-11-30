import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { WarningCircle, Question } from "@phosphor-icons/react";
import { useLocation } from "react-router-dom";
import {
  answerPosConfirmation, Button, getPosConfirmation, isPosConfirmationPending, Modal,
  registerPosConfirmationHost, subscribePosConfirmation,
} from "@gastronomy/ui";
import { OperationFooter } from "./operation-dialog";
import "./pos-confirmation-host.css";

export function PosConfirmationHost() {
  useLayoutEffect(registerPosConfirmationHost, []);
  const { key } = useLocation();
  useLayoutEffect(() => () => {
    // A route can also change outside of a sidebar click (e.g. browser history).
    // An old confirmation must not authorize a write on a page that has gone away.
    const old = getPosConfirmation();
    if (old) answerPosConfirmation(old.id, false);
  }, [key]);
  const request = useSyncExternalStore(subscribePosConfirmation, getPosConfirmation, () => null);
  return request ? <Confirmation key={request.id} request={request} /> : null;
}

function Confirmation({ request }: { request: NonNullable<ReturnType<typeof getPosConfirmation>> }) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [origin] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null);
  useLayoutEffect(() => {
    // Modal portals to document.body. The workspace, including its sidebar, is not
    // interactive while this global decision is pending.
    const app = document.getElementById("root");
    const wasInert = app?.inert ?? false;
    if (app) app.inert = true;
    const guardShortcut = (event: KeyboardEvent) => {
      if (/^F(?:[1-9]|1[0-2])$/.test(event.key) ||
          (event.altKey && ["ArrowLeft", "ArrowRight"].includes(event.key)) ||
          ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p")) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", guardShortcut, true);
    return () => {
      window.removeEventListener("keydown", guardShortcut, true);
      if (app) app.inert = wasInert;
      window.requestAnimationFrame(() => {
        if (!isPosConfirmationPending() && document.activeElement === document.body &&
            origin?.isConnected && !origin.closest("[hidden],[inert]")) {
          origin.focus({ preventScroll: true });
        }
      });
    };
  }, [origin]);
  const Icon = request.destructive ? WarningCircle : Question;
  return (
    <Modal open title={request.title} description={request.description} initialFocusRef={cancel}
      onClose={() => answerPosConfirmation(request.id, false)} width="op-dialog pos-confirm"
      dialogStyle={{ "--op-width": "490px" } as CSSProperties}
      renderHeading={(titleId) => (
        <div className="op-heading">
          <span className="op-mark"><Icon size={24} aria-hidden="true" /></span>
          <div>
            <p className="op-crumb">{request.context || "Confirmación"}</p>
            <h2 id={titleId}>{request.title}</h2>
          </div>
        </div>
      )}
    >
      <div className="op-content">
        <OperationFooter>
          <Button ref={cancel} type="button" variant="secondary" onClick={() => answerPosConfirmation(request.id, false)}>
            {request.cancelLabel ?? "Cancelar"}
          </Button>
          <Button type="button" variant={request.destructive ? "danger" : "primary"}
            onClick={() => answerPosConfirmation(request.id, true)}>{request.confirmLabel}</Button>
        </OperationFooter>
      </div>
    </Modal>
  );
}
