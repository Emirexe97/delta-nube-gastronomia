import { useEffect, useRef, useState, type ReactNode } from "react";
import type { OperatorSessionDto } from "@gastronomy/contracts";
import { Button, Field, Input, Select } from "@gastronomy/ui";
import { humanError } from "../lib";
import { AppState } from "./app-state";
import { OperationDialog, OperationFooter } from "./operation-dialog";

function operatorError(error: unknown) {
  return humanError(error).replace(/^Error:\s*/, "");
}

export function OperatorSessionGate({ children }: { children: ReactNode }) {
  const api = window.gastronomy;
  const [session, setSession] = useState<OperatorSessionDto>();
  const [changing, setChanging] = useState(false);
  const [reset, setReset] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [operatorId, setOperatorId] = useState("");
  const [pin, setPin] = useState("");
  const pinRef = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const supported = !!(api?.getOperatorSession && api.switchOperator && api.lockOperator);

  useEffect(() => {
    if (!supported) return;
    let active = true;
    const refresh = async (open: boolean) => {
      try {
        const state = await api.getOperatorSession!();
        if (!active) return;
        setSession(state);
        if (open || state.locked) {
          setPin("");
          setOperatorId(state.operators.length === 1 ? state.operators[0]!.id : "");
          setChanging(open && !state.locked);
        }
        setError("");
      } catch (cause) {
        if (active) { setError(operatorError(cause)); setChanging(open); }
      }
    };
    const open = () => void refresh(true);
    const check = () => void refresh(false);
    check();
    window.addEventListener("gastronomy:change-operator", open);
    window.addEventListener("gastronomy:check-operator", check);
    return () => {
      active = false;
      window.removeEventListener("gastronomy:change-operator", open);
      window.removeEventListener("gastronomy:check-operator", check);
    };
  }, [api, supported]);

  // Unmount the old workspace first (including its dirty-form listener).
  // Reload to discard module-level stores as well as React Query and drafts.
  useEffect(() => {
    if (!reset) return;
    window.history.replaceState(null, "", "#/");
    window.location.reload();
  }, [reset]);

  if (!supported) return <>{children}</>;
  if (!session && error) return <AppState kind="error" title="No se pudo verificar el puesto"
    message={error} onRetry={() => window.location.reload()} />;
  if (!session || reset) return <AppState kind="loading" eyebrow="Usuarios" title="Preparando el puesto"
    message="Verificando el operador…" />;

  const close = () => {
    if (pending.current) return;
    setPin(""); setError(""); setChanging(false);
  };
  const submit = async (lock: boolean) => {
    if (pending.current || (!lock && (!operatorId || pin.length < 4))) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (lock) await api.lockOperator!();
      else await api.switchOperator!({ userId: operatorId, pin });
      setPin("");
      setReset(true);
    } catch (cause) {
      pending.current = false;
      setBusy(false);
      setPin("");
      setError(operatorError(cause));
      requestAnimationFrame(() => pinRef.current?.focus());
    }
  };
  const form = (
    <form className="grid gap-4" data-navigation-autosave="true"
      onSubmit={event => { event.preventDefault(); void submit(false); }}>
      <Field label="Empleado">
        <Select aria-label="Empleado" required autoFocus={!operatorId} disabled={busy} value={operatorId}
          onChange={event => {
            setOperatorId(event.target.value); setPin(""); setError("");
            if (event.target.value) pinRef.current?.focus();
          }}>
          <option value="">Elegí tu usuario…</option>
          {session.operators.map(op => <option key={op.id} value={op.id}>
            {op.fullName} · {op.roleName} · N.º {op.staffNumber}
          </option>)}
        </Select>
      </Field>
      <Field label="PIN personal">
        <Input aria-label="PIN personal" ref={pinRef} autoFocus={!!operatorId} type="password" inputMode="numeric"
          disabled={busy} autoComplete="off" required minLength={4} maxLength={8} value={pin}
          onChange={event => setPin(event.target.value.replace(/\D/g, ""))} placeholder="4 a 8 dígitos" />
      </Field>
      {!session.identified && !session.locked && <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
        Al cambiar de operador o bloquear el puesto, se activará el uso compartido.
        Al volver a abrir el programa, cada empleado ingresará con su PIN.
      </p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
      <OperationFooter>
        {!session.locked && <>
          <Button type="button" variant="secondary" className="mr-auto" disabled={busy} onClick={() => void submit(true)}>Bloquear puesto</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancelar</Button>
        </>}
        <Button type="submit" disabled={busy || !operatorId || pin.length < 4}>
          {busy ? "Verificando…" : session.locked ? "Ingresar al puesto" : "Cambiar operador"}
        </Button>
      </OperationFooter>
    </form>
  );
  if (session.locked) return (
    <main className="dn-onboarding-state dn-onboarding-state--blocked">
      <section className="dn-state-card">
        <p className="dn-state-eyebrow">Delta Nube · Gastronomía</p>
        <h1>Puesto bloqueado</h1>
        <p className="dn-state-lead">Elegí tu usuario e ingresá tu PIN para continuar con el turno.</p>
        {form}
      </section>
    </main>
  );
  return <>{children}
    <OperationDialog area="Usuarios" crumb="Turno" title="Cambiar operador" width={560}
      description="La caja y los pedidos guardados seguirán abiertos." open={changing} onClose={close} closeDisabled={busy}>
      {form}
    </OperationDialog>
  </>;
}
