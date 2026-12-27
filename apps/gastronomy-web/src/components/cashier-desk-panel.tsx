import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Field, Select } from "@gastronomy/ui";
import type { BootstrapDto } from "@gastronomy/contracts";
import { humanError } from "../lib";
import { isDemoMode } from "../demo/install-demo";
import { OperationDialog } from "./operation-dialog";

/** Compact entry point for pairing and revoking mobile cashier sessions. */
export function CashierDeskPanel({ data }: { data: BootstrapDto }) {
  const permissions = data.currentUser.permissions;
  const canManage =
    permissions.includes("settings.manage") || permissions.includes("*");
  const [open, setOpen] = useState(false);
  const status = useQuery({
    queryKey: ["cashier-mobile-desk", data.currentUser.id],
    queryFn: () => window.gastronomy.getWaiterDeskStatus({ mode: "CASHIER" }),
    enabled: canManage && open && !isDemoMode,
    refetchInterval: open && !isDemoMode ? 5_000 : false,
    retry: false,
  });
  const users = data.users.filter(
    (user) =>
      user.active &&
      ["CASHIER", "MANAGER", "ADMIN"].includes(user.roleCode) &&
      ((user.permissions.includes("orders.create") &&
        user.permissions.includes("orders.edit")) ||
        user.permissions.includes("*")),
  );
  const [selected, setSelected] = useState("");
  const userId = users.some((user) => user.id === selected)
    ? selected
    : users[0]?.id;
  const selectedUser = users.find((user) => user.id === userId);
  const canCollect = (p: string[]) => p.includes("payments.collect") || p.includes("*");
  const mayEnablePayments = !!selectedUser && canCollect(permissions) && canCollect(selectedUser.permissions);
  const [allowCashierPayments, setAllowCashierPayments] = useState(false);
  const [qr, setQr] = useState<Awaited<ReturnType<typeof window.gastronomy.issueWaiterQr>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const generation = useRef(0);
  const cashSessionId = data.cashSession?.id;
  const cashOpen = data.cashSession?.status === "OPEN";

  useEffect(() => {
    generation.current += 1;
    setQr(null);
    setMessage("");
    setAllowCashierPayments(false);
  }, [userId, data.currentUser.id, cashSessionId, cashOpen, mayEnablePayments]);
  useEffect(() => {
    if (!open) {
      generation.current += 1;
      setQr(null);
      setMessage("");
      setAllowCashierPayments(false);
    }
  }, [open]);
  useEffect(() => {
    if (!qr) return;
    const timer = window.setTimeout(
      () => setQr(null),
      Math.max(0, Date.parse(qr.expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [qr]);

  if (!canManage) return null;
  function close() {
    generation.current += 1;
    setQr(null);
    setMessage("");
    setOpen(false);
  }
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await operation();
      if (open) await status.refetch();
    } catch (error) {
      setMessage(humanError(error));
    } finally {
      setBusy(false);
    }
  }
  async function generateQr() {
    if (!userId) return;
    const issuedForUser = userId;
    const issuedForShift = cashSessionId;
    const requestGeneration = ++generation.current;
    setQr(null);
    await run(async () => {
      const issued = await window.gastronomy.issueWaiterQr({
        waiterId: issuedForUser,
        mode: "CASHIER",
        ...(mayEnablePayments && allowCashierPayments ? { allowCashierPayments: true } : {}),
      });
      if (
        generation.current !== requestGeneration ||
        !open ||
        userId !== issuedForUser ||
        cashSessionId !== issuedForShift
      )
        return;
      setQr(issued);
    });
  }

  async function copyLink() {
    if (!qr?.link || Date.parse(qr.expiresAt) <= Date.now()) return;
    try {
      await navigator.clipboard.writeText(qr.link);
      setMessage("Enlace copiado. Abrilo en la otra PC e ingresá el PIN personal.");
    } catch {
      setMessage("No se pudo copiar el enlace. Revisá el acceso al portapapeles.");
    }
  }

  const ready =
    !isDemoMode && cashOpen && !!status.data?.configured && !!userId;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Modo Cajero móvil
      </Button>
      <OperationDialog
        area="Pedidos"
        crumb="Modo Cajero móvil"
        width={620}
        open={open}
        onClose={close}
        closeDisabled={false}
        title="Vincular teléfono u otra PC"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Elegí quién va a tomar pedidos. Escaneá el QR desde el teléfono o
            copiá el enlace para abrirlo en otra PC. El enlace es de un solo uso
            y requiere el PIN personal. El acceso termina al cerrar el turno.
            Si habilitás cobros, podrá cobrar con uno o varios medios, usar el QR de
            Mercado Pago si está configurado y registrar devoluciones con PIN de autorización.
          </p>
          {isDemoMode && (
            <p role="status" className="rounded-lg bg-slate-100 p-3 text-sm">
              En la demostración podés consultar los pasos, pero la vinculación
              requiere la caja de escritorio real.
            </p>
          )}
          {!isDemoMode && !cashOpen && (
            <p className="text-sm">
              Abrí un turno de caja para vincular dispositivos.
            </p>
          )}
          {!isDemoMode && status.data && !status.data.configured && (
            <p className="text-sm">
              El servicio seguro para teléfonos no está configurado.
            </p>
          )}
          {status.error && <p role="alert">{humanError(status.error)}</p>}
          {!users.length && (
            <p className="text-sm">
              No hay usuarios activos de Caja, Gerencia o Administración con
              permiso para crear o editar pedidos.
            </p>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Usuario autorizado">
              <Select
                value={userId ?? ""}
                disabled={busy || !users.length}
                onChange={(event) => {
                  generation.current += 1;
                  setQr(null);
                  setMessage("");
                  setSelected(event.target.value);
                }}
              >
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.fullName} · {user.roleName}
                  </option>
                ))}
              </Select>
            </Field>
            <Button disabled={!ready || busy} onClick={() => void generateQr()}>
              Generar QR
            </Button>
          </div>
          {mayEnablePayments && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={allowCashierPayments}
                disabled={busy}
                onChange={(event) => {
                  generation.current += 1;
                  setQr(null);
                  setMessage("");
                  setAllowCashierPayments(event.target.checked);
                }}
              />
              Permitir cobros en esta caja
            </label>
          )}
          {qr && (
            <div className="w-fit rounded-xl border p-3 text-center">
              <img
                className="mx-auto"
                src={qr.image}
                width="224"
                height="224"
                alt="QR para vincular el Modo Cajero móvil"
              />
              <p className="my-2 text-xs">
                La invitación vence a las{" "}
                {new Date(qr.expiresAt).toLocaleTimeString("es-AR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                .
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {qr.link && (
                  <Button variant="secondary" onClick={() => void copyLink()}>
                    Copiar enlace para otra PC
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setQr(null)}>
                  Ocultar QR
                </Button>
              </div>
            </div>
          )}
          <div className="space-y-2">
            <h3 className="text-sm font-bold">Dispositivos con acceso</h3>
            {status.data?.sessions.length === 0 && (
              <p className="text-xs">No hay dispositivos vinculados.</p>
            )}
            {status.data?.sessions.map((session) => (
              <div
                key={session.id}
                className="flex items-center justify-between gap-3 text-sm"
              >
                <span>{session.name} · {session.allowCashierPayments ? "Pedidos y cobros" : "Sólo pedidos"} · hasta el cierre del turno</span>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await window.gastronomy.revokeWaiterDevice({
                        sessionId: session.id,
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
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
        </div>
      </OperationDialog>
    </>
  );
}
