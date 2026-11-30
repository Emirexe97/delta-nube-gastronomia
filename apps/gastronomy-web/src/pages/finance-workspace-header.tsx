import { Link } from "react-router-dom";
import { Button, Card, Field, Input } from "@gastronomy/ui";
import {
  ArrowClockwise,
  ArrowUpRight,
  CalendarBlank,
  ChartBar,
  ChartPieSlice,
  DownloadSimple,
  Receipt,
  Wallet,
} from "@phosphor-icons/react";
import {
  fullMonthForRange,
  today,
  thisMonth,
  monthEnd,
} from "./finance-period";
import "./finance-workspace-header.css";

export type FinanceSection = "overview" | "expenses" | "treasury" | "results";

export interface FinanceWorkspaceHeaderProps {
  section: FinanceSection;
  onSectionChange: (section: FinanceSection) => void;
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  reportReady: boolean;
  onRefresh: () => void;
  onExportExpenses: () => void;
  onExportResults: () => void;
}

const sections = [
  ["overview", "Resumen", ChartPieSlice],
  ["expenses", "Gastos y vencimientos", Receipt],
  ["treasury", "Tesorería y cobros", Wallet],
  ["results", "Resultados y costos", ChartBar],
] as const;

export function FinanceWorkspaceHeader({
  section,
  onSectionChange,
  from,
  to,
  onFromChange,
  onToChange,
  reportReady,
  onRefresh,
  onExportExpenses,
  onExportResults,
}: FinanceWorkspaceHeaderProps) {
  const month = fullMonthForRange(from, to);
  const monthToDate = from === `${thisMonth()}-01` && to === today();
  const currentMonthComplete =
    from === `${thisMonth()}-01` && to === monthEnd(thisMonth());
  const periodHint = month
    ? "Mes completo · hasta 3 años"
    : monthToDate
      ? "Mes hasta hoy · acumulado al día actual"
      : "Período personalizado de hasta 3 años";
  return (
    <div className="finance-workspace">
      <header className="finance-workspace__heading">
        <div>
          <p className="finance-workspace__eyebrow">
            Control <span>/</span> Gestión
          </p>
          <h1>Finanzas</h1>
          <p className="finance-workspace__subtitle">
            Ventas, costos y resultado del período
          </p>
        </div>
        <div className="finance-workspace__actions">
          <Button type="button" variant="secondary" onClick={onRefresh}>
            <ArrowClockwise size={16} /> Actualizar
          </Button>
          <Button
            type="button"
            className="finance-workspace__export"
            disabled={!reportReady}
            onClick={onExportExpenses}
          >
            <DownloadSimple size={16} /> Exportar gastos (CSV)
          </Button>
          {section === "results" ? (
            <Button
              type="button"
              variant="secondary"
              disabled={!reportReady}
              onClick={onExportResults}
            >
              <DownloadSimple size={16} /> Exportar resultados (CSV)
            </Button>
          ) : null}
        </div>
      </header>
      <nav
        className="finance-workspace__tabs"
        aria-label="Secciones de Finanzas"
      >
        {sections.map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            className={`finance-workspace__tab${section === key ? " is-active" : ""}`}
            aria-current={section === key ? "page" : undefined}
            onClick={() => onSectionChange(key)}
          >
            <Icon size={16} weight="regular" aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>
      <Card className="finance-workspace__period">
        <div className="finance-workspace__calendar" aria-hidden="true">
          <CalendarBlank size={20} />
        </div>
        <strong className="finance-workspace__period-title">Período</strong>
        <Field label="Mes">
          <span className="finance-workspace__month">
            <Input
              type="month"
              value={month}
              aria-label="Mes"
              onChange={(event) => {
                const value = event.target.value;
                if (value) {
                  onFromChange(`${value}-01`);
                  onToChange(monthEnd(value));
                }
              }}
            />
            {!month && <span aria-hidden="true">Elegir mes</span>}
          </span>
        </Field>
        <Field label="Desde">
          <Input
            type="date"
            value={from}
            aria-label="Desde"
            onChange={(event) => onFromChange(event.target.value)}
          />
        </Field>
        <Field label="Hasta">
          <Input
            type="date"
            value={to}
            aria-label="Hasta"
            onChange={(event) => onToChange(event.target.value)}
          />
        </Field>
        <span className="finance-workspace__period-hint">{periodHint}</span>
        <div
          className="finance-workspace__shortcuts"
          aria-label="Atajos de período"
        >
          <Button
            type="button"
            variant={monthToDate ? "primary" : "secondary"}
            aria-pressed={monthToDate}
            onClick={() => {
              onFromChange(`${thisMonth()}-01`);
              onToChange(today());
            }}
          >
            Mes hasta hoy
          </Button>
          <Button
            type="button"
            variant={currentMonthComplete ? "primary" : "secondary"}
            aria-pressed={currentMonthComplete}
            onClick={() => {
              onFromChange(`${thisMonth()}-01`);
              onToChange(monthEnd(thisMonth()));
            }}
          >
            Mes completo
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function FinanceRelatedLinks({
  from,
  to,
}: {
  from: string;
  to: string;
}) {
  return (
    <nav className="finance-related" aria-label="Módulos relacionados">
      <span className="finance-related__title">Módulos relacionados</span>
      <Link to="/caja" aria-label="Ver turno de caja">
        Turno de caja <ArrowUpRight size={12} aria-hidden="true" />
      </Link>
      <Link
        to={`/informes?desde=${encodeURIComponent(from)}&hasta=${encodeURIComponent(to)}`}
        aria-label="Ver informe del período"
      >
        Informe del período <ArrowUpRight size={12} aria-hidden="true" />
      </Link>
      <Link to="/clientes" aria-label="Ver cuentas de clientes">
        Cuentas de clientes <ArrowUpRight size={12} aria-hidden="true" />
      </Link>
      <Link to="/repartidores" aria-label="Ver rendiciones de repartidores">
        Rendiciones <ArrowUpRight size={12} aria-hidden="true" />
      </Link>
      <Link to="/compras" aria-label="Ver compras y comprobantes">
        Compras <ArrowUpRight size={12} aria-hidden="true" />
      </Link>
    </nav>
  );
}
