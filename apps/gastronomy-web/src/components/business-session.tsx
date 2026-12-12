import { createContext, useContext, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { GASTRONOMY_REGISTER_URL, GASTRONOMY_RECOVER_URL } from "@gastronomy/contracts";
import { confirmPosAction } from "@gastronomy/ui";
import { SignOut } from "@phosphor-icons/react";
import symbol from "../assets/brand/simbolo.png";
import wordmark from "../assets/brand/marca.png";
import { humanError } from "../lib";
import { licenseQueryKey, useLicenseStatus } from "../hooks/use-license-status";
import { AppState } from "./app-state";
import "./business-session.css";

export const ResetBusinessWorkspace = createContext<() => void>(() => {});

/** This gate mounts before the PIN, the local store queries and the POS routes. */
export function BusinessSessionGate({ children }: { children: ReactNode }) {
  const status = useLicenseStatus();
  const location = useLocation();
  if (status.isPending) return <AppState kind="loading" eyebrow="Cuenta del negocio" title="Abriendo el punto de venta" message="Comprobando la sesión en esta PC…" />;
  if (!status.data) return <AppState kind="error" eyebrow="Cuenta del negocio" title="No pudimos comprobar la sesión" message="Volvé a consultar el estado de esta PC para continuar." onRetry={() => status.refetch()} />;
  if (status.data.businessSession === "LEGACY" && status.data.state !== "DEVELOPMENT" && location.pathname === "/cuenta/ingresar") return <BusinessSignIn legacy />;
  if (status.data.businessSession === "SIGNED_IN" || status.data.businessSession === "LEGACY" || (!status.data.businessSession && status.data.state === "DEVELOPMENT")) return <>{children}</>;
  return <BusinessSignIn />;
}

function BusinessSignIn({ legacy = false }: { legacy?: boolean }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const pending = useRef(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    if (!email || !password) return;
    pending.current = true;
    setBusy(true);
    setError("");
    if (passwordInput.current) passwordInput.current.value = "";
    try {
      const status = await window.gastronomy.signInLicenseAccount({ email, password });
      if (status.businessSession !== "SIGNED_IN") throw new Error("No se pudo iniciar la sesión del negocio.");
      await client.cancelQueries({ queryKey: licenseQueryKey });
      navigate("/resumen", { replace: true });
      client.setQueryData(licenseQueryKey, status);
    } catch (reason) {
      setError(humanError(reason));
      passwordInput.current?.focus();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <main className="dn-business-access">
      <div className="dn-business-access__inner">
        <div className="dn-business-access__brand">
          <img src={symbol} width="46" height="46" alt="" />
          <img src={wordmark} width="150" alt="Delta Nube Gastronomía" />
        </div>
        <div className="dn-business-access__body">
          <section aria-label="Punto de venta">
            <p className="dn-business-access__eyebrow">Punto de venta</p>
            <p className="dn-business-access__headline">Tu negocio,<br /> <strong>en esta PC.</strong></p>
            <p className="dn-business-access__copy">Conectate a Internet para ingresar con la cuenta del portal. El programa la recuerda aunque cierres la ventana o reinicies el equipo.</p>
          </section>
          <form className="dn-business-access__card" onSubmit={submit} aria-labelledby="business-login-title" aria-busy={busy}>
            <p className="dn-business-access__eyebrow">Cuenta del negocio</p>
            <h1 id="business-login-title">Iniciar sesión</h1>
            <p>Ingresá con tu correo y contraseña, no con el PIN del personal.</p>
            <label>Correo de la cuenta<input type="email" name="email" autoComplete="username" maxLength={254} required readOnly={busy} /></label>
            <label>Contraseña de la cuenta<input ref={passwordInput} type="password" name="password" autoComplete="current-password" maxLength={128} required readOnly={busy} /></label>
            <a href={GASTRONOMY_RECOVER_URL} target="_blank" rel="noopener noreferrer">Recuperar contraseña</a>
            {error && <p className="dn-business-access__error" role="alert">{error}</p>}
            <button type="submit" disabled={busy}>{busy ? "Ingresando…" : "Iniciar sesión"}</button>
            <p className="dn-business-access__register">¿Primera vez en Delta Nube? <a href={GASTRONOMY_REGISTER_URL} target="_blank" rel="noopener noreferrer">Crear cuenta</a></p>
            {legacy && <Link to="/resumen" replace>Volver a mi negocio</Link>}
          </form>
        </div>
      </div>
    </main>
  );
}

export function BusinessSignOut({ compact = false }: { compact?: boolean }) {
  const status = useLicenseStatus();
  const client = useQueryClient();
  const resetWorkspace = useContext(ResetBusinessWorkspace);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (status.data?.businessSession === "LEGACY" && status.data.state !== "DEVELOPMENT") return <Link className="m-2 text-center text-xs font-semibold underline" to="/cuenta/ingresar">Vincular mi cuenta</Link>;
  if (status.data?.businessSession !== "SIGNED_IN") return null;
  async function signOut() {
    if (busy || !(await confirmPosAction({
      title: "Cerrar sesión del negocio", confirmLabel: "Cerrar sesión", cancelLabel: "Seguir en el programa",
      description: "Vas a necesitar tu correo, tu contraseña e Internet para volver a entrar. No se cierra la caja ni se borran las ventas guardadas. Se descartan los cambios sin guardar.",
      context: "Cuenta en esta PC", destructive: true,
    }))) return;
    setBusy(true);
    setError("");
    try {
      const next = await window.gastronomy.signOutLicenseAccount();
      client.setQueryData(licenseQueryKey, next);
      // A fresh router and query client discard business data even if an old
      // async read finishes late. No document navigation or unload prompt.
      resetWorkspace();
    } catch (reason) {
      setError(humanError(reason));
      setBusy(false);
    }
  }
  return <div className="px-2">
    <button type="button" disabled={busy} onClick={() => void signOut()} aria-label="Cerrar sesión" title="Cerrar sesión del negocio" className="flex min-h-9 w-full items-center justify-center gap-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100">
      <SignOut size={17} aria-hidden="true" />{!compact && <span>{busy ? "Cerrando…" : "Cerrar sesión"}</span>}
    </button>
    {error && <p role="alert" className="text-xs text-rose-800">{error}</p>}
  </div>;
}
