import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import type {
  AppSettingsDto,
  BootstrapDto,
  PrinterDeviceDto,
  PrinterPaperWidth,
  PrinterProfileDto,
} from "@gastronomy/contracts";
import {
  KITCHEN_PRODUCT_FONT_PERCENTS,
  KITCHEN_TOP_SPACINGS_MM,
  PRINTER_PAPER_PRESETS,
  getPrinterPaperPreset,
} from "@gastronomy/contracts";
import {
  ArrowClockwise,
  BookOpen, CheckCircle, Circle, FloppyDisk, Globe, QrCode, ShieldCheck, Storefront,
  Database,
  GearSix,
  Printer,
  SlidersHorizontal,
  TextT,
} from "@phosphor-icons/react";
import {
  Button,
  Card,
  Field,
  HelpTip,
  Input,
  Select,
  Textarea,
  cn,
} from "@gastronomy/ui";
import { useApiMutation } from "../api";
import { humanError } from "../lib";
import { useLocation, useNavigate } from "react-router-dom";
import { LicensePanel } from "../components/license-panel";
import { AppUpdatePanel } from "../components/app-update-panel";
import { WaiterDeskPanel } from "../components/waiter-desk-panel";
import { WebSitePanel } from "../components/web-site-panel";
import { TutorialSettingsPanel } from "../components/user-tutorial";
import { AutomaticBackupsPanel } from "../components/automatic-backups-panel";
import { BackupInspectionResult, BackupRecoveryGuide, useBackupInspection } from "../components/backup-inspection";
import { WorkspaceTabs } from "../components/workspace-tabs";

import { defaultLocalName } from "../components/first-sale-plan";
import "./settings-workspace.css";
import { QrSettingsCard } from "../components/qr-settings";
import { FiscalSettingsCard } from "../components/fiscal-preview";

const SETTINGS_SECTIONS = [
  ["settings-general", "General", GearSix],
  ["settings-printing", "Impresión", Printer],
  ["settings-waiter", "Modo Mozo", QrCode],
  ["settings-print-texts", "Textos", TextT],
  ["settings-backup", "Copias de seguridad", Database],
  ["settings-license", "Licencia", ShieldCheck],
  ["settings-website", "Página web", Globe],
  ["settings-updates", "Actualizaciones", ArrowClockwise],
  ["settings-tutorial", "Tutorial", BookOpen],
] as const;
const ACCOUNT_SECTIONS = SETTINGS_SECTIONS.filter(([id]) => id !== "settings-license");
const MODULE_OPTIONS = [
  ["diningRoom", "Salón y mesas"],
  ["takeaway", "Para retirar"],
  ["delivery", "Envíos"],
  ["modifiers", "Modificadores y extras"],
  ["discounts", "Descuentos"],
  ["advancedStatuses", "Estados avanzados"],
] as const;

export function SettingsPage({ data, hasBusinessAccount = false, preparingLocal = false, suggestedBusinessName, preUpdateBackupAt }: {
  data: BootstrapDto; hasBusinessAccount?: boolean; preparingLocal?: boolean; suggestedBusinessName?: string | null; preUpdateBackupAt?: string;
}) {
  const sections = hasBusinessAccount ? ACCOUNT_SECTIONS : SETTINGS_SECTIONS;
  const location = useLocation();
  const navigate = useNavigate();
  const pageRef = useRef<HTMLDivElement>(null);
  const [settings, setSettings] = useState<AppSettingsDto>(data.settings);
  const [message, setMessage] = useState<string | null>(null);
  const [restorePin, setRestorePin] = useState("");
  const inspection = useBackupInspection();
  const [requestRestore, setRequestRestore] = useState<false | "file" | "update">(false);
  const cashOpen = Boolean(data.cashSession);
  useEffect(() => {
    if (cashOpen) {
      setRestorePin("");
      setRequestRestore(false);
    }
  }, [cashOpen]);
  const [activeSection, setActiveSection] = useState(() => {
    const section = location.hash.slice(1);
    return sections.some(([id]) => id === section)
      ? section
      : "settings-general";
  });
  const [visitedSections, setVisitedSections] = useState<Set<string>>(
    () => new Set([activeSection]),
  );
  const settingsAtLastRender = useRef(data.settings);
  const submittedSettings = useRef<AppSettingsDto | null>(null);
  // Bootstrap refreshes can happen while a form is dirty. Only adopt refreshed
  // server state when the user hasn't diverged from the previous baseline.
  useEffect(() => {
    if (
      JSON.stringify(settings) === JSON.stringify(settingsAtLastRender.current)
    ) {
      setSettings(data.settings);
    }
    settingsAtLastRender.current = data.settings;
  }, [data.settings, settings]);
  useEffect(() => {
    const requested = location.hash.slice(1);
    const section = sections.some(([id]) => id === requested) ? requested : "settings-general";
    setActiveSection(section);
    setVisitedSections((current) => current.has(section) ? current : new Set(current).add(section));
  }, [location.hash, sections]);
  useEffect(() => {
    // Hash-only changes keep the previous panel's scroll position in the app shell.
    pageRef.current?.scrollIntoView({ block: "start" });
  }, [activeSection]);
  const selectSection = (id: string) => {
    setActiveSection(id);
    setVisitedSections((current) => new Set(current).add(id));
    if (location.hash !== `#${id}`) {
      navigate(
        { pathname: location.pathname, search: location.search, hash: `#${id}` },
        { state: location.state, replace: true },
      );
    }
  };
  const mutation = useApiMutation(
    // The mutation helper attaches a request key to its variables. Keep request
    // metadata outside the preferences document that is persisted and audited.
    ({ preferences }: { preferences: AppSettingsDto }) =>
      window.gastronomy.saveSettings(preferences),
    {
      onSuccess: (saved) => {
        setSettings((current) => current === submittedSettings.current ? saved : current);
        settingsAtLastRender.current = saved;
        setMessage("Configuración guardada.");
      },
      onError: (value) => setMessage(humanError(value)),
    },
  );
  const backup = useApiMutation(() => window.gastronomy.createBackup(), {
    onSuccess: (value) =>
      setMessage(
        value.path ? `Copia creada: ${value.path.split(/[\\/]/).pop()}` : "Copia cancelada.",
      ),
    onError: (value) => setMessage(humanError(value)),
  });
  const restore = useApiMutation(() => window.gastronomy.restoreBackup(restorePin, requestRestore === "update" ? "BEFORE_UPDATE" : undefined), {
    onSuccess: (value) => {
      setRestorePin("");
      setRequestRestore(false);
      setMessage(
        value.restored
          ? "Copia restaurada."
          : "Restauración cancelada.",
      );
      // The restored database can require first-run admin PIN setup. Reboot
      // the renderer so App re-reads that state before allowing any operation.
      if (value.restored) window.setTimeout(() => window.location.reload(), 0);
    },
    onError: (value) => {
      setRestorePin("");
      setRequestRestore(false);
      setMessage(humanError(value));
    },
  });
  const toggleModule = (key: keyof AppSettingsDto["modules"]) =>
    setSettings((current) => ({
      ...current,
      modules: { ...current.modules, [key]: !current.modules[key] },
    }));
  const hasUnsavedSettings =
    JSON.stringify(settings) !== JSON.stringify(data.settings);
  return (
    <div
      ref={pageRef}
      data-navigation-dirty={hasUnsavedSettings ? "true" : undefined}
      data-enter-navigation
      className="cfg-page panel-enter"
    >
      <header className="cfg-head">
        <div className="cfg-title">
          <h2>Configuración de Gastronomía</h2>
          <HelpTip label="Ayuda de configuración">Podés tener una caja abierta a la vez. Ocultar un módulo no elimina sus datos.</HelpTip>
        </div>
        {(["settings-general", "settings-printing", "settings-print-texts"].includes(activeSection) || hasUnsavedSettings) && <div className="cfg-savebox">
          <span className="cfg-state" data-dirty={hasUnsavedSettings} role="status">{hasUnsavedSettings ? <Circle weight="fill" size={8} aria-hidden="true"/> : <CheckCircle size={15} aria-hidden="true"/>}{hasUnsavedSettings ? "Cambios sin guardar" : "Sin cambios pendientes"}</span>
          <button type="button" className="cfg-save" disabled={!hasUnsavedSettings || mutation.isPending} onClick={()=>{submittedSettings.current=settings;mutation.mutate({preferences: settings});}}>
            <FloppyDisk size={16} aria-hidden="true"/>{mutation.isPending ? "Guardando…" : "Guardar configuración"}
          </button>
        </div>}
        <WorkspaceTabs
          label="Secciones de configuración"
          tabs={sections}
          active={activeSection}
          onSelect={selectSection}
        />
      </header>
      {message && (message !== "Configuración guardada." || !hasUnsavedSettings) && (
        <p role="status" aria-live="polite" className="cfg-message">
          {message}
        </p>
      )}
      <div className="cfg-body">
      <div
        id="panel-settings-tutorial"
        role="tabpanel"
        aria-labelledby="tab-settings-tutorial"
        hidden={activeSection !== "settings-tutorial"}
      >
        {visitedSections.has("settings-tutorial") ? (
          <TutorialSettingsPanel />
        ) : null}
      </div>
      <div id="panel-settings-general" role="tabpanel" aria-labelledby="tab-settings-general" hidden={activeSection !== "settings-general"} className="cfg-general">
      {typeof window !== "undefined" && window.gastronomy?.qrPanel && <QrSettingsCard mode={data.qrMode}/>}
      {typeof window !== "undefined" && window.gastronomy?.getFiscalProfile && <FiscalSettingsCard enabled={!!data.fiscalPreviewEnabled}/>}
      <section id="settings-general" className="cfg-overview">
        <Card className="cfg-tile cfg-business">
          <div className="cfg-tile-head cfg-business-head"><h3>Datos generales</h3><span className="cfg-tile-icon"><Storefront size={21} aria-hidden="true"/></span></div>
          <div className="cfg-fields">
            <div>
            <Field label="Nombre visible">
              <Input
                value={settings.businessName}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    businessName: event.target.value,
                  }))
                }
              />
            </Field>
              {preparingLocal && settings.businessName === defaultLocalName && suggestedBusinessName?.trim() && suggestedBusinessName !== settings.businessName && (
                <button type="button" className="mt-1 text-left text-xs font-semibold underline"
                  onClick={() => setSettings((current) => ({ ...current, businessName: suggestedBusinessName.trim() }))}>
                  Usar el nombre de mi cuenta: {suggestedBusinessName}
                </button>
              )}
            </div>
            <div className="cfg-halves"><p className="cfg-mini-title">Pizzas mitad y mitad</p>
            <label className="cfg-halves-toggle">
              <input
                type="checkbox"
                checked={settings.halfAndHalfEnabled ?? true}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    halfAndHalfEnabled: event.target.checked,
                  }))
                }
                className="h-4 w-4 accent-brand-600"
              />
              Habilitar mitad y mitad
            </label>
            <Field label="Precio mitad y mitad">
              <Select
                value={settings.halfAndHalfPricingMode}
                disabled={settings.halfAndHalfEnabled === false}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    halfAndHalfPricingMode: event.target
                      .value as AppSettingsDto["halfAndHalfPricingMode"],
                  }))
                }
              >
                <option value="HALF_PLUS_HALF">50% + 50%</option>
                <option value="MOST_EXPENSIVE">Variedad más cara</option>
              </Select>
            </Field>
            </div>
          </div>
        </Card>
        <Card className="cfg-tile cfg-modules">
          <div className="cfg-tile-head"><h3>Módulos visibles</h3><span className="cfg-count">{MODULE_OPTIONS.filter(([key]) => settings.modules[key]).length} de {MODULE_OPTIONS.length}</span></div>
          <div className="cfg-module-list">
            {MODULE_OPTIONS.map(([key, label]) => (
              <label
                key={key}
                className="cfg-module-row"
              >
                <div>
                  <p className="cfg-module-name">
                    {label}
                  </p>
                  {!settings.modules[key] && <p className="cfg-module-status">Oculto</p>}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.modules[key]}
                  aria-label={`${label}: ${settings.modules[key] ? "visible" : "oculto"}`}
                  onClick={() => toggleModule(key)}
                  className={`relative h-6 w-11 rounded-full transition ${settings.modules[key] ? "bg-brand-600" : "bg-slate-200"}`}
                >
                  <span
                    className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition ${settings.modules[key] ? "left-6" : "left-1"}`}
                  />
                </button>
              </label>
            ))}
          </div>
        </Card>
      </section>
      <Card className="cfg-tile cfg-ops">
        <div className="cfg-tile-head"><h3>Opciones operativas</h3><SlidersHorizontal size={20} aria-hidden="true"/></div>
        <div className="cfg-ops-grid">
          {(
            [
              ["stockEnabled", "Control de stock"],
              ["touchProductPanelEnabled", "Panel táctil de productos"],
              ["deliverySettlementEnabled", "Liquidación de repartidores"],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center gap-3 rounded-lg border border-slate-100 p-3 text-xs font-semibold text-slate-600"
            >
              <input
                type="checkbox"
                checked={settings[key]}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    [key]: event.target.checked,
                  }))
                }
                className="h-4 w-4 accent-brand-600"
              />
              {label}
            </label>
          ))}
        </div>
        <div className="cfg-delivery">
        <div className="flex items-center gap-1">
          <p className="cfg-mini-title">Cobro y liquidación del envío</p>
          <HelpTip label="Sobre el cobro del envío">
            Al activar esta opción también habilitás la liquidación de repartidores.
            Cada pedido conserva la opción vigente al recibir el primer pago.
          </HelpTip>
        </div>
        <label className="cfg-delivery-check">
          <input
            type="checkbox"
            checked={settings.deliveryFeeBelongsToDriver ?? true}
            onChange={(event) =>
              setSettings((current) => ({
                ...current,
                deliveryFeeBelongsToDriver: event.target.checked,
                deliverySettlementEnabled: event.target.checked
                  ? true
                  : current.deliverySettlementEnabled,
              }))
            }
            className="mt-0.5 h-4 w-4 accent-brand-600"
          />
          <span>
            <span className="block">
              El cobro del envío corresponde al repartidor
            </span>
            <span className="mt-1 block font-normal text-slate-600">
              {(settings.deliveryFeeBelongsToDriver ?? true)
                ? "Los pagos al repartidor se descuentan de caja."
                : "El importe del envío queda para el negocio."}
            </span>
          </span>
        </label>
        {settings.deliverySettlementEnabled &&
        (settings.deliveryFeeBelongsToDriver ?? true) ? (
          <div className="mt-4 rounded-xl border border-sky-100 bg-sky-50/50 p-3.5 space-y-2">
            <label className="text-xs font-bold text-slate-800">
              Modalidad de pago a repartidores
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label
                className={cn(
                  "flex items-start gap-2.5 rounded-lg border p-2.5 text-xs font-medium cursor-pointer transition",
                  (settings.deliveryDriverPaymentMode ?? "ACCUMULATED") ===
                    "ACCUMULATED"
                    ? "border-brand-500 bg-white shadow-sm text-slate-900"
                    : "border-slate-200 bg-white/50 text-slate-600 hover:bg-white",
                )}
              >
                <input
                  type="radio"
                  name="deliveryDriverPaymentMode"
                  value="ACCUMULATED"
                  checked={
                    (settings.deliveryDriverPaymentMode ?? "ACCUMULATED") ===
                    "ACCUMULATED"
                  }
                  onChange={() =>
                    setSettings((current) => ({
                      ...current,
                      deliveryDriverPaymentMode: "ACCUMULATED",
                    }))
                  }
                  className="mt-0.5 h-3.5 w-3.5 accent-brand-600"
                />
                <div>
                  <span className="font-bold block">
                    Acumular en Repartidores
                  </span>
                  <span className="text-xs text-slate-600">
                    Liquidá los envíos juntos al final del turno.
                  </span>
                </div>
              </label>
              <label
                className={cn(
                  "flex items-start gap-2.5 rounded-lg border p-2.5 text-xs font-medium cursor-pointer transition",
                  settings.deliveryDriverPaymentMode === "ON_ORDER_PAYMENT"
                    ? "border-brand-500 bg-white shadow-sm text-slate-900"
                    : "border-slate-200 bg-white/50 text-slate-600 hover:bg-white",
                )}
              >
                <input
                  type="radio"
                  name="deliveryDriverPaymentMode"
                  value="ON_ORDER_PAYMENT"
                  checked={
                    settings.deliveryDriverPaymentMode === "ON_ORDER_PAYMENT"
                  }
                  onChange={() =>
                    setSettings((current) => ({
                      ...current,
                      deliveryDriverPaymentMode: "ON_ORDER_PAYMENT",
                    }))
                  }
                  className="mt-0.5 h-3.5 w-3.5 accent-brand-600"
                />
                <div>
                  <span className="font-bold block">
                    Pagar al cobrar pedido
                  </span>
                  <span className="text-xs text-slate-600">
                    Al cobrar o entregar, se propone pagar el envío y registrar el egreso en el momento.
                  </span>
                </div>
              </label>
            </div>
          </div>
        ) : null}
        </div>
      </Card>
      </div>
      <div id="panel-settings-printing" role="tabpanel" aria-labelledby="tab-settings-printing" hidden={activeSection !== "settings-printing"}>
      {visitedSections.has("settings-printing") ? <PrintingSettingsCard
        settings={settings}
        onChange={setSettings}
        onMessage={setMessage}
      /> : null}
      </div>
      <div id="panel-settings-print-texts" role="tabpanel" aria-labelledby="tab-settings-print-texts" hidden={activeSection !== "settings-print-texts"}>
      {visitedSections.has("settings-print-texts") ? <PrintTextSettingsCard settings={settings} onChange={setSettings} /> : null}
      </div>
      {!hasBusinessAccount && <div id="panel-settings-license" role="tabpanel" aria-labelledby="tab-settings-license" hidden={activeSection !== "settings-license"}>
      {visitedSections.has("settings-license") ? <LicensePanel preparingLocal={preparingLocal} /> : null}
      </div>}
      <div id="panel-settings-waiter" role="tabpanel" aria-labelledby="tab-settings-waiter" hidden={activeSection !== "settings-waiter"}>
      {visitedSections.has("settings-waiter") ? <WaiterDeskPanel data={data} active={activeSection === "settings-waiter"} /> : null}
      </div>
      <div id="panel-settings-website" role="tabpanel" aria-labelledby="tab-settings-website" hidden={activeSection !== "settings-website"}>
      {visitedSections.has("settings-website") ? <WebSitePanel products={data.products} /> : null}
      </div>
      <div id="panel-settings-updates" role="tabpanel" aria-labelledby="tab-settings-updates" hidden={activeSection !== "settings-updates"}>
      {visitedSections.has("settings-updates") ? <AppUpdatePanel /> : null}
      </div>
      <div id="panel-settings-backup" role="tabpanel" aria-labelledby="tab-settings-backup" hidden={activeSection !== "settings-backup"}>
      {visitedSections.has("settings-backup") ? <>
      <Card id="settings-backup" className="p-4">
        <SectionTitle
          icon={Database}
          title="Copias de seguridad y restauración"
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => { inspection.reset(); backup.mutate(); }}
            disabled={backup.isPending || restore.isPending || inspection.busy}
          >
            <Database />
            Crear copia local
          </Button>
          {inspection.available && (
            <Button
              variant="secondary"
              onClick={() => { setRestorePin(""); setRequestRestore(false); void inspection.check(); }}
              disabled={backup.isPending || restore.isPending || inspection.busy}
            >
              <ShieldCheck />
              {inspection.busy ? "Verificando…" : "Verificar sin restaurar"}
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => { inspection.reset(); setRestorePin(""); setRequestRestore("file"); }}
            disabled={cashOpen || backup.isPending || restore.isPending || inspection.busy}
            aria-describedby={cashOpen ? "restore-closed-shift" : undefined}
          >
            <ArrowClockwise />
            Restaurar copia
          </Button>
          {preUpdateBackupAt && (
            <Button
              variant="secondary"
              onClick={() => { inspection.reset(); setRestorePin(""); setRequestRestore("update"); }}
              disabled={cashOpen || backup.isPending || restore.isPending || inspection.busy}
              aria-describedby={cashOpen ? "restore-closed-shift" : undefined}
            >
              Usar copia previa a la actualización
            </Button>
          )}
        </div>
        <BackupInspectionResult result={inspection.result} />
        {cashOpen ? (
          <p id="restore-closed-shift" className="mt-3 text-sm text-slate-600">
            Cerrá la caja para restaurar. Podés crear una copia con el turno abierto.
          </p>
        ) : requestRestore ? <div className="mt-3 max-w-xs space-y-2">
          {requestRestore === "update" && preUpdateBackupAt && (
            <p className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-950">
              Copia del {new Date(preUpdateBackupAt).toLocaleString("es-AR", { hourCycle: "h23", dateStyle: "short", timeStyle: "short" })}. Restaurar reemplaza los datos actuales, incluidas las ventas posteriores. Antes guardaremos una copia para poder volver atrás.
            </p>
          )}
          <Field label="PIN de administrador para restaurar">
            <Input id="restore-admin-pin" type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={restorePin} onChange={(event) => setRestorePin(event.target.value.replace(/\D/g, "").slice(0, 8))} />
          </Field>
          {requestRestore === "file" && <p className="text-xs text-amber-900">Restaurar una copia reemplaza los datos actuales, incluidas las ventas posteriores.</p>}
          <div className="flex gap-2">
            <Button onClick={() => restore.mutate()} disabled={!/^\d{4,8}$/.test(restorePin) || restore.isPending || backup.isPending}>Continuar</Button>
            <Button variant="secondary" onClick={() => { setRestorePin(""); setRequestRestore(false); }} disabled={restore.isPending}>Cancelar</Button>
          </div>
        </div> : null}
        {inspection.available && <BackupRecoveryGuide />}
      </Card>
      <AutomaticBackupsPanel />
      </> : null}
      </div>
      </div>
    </div>
  );
}

function PrintingSettingsCard({
  settings,
  onChange,
  onMessage,
}: {
  settings: AppSettingsDto;
  onChange(value: AppSettingsDto): void;
  onMessage(value: string): void;
}) {
  const [scan, rescan] = useState(0);
  const [printers, setPrinters] = useState<PrinterDeviceDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [printerScanError, setPrinterScanError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPrinterScanError(null);
    window.gastronomy
      .listPrinters()
      .then((rows) => {
        if (!cancelled) setPrinters(rows);
      })
      .catch((error) => {
        if (!cancelled) {
          setPrinters([]);
          setPrinterScanError(humanError(error));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scan]);
  const updatePrinting = (patch: Partial<AppSettingsDto["printing"]>) =>
    onChange({ ...settings, printing: { ...settings.printing, ...patch } });
  const updateProfile = (key: "kitchen" | "bill", profile: PrinterProfileDto) =>
    updatePrinting({ [key]: profile });
  const template = settings.printing.receiptTemplate;
  const updateTemplate = (patch: Partial<typeof template>) =>
    updatePrinting({ receiptTemplate: { ...template, ...patch } });
  // A test print uses the previewed form, but must never save/reset its unsaved choices.
  const test = useMutation({
    mutationFn: (kind: "KITCHEN_ORDER" | "CUSTOMER_BILL") => window.gastronomy.testPrinter({ kind, settings }),
    onSuccess: (result) => onMessage(result.message),
    onError: (error) => onMessage(humanError(error)),
  });
  return (
      <Card id="settings-printing" className="p-4">
      <div className="flex items-start justify-between gap-3">
        <SectionTitle
          icon={Printer}
          title="Impresión"
        />
        <HelpTip label="Cómo se imprimen las comandas">
          Los pedidos del mozo salen por una sola impresora de cocina. Desde el pedido
          podés imprimir la comanda completa, sólo los agregados o una copia.
          El corte del papel depende de la impresora y su controlador.
        </HelpTip>
      </div>
      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3" aria-busy={loading}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-sm text-slate-800">Impresoras del equipo</strong>
          <Button data-testid="refresh-printers" variant="secondary" disabled={loading} onClick={() => rescan(n => n + 1)}>
            <ArrowClockwise size={16} /> {loading ? "Buscando impresoras…" : "Actualizar impresoras"}
          </Button>
        </div>
        {printerScanError && <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">
          No se pudieron consultar las impresoras: {printerScanError}
        </p>}
        {!loading && !printerScanError && !printers.length && <p role="status" className="mt-2 text-xs text-amber-800">
          No se encontraron impresoras instaladas. Podés volver a consultar sin perder los cambios pendientes.
        </p>}
        {printers.length > 0 && <ul aria-label="Estado de impresoras detectadas" className="mt-2 flex max-h-28 flex-wrap gap-2 overflow-y-auto text-xs text-slate-700">
          {printers.map(printer => <li key={printer.name} className={cn("rounded-lg border px-3 py-2 break-all",
            printer.problem ? "border-amber-200 bg-amber-50 text-amber-900" : "border-slate-200 bg-white")}>
            <strong>{printer.displayName}</strong>{printer.isDefault ? " · Predeterminada" : ""}
            {printer.problem && <span className="font-semibold"> · {printer.problem}</span>}
          </li>)}
        </ul>}
        <p className="mt-2 text-xs leading-5 text-slate-600">Podés imprimir una prueba sin guardar los cambios.</p>
      </div>
      <div className="mt-4 grid gap-4">
        <Field
          label="Nombre de la terminal"
          hint="Identifica esta caja en tickets y pruebas."
        >
          <Input
            value={settings.printing.terminalLabel}
            onChange={(event) =>
              updatePrinting({ terminalLabel: event.target.value })
            }
          />
        </Field>
        <div className="cfg-printer-profiles">
          <PrinterProfileEditor
            title="Comanda de cocina"
            profile={settings.printing.kitchen}
            printers={printers}
            loading={loading}
            requireExplicitDevice
            onChange={(profile) => updateProfile("kitchen", profile)}
            onTest={() => test.mutate("KITCHEN_ORDER")}
            testing={test.isPending}
          >
            <div role="group" aria-label="Formato de comanda" className="mt-3 grid gap-3 border-t border-brand-100 pt-3 sm:grid-cols-2">
              <Field label="Letra de los productos" hint="Aumenta el tamaño de los nombres y las cantidades sólo en cocina.">
                <Select
                  value={template.kitchenProductFontPercent ?? 100}
                  onChange={(event) => updateTemplate({ kitchenProductFontPercent: Number(event.target.value) })}
                >
                  {KITCHEN_PRODUCT_FONT_PERCENTS.map((percent) => (
                    <option key={percent} value={percent}>
                      {percent === 100 ? "Normal (100 %)" : `${percent} %`}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Espacio superior">
                <Select
                  value={template.kitchenTopSpacingMm ?? 0}
                  onChange={(event) => updateTemplate({ kitchenTopSpacingMm: Number(event.target.value) })}
                >
                  {KITCHEN_TOP_SPACINGS_MM.map((mm) => (
                    <option key={mm} value={mm}>
                      {mm === 0 ? "Sin espacio extra" : `${(mm / 10).toLocaleString("es-AR")} cm`}
                    </option>
                  ))}
                </Select>
              </Field>
              <p className="text-xs leading-5 text-slate-600 sm:col-span-2">
                Si el comandero tapa el encabezado, probá con 3 cm de espacio en blanco antes del primer texto.
              </p>
            </div>
          </PrinterProfileEditor>
          <PrinterProfileEditor
            title="Cuenta del cliente"
            profile={settings.printing.bill}
            printers={printers}
            loading={loading}
            onChange={(profile) => updateProfile("bill", profile)}
            onTest={() => test.mutate("CUSTOMER_BILL")}
            testing={test.isPending}
          />
        </div>
      </div>
    </Card>
  );
}

function PrintTextSettingsCard({
  settings,
  onChange,
}: {
  settings: AppSettingsDto;
  onChange(value: AppSettingsDto): void;
}) {
  const template = settings.printing.receiptTemplate;
  const updateTemplate = (patch: Partial<typeof template>) =>
    onChange({
      ...settings,
      printing: {
        ...settings.printing,
        receiptTemplate: { ...template, ...patch },
      },
    });
  return (
    <Card id="settings-print-texts" className="p-4">
      <SectionTitle
        icon={TextT}
        title="Textos de impresión"
      />
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <section
          aria-label="Textos de comanda"
          className="rounded-xl border border-brand-100 bg-brand-50/30 p-3"
        >
          <h4 className="text-xs font-extrabold text-slate-800">
            Comanda de cocina
          </h4>
          <div className="mt-3 grid gap-3">
            <Field label="Encabezado de comanda">
              <Input
                maxLength={120}
                value={template.kitchenHeader}
                onChange={(event) =>
                  updateTemplate({ kitchenHeader: event.target.value })
                }
                placeholder="COMANDA"
              />
            </Field>
            <Field label="Pie de comanda">
              <Textarea
                maxLength={500}
                rows={3}
                value={template.kitchenFooter}
                onChange={(event) =>
                  updateTemplate({ kitchenFooter: event.target.value })
                }
                placeholder="Opcional"
              />
            </Field>
          </div>
        </section>
        <section
          aria-label="Textos de cuenta"
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
        >
          <h4 className="text-xs font-extrabold text-slate-800">
            Cuenta del cliente
          </h4>
          <div className="mt-3 grid gap-3">
            <Field label="Encabezado de cuenta">
              <Input
                maxLength={120}
                value={template.title}
                onChange={(event) =>
                  updateTemplate({ title: event.target.value })
                }
              />
            </Field>
            <Field label="Subtítulo de cuenta">
              <Input
                maxLength={160}
                value={template.subtitle}
                onChange={(event) =>
                  updateTemplate({ subtitle: event.target.value })
                }
                placeholder="Opcional"
              />
            </Field>
            <Field label="Pie de cuenta">
              <Textarea
                maxLength={500}
                rows={3}
                value={template.footer}
                onChange={(event) =>
                  updateTemplate({ footer: event.target.value })
                }
              />
            </Field>
            <Field label="Leyenda no fiscal">
              <Input
                maxLength={160}
                value={template.nonFiscalLegend}
                onChange={(event) =>
                  updateTemplate({ nonFiscalLegend: event.target.value })
                }
              />
            </Field>
          </div>
        </section>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {(
          [
            ["showOrderNumber", "Número de pedido"],
            ["showDate", "Fecha y hora"],
            ["showTable", "Mesa / modalidad"],
            ["showWaiter", "Mozo"],
            ["showCustomer", "Cliente y dirección"],
            ["showItemQuantity", "Cantidades"],
            ["showItemUnitPrice", "Precio unitario"],
            ["showItemTotal", "Total por línea"],
            ["showPaymentSummary", "Resumen de pagos"],
          ] as const
        ).map(([key, label]) => (
          <label
            key={key}
            className="flex items-center gap-2 rounded-lg border border-slate-100 bg-white px-3 py-2 text-xs font-semibold text-slate-600"
          >
            <input
              type="checkbox"
              checked={template[key]}
              onChange={(event) =>
                updateTemplate({ [key]: event.target.checked })
              }
              className="h-4 w-4 accent-brand-600"
            />
            {label}
          </label>
        ))}
      </div>
      <p className="mt-3 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
        La hora operativa se imprime como <strong>Hora de entrega</strong> tanto
        en la comanda como en la cuenta.
      </p>
    </Card>
  );
}

function PrinterProfileEditor({
  title,
  profile,
  printers,
  loading,
  onChange,
  onTest,
  testing,
  children,
  requireExplicitDevice = false,
}: {
  title: string;
  profile: PrinterProfileDto;
  printers: PrinterDeviceDto[];
  loading: boolean;
  onChange(value: PrinterProfileDto): void;
  onTest(): void;
  testing: boolean;
  children?: ReactNode;
  requireExplicitDevice?: boolean;
}) {
  const isMacOS = typeof navigator !== "undefined" && /^Mac/i.test(navigator.platform);
  const isAutoPaper = profile.autoPaper === true;
  const hasExplicitDevice = Boolean(profile.deviceName.trim());
  const selectedPrinter = hasExplicitDevice
    ? printers.find((printer) => printer.name === profile.deviceName)
    : printers.find((printer) => printer.isDefault);
  const detectedPaperWidth = selectedPrinter?.detectedPaperWidth ?? null;
  const selectedDeviceMissing = hasExplicitDevice && !selectedPrinter;
  const paperPreset = getPrinterPaperPreset(profile.paperWidth);
  const detectedPreset = detectedPaperWidth ? getPrinterPaperPreset(detectedPaperWidth) : null;
  const isSheet = ((isAutoPaper && detectedPreset) || paperPreset).kind === "sheet";
  const detectedSheetForEscPos = isAutoPaper && profile.mode === "ESC_POS" && detectedPreset?.kind === "sheet";
  const supportsEscPos = profile.mode === "ESC_POS" || (isMacOS && !isSheet && paperPreset.kind === "roll");
  const needsExplicitDevice = profile.mode === "ESC_POS";
  const update = <K extends keyof PrinterProfileDto>(
    key: K,
    value: PrinterProfileDto[K],
  ) => onChange({ ...profile, [key]: value });
  return (
    <section
      aria-label={title}
      className="min-w-0 rounded-xl border border-brand-100 bg-brand-50/30 p-3 [overflow-wrap:anywhere]"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-extrabold text-slate-800">{title}</h4>
        <Button
          variant="secondary"
          className="h-8"
          onClick={onTest}
          disabled={testing || detectedSheetForEscPos || (needsExplicitDevice && !profile.deviceName.trim())}
        >
          {testing ? "Probando…" : "Imprimir prueba"}
        </Button>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Nombre del perfil">
          <Input
            value={profile.profileName}
            onChange={(event) => update("profileName", event.target.value)}
          />
        </Field>
        <Field
          label={isAutoPaper ? "Formato de respaldo" : "Formato de papel"}
          hint={isAutoPaper ? "Sólo se usa si la impresora no informa un tamaño reconocido." : isSheet
            ? "Hoja vertical. Los pedidos e informes largos continúan en la página siguiente."
            : "Elegí el formato que coincida con el ancho del rollo."}
        >
          <Select
            value={profile.paperWidth}
            onChange={(event) => {
              const paperWidth = event.target.value as PrinterPaperWidth;
              const nextPreset = getPrinterPaperPreset(paperWidth);
              onChange({
                ...profile,
                paperWidth,
                charsPerLine: nextPreset.defaultCharsPerLine,
                ...(!isAutoPaper && nextPreset.kind !== paperPreset.kind
                  ? { mode: "SYSTEM_DIALOG" as const, deviceName: "" }
                  : {}),
              });
            }}
          >
            {Object.entries(PRINTER_PAPER_PRESETS)
              .filter(([, preset]) => !(isAutoPaper && profile.mode === "ESC_POS" && preset.kind === "sheet"))
              .map(([value, preset]) => (
              <option key={value} value={value}>{preset.label}</option>
              ))}
          </Select>
        </Field>
        <Field label="Selección de papel" hint="Podés volver a manual en cualquier momento; el formato de respaldo no se pierde.">
          <span className="flex min-h-10 items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-600">
            <input
              type="checkbox"
              aria-label="Detectar automáticamente según impresora"
              checked={isAutoPaper}
              onChange={(event) => update("autoPaper", event.target.checked)}
              className="h-4 w-4 shrink-0 accent-brand-600"
            />
            Detectar automáticamente según impresora
          </span>
          {isAutoPaper ? (
            <p role="status" className="mt-2 text-xs leading-5 text-slate-600">
              {selectedPrinter
                ? detectedPaperWidth
                  ? <>{detectedSheetForEscPos
                    ? <>La impresora <strong>{selectedPrinter.displayName}</strong> informa {detectedPreset?.label}. Elegí un modo del sistema para imprimir en hoja, o seleccioná una térmica para usar ESC/POS.</>
                    : <>Detectado en <strong>{selectedPrinter.displayName}</strong>: {detectedPreset?.label}. Si no hay dato, se usará {paperPreset.label}.</>}</>
                  : <>Sin dato del detector para <strong>{selectedPrinter.displayName}</strong>. Se usará el respaldo {paperPreset.label}.</>
                : hasExplicitDevice
                  ? <>La impresora seleccionada no está disponible. Reconectala o elegí otra impresora.</>
                  : <>Sin impresora seleccionada; se usará la predeterminada del sistema y, si no informa ancho, el respaldo {paperPreset.label}.</>}
            </p>
          ) : (
            <p className="mt-2 text-xs leading-5 text-slate-600">Manual: se usará siempre {paperPreset.label}.</p>
          )}
        </Field>
        <Field
          label="Modo"
          hint={profile.mode === "ESC_POS"
            ? "Usa el mismo diseño de ticket que Windows. Seleccioná la térmica por nombre y el ancho del rollo. Requiere una impresora ESC/POS con impresión de imágenes."
            : profile.mode === "SYSTEM_DIRECT"
            ? requireExplicitDevice
              ? "Para Modo Mozo tenés que elegir el comandero por nombre. Los pedidos desde escritorio también admiten la predeterminada."
              : "Si no elegís una impresora, se usará la predeterminada del sistema."
            : isMacOS && !isSheet
              ? "Podés revisar la cuenta o comanda y elegir una impresora antes de imprimir. Si tu térmica usa ESC/POS, elegí “Térmica ESC/POS (Mac)” y seleccioná su impresora USB."
              : "Podés revisar la cuenta o comanda y elegir una impresora antes de imprimir."}
        >
          <Select
            value={profile.mode}
            onChange={(event) =>
              update("mode", event.target.value as PrinterProfileDto["mode"])
            }
          >
            <option value="SYSTEM_DIALOG">
              Vista previa
            </option>
            <option value="SYSTEM_DIRECT">
              Impresión directa
            </option>
            {supportsEscPos ? <option value="ESC_POS">Térmica ESC/POS (Mac)</option> : null}
          </Select>
        </Field>
        {isSheet ? (
          <p className="text-xs leading-5 text-slate-600 sm:col-span-2">
            {profile.mode === "SYSTEM_DIRECT"
              ? "Para impresión directa, elegí la impresora de hojas que tiene cargado este tamaño."
              : "Al imprimir, elegí una impresora de hojas que tenga cargado este tamaño."}
          </p>
        ) : null}
        {(requireExplicitDevice || profile.mode === "ESC_POS" || profile.mode === "SYSTEM_DIRECT") && !loading && selectedDeviceMissing ? (
          <p role="status" className="text-xs font-semibold text-amber-800 sm:col-span-2">
            La impresora seleccionada no está disponible. Conectala o elegí otro dispositivo; no se reemplazará por la predeterminada.
          </p>
        ) : null}
        {profile.mode === "SYSTEM_DIRECT" && selectedPrinter?.problem && (
          <p role="alert" className="text-xs font-semibold text-amber-800 sm:col-span-2">
            {selectedPrinter.problem}. Revisá la impresora y actualizá la lista antes de volver a imprimir.
          </p>
        )}
        <Field
          label="Impresora"
          className="min-w-0 sm:col-span-2"
          hint={loading ? "Buscando impresoras…" : undefined}
          hintMode="inline"
        >
          <Select
            value={profile.deviceName}
            title={selectedPrinter?.displayName || profile.deviceName || undefined}
            disabled={!isAutoPaper && profile.mode === "SYSTEM_DIALOG"}
            required={needsExplicitDevice}
            onChange={(event) => update("deviceName", event.target.value)}
          >
            {needsExplicitDevice ? <option value="">Elegí un dispositivo…</option> : null}
            {!needsExplicitDevice ? <option value="">Predeterminada del sistema</option> : null}
            {profile.deviceName &&
            !printers.some((printer) => printer.name === profile.deviceName) ? (
              <option value={profile.deviceName}>
                {profile.deviceName} · no detectada
              </option>
            ) : null}
            {printers.map((printer) => (
              <option key={printer.name} value={printer.name}>
                {printer.displayName}
                {printer.isDefault ? " · predeterminada" : ""}
                {printer.problem ? ` · ${printer.problem}` : ""}
              </option>
            ))}
          </Select>
        </Field>
        {!isSheet && <Field label="Caracteres por línea" hint={profile.mode === "ESC_POS" ? "El diseño gráfico usa el ancho de papel, no una cantidad fija de caracteres." : undefined}>
          <Input
            type="number"
            disabled={profile.mode === "ESC_POS"}
            min={20}
            max={64}
            value={profile.charsPerLine}
            onChange={(event) =>
              update("charsPerLine", Number(event.target.value))
            }
          />
        </Field>}
        <Field label="Copias">
          <Input
            type="number"
            min={1}
            max={3}
            value={profile.copies}
            onChange={(event) => update("copies", Number(event.target.value))}
          />
        </Field>
      </div>
      {!isSheet ? <div className="mt-3 grid items-start gap-2 sm:grid-cols-3">
        <label className="mt-[1.625rem] flex min-h-10 items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-600">
          <input
            type="checkbox"
            checked={profile.cutter}
            onChange={(event) => update("cutter", event.target.checked)}
            className="h-4 w-4 accent-brand-600"
          />
          Cortador
        </label>
        <Field label="Tipo de corte">
          <Select
            disabled={!profile.cutter}
            value={profile.cutMode}
            onChange={(event) =>
              update(
                "cutMode",
                event.target.value as PrinterProfileDto["cutMode"],
              )
            }
          >
            <option value="PARTIAL">Parcial</option>
            <option value="FULL">Completo</option>
          </Select>
        </Field>
        <Field label="Líneas antes del corte">
          <Input
            disabled={!profile.cutter}
            type="number"
            min={0}
            max={8}
            value={profile.feedLinesBeforeCut}
            onChange={(event) =>
              update("feedLinesBeforeCut", Number(event.target.value))
            }
          />
        </Field>
      </div> : null}
      {children}
    </section>
  );
}

function SectionTitle({
  icon: Icon,
  title,
}: {
  icon: typeof GearSix;
  title: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700">
        <Icon size={21} />
      </div>
      <h3 className="text-sm font-bold">{title}</h3>
    </div>
  );
}
