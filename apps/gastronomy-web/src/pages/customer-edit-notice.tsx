import { useId } from "react";
import { Button, Modal } from "@gastronomy/ui";
import { ArrowsLeftRight, PencilSimple } from "@phosphor-icons/react";
import "./customer-edit-notice.css";

export type CustomerEditNoticeProps = {
  mode: "dirty" | "conflict";
  identity: { name: string; detail: string };
  changes: ReadonlyArray<{
    key: string;
    label: string;
    draft: string;
    saved: string;
  }>;
  isNew: boolean;
  onReturn: () => void;
  onDiscard: () => void;
  onReload: () => void;
  onKeep: () => void;
};

const emptyValue = "(Sin valor)";
const shownValue = (value: string) => (value.length ? value : emptyValue);

export function CustomerEditNotice({
  mode,
  identity,
  changes,
  isNew,
  onReturn,
  onDiscard,
  onReload,
  onKeep,
}: CustomerEditNoticeProps) {
  const id = useId();
  const conflict = mode === "conflict";
  const title = conflict
    ? "La ficha cambió en otra ventana"
    : "Cambios sin guardar";
  const differences = changes;

  return (
    <Modal
      open
      title={title}
      width={conflict ? "cedit-dialog cedit-conflict" : "cedit-dialog"}
      onClose={onReturn}
      renderHeading={(titleId) => (
        <div className="cedit-identity">
          <span className="cedit-mark" aria-hidden="true">
            {conflict ? (
              <ArrowsLeftRight size={25} />
            ) : (
              <PencilSimple size={25} />
            )}
          </span>
          <div className="cedit-heading-copy">
            <p className="cedit-crumb">
              Clientes&nbsp; / &nbsp;Edición de ficha
            </p>
            <h2 id={titleId}>{title}</h2>
          </div>
        </div>
      )}
    >
      <div className="cedit-content">
        <section className="cedit-card" aria-labelledby={`${id}-section`}>
          <h3 className="cedit-band" id={`${id}-section`}>
            {conflict ? "Comparar versiones" : "Antes de salir"}
          </h3>
          <div className="cedit-person">
            <div className="cedit-person-copy">
              <strong>{identity.name || "Cliente sin nombre"}</strong>
              {identity.detail && <p>{identity.detail}</p>}
            </div>
            <span className="cedit-status">
              {conflict
                ? differences.length === 1
                  ? `Diferencia: ${differences[0]!.label.toLocaleLowerCase("es-AR")}`
                  : differences.length
                    ? `${differences.length} diferencias`
                    : "Sin diferencias"
                : "Borrador sin guardar"}
            </span>
          </div>
          {differences.length ? (
            <div className={`cedit-rows${conflict ? " is-conflict" : ""}`}>
              {differences.map((change) => (
                <div className="cedit-change" key={change.key}>
                  {conflict ? (
                    <>
                      <div className="cedit-version">
                        <span className="cedit-eyebrow">
                          Tu borrador · {change.label}
                        </span>
                        <p>{shownValue(change.draft)}</p>
                      </div>
                      <div className="cedit-version cedit-saved">
                        <span className="cedit-eyebrow">
                          Versión guardada · {change.label}
                        </span>
                        <p>{shownValue(change.saved)}</p>
                      </div>
                    </>
                  ) : (
                    <div className="cedit-version">
                      <span className="cedit-eyebrow">
                        {change.key === "notes"
                          ? "Nota sin guardar"
                          : `${change.label} sin guardar`}
                      </span>
                      <p>
                        {change.draft === "—"
                          ? `Se quita: ${change.saved}`
                          : shownValue(change.draft)}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="cedit-no-differences">
              {conflict
                ? "No hay diferencias para comparar."
                : "No hay cambios para mostrar."}
            </p>
          )}
        </section>
        {conflict ? (
          <aside className="cedit-impact">
            {differences.length ? (
              <p>
                <strong>No se sobrescribió nada.</strong> Recargar reemplaza tu
                borrador en el formulario. Conservarlo te permite revisarlo
                antes de volver a guardar.
              </p>
            ) : (
              <p>
                Los datos editables coinciden. Podés recargar la versión
                guardada para seguir editando con la ficha al día.
              </p>
            )}
          </aside>
        ) : (
          <aside className="cedit-impact">
            <p>
              <strong>Si descartás, se pierde esta edición.</strong>{" "}
              {isNew
                ? "El cliente todavía no se guardó."
                : "La ficha guardada no cambia."}
            </p>
          </aside>
        )}
      </div>
      <footer className="cedit-foot">
        {conflict ? (
          <>
            <Button
              type="button"
              variant="secondary"
              className="cedit-left"
              onClick={onReturn}
            >
              Volver al editor
            </Button>
            <Button type="button" variant="secondary" onClick={onReload}>
              Recargar versión guardada
            </Button>
            {differences.length > 0 && (
              <>
                <Button
                  type="button"
                  className="cedit-primary"
                  onClick={onKeep}
                >
                  Conservar mi borrador
                </Button>
              </>
            )}
          </>
        ) : differences.length ? (
          <>
            <Button
              type="button"
              variant="secondary"
              className="cedit-danger"
              onClick={onDiscard}
            >
              Descartar cambios
            </Button>
            <Button type="button" className="cedit-primary" onClick={onReturn}>
              Seguir editando
            </Button>
          </>
        ) : (
          <Button type="button" className="cedit-primary" onClick={onReturn}>
            Seguir editando
          </Button>
        )}
      </footer>
    </Modal>
  );
}
