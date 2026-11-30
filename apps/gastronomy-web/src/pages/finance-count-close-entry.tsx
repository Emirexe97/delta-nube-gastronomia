import { useState } from "react";
import type { FinanceBooksDto, FinanceReportDto } from "@gastronomy/contracts";
import { businessDateFromOpening } from "@gastronomy/domain";
import { Field, Input, Select } from "@gastronomy/ui";
import { formatMoney, parseStockInput } from "../lib";
import { fullMonthForRange, monthEnd } from "./finance-period";
import {
  FinanceReviewForm,
  type FinanceEntryFormProps,
} from "./finance-reviewed-entry";

const quantityFormat = new Intl.NumberFormat("es-AR", {
  maximumFractionDigits: 3,
});
const dayLabel = (iso: string) => iso.split("-").reverse().join("/");
const businessToday = () => businessDateFromOpening(new Date().toISOString());

type Inventory = FinanceBooksDto["sources"]["theoreticalInventory"];

export function InventoryCountForm({
  inventory,
  ...form
}: FinanceEntryFormProps & { inventory: Inventory }) {
  const [id, setId] = useState(inventory[0]?.itemId ?? "");
  const [actual, setActual] = useState("");
  const [waste, setWaste] = useState("0");
  const [date] = useState(businessToday);
  const product = inventory.find((p) => p.itemId === id);
  const counted = parseStockInput(actual);
  const lost = parseStockInput(waste);
  const theoretical = product ? Math.round(product.quantity * 1000) : null;
  const withUnit = (milli: number | null) =>
    product && milli != null && Number.isSafeInteger(milli)
      ? quantityFormat.format(milli / 1000) + " " + product.unit
      : "No disponible";

  return (
    <FinanceReviewForm
      {...form}
      id="fin-conteo-fisico"
      crumb="Resultados y costos"
      badge="Conteo de hoy"
      width={840}
      dateLabel="Fecha del conteo físico de hoy"
      fixedDate={date}
      facts={[
        { label: "Stock teórico actual", value: withUnit(theoretical) },
        { label: "Conteo físico", value: withUnit(counted) },
        {
          label: "Diferencia (contado − teórico)",
          value: withUnit(
            counted != null && theoretical != null
              ? counted - theoretical
              : null,
          ),
        },
        { label: "Merma declarada", value: withUnit(lost) },
      ]}
    >
      <div className="or-span">
        <Field label="Producto contado">
          <Select
            name="product"
            required
            value={id}
            onChange={(e) => setId(e.target.value)}
          >
            {inventory.map((p) => (
              <option key={p.itemId} value={p.itemId}>
                {p.name ?? p.itemId}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Cantidad física contada">
        <Input
          name="actual"
          inputMode="decimal"
          required
          value={actual}
          placeholder="0,000"
          onChange={(e) => setActual(e.target.value)}
        />
      </Field>
      <Field label="Merma identificada (unidades)">
        <Input
          name="waste"
          inputMode="decimal"
          required
          value={waste}
          onChange={(e) => setWaste(e.target.value)}
        />
      </Field>
    </FinanceReviewForm>
  );
}

export function MonthCloseForm({
  initialMonth,
  closures,
  report,
  ...form
}: FinanceEntryFormProps & {
  initialMonth: string;
  closures: FinanceBooksDto["monthlyClosures"];
  report: Pick<
    FinanceReportDto,
    "from" | "to" | "estimatedOperatingProfitMinor"
  >;
}) {
  const [month, setMonth] = useState(initialMonth);
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const lastDay = valid ? monthEnd(month) : "";
  const closure = closures.find((c) => c.month === month);
  const fullReport =
    valid && fullMonthForRange(report.from, report.to) === month;
  const net =
    closure?.pnlSnapshot.netMinor ??
    (fullReport ? report.estimatedOperatingProfitMinor : null);
  return (
    <FinanceReviewForm
      {...form}
      id="fin-cerrar-mes"
      crumb="Resultados y costos"
      badge="Cierre mensual"
      width={840}
      facts={[
        {
          label: "Mes contable seleccionado",
          value: valid ? dayLabel(month) : "Sin seleccionar",
        },
        {
          label: "Último día del período",
          value: lastDay ? dayLabel(lastDay) : "Sin fecha",
        },
        {
          label: closure ? "Resultado guardado" : "Resultado estimado del mes",
          value:
            net != null
              ? formatMoney(net)
              : valid
                ? "Se calcula al confirmar"
                : "Sin seleccionar",
        },
        {
          label: "Disponibilidad del cierre",
          value: closure
            ? "Ya cerrado. Para corregirlo, registrá un ajuste."
            : lastDay && lastDay > businessToday()
              ? "Podés cerrarlo a partir del " + dayLabel(lastDay)
              : null,
        },
      ]}
    >
      <Field label="Mes contable">
        <Input
          name="month"
          type="month"
          required
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
      </Field>
    </FinanceReviewForm>
  );
}
