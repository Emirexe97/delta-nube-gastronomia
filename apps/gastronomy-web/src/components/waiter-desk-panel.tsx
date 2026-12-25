import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Card, Field, HelpTip, Select } from "@gastronomy/ui";
import type { BootstrapDto, WaiterIssue, WaiterContact } from "@gastronomy/contracts";
import { humanError } from "../lib";
import { isDemoMode } from "../demo/install-demo";

export function WaiterDeskPanel({
  data,
  active = true,
}: {
  data: BootstrapDto;
  active?: boolean;
}) {
  const { permissions } = data.currentUser;
  const allowed =
    permissions.includes("settings.manage") || permissions.includes("*");
  const status = useQuery({
    queryKey: ["waiter-desk", data.currentUser.id],
    queryFn: () => window.gastronomy.getWaiterDeskStatus(),
    enabled: allowed && active && !isDemoMode,
    refetchInterval: active && !isDemoMode ? 5_000 : false,
    retry: false,
  });
  const waiters = data.users.filter((u) => u.active && u.roleCode === "WAITER");
  const [selected, select] = useState("");
  const waiter = waiters.find((w) => w.id === selected) ?? waiters[0];
  const waiterId = waiter?.id;
  const [allowTablePayments, setAllowTablePayments] = useState(false);
  const generation = useRef(0);
  const [qr, setQr] = useState<{ image: string; expiresAt: string } | null>(
    null,
  );
  const [busy, setBusy] = useState<"qr" | "revoke" | null>(null);
  const [message, setMessage] = useState("");
  const cashOpen = data.cashSession?.status === "OPEN";
  useEffect(() => {
    if (!qr) return;
    const timer = window.setTimeout(
      () => setQr(null),
      Math.max(0, Date.parse(qr.expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [qr]);
  useEffect(() => {
    generation.current++;
    setQr(null);
    setAllowTablePayments(false);
    setMessage("");
  }, [waiterId, data.cashSession?.id, cashOpen, allowed]);
  if (!allowed) return null;
  async function run(kind: "qr" | "revoke", operation: () => Promise<void>) {
    const current = generation.current;
    setBusy(kind);
    setMessage("");
    try {
      await operation();
      await status.refetch();
    } catch (error) {
      if (current === generation.current) setMessage(humanError(error));
    } finally {
      setBusy(null);
    }
  }
  function generateQr() {
    if (!waiterId) return;
    const current = generation.current;
    setQr(null);
    void run("qr", async () => {
      const issued = await window.gastronomy.issueWaiterQr({ waiterId, ...(allowTablePayments ? { allowTablePayments } : {}) });
      if (current === generation.current) setQr(issued);
    });
  }
  const ready =
    !isDemoMode &&
    cashOpen &&
    data.settings.modules.diningRoom &&
    status.data?.configured &&
    !!waiterId;
  return (
    <Card id="settings-waiter" className="scroll-mt-20 space-y-3 p-4">
      <div>
        <h3 className="text-sm font-extrabold">
          Vincular teléfonos de mozos{" "}
          <HelpTip label="Código QR">
            Vence en 2 minutos y se usa una sola vez.
          </HelpTip>
        </h3>
        <p className="text-xs text-slate-600">
          {isDemoMode
            ? "En la demostración podés elegir un mozo. Para generar el QR y vincular su teléfono, usá la caja de escritorio."
            : "Elegí al mozo y generá un QR para vincular su teléfono desde esta caja."}
        </p>
      </div>
      {!cashOpen && (
        <p className="text-xs">
          Abrí un turno de caja para vincular teléfonos.
        </p>
      )}
      {!data.settings.modules.diningRoom && (
        <p className="text-xs">
          Activá el módulo Salón y guardá la configuración.
        </p>
      )}
      {status.data && !status.data.configured && (
        <p className="text-xs">
          {status.data.automaticEnrollment
            ? "La caja todavía no recibió el acceso de mozos. Se solicita automáticamente al validar la licencia por Internet. Si el aviso persiste, consultá con soporte."
            : "El servicio para recibir pedidos desde el teléfono no está listo. Consultá con soporte."}
        </p>
      )}
      {status.data?.configured && !status.data.printerReady && (
        <p className="text-xs">
          La impresora de cocina es opcional. Sin ella, los pedidos quedan en su
          mesa de Salón y no se imprimen.
        </p>
      )}
      {!waiters.length && (
        <p className="text-xs">
          Creá un usuario activo con rol Mozo y PIN propio.
        </p>
      )}
      {status.data?.connectionError && (
        <p
          role="status"
          className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950"
        >
          No hay conexión con los teléfonos de los mozos. Revisá Internet en
          esta PC. La caja se reconecta automáticamente. Podés seguir trabajando
          y revisar pendientes en Salón → Mozos.
        </p>
      )}
      {status.error && <p role="alert">{humanError(status.error)}</p>}
      <div className="flex flex-wrap items-start gap-4">
        <div className="grid w-80 min-w-0 max-w-full gap-3">
          <Field
            label="Mozo que va a escanear"
            className="min-w-0 [&>label]:min-w-0"
          >
            <Select
              size={
                waiters.length > 1 ? Math.min(4, waiters.length) : undefined
              }
              className={
                waiters.length > 1
                  ? "!h-auto touch-pan-y overflow-y-auto overscroll-contain !px-0"
                  : undefined
              }
              value={waiterId ?? ""}
              disabled={!!busy || !waiters.length}
              onChange={(e) => select(e.target.value)}
            >
              {!waiters.length && <option value="">Sin mozos activos</option>}
              {waiters.map((w) => (
                <option
                  key={w.id}
                  value={w.id}
                  className="cursor-pointer px-3 py-2.5"
                >
                  {w.fullName} · #{w.staffNumber}
                </option>
              ))}
            </Select>
          </Field>
          {waiter && waiters.length > 4 && (
            <p className="break-words text-xs text-slate-600">
              Seleccionado:{" "}
              <strong>
                {waiter.fullName} · #{waiter.staffNumber}
              </strong>
            </p>
          )}
          {(permissions.includes("*") || permissions.includes("payments.collect")) && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allowTablePayments} disabled={!!busy || !ready}
                onChange={event => { setAllowTablePayments(event.target.checked); setQr(null); }} />
              Permitir cobros en sus mesas hasta el cierre de caja
            </label>
          )}
          <Button disabled={!ready || !!busy} onClick={generateQr}>
            {busy === "qr" ? "Generando QR…" : "Vincular teléfono"}
          </Button>
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
        </div>
        {qr && cashOpen && (
          <div className="w-72 max-w-full rounded-xl border p-3 text-center">
            <p className="break-words text-sm font-semibold">
              {waiter?.fullName} · #{waiter?.staffNumber}
            </p>
            <img
              className="mx-auto"
              src={qr.image}
              width="224"
              height="224"
              alt="QR de vinculación del teléfono del mozo seleccionado"
            />
            <p className="text-xs">
              Escaneá el código e ingresá tu PIN. Vence a las{" "}
              {clock(qr.expiresAt)} y se usa una sola vez.
            </p>
            <Button
              className="mt-2"
              variant="secondary"
              onClick={() => setQr(null)}
            >
              Ocultar QR
            </Button>
          </div>
        )}
      </div>
      <div className="flex items-center gap-1 text-xs font-bold">
        Accesos activos
        <HelpTip label="Accesos de los teléfonos">
          Podés revocar el acceso si el mozo se retira. El sistema no comprueba
          si el teléfono sigue dentro del local.
        </HelpTip>
      </div>
      <p className="text-xs text-slate-600">
        Los accesos duran hasta el cierre de caja.
      </p>
      {(isDemoMode || (status.data && !status.data.sessions.length)) && (
        <p className="text-xs">Ningún teléfono vinculado.</p>
      )}
      <div className="max-h-80 divide-y divide-slate-200 overflow-y-auto overscroll-contain" aria-label="Estado de teléfonos">
        {status.data?.sessions.map((s) => (
          <div
            key={s.id}
            className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
          >
            <div className="min-w-0 space-y-1">
              <div>
                <strong>{s.name}</strong>{s.allowTablePayments ? " · cobros habilitados" : ""} ·{" "}
                {s.expiresAt === null ? "hasta el cierre de caja" : `hasta ${clock(s.expiresAt)}`}
              </div>
              <WaiterContactStatus contact={s.contact} relayAvailable={
                !status.isError && !status.data?.relayFailed && !!status.data?.relayLastCheckedAt &&
                Date.now() - Date.parse(status.data.relayLastCheckedAt) < 15000
              } />
            </div>
            <Button
              variant="secondary"
              disabled={!!busy}
              onClick={() =>
                void run("revoke", async () => {
                  await window.gastronomy.revokeWaiterDevice({
                    sessionId: s.id,
                  });
                  setMessage("Acceso revocado.");
                })
              }
            >
              Revocar
            </Button>
          </div>
        ))}
      </div>
    </Card>
  );
}
function clock(value: string) {
  return new Date(value).toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

const issueLabels: Record<WaiterIssue, string> = {
  network: "Conexión del teléfono", box: "Caja no disponible", busy: "Servicio ocupado",
  timeout: "Tiempo de espera agotado", session: "Sesión no disponible", storage: "Almacenamiento local",
};

function WaiterContactStatus({ contact, relayAvailable }: {
  contact?: WaiterContact;
  relayAvailable: boolean;
}) {
  const age = contact ? Math.max(0, Math.floor((Date.now() - Date.parse(contact.lastContactAt)) / 1000)) : null;
  const [label, tone] = !relayAvailable ? ["Caja sin contacto con el servicio", "bg-red-50 text-red-800"] :
    age === null ? ["Sin informe del teléfono", "bg-slate-100 text-slate-700"] :
    age <= 50 ? ["Contacto reciente", "bg-emerald-50 text-emerald-800"] :
      ["Sin señal reciente o app en segundo plano", "bg-amber-50 text-amber-900"];
  return <div className="space-y-1 text-xs text-slate-600">
    <div className="flex flex-wrap items-center gap-2">
      <span className={`rounded-md px-2 py-1 font-semibold ${tone}`}>{label}</span>
      {age !== null && <span>Último contacto hace {age < 60 ? `${age} s` : `${Math.floor(age / 60)} min`}</span>}
      {contact && <span className={contact.pendingCount ? "font-semibold text-amber-900" : ""}>
        {contact.pendingCount === 1 ? "1 envío pendiente" : `${contact.pendingCount} envíos pendientes`} al último informe
      </span>}
    </div>
    {contact?.lastIssue && <p>Última interrupción: {issueLabels[contact.lastIssue]}{contact.lastIssueAt ? ` · ${new Date(contact.lastIssueAt).toLocaleString("es-AR")}` : ""}</p>}
  </div>;
}
