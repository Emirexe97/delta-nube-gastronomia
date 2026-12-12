import type { BootstrapDto } from "@gastronomy/contracts";
import {
  ArrowRight, CaretDown, CaretUp, Check, Globe, Printer, QrCode,
  SquaresFour, Storefront, UsersThree, type Icon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { canPrepareLocal, defaultLocalName, firstSalePlan, localSettingsPath } from "./first-sale-plan";
import "./first-sale-guide.css";

// Only presentation choices live here. Real progress always comes from the POS.
function usePreference(key: string) {
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(key) === "1"; } catch { return false; }
  });
  return [enabled, (value: boolean) => {
    setEnabled(value);
    try {
      if (value) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
    } catch { /* Preferences are optional even if renderer storage is unavailable. */ }
  }] as const;
}

const origin = { fromFirstSaleGuide: true };

function SetupLink({ to, icon: Icon, label, hint }: { to: string; icon: Icon; label: string; hint: string }) {
  return <Link className="setup-link focus-ring" to={to} state={origin}>
    <Icon size={18} aria-hidden="true" />
    <span><strong>{label}</strong><small>{hint}</small></span>
    <ArrowRight aria-hidden="true" size={14} />
  </Link>;
}

function OtherSettings({ data, showLocal }: { data: BootstrapDto; showLocal: boolean }) {
  const { permissions } = data.currentUser;
  const can = (permission: string) => permissions.includes("*") || permissions.includes(permission);
  const dining = data.settings.modules.diningRoom;
  return <details className="setup-options">
    <summary className="focus-ring">Otros ajustes del local <CaretDown size={14} aria-hidden="true" /></summary>
    <nav className="setup-links" aria-label="Otros ajustes del local">
      {showLocal && <SetupLink to={localSettingsPath} icon={Storefront} label="Nombre y modalidades" hint="Nombre visible y formas de venta" />}
      <SetupLink to="/configuracion#settings-printing" icon={Printer} label="Configurar o probar impresora" hint="Comandas y cuentas de clientes" />
      {dining && can("tables.manage") && <SetupLink to="/salon" icon={SquaresFour} label="Mesas y sectores" hint="Organizá el plano del salón" />}
      {can("users.manage") && <SetupLink to="/usuarios" icon={UsersThree} label="Usuarios y permisos" hint="Personal, roles y PIN" />}
      {dining && <SetupLink to="/configuracion#settings-waiter" icon={QrCode} label="Modo Mozo" hint="Vinculá los celulares del equipo" />}
      <SetupLink to="/configuracion#settings-website" icon={Globe} label="Página web" hint="Carta digital y pedidos en línea" />
    </nav>
    <p className="setup-hint">Son opcionales. Podés volver a estas secciones después de la primera venta.</p>
  </details>;
}

export function FirstSaleGuide({ data, businessName, scope }: {
  data: BootstrapDto; businessName?: string | null; scope: string;
}) {
  const key = "gastronomy.setup.v1." + scope;
  const [collapsed, setCollapsed] = usePreference(key + ".collapsed");
  const [accepted, setAccepted] = usePreference(key + ".defaults");
  if (!canPrepareLocal(data)) return null;

  const { action, milestones, methods } = firstSalePlan(data, accepted);
  const configured = data.settings.businessName?.trim();
  const name = configured && (configured !== defaultLocalName || accepted) ? configured : businessName?.trim() || configured;
  const done = milestones.filter(step => step.done).length;

  return (
    <section aria-labelledby="first-sale-guide-title" className="first-sale-guide" data-collapsed={collapsed}>
      <div className="setup-head">
        <div className="setup-identity">
          <Storefront size={21} aria-hidden="true" />
          <h2 id="first-sale-guide-title">Preparar mi local</h2>
          {name && <span className="setup-name" title={name}>{name}</span>}
        </div>
        <span className="setup-count" role="progressbar" aria-label="Pasos completados para la primera venta"
          aria-valuenow={done} aria-valuemin={0} aria-valuemax={milestones.length}>
          {done} de {milestones.length} pasos
        </span>
        <button type="button" className="setup-toggle focus-ring" onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed} aria-controls="setup-steps">
          {collapsed ? <>Continuar configuración <CaretDown size={14} aria-hidden="true" /></>
            : <>Seguir más tarde <CaretUp size={14} aria-hidden="true" /></>}
        </button>
      </div>
      <div id="setup-steps" hidden={collapsed}>
        <ol className="setup-track" aria-label="Camino a la primera venta">
          {milestones.map((step, index) => <li key={step.id} data-done={step.done} aria-current={step.id === action.stage ? "step" : undefined}>
            <span aria-hidden="true">{step.done ? <Check size={12} weight="bold" /> : index + 1}</span>
            {step.label}{step.done && <span className="sr-only"> completado</span>}
          </li>)}
        </ol>
        <div className="setup-next">
          <div>
            <strong>{action.href ? "Próximo paso" : action.title}</strong>
            <p>{action.detail}</p>
          </div>
          <div className="setup-actions">
            {action.href && <Link to={action.href} state={origin} className="setup-cta focus-ring">
              {action.title} <ArrowRight size={16} weight="bold" aria-hidden="true" />
            </Link>}
            {action.acceptDefaults && <button type="button" className="setup-defaults focus-ring"
              onClick={() => setAccepted(true)}>Usar valores actuales</button>}
          </div>
        </div>
        <div className="setup-footer">
          <OtherSettings data={data} showLocal={action.href !== localSettingsPath} />
          {methods.length > 0 && <p className="setup-methods"><strong>Medios de pago activos:</strong> {methods.map(method => method.name).join(" · ")}</p>}
        </div>
      </div>
    </section>
  );
}
