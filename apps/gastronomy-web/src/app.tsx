import "./components/operations-chrome.css";
import { useQueryClient } from "@tanstack/react-query";
import { GASTRONOMY_PORTAL_URL, GASTRONOMY_SUBSCRIBE_URL } from "@gastronomy/contracts";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  AddressBook,
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowsLeftRight,
  CashRegister,
  ChartPieSlice,
  Clock,
  GearSix,
  List,
  Package,
  ShoppingCart,
  Motorcycle,
  Receipt,
  ShieldCheck,
  SquaresFour,
  UserCircle,
  UsersThree,
} from "@phosphor-icons/react";
import { Badge, cn, confirmPosAction, isPosConfirmationPending, PreservedWorkspace } from "@gastronomy/ui";
import brandSymbol from "./assets/brand/simbolo.png";
import brandWordmark from "./assets/brand/marca.png";
import { useBootstrap } from "./api";
import { OrderPrintStatus } from "./components/order-print-status";
import { OperationBar, OperationDesk } from "./components/operation-desk";
import { formatMoney, humanError } from "./lib";
import { DashboardPage } from "./pages/dashboard-page";
const TablesPage = lazy(() => import("./pages/tables-page").then(m => ({ default: m.TablesPage })));
const OrdersPage = lazy(() => import("./pages/orders-page").then(m => ({ default: m.OrdersPage })));
const CatalogPage = lazy(() => import("./pages/catalog-page").then(m => ({ default: m.CatalogPage })));
const PurchasesPage = lazy(() => import("./pages/purchases-page").then(m => ({ default: m.PurchasesPage })));
const CustomersPage = lazy(() => import("./pages/customers-page").then(m => ({ default: m.CustomersPage })));
const CashPage = lazy(() => import("./pages/cash-page").then(m => ({ default: m.CashPage })));
const ReportsPage = lazy(() => import("./pages/reports-page").then(m => ({ default: m.ReportsPage })));
const FinancePage = lazy(() => import("./pages/finance-page").then(m => ({ default: m.FinancePage })));
const SettingsPage = lazy(() => import("./pages/settings-page").then(m => ({ default: m.SettingsPage })));
const DeliveriesPage = lazy(() => import("./pages/deliveries-page").then(m => ({ default: m.DeliveriesPage })));
const UsersPage = lazy(() => import("./pages/users-page").then(m => ({ default: m.UsersPage })));
const AuditPage = lazy(() => import("./pages/audit-page").then(m => ({ default: m.AuditPage })));
import { isDemoMode } from "./demo/install-demo";
import { useEnterNavigation } from "./hooks/use-enter-navigation";
import { useLicenseStatus } from "./hooks/use-license-status";
import { useAppUpdateStatus } from "./hooks/use-app-update-status";
import { HeaderClock } from "./components/header-clock";
import { PosAssistantMenu } from "./components/pos-assistant-menu";
import { RouteErrorBoundary } from "./components/route-error-boundary";
import { AppState } from "./components/app-state";
import { resetDemoAndReload } from "./demo/startup";
import { TutorialProvider } from "./components/user-tutorial";
import { FirstSaleGuide } from "./components/first-sale-guide";
import { BusinessSignOut } from "./components/business-session";
import { FirstRunRestore, firstRunRestoreKey, shouldOfferFirstRunRestore } from "./components/first-run-restore";
import { AutomaticBackupNotice } from "./components/automatic-backup-notice";

import { MyAccountPage, SubscriptionNotice } from "./components/mi-cuenta";
import { canAccessNavigation, canAccessRoute } from "./route-permissions";

const navigation = [
  { to: "/resumen", label: "Resumen", icon: ChartPieSlice, group: "General" },
  {
    to: "/salon",
    label: "Salón",
    icon: SquaresFour,
    group: "Operación",
    module: "diningRoom",
  },
  { to: "/pedidos", label: "Pedidos", icon: Receipt, group: "Operación" },
  { to: "/catalogo", label: "Productos", icon: Package, group: "Gestión" },
  {
    to: "/compras",
    label: "Compras",
    icon: ShoppingCart,
    group: "Gestión",
    permission: "purchases.manage",
  },
  { to: "/clientes", label: "Clientes", icon: AddressBook, group: "Gestión" },
  {
    to: "/repartidores",
    label: "Repartidores",
    icon: Motorcycle,
    group: "Gestión",
    module: "delivery",
  },
  { to: "/usuarios", label: "Usuarios", icon: UsersThree, group: "Gestión" },
  { to: "/caja", label: "Caja", icon: CashRegister, group: "Control" },
  {
    to: "/finanzas",
    label: "Finanzas",
    icon: ChartPieSlice,
    group: "Control",
    permission: "finance.view",
  },
  {
    to: "/informes",
    label: "Informes",
    icon: ArrowsLeftRight,
    group: "Control",
    permission: "reports.view",
  },
  { to: "/auditoria", label: "Auditoría", icon: ShieldCheck, group: "Control" },
  { to: "/mi-cuenta", label: "Mi cuenta", icon: UserCircle, group: "Sistema" },
  {
    to: "/configuracion",
    label: "Configuración",
    icon: GearSix,
    group: "Sistema",
  },
] as const;

export function App() {
  const waiterQueryClient = useQueryClient();
  const [waiterNotice,setWaiterNotice] = useState("");
  const [demoResetError, setDemoResetError] = useState<string | null>(null);
  useEffect(() => window.gastronomy?.onWaiterOrderChanged?.((notice) => {
    if (notice) setWaiterNotice(notice);
    void waiterQueryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    void waiterQueryClient.invalidateQueries({ queryKey: ["delayed-waiter-batches"] });
  }), [waiterQueryClient]);
  useEnterNavigation();
  const bootstrap = useBootstrap();
  useEffect(() => {
    // A PIN change or deactivation can invalidate a verified operator.
    // Ask the main process for the actual state, never infer it from an error string.
    if (bootstrap.isError) window.dispatchEvent(new Event("gastronomy:check-operator"));
  }, [bootstrap.isError]);
  const license = useLicenseStatus();
  const appUpdate = useAppUpdateStatus();
  const location = useLocation();
  const currentLocationRef = useRef(location);
  currentLocationRef.current = location;
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("gastronomy.sidebar.collapsed") === "true",
  );
  const [navigationNotice, setNavigationNotice] = useState<string | null>(null);
  const [firstRunChoiceSavedFor, setFirstRunChoiceSavedFor] = useState<string | null>(null);
  const [visitedSalon, setVisitedSalon] = useState(() =>
    location.pathname.startsWith("/salon"),
  );
  const [visitedOrders, setVisitedOrders] = useState(() =>
    location.pathname.startsWith("/pedidos"),
  );
  const contentRef = useRef<HTMLDivElement>(null);
  const routeHeadingRef = useRef<HTMLHeadingElement>(null);
  const dirtyFormsRef = useRef(new WeakSet<HTMLFormElement>());
  const canLeaveForTask = useRef<() => boolean>(() => true);
  const navigationNoticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (navigationNoticeTimerRef.current !== null)
        window.clearTimeout(navigationNoticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (location.pathname.startsWith("/salon")) setVisitedSalon(true);
    if (location.pathname.startsWith("/pedidos")) setVisitedOrders(true);
  }, [location.pathname]);


  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0, left: 0 });
    routeHeadingRef.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  useEffect(() => {
    const dirtyForms = dirtyFormsRef.current;
    let historyGuardArmed = false;
    let navigationConfirmationPending = false;
    let replayPopHandler: ((event: PopStateEvent) => void) | null = null;
    let replayExpiry: number | undefined;
    let armTimer: number | null = null;
    const isPreservedWorkspaceElement = (element: Element) =>
      element.closest('[data-preserved-workspace="true"]') !== null;
    const isInactiveWorkspaceElement = (element: Element) =>
      element.closest(
        '[data-preserved-workspace][data-workspace-active="false"]',
      ) !== null;
    const hasPendingFormChanges = (includePreserved = false) => {
      const dirtyMarker = [
        ...document.querySelectorAll('[data-navigation-dirty="true"]'),
      ].some(
        (element) => includePreserved || (!isPreservedWorkspaceElement(element) && !element.hasAttribute("data-parked-operation")),
      );
      return (
        dirtyMarker ||
        [...document.forms].some(
          (form) =>
            dirtyForms.has(form) &&
            (includePreserved || !isPreservedWorkspaceElement(form)),
        )
      );
    };
    const hasCriticalOperation = () =>
      [...document.querySelectorAll('[role="dialog"][aria-busy="true"]')].some(
        (element) => !isInactiveWorkspaceElement(element),
      );
    canLeaveForTask.current = () => !hasCriticalOperation() && !hasPendingFormChanges();
    const hasOpenModal = () =>
      [...document.querySelectorAll('[role="dialog"]')].some(
        (element) =>
          !isInactiveWorkspaceElement(element) &&
          element.closest("[hidden], [inert]") === null,
      );
    const showBlockedNotice = (message: string) => {
      if (navigationNoticeTimerRef.current !== null)
        window.clearTimeout(navigationNoticeTimerRef.current);
      setNavigationNotice(message);
      navigationNoticeTimerRef.current = window.setTimeout(() => {
        navigationNoticeTimerRef.current = null;
        setNavigationNotice(null);
      }, 6_000);
    };
    const cancelBackReplay = () => {
      window.clearTimeout(replayExpiry);
      replayExpiry = undefined;
      if (replayPopHandler) {
        window.removeEventListener("popstate", replayPopHandler, true);
        replayPopHandler = null;
      }
    };
    const armHistoryGuard = () => {
      if (historyGuardArmed || !hasPendingFormChanges()) return;
      window.history.pushState(
        { ...window.history.state, gastronomyDirtyGuard: true },
        "",
        window.location.href,
      );
      historyGuardArmed = true;
    };
    const markFormDirty = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const form = target.closest("form");
      if (form && form.dataset.navigationAutosave !== "true")
        dirtyForms.add(form);
      if (armTimer != null) window.clearTimeout(armTimer);
      armTimer = window.setTimeout(armHistoryGuard, 0);
    };
    const markFormSubmitted = (event: Event) => {
      if (event.target instanceof HTMLFormElement)
        dirtyForms.delete(event.target);
    };
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const destination =
        event.key === "F2"
          ? "/salon"
          : event.key === "F3"
            ? "/pedidos?nuevo=TAKEAWAY"
            : event.key === "F4"
              ? "/pedidos?nuevo=DELIVERY"
              : event.key === "F6"
                ? "/pedidos?buscar=1"
                : event.ctrlKey && event.key.toLowerCase() === "p"
                  ? "/catalogo?buscar=1"
                  : null;
      if (!destination) return;
      if (!canAccessRoute(destination, bootstrap.data?.currentUser.permissions ?? [])) {
        event.preventDefault();
        showBlockedNotice("Tu usuario no tiene permiso para abrir esta sección.");
        return;
      }
      cancelBackReplay();
      event.preventDefault();
      if (event.repeat) return;
      if (hasOpenModal()) {
        showBlockedNotice(
          "Cerrá la ventana abierta antes de cambiar de sección.",
        );
        return;
      }
      if (hasCriticalOperation()) {
        showBlockedNotice("Esperá a que termine la operación en curso.");
        return;
      }
      if (hasPendingFormChanges()) {
        showBlockedNotice(
          "Hay cambios sin guardar. Guardalos o cancelalos antes de usar un atajo.",
        );
        return;
      }
      navigate(destination, { replace: historyGuardArmed });
      historyGuardArmed = false;
    };
    const handleNavigationClick = (event: MouseEvent) => {
      cancelBackReplay();
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.target === "_blank") return;
      const destination = new URL(anchor.href, window.location.href);
      if (isPosConfirmationPending()) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (hasCriticalOperation()) {
        event.preventDefault();
        event.stopPropagation();
        showBlockedNotice("Esperá a que termine la operación en curso.");
        return;
      }
      // Settings tabs share one form. Replace its fragment rather than adding
      // entries behind the unsaved-changes history guard.
      if (destination.origin === window.location.origin &&
          currentLocationRef.current.pathname === "/configuracion" &&
          destination.hash.slice(1).split(/[?#]/)[0] === "/configuracion") {
        event.preventDefault();
        event.stopPropagation();
        navigate(destination.hash.slice(1), { replace: true });
        return;
      }
      if (
        destination.origin !== window.location.origin ||
        destination.href === window.location.href ||
        !hasPendingFormChanges()
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (navigationConfirmationPending) return;
      navigationConfirmationPending = true;
      const ownerPath = currentLocationRef.current.pathname;
      void confirmPosAction({
        title: "Descartar cambios sin guardar",
        description: "Hay cambios sin guardar. Si continuás, se perderán al cambiar de sección.",
        confirmLabel: "Descartar cambios",
        cancelLabel: "Seguir editando",
        destructive: true,
        context: "Navegación",
      }).then((confirmed) => {
        if (!confirmed) {
          showBlockedNotice("La navegación se canceló para conservar tus cambios.");
          return;
        }
        if (currentLocationRef.current.pathname !== ownerPath) return;
        if (hasCriticalOperation()) {
          showBlockedNotice("Esperá a que termine la operación en curso.");
          return;
        }
        const replaceGuard = historyGuardArmed;
        historyGuardArmed = false;
        navigate(
          destination.hash.startsWith("#/")
            ? destination.hash.slice(1)
            : `${destination.pathname}${destination.search}${destination.hash}`,
          { replace: replaceGuard },
        );
      }).finally(() => { navigationConfirmationPending = false; });
    };
    const continueBackPastCurrentRoute = (ownerPath: string) => {
      cancelBackReplay();
      let traversed = 0;
      const maxTraversals = Math.max(1, window.history.length);
      const handleReplayPop = (event: PopStateEvent) => {
        const poppedRoute = window.location.hash.startsWith("#/")
          ? window.location.hash.slice(1).split(/[?#]/)[0]
          : window.location.pathname;
        if (poppedRoute === ownerPath) {
          event.stopImmediatePropagation();
          // Tabs and the dirty guard can leave multiple entries for this route.
          // Continue until Back reaches another section; this preserves Forward.
          traversed++;
          if (window.history.state?.idx === 0 || traversed >= maxTraversals) {
            cancelBackReplay();
            showBlockedNotice("No se encontró otra sección en el historial.");
            return;
          }
          window.history.back();
          return;
        }
        cancelBackReplay();
      };
      replayPopHandler = handleReplayPop;
      window.addEventListener("popstate", handleReplayPop, true);
      // Browsers emit no popstate when already at the start of the history.
      replayExpiry = window.setTimeout(cancelBackReplay, 3000);
      window.history.back();
    };
    const handleHistoryPop = (event: PopStateEvent) => {
      if (!historyGuardArmed) return;
      // Run in capture phase, before HashRouter's popstate listener.
      event.stopImmediatePropagation();
      // HashRouter also listens to popstate. Restore the current entry synchronously
      // before awaiting the dialog so cancellation never switches routes or drafts.
      const destination = window.location.hash.startsWith("#/")
        ? window.location.hash.slice(1)
        : `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const current = currentLocationRef.current;
      const currentUrl = `${window.location.pathname}${window.location.search}#${current.pathname}${current.search}${current.hash}`;
      window.history.pushState(
        { ...window.history.state, gastronomyDirtyGuard: true },
        "",
        currentUrl,
      );
      if (hasCriticalOperation()) {
        showBlockedNotice("Esperá a que termine la operación en curso.");
        return;
      }
      if (navigationConfirmationPending || isPosConfirmationPending()) return;
      if (!hasPendingFormChanges()) {
        historyGuardArmed = false;
        continueBackPastCurrentRoute(current.pathname);
        return;
      }
      navigationConfirmationPending = true;
      const ownerPath = current.pathname;
      void confirmPosAction({
        title: "Descartar cambios sin guardar",
        description: "Hay cambios sin guardar. Si volvés atrás, se perderán.",
        confirmLabel: "Descartar cambios",
        cancelLabel: "Seguir editando",
        destructive: true,
        context: "Navegación",
      }).then((confirmed) => {
        if (!confirmed) {
          showBlockedNotice("La navegación se canceló para conservar tus cambios.");
          return;
        }
        if (currentLocationRef.current.pathname !== ownerPath) return;
        if (hasCriticalOperation()) {
          showBlockedNotice("Esperá a que termine la operación en curso.");
          return;
        }
        historyGuardArmed = false;
        const destinationPath = destination.startsWith("/#/")
          ? destination.slice(2).split(/[?#]/)[0]
          : destination.split(/[?#]/)[0];
        if (destinationPath === ownerPath) {
          continueBackPastCurrentRoute(ownerPath);
        } else {
          // We restored the current entry synchronously; one more browser Back
          // reaches this actual destination without rebuilding the history stack.
          window.history.back();
        }
      }).finally(() => { navigationConfirmationPending = false; });
    };
    const requestOperatorChange = async () => {
      if (hasCriticalOperation() || waiterQueryClient.isMutating()) {
        showBlockedNotice("Esperá a que termine la operación antes de cambiar de operador.");
        return;
      }
      if (hasPendingFormChanges(true) && !await confirmPosAction({
        title: "Hay cambios sin guardar", description: "Si cambiás de operador o bloqueás el puesto, se descartarán los cambios sin guardar.",
        confirmLabel: "Continuar", cancelLabel: "Seguir editando", destructive: true, context: "Cambio de operador",
      })) return;
      window.dispatchEvent(new Event("gastronomy:change-operator"));
    };
    window.addEventListener("gastronomy:request-operator", requestOperatorChange);
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasPendingFormChanges(true) && !hasCriticalOperation()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("input", markFormDirty, true);
    window.addEventListener("change", markFormDirty, true);
    window.addEventListener("submit", markFormSubmitted, true);
    window.addEventListener("keydown", handler);
    document.addEventListener("click", handleNavigationClick, true);
    window.addEventListener("popstate", handleHistoryPop, true);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("input", markFormDirty, true);
      window.removeEventListener("change", markFormDirty, true);
      window.removeEventListener("submit", markFormSubmitted, true);
      window.removeEventListener("keydown", handler);
      document.removeEventListener("click", handleNavigationClick, true);
      window.removeEventListener("popstate", handleHistoryPop, true);
      cancelBackReplay();
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("gastronomy:request-operator", requestOperatorChange);
      if (armTimer != null) window.clearTimeout(armTimer);
    };
  }, [navigate, bootstrap.data?.currentUser.permissions, waiterQueryClient]);

  const signedIn = license.data?.businessSession === "SIGNED_IN";
  const visibleNavigation = useMemo(() => {
    const modules = bootstrap.data?.settings.modules;
    const permissions = bootstrap.data?.currentUser.permissions ?? [];
    return navigation.filter(
      (item) =>
        (item.to !== "/mi-cuenta" || signedIn) &&
        canAccessNavigation(item.to, permissions) &&
        (!("module" in item) || modules?.[item.module] !== false) &&
        (!("permission" in item) ||
          permissions.includes(item.permission) ||
          permissions.includes("*")),
    );
  }, [
    bootstrap.data?.currentUser.permissions,
    bootstrap.data?.settings.modules,
    signedIn,
  ]);
  const assistantMenuKey = useMemo(() => {
    const user = bootstrap.data?.currentUser;
    return `${location.pathname}\0${user?.id ?? ""}\0${user?.permissions.join(",") ?? ""}\0${bootstrap.data?.cashSession?.id ?? ""}`;
  }, [
    location.pathname,
    bootstrap.data?.currentUser.id,
    bootstrap.data?.currentUser.permissions,
    bootstrap.data?.cashSession?.id,
  ]);
  const groups = [...new Set(visibleNavigation.map((item) => item.group))];
  const current = navigation.find((item) =>
    location.pathname.startsWith(item.to),
  );
  const licenseNotice =
    license.data &&
    license.data.state !== "DEVELOPMENT" &&
    (license.data.state !== "ACTIVE" || license.data.verificationOverdue)
      ? license.data
      : null;

  if (bootstrap.isLoading) {
    return <AppState kind="loading" eyebrow="Inicio seguro" title="Preparando el punto de venta" message="Cargando los datos del turno…" />;
  }
  if (bootstrap.isError || !bootstrap.data) {
    return <AppState kind="error" eyebrow="Inicio seguro" title="No se pudo iniciar"
      message="No pudimos cargar la información del negocio."
      detail={humanError(bootstrap.error, "Volvé a intentar. Si el problema continúa, contactá a soporte.")}
      onRetry={() => bootstrap.refetch()} />;
  }

  const operatorPermissions = bootstrap.data.currentUser.permissions;
  const canManage = operatorPermissions.includes("settings.manage") || operatorPermissions.includes("*");
  const startRoute = visibleNavigation[0]?.to;
  if (!startRoute) return <AppState kind="error" title="Sin secciones habilitadas"
    message="Pedile al administrador que revise tus permisos." onRetry={() => { window.dispatchEvent(new Event("gastronomy:change-operator")); }} />;
  if (!canAccessRoute(location.pathname, operatorPermissions))
    return <Navigate to={startRoute} replace />;

  // The persistent flag spans closed shifts; targeted payment cache updates may
  // already contain the first paid order before the next bootstrap.
  const preparingLocal = canManage && license.data?.state === "ACTIVE" &&
    bootstrap.data.hasRecordedSale === false && !bootstrap.data.orders.some((order) => order.payments.length > 0);
  const shouldOfferFirstRun = canManage && firstRunChoiceSavedFor !== license.data?.installationId && shouldOfferFirstRunRestore(
    bootstrap.data, license.data, isDemoMode,
  );
  const summaryScope = JSON.stringify([
    license.data?.enrollment?.requestId || license.data?.installationId || bootstrap.data.settings.businessName,
    bootstrap.data.currentUser.id,
  ]);

  if (shouldOfferFirstRun && license.data?.installationId) {
    return <FirstRunRestore
      installationId={license.data.installationId}
      onChooseNewBusiness={() => {
        try { localStorage.setItem(firstRunRestoreKey(license.data!.installationId), "1"); } catch { /* optional guard */ }
        setFirstRunChoiceSavedFor(license.data!.installationId);
      }}
    />;
  }

  return (
    <TutorialProvider
      data={bootstrap.data}
      accountKey={license.data?.account?.email?.trim().toLowerCase() ?? "local"}
      ready={!license.isLoading}
      autoOffer={!bootstrap.data.operatorIdentified && license.data?.canOperate === true}
    >
    <OperationDesk key={bootstrap.data.currentUser.id} data={bootstrap.data} canLeave={() => canLeaveForTask.current()}>
    <div
      data-dispatch-chrome={location.pathname === "/pedidos" ? (collapsed ? "compact" : "expanded") : undefined}
      data-summary-chrome={location.pathname === "/resumen" ? (collapsed ? "compact" : "expanded") : undefined}
      data-cash-chrome={location.pathname === "/caja" ? (collapsed ? "compact" : "expanded") : undefined}
      data-finance-chrome={location.pathname === "/finanzas" ? (collapsed ? "compact" : "expanded") : undefined}
      data-reports-chrome={location.pathname === "/informes" ? (collapsed ? "compact" : "expanded") : undefined}
      data-audit-chrome={location.pathname === "/auditoria" ? (collapsed ? "compact" : "expanded") : undefined}
      data-purchases-chrome={location.pathname === "/compras" ? (collapsed ? "compact" : "expanded") : undefined}
      data-customers-chrome={location.pathname === "/clientes" ? (collapsed ? "compact" : "expanded") : undefined}
      data-users-chrome={location.pathname === "/usuarios" ? (collapsed ? "compact" : "expanded") : undefined}
      data-drivers-chrome={location.pathname === "/repartidores" ? (collapsed ? "compact" : "expanded") : undefined}
      data-catalog-chrome={location.pathname === "/catalogo" ? (collapsed ? "compact" : "expanded") : undefined}
      data-settings-chrome={["/configuracion", "/mi-cuenta"].includes(location.pathname) ? (collapsed ? "compact" : "expanded") : undefined}
      data-salon-chrome={location.pathname.startsWith("/salon") ? (collapsed ? "compact" : "expanded") : undefined}
      className={cn(
        "dn-app h-full min-h-0 text-slate-950 max-sm:[--app-navigation-width:56px]",
        collapsed
          ? "[--app-navigation-width:64px]"
          : "[--app-navigation-width:214px]",
      )}
    >
      {navigationNotice ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-[250] max-w-md -translate-x-1/2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900 shadow-xl"
        >
          {navigationNotice}
        </div>
      ) : null}
      <aside
        data-app-navigation="true"
        className={cn(
          "dn-sidebar relative bg-white transition-[width] duration-200 max-sm:w-14",
          collapsed ? "w-16" : "w-[214px]",
        )}
      >
        <div className={cn("dn-sidebar-brand flex items-center justify-center border-b border-r border-b-slate-100 border-r-slate-200", collapsed ? "px-2" : "px-3")}>
          <a
            href={GASTRONOMY_PORTAL_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-labelledby="gastronomy-brand-name"
            title="Abrir el sitio web de Delta Nube Gastronomía en el navegador"
            className="focus-ring flex min-w-0 items-center justify-center gap-2 rounded-lg hover:opacity-90"
          >
            <span id="gastronomy-brand-name" className="sr-only"><span>Delta Nube</span> Gastronomía</span>
            <img
              src={brandSymbol}
              alt=""
              aria-hidden="true"
              className="dn-brand-symbol h-10 w-10 shrink-0 object-contain"
            />
            {!collapsed ? (
              <img
                src={brandWordmark}
                alt=""
                aria-hidden="true"
                className="dn-brand-wordmark h-auto w-[126px] min-w-0 object-contain max-sm:hidden"
              />
            ) : null}
          </a>
        </div>
        <div className="dn-sidebar-body flex min-h-0 flex-col border-r border-slate-200">
        <nav className="flex-1 overflow-y-auto px-2 py-3">
          {groups.map((group) => (
            <div key={group} className="mb-4">
              {!collapsed ? (
                <p className="mb-1.5 px-3 text-xs font-medium text-slate-500 max-sm:hidden">
                  {group}
                </p>
              ) : null}
              {visibleNavigation
                .filter((item) => item.group === group)
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      aria-label={item.label}
                      title={item.label}
                      className={({ isActive }) =>
                        cn(
                          "dn-nav-link mb-1 flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-semibold transition max-sm:justify-center max-sm:px-0",
                          isActive
                            ? "bg-dn-primary-soft text-dn-primary"
                            : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                        )
                      }
                    >
                      <Icon size={18} weight="duotone" />
                      {!collapsed ? (
                        <span className="max-sm:hidden">{item.label}</span>
                      ) : null}
                    </NavLink>
                  );
                })}
            </div>
          ))}
        </nav>
        {canManage && <BusinessSignOut compact={collapsed} />}
        <button
          type="button"
          aria-label={collapsed ? "Expandir barra lateral" : "Contraer barra lateral"}
          aria-expanded={!collapsed}
          onClick={() => {
            const next = !collapsed;
            setCollapsed(next);
            localStorage.setItem("gastronomy.sidebar.collapsed", String(next));
          }}
          className="m-2 flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 max-sm:hidden"
        >
          <List size={17} />
          {!collapsed ? "Contraer" : null}
        </button>
        </div>
      </aside>

      <main className="dn-app-main min-w-0">
        <header className="dn-app-header flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-200 bg-white px-5 py-2 max-sm:px-3">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1">
            <h1
              ref={routeHeadingRef}
              tabIndex={-1}
              className="truncate text-lg font-semibold tracking-tight text-slate-950 outline-none"
            >
              {current?.label ?? "Gastronomía"}
            </h1>
            {preparingLocal && location.state?.fromFirstSaleGuide && location.pathname !== "/resumen" && (
              <NavLink to="/resumen" className="focus-ring inline-flex items-center gap-1 rounded-md border border-current/30 px-2 py-1 text-xs font-semibold hover:underline">
                <ArrowLeft size={14} aria-hidden="true" /> Volver a la guía
              </NavLink>
            )}
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-3 max-sm:gap-1.5">
            {isDemoMode ? (
              <button
                type="button"
                title="Borra los cambios de prueba y recupera los datos iniciales"
                onClick={() => void resetDemoAndReload(
                  async () => (await import("./demo/demo-api")).resetDemoData,
                  () => window.location.reload(),
                  () => setDemoResetError("No se pudieron restablecer los datos de demostración. No se recargó la aplicación."),
                )}
                className="hidden items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 md:flex"
              >
                <ArrowCounterClockwise size={15} weight="bold" />
                Modo demostración · Restablecer
              </button>
            ) : null}
            {demoResetError ? <span role="alert" className="text-xs font-semibold text-rose-700">{demoResetError}</span> : null}
            <div className="dn-header-clock hidden items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 xl:flex">
              <Clock size={15} />
              <HeaderClock />
            </div>
            <PosAssistantMenu
              key={assistantMenuKey}
              data={bootstrap.data}
              summaryScope={summaryScope}
            />
            {bootstrap.data.cashSession ? (
              <div className="dn-header-cash rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                  Caja #{bootstrap.data.cashSession.number} abierta
                </p>
                {operatorPermissions.some(p => ["cash.open", "cash.close", "*"].includes(p)) && <p className="text-xs font-bold text-emerald-800">
                  {formatMoney(bootstrap.data.cashSession.expectedAmountMinor)}
                </p>}
              </div>
            ) : (
              <Badge tone="amber">Caja cerrada</Badge>
            )}
            <button type="button" aria-label="Cambiar operador" title="Cambiar operador o bloquear puesto"
              disabled={!window.gastronomy?.getOperatorSession}
              onClick={() => window.dispatchEvent(new Event("gastronomy:request-operator"))}
              className="dn-header-user rounded-lg border-l border-slate-200 px-3 py-1 text-right enabled:hover:bg-white/10">
              <span className="block text-xs font-bold">
                {bootstrap.data.currentUser.fullName}
              </span>
              <span className="block text-xs text-slate-600">
                {bootstrap.data.currentUser.roleName}{window.gastronomy?.getOperatorSession ? " · Cambiar" : ""}
              </span>
            </button>
          </div>
        </header>
        <div className="flex min-h-0 flex-col">
        <OperationBar />
        <OrderPrintStatus />
        {signedIn && (bootstrap.data.currentUser.permissions.includes("settings.manage") ||
          bootstrap.data.currentUser.permissions.includes("*")) && <AutomaticBackupNotice />}
          {waiterNotice && <div role="alert" className="flex justify-between gap-2 bg-amber-100 px-4 py-2 text-sm"><span>{waiterNotice}</span><button onClick={() => setWaiterNotice("")}>Ocultar</button></div>}
        {canManage && signedIn && license.data ? (
          <SubscriptionNotice status={license.data} cashOpen={Boolean(bootstrap.data.cashSession)} onAccountPage={location.pathname === "/mi-cuenta"} />
        ) : canManage && licenseNotice ? (
          <div
            className={`flex shrink-0 items-center justify-between gap-3 border-b px-5 py-2.5 text-xs ${licenseNotice.canOperate ? "border-amber-200 bg-amber-50 text-amber-950" : "border-rose-200 bg-rose-50 text-rose-950"}`}
            role="status"
          >
            <p className="min-w-0">
              <strong>
                {licenseNotice.state === "GRACE"
                  ? "Período de gracia."
                  : licenseNotice.state === "EXPIRED"
                    ? licenseNotice.trial ? "Terminó tu prueba gratuita." : "Tu suscripción venció."
                    : "Revisá la licencia."}
              </strong>{" "}
              {licenseNotice.verificationOverdue && licenseNotice.canOperate
                ? "La verificación está demorada. El período abonado se conserva; verificá cuando vuelva la conexión."
                : licenseNotice.state === "EXPIRED" && bootstrap.data.cashSession
                  ? "Podés terminar y cobrar los pedidos anteriores al vencimiento y cerrar la caja."
                  : licenseNotice.message}
              {!licenseNotice.canOperate
                ? " Podés consultar informes, exportar datos, hacer copias, restaurar y renovar. Las nuevas operaciones están deshabilitadas."
                : ""}
            </p>
            {licenseNotice.state === "EXPIRED" ? (
              <a href={GASTRONOMY_SUBSCRIBE_URL} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-lg bg-slate-900 px-3 py-2 font-bold text-white hover:bg-slate-700">Contratar suscripción</a>
            ) : <NavLink
              to="/configuracion#settings-license"
              className="shrink-0 rounded-lg border border-current/20 bg-white/70 px-3 py-1.5 font-bold hover:bg-white"
            >
              Ver licencia
            </NavLink>}
          </div>
        ) : null}
        {canManage && appUpdate.data?.previousUpdateIncomplete && location.pathname === "/resumen" ? (
          <div role="status" className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-950">
            <p>La actualización no se completó. Podés seguir usando esta versión.</p>
            <NavLink to="/configuracion#settings-updates" className="shrink-0 font-bold underline">Revisar actualización</NavLink>
          </div>
        ) : canManage && appUpdate.data?.state === "READY" ? (
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b border-sky-200 bg-sky-50 px-5 py-2.5 text-xs text-sky-950"
            role="status"
            aria-live="polite"
          >
            <p className="min-w-0">
              <strong>Actualización lista.</strong>{" "}
              {appUpdate.data.availableVersion
                ? `La versión ${appUpdate.data.availableVersion} está lista para instalar.`
                : "Hay una nueva versión lista para instalar."}
            </p>
            <NavLink
              to="/configuracion#settings-updates"
              className="shrink-0 rounded-lg border border-sky-300 bg-white/80 px-3 py-1.5 font-bold hover:bg-white"
            >
              Ver actualización
            </NavLink>
          </div>
        ) : null}
        <div
          ref={contentRef}
          className="min-h-0 flex-1 overflow-auto p-4 lg:p-5"
        >
          <RouteErrorBoundary key={location.pathname}>
          <Suspense fallback={<AppState kind="loading" placement="inline" headingLevel="h2" eyebrow="Sección" title="Cargando sección" message="Estamos preparando esta sección…" />}>
          <Routes>
            <Route path="/" element={<Navigate to={startRoute} replace />} />
            <Route
              path="/resumen"
              element={<>
                {preparingLocal && <FirstSaleGuide key={summaryScope} scope={summaryScope} data={bootstrap.data} businessName={license.data?.businessName} />}
                <DashboardPage key={summaryScope} data={bootstrap.data} summaryScope={summaryScope} />
              </>}
            />
            <Route path="/salon" element={null} />
            <Route path="/pedidos" element={null} />
            <Route
              path="/catalogo"
              element={<CatalogPage data={bootstrap.data} />}
            />
            <Route
              path="/compras"
              element={
                bootstrap.data.currentUser.permissions.includes(
                  "purchases.manage",
                ) || bootstrap.data.currentUser.permissions.includes("*") ? (
                  <PurchasesPage data={bootstrap.data} />
                ) : (
                  <Navigate to="/resumen" replace />
                )
              }
            />
            <Route
              path="/clientes"
              element={<CustomersPage data={bootstrap.data} />}
            />
            <Route
              path="/repartidores"
              element={<DeliveriesPage data={bootstrap.data} />}
            />
            <Route
              path="/usuarios"
              element={<UsersPage data={bootstrap.data} />}
            />
            <Route path="/caja" element={<CashPage data={bootstrap.data} />} />
            <Route
              path="/finanzas"
              element={
                bootstrap.data.currentUser.permissions.includes(
                  "finance.view",
                ) || bootstrap.data.currentUser.permissions.includes("*") ? (
                  <FinancePage data={bootstrap.data} />
                ) : (
                  <Navigate to="/resumen" replace />
                )
              }
            />
            <Route
              path="/informes"
              element={visibleNavigation.some((item) => item.to === "/informes")
                ? <ReportsPage />
                : <Navigate to="/resumen" replace />}
            />
            <Route path="/auditoria" element={<AuditPage />} />
            <Route path="/mi-cuenta" element={signedIn ? <MyAccountPage /> : <Navigate to="/resumen" replace />} />
            <Route
              path="/configuracion"
              element={signedIn && location.hash === "#settings-license"
                ? <Navigate to="/mi-cuenta" replace />
                : <SettingsPage data={bootstrap.data} preUpdateBackupAt={appUpdate.data?.preUpdateBackupAt} hasBusinessAccount={signedIn} preparingLocal={preparingLocal} suggestedBusinessName={license.data?.businessName} />}
            />
            <Route path="*" element={<Navigate to="/resumen" replace />} />
          </Routes>
          </Suspense>
          </RouteErrorBoundary>
          {visitedSalon ? (
            <PreservedWorkspace key={"salon:" + bootstrap.data.cashSession?.id} active={location.pathname.startsWith("/salon")}>
              <RouteErrorBoundary>
              <Suspense fallback={<AppState kind="loading" placement="inline" headingLevel="h2" eyebrow="Salón" title="Cargando sección" message="Estamos preparando las mesas…" />}>
              <TablesPage data={bootstrap.data} />
              </Suspense>
              </RouteErrorBoundary>
            </PreservedWorkspace>
          ) : null}
          {visitedOrders ? (
            <PreservedWorkspace
              key={"pedidos:" + bootstrap.data.cashSession?.id}
              active={location.pathname.startsWith("/pedidos")}
            >
              <RouteErrorBoundary>
              <Suspense fallback={<AppState kind="loading" placement="inline" headingLevel="h2" eyebrow="Pedidos" title="Cargando sección" message="Estamos preparando los pedidos…" />}>
              <OrdersPage data={bootstrap.data} />
              </Suspense>
              </RouteErrorBoundary>
            </PreservedWorkspace>
          ) : null}
        </div>
        </div>
      </main>
    </div>
    </OperationDesk>
    </TutorialProvider>
  );
}
