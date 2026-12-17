import {
  MAX_DAILY_RANGES,
  MAX_DATE_EXCEPTIONS,
  validateWebSchedule,
  type WebDateException,
  type WebStorePolicy,
  type WebTimeRange,
} from "@gastronomy/contracts";
import { Button, Input, Select } from "@gastronomy/ui";
import { Clock, Plus, Trash } from "@phosphor-icons/react";
import { WEEKDAYS } from "./web-store-policy";

const lunch = { open: "12:00", close: "15:00" };
const dinner = { open: "19:00", close: "23:00" };

function RangeList({
  label,
  ranges,
  onChange,
}: {
  label: string;
  ranges: WebTimeRange[];
  onChange: (next: WebTimeRange[]) => void;
}) {
  const change = (index: number, key: keyof WebTimeRange, value: string) =>
    onChange(ranges.map((range, i) => (i === index ? { ...range, [key]: value } : range)));
  const next = !ranges.length
    ? lunch
    : ranges.length === 1 && ranges[0]!.close <= dinner.open && ranges[0]!.open < ranges[0]!.close
      ? dinner
      : { open: "", close: "" };
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
      {ranges.map((range, i) => (
        <div key={i} className="flex max-w-full items-center gap-2">
          <Input
            type="time"
            className="h-9 w-28 px-2 tabular-nums"
            aria-label={`Abre, ${label}, franja ${i + 1}`}
            value={range.open}
            onChange={(e) => change(i, "open", e.target.value)}
          />
          <span className="text-sm text-slate-500">a</span>
          <Input
            type="time"
            className="h-9 w-28 px-2 tabular-nums"
            aria-label={`Cierra, ${label}, franja ${i + 1}`}
            value={range.close}
            onChange={(e) => change(i, "close", e.target.value)}
          />
          {range.close && range.close < range.open && (
            <span
              className="whitespace-nowrap text-xs font-semibold text-brand-700"
              title="Cierra al día siguiente"
            >
              +1 día
            </span>
          )}
          <button
            type="button"
            aria-label={`Quitar franja ${i + 1}, ${label}`}
            className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
            onClick={() => onChange(ranges.filter((_, j) => j !== i))}
          >
            <Trash size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
      {ranges.length < MAX_DAILY_RANGES && (
        <button
          type="button"
          aria-label={"Agregar franja, " + label}
          className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-brand-700 hover:bg-brand-50"
          onClick={() => onChange([...ranges, next])}
        >
          <Plus size={14} weight="bold" aria-hidden="true" /> Agregar franja
        </button>
      )}
    </div>
  );
}

export function WebScheduleEditor({
  policy,
  update,
}: {
  policy: WebStorePolicy;
  update: (change: (current: WebStorePolicy) => WebStorePolicy) => void;
}) {
  const { weeklyHours, dateExceptions = [] } = policy;
  const scheduleError = validateWebSchedule(policy);
  const changeDay = (day: number, ranges: WebTimeRange[]) =>
    update((current) => ({
      ...current,
      weeklyHours: [
        ...current.weeklyHours.filter((hour) => hour.day !== day),
        ...ranges.map(({ open, close }) => ({ day, open, close })),
      ].sort((a, b) => a.day - b.day),
    }));
  const setExceptions = (entries: WebDateException[]) =>
    update((current) => {
      const next = { ...current };
      if (entries.length) next.dateExceptions = entries;
      else delete next.dateExceptions;
      return next;
    });
  const changeException = (index: number, patch: Partial<WebDateException>) =>
    setExceptions(dateExceptions.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  return (
    <section
      aria-label="Horarios de pedidos web"
      className="grid min-w-0 gap-3 border-t border-slate-200 pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-base font-semibold">Horarios semanales</h5>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
          <Clock size={15} aria-hidden="true" /> Hora argentina
        </span>
      </div>
      <p className="text-sm leading-5 text-slate-600">
        {weeklyHours.length
          ? "Se reciben pedidos solo dentro de las franjas. Para un corte, separá el almuerzo y la cena."
          : "Sin franjas semanales, la tienda recibe pedidos las 24 horas, salvo las excepciones."}{" "}
        Si el cierre es anterior a la apertura, la franja termina al día siguiente.
      </p>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {WEEKDAYS.map((day, index) => {
          const ranges = weeklyHours.filter((h) => h.day === index);
          const fromYesterday = weeklyHours.find(
            (h) => (h.day + 1) % 7 === index && h.close && h.close !== "00:00" && h.close < h.open,
          );
          return (
            <div
              key={day}
              className="grid min-w-0 items-center gap-1 px-3 py-2 sm:grid-cols-[8rem_minmax(0,1fr)]"
            >
              <div className="flex flex-wrap items-baseline gap-x-2 sm:block">
                <strong className="text-sm text-slate-800">{day}</strong>
                {(!ranges.length || fromYesterday) && (
                  <span className="block text-xs text-slate-500">
                    {fromYesterday
                      ? "Hasta " + fromYesterday.close + " del turno anterior"
                      : weeklyHours.length
                        ? "Cerrado"
                        : "24 horas"}
                  </span>
                )}
              </div>
              <RangeList label={day} ranges={ranges} onChange={(next) => changeDay(index, next)} />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-base font-semibold">Excepciones por fecha</h5>
        <Button
          type="button"
          variant="secondary"
          disabled={dateExceptions.length >= MAX_DATE_EXCEPTIONS}
          onClick={() => setExceptions([...dateExceptions, { date: "", hours: [] }])}
        >
          <Plus size={15} aria-hidden="true" /> Agregar excepción
        </Button>
      </div>
      <p className="text-sm leading-5 text-slate-600">
        Para feriados o días especiales. Cada fecha reemplaza el horario habitual desde las 00:00,
        incluso si quedó una franja de la noche anterior.
      </p>
      {dateExceptions.map((entry, i) => (
        <div key={i} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="grid items-center gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,14rem)_auto]">
            <Input
              type="date"
              aria-label={`Fecha de excepción ${i + 1}`}
              value={entry.date}
              onChange={(e) => changeException(i, { date: e.target.value })}
            />
            <Select
              aria-label={`Atención de excepción ${i + 1}`}
              value={entry.hours.length ? "special" : "closed"}
              onChange={(e) =>
                changeException(i, { hours: e.target.value === "closed" ? [] : [lunch] })
              }
            >
              <option value="closed">Cerrado todo el día</option>
              <option value="special">Horario especial</option>
            </Select>
            <button
              type="button"
              aria-label={`Quitar excepción ${i + 1}`}
              className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              onClick={() => setExceptions(dateExceptions.filter((_, j) => j !== i))}
            >
              <Trash size={15} aria-hidden="true" /> Quitar
            </button>
          </div>
          {entry.hours.length > 0 && (
            <RangeList
              label={`excepción ${i + 1}`}
              ranges={entry.hours}
              onChange={(hours) => changeException(i, { hours })}
            />
          )}
        </div>
      ))}
      {scheduleError && (
        <p role="alert" className="text-sm font-medium text-rose-700">
          {scheduleError}
        </p>
      )}
    </section>
  );
}
