import { useRef, useState } from "react";
import {
  ArrowRight,
  CalendarCheck,
  MagnifyingGlass,
} from "@phosphor-icons/react";
import type {
  FinanceExpenseDto,
  PayFinanceExpenseInput,
  PaymentMethodDto,
} from "@gastronomy/contracts";
import { formatMoney } from "../lib";
import "./finance-due-agenda.css";

export type DueBucket = "all" | "overdue" | "today" | "upcoming" | "paid";
const dayFormat = new Intl.DateTimeFormat("es-AR", {
  day: "numeric",
  month: "short",
});
function dateLabel(iso: string) {
  const d = new Date(iso + "T12:00:00");
  return Number.isNaN(d.getTime()) ? iso : dayFormat.format(d);
}

interface AgendaProps {
  items: FinanceExpenseDto[];
  categories: string[];
  bucket: DueBucket;
  search: string;
  category: string;
  limit: number;
  today: string;
  onBucket: (value: DueBucket) => void;
  onSearch: (value: string) => void;
  onCategory: (value: string) => void;
  onMore: () => void;
  methods: PaymentMethodDto[];
  cashOpen: boolean;
  canPay: boolean;
  busy: boolean;
  onOpenMonth: (iso: string) => void;
  onPay: (payload: PayFinanceExpenseInput) => Promise<boolean>;
}

type Draft = {
  id: string;
  revision: number;
  key: string;
  method: string;
  pin: string;
  fromCash: boolean;
};
export function FinanceDueAgenda(p: AgendaProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const sending = useRef(false);
  async function pay() {
    if (
      !draft ||
      sending.current ||
      p.busy ||
      !p.canPay ||
      !/^\d{4,8}$/.test(draft.pin) ||
      !p.methods.some((m) => m.code === draft.method) ||
      (draft.fromCash && !p.cashOpen)
    )
      return;
    sending.current = true;
    try {
      const ok = await p.onPay({
        expenseId: draft.id,
        expectedRevision: draft.revision,
        idempotencyKey: draft.key,
        paymentMethodCode: draft.method,
        fromCash: draft.fromCash,
        authorizerPin: draft.pin,
      });
      if (ok) setDraft(null);
    } finally {
      sending.current = false;
    }
  }
  return (
    <section aria-label="Agenda de vencimientos" className="fin-agenda">
      <div className="fin-agenda-kicker">Cuentas a pagar</div>
      <div className="fin-agenda-head">
        <h2>Agenda de vencimientos</h2>
        <CalendarCheck aria-hidden="true" size={28} />
      </div>
      <p className="fin-agenda-note">
        Agenda global · incluye pendientes de períodos anteriores.
      </p>
      <div className="fin-agenda-filters">
        <label>
          <MagnifyingGlass aria-hidden="true" size={14} />
          <input
            aria-label="Buscar vencimientos"
            placeholder="Buscar concepto…"
            value={p.search}
            onChange={(e) => {
              setDraft(null);
              p.onSearch(e.target.value);
            }}
          />
        </label>
        <select
          aria-label="Filtrar vencimientos"
          value={p.bucket}
          onChange={(e) => {
            setDraft(null);
            p.onBucket(e.target.value as DueBucket);
          }}
        >
          <option value="all">Todos los pendientes</option>
          <option value="overdue">Vencidos</option>
          <option value="today">Vencen hoy</option>
          <option value="upcoming">Próximos</option>
          <option value="paid">Pagados del período</option>
        </select>
        <select
          aria-label="Categoría del vencimiento"
          value={p.category}
          onChange={(e) => {
            setDraft(null);
            p.onCategory(e.target.value);
          }}
        >
          <option value="all">Todas las categorías</option>
          {p.categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <div className="fin-agenda-list">
        {p.items.slice(0, p.limit).map((item) => {
          const paid = Boolean(item.paidAt) || p.bucket === "paid";
          const day = paid
            ? (item.paidBusinessDate ?? item.paidAt?.slice(0, 10))
            : item.dueOn;
          const status = paid
            ? "Pagado"
            : item.forecast
              ? "Programado"
              : item.dueOn < p.today
                ? "Vencido"
                : item.dueOn === p.today
                  ? "Vence hoy"
                  : "Próximo";
          const editing = draft?.id === item.id && !item.forecast && !paid;
          return (
            <article className="fin-agenda-row" key={item.id}>
              <div>
                <span className="fin-agenda-badge" data-state={status}>
                  {status}
                </span>
                <h3>{item.title}</h3>
                <p>
                  {item.category}
                  {item.employeeName ? " · " + item.employeeName : ""}
                  {day && (
                    <>
                      {" "}
                      ·{" "}
                      <time dateTime={day} title={day}>
                        {dateLabel(day)}
                      </time>
                    </>
                  )}
                  {item.incurredOn !== day && (
                    <>
                      {" "}
                      · Gasto:{" "}
                      <time dateTime={item.incurredOn}>
                        {dateLabel(item.incurredOn)}
                      </time>
                    </>
                  )}
                </p>
              </div>
              <div className="fin-agenda-action">
                <strong>{formatMoney(item.amountMinor)}</strong>
                {!paid &&
                  (item.forecast ? (
                    <button
                      type="button"
                      onClick={() => p.onOpenMonth(item.dueOn)}
                    >
                      Abrir mes para pagar
                    </button>
                  ) : (
                    !editing && (
                      <button
                        type="button"
                        disabled={!p.canPay || p.busy || !p.methods.length}
                        onClick={() =>
                          setDraft({
                            id: item.id,
                            revision: item.revision ?? 0,
                            key: crypto.randomUUID(),
                            pin: "",
                            fromCash: false,
                            method: p.methods[0]!.code,
                          })
                        }
                      >
                        Registrar pago{" "}
                        <ArrowRight aria-hidden="true" size={13} />
                      </button>
                    )
                  ))}
              </div>
              {editing && draft && (
                <form
                  aria-label={`Pago de ${item.title}`}
                  className="fin-agenda-pay"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void pay();
                  }}
                >
                  <label>
                    Medio de pago
                    <select
                      aria-label={`Medio de pago de ${item.title}`}
                      value={draft.method}
                      onChange={(e) =>
                        setDraft({ ...draft, method: e.target.value })
                      }
                    >
                      {p.methods.map((m) => (
                        <option value={m.code} key={m.code}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    PIN de autorización
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={8}
                      value={draft.pin}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          pin: e.target.value.replace(/\D/g, ""),
                        })
                      }
                    />
                  </label>
                  <label className="fin-agenda-cash">
                    <input
                      type="checkbox"
                      checked={draft.fromCash}
                      disabled={!p.cashOpen || p.busy}
                      onChange={(e) =>
                        setDraft({ ...draft, fromCash: e.target.checked })
                      }
                    />
                    Desde caja
                  </label>
                  <div className="fin-agenda-submit">
                    <button
                      type="button"
                      disabled={p.busy}
                      onClick={() => setDraft(null)}
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={
                        p.busy || !p.canPay || !/^\d{4,8}$/.test(draft.pin)
                      }
                    >
                      {p.busy ? "Registrando…" : "Confirmar pago"}
                    </button>
                  </div>
                </form>
              )}
            </article>
          );
        })}
        {!p.items.length && (
          <p className="fin-agenda-empty">
            {p.bucket === "paid"
              ? "No hay gastos pagados en el período."
              : "No hay gastos pendientes que coincidan con los filtros."}
          </p>
        )}
      </div>
      {p.items.length > p.limit && (
        <div className="fin-agenda-more">
          Mostrando {p.limit} de {p.items.length} vencimientos{" "}
          <button type="button" onClick={p.onMore}>
            Mostrar más vencimientos
          </button>
        </div>
      )}
    </section>
  );
}
