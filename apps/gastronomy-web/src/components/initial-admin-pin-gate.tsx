import "./onboarding-product-states.css";
import { humanError } from "../lib";
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

export async function checkInitialAdminPin(
  api: Pick<typeof window.gastronomy, "isInitialAdminPinSetupRequired">,
) {
  return api.isInitialAdminPinSetupRequired();
}

export async function configureInitialAdminPin(
  api: Pick<typeof window.gastronomy, "setInitialAdminPin">,
  values: { currentPin: string; newPin: string; confirmPin: string },
) {
  if (values.newPin !== values.confirmPin)
    throw new Error("Los PIN nuevos no coinciden.");
  await api.setInitialAdminPin({
    currentPin: values.currentPin,
    newPin: values.newPin,
  });
}

export function InitialAdminPinGate({ children, accountControls }: { children: ReactNode; accountControls?: ReactNode }) {
  const [state, setState] = useState<
    "checking" | "error" | "pending" | "ready"
  >("checking");
  const [fields, setFields] = useState({
    currentPin: "",
    newPin: "",
    confirmPin: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const check = useCallback(async () => {
    setState("checking");
    setError("");
    try {
      setState(
        (await checkInitialAdminPin(window.gastronomy)) ? "pending" : "ready",
      );
    } catch (reason) {
      setError(humanError(reason, "No se pudo verificar el PIN inicial."));
      setState("error");
    }
  }, []);
  useEffect(() => {
    void check();
  }, [check]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await configureInitialAdminPin(window.gastronomy, fields);
      setFields({ currentPin: "", newPin: "", confirmPin: "" });
      await check();
    } catch (reason) {
      setError(humanError(reason, "No se pudo configurar el PIN."));
    } finally {
      setBusy(false);
    }
  };
  if (state === "ready") return <>{children}</>;
  if (state === "checking")
    return (
      <main className="dn-onboarding-state" aria-live="polite">
        <section className="dn-state-card" aria-busy="true">
          <div className="dn-state-spinner" aria-hidden="true" />
          <p className="dn-state-eyebrow">Inicio seguro</p>
          <h1>Verificando la configuración</h1>
          <p className="dn-state-lead">
            Estamos preparando el acceso al punto de venta.
          </p>
        </section>
      </main>
    );
  if (state === "error")
    return (
      <main className="dn-onboarding-state">
        <section className="dn-state-card">
          <p className="dn-state-eyebrow">Inicio seguro</p>
          <h1>No pudimos verificar el PIN</h1>
          <p role="alert" className="dn-state-alert">
            {error}
          </p>
          <button type="button" onClick={() => void check()}>
            Reintentar verificación
          </button>
          {accountControls}
        </section>
      </main>
    );
  return (
    <main className="dn-onboarding-state dn-onboarding-state--blocked">
      <form
        onSubmit={submit}
        className="dn-state-card dn-state-form"
        aria-labelledby="initial-pin-title"
      >
        <p className="dn-state-eyebrow">Primer inicio · Administrador</p>
        <h1 id="initial-pin-title">Configurá el PIN del administrador</h1>
        <p className="dn-state-lead">
          Protegé el acceso al negocio con un PIN personal de 4 a 8 dígitos. En
          una instalación nueva, el PIN inicial de fábrica es 1234.
        </p>
        {(
          [
            ["currentPin", "PIN actual"],
            ["newPin", "PIN nuevo"],
            ["confirmPin", "Repetí el PIN nuevo"],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              autoComplete="off"
              inputMode={key === "currentPin" ? undefined : "numeric"}
              pattern={key === "currentPin" ? undefined : "[0-9]{4,8}"}
              required
              maxLength={key === "currentPin" ? undefined : 8}
              type="password"
              value={fields[key]}
              onChange={(event) =>
                setFields((old) => ({ ...old, [key]: event.target.value }))
              }
            />
          </label>
        ))}
        {error ? (
          <p role="alert" className="dn-state-alert">
            {error}
          </p>
        ) : null}
        <button disabled={busy}>
          {busy ? "Guardando…" : "Guardar PIN y continuar"}
        </button>
        {accountControls}
      </form>
    </main>
  );
}
