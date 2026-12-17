import { useEffect, useState } from "react";
import type { BootstrapDto, FiscalAccess, UserDto } from "@gastronomy/contracts";
import { Trash, UsersThree } from "@phosphor-icons/react";
import { Button, Field, Input, Select } from "@gastronomy/ui";
import { OperationDialog, OperationFooter, OperationGrid, OperationNote, OperationSection } from "../components/operation-dialog";
import { useApiMutation } from "../api";
import { humanError } from "../lib";
import { UsersDirectory } from "./users-directory";
import { defaultFiscalAccess, FiscalAccessFields } from "./fiscal-access-fields";

function canConfigureFiscal(role: string) {
  return role !== "ADMIN" && role !== "DELIVERY_DRIVER" && typeof window !== "undefined" && typeof window.gastronomy?.fiscalHistory === "function";
}
function fiscalPermissions(permissions: readonly string[] = []): FiscalAccess[] {
  return permissions.filter((permission) => permission.startsWith("fiscal.")) as FiscalAccess[];
}

const roles = [
  ["ADMIN", "Administrador"],
  ["MANAGER", "Supervisor"],
  ["CASHIER", "Cajero"],
  ["WAITER", "Mozo"],
  ["DELIVERY_DRIVER", "Repartidor"],
] as const;
type RoleCode = (typeof roles)[number][0];

function firstAvailableStaffNumber(users: UserDto[]) {
  const used = new Set(users.map((user) => user.staffNumber));
  let candidate = 1;
  while (used.has(candidate)) candidate += 1;
  return candidate;
}

export function UsersPage({ data }: { data: BootstrapDto }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<UserDto | null>(null);
  return (
    <div className="panel-enter ua-page">
      <UsersDirectory
        users={data.users}
        roleOptions={roles}
        onCreate={() => setCreateOpen(true)}
        onEdit={setEditing}
      />
      <CreateUserModal
        open={createOpen}
        users={data.users}
        onClose={() => setCreateOpen(false)}
      />
      <EditUserModal user={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function CreateUserModal({
  open,
  users,
  onClose,
}: {
  open: boolean;
  users: UserDto[];
  onClose(): void;
}) {
  const [staffNumber, setStaffNumber] = useState("");
  const [name, setName] = useState("");
  const [roleCode, setRoleCode] = useState<RoleCode>("WAITER");
  const [pin, setPin] = useState("");
  const [authorizerPin, setAuthorizerPin] = useState("");
  const [fiscalAccess, setFiscalAccess] = useState<FiscalAccess[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setRoleCode("WAITER");
      setFiscalAccess([]);
    }
  }, [open]);
  useEffect(() => {
    if (open) {
      setStaffNumber(String(firstAvailableStaffNumber(users)));
      setError(null);
    }
  }, [open, users]);
  const isDriver = roleCode === "DELIVERY_DRIVER";
  const isPinValid = isDriver
    ? pin.length === 0 || pin.length >= 4
    : pin.length >= 4;
  const mutation = useApiMutation(
    async (input: {
      staffNumber: number;
      fullName: string;
      roleCode: RoleCode;
      pin: string;
      authorizerPin: string;
      fiscalAccess?: FiscalAccess[];
    }) => {
      if (input.roleCode === "DELIVERY_DRIVER" && !input.pin) {
        return window.gastronomy.createDriver({
          staffNumber: input.staffNumber,
          fullName: input.fullName,
          authorizerPin: input.authorizerPin,
        });
      }
      return window.gastronomy.createUser({
        staffNumber: input.staffNumber,
        fullName: input.fullName,
        roleCode: input.roleCode,
        pin: input.pin,
        authorizerPin: input.authorizerPin,
        ...(input.fiscalAccess ? { fiscalAccess: input.fiscalAccess } : {}),
      });
    },
    {
      onSuccess: () => {
        setStaffNumber("");
        setName("");
        setPin("");
        setAuthorizerPin("");
        onClose();
      },
      onError: (value) => setError(humanError(value)),
    },
  );
  const closeModal = () => {
    if (!mutation.isPending) onClose();
  };
  return (
    <OperationDialog
      open={open}
      onClose={closeModal}
      closeDisabled={mutation.isPending}
      title="Nuevo usuario"
      area="Usuarios"
      crumb="Accesos"
      width={720}
    >
      <div className="grid gap-4" aria-busy={mutation.isPending}>
        <OperationSection title="Identidad y acceso">
          <OperationGrid columns={3}>
            <Field label="Número de usuario">
              <Input
                inputMode="numeric"
                value={staffNumber}
                onChange={(event) =>
                  setStaffNumber(event.target.value.replace(/\D/g, ""))
                }
              />
            </Field>
            <Field label="Nombre completo">
              <Input
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label="Rol">
              <Select
                value={roleCode}
                onChange={(event) => {
                  const next = event.target.value as RoleCode;
                  setRoleCode(next);
                  setFiscalAccess(defaultFiscalAccess(next));
                }}
              >
                {roles.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </OperationGrid>
        </OperationSection>
        {canConfigureFiscal(roleCode) ? <FiscalAccessFields role={roleCode} value={fiscalAccess} onChange={setFiscalAccess} /> : null}
        <OperationSection title="Credencial personal">
          <OperationGrid>
            <Field label={isDriver ? "PIN del usuario (opcional)" : "PIN del usuario"}>
              <Input
                type="password"
                inputMode="numeric"
                value={pin}
                maxLength={8}
                placeholder={
                  isDriver ? "Opcional para repartidor sin acceso al sistema" : undefined
                }
                onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <Field label="PIN de autorización">
              <Input
                type="password"
                inputMode="numeric"
                value={authorizerPin}
                maxLength={8}
                onChange={(event) =>
                  setAuthorizerPin(event.target.value.replace(/\D/g, ""))
                }
              />
            </Field>
          </OperationGrid>
        </OperationSection>
        <OperationNote>
          El PIN propio identifica al nuevo usuario. El PIN de autorización confirma que
          el responsable permite crear la cuenta.
        </OperationNote>
        {error ? (
          <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{error}</p>
        ) : null}
        {mutation.isPending ? (
          <p role="status" className="text-xs font-semibold text-slate-600">
            Creando usuario…
          </p>
        ) : null}
        <OperationFooter>
          <Button variant="secondary" onClick={closeModal} disabled={mutation.isPending}>
            Cancelar
          </Button>
          <Button
            disabled={
              !name.trim() ||
              !Number.isSafeInteger(Number(staffNumber)) ||
              Number(staffNumber) <= 0 ||
              !isPinValid ||
              authorizerPin.length < 4 ||
              mutation.isPending
            }
            onClick={() =>
              mutation.mutate({
                staffNumber: Number(staffNumber),
                fullName: name,
                roleCode,
                pin,
                authorizerPin,
                ...(canConfigureFiscal(roleCode) ? { fiscalAccess } : {}),
              })
            }
          >
            <UsersThree />
            {mutation.isPending ? "Creando usuario…" : "Crear usuario"}
          </Button>
        </OperationFooter>
      </div>
    </OperationDialog>
  );
}

function EditUserModal({
  user,
  onClose,
}: {
  user: UserDto | null;
  onClose(): void;
}) {
  const [roleCode, setRoleCode] = useState<RoleCode>("WAITER");
  const [staffNumber, setStaffNumber] = useState("");
  const [active, setActive] = useState(true);
  const [newPin, setNewPin] = useState("");
  const [reason, setReason] = useState("");
  const [authorizerPin, setAuthorizerPin] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [fiscalAccess, setFiscalAccess] = useState<FiscalAccess[]>([]);
  const [fiscalChanged, setFiscalChanged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (user) {
      setRoleCode(user.roleCode as RoleCode);
      setFiscalAccess(fiscalPermissions(user.permissions));
      setFiscalChanged(false);
      setStaffNumber(String(user.staffNumber));
      setActive(user.active);
      setNewPin("");
      setReason("");
      setAuthorizerPin("");
      setDeleteConfirmation("");
      setDeleteOpen(false);
      setError(null);
    }
  }, [user]);
  const mutation = useApiMutation(
    (input: Parameters<typeof window.gastronomy.updateUser>[0]) =>
      window.gastronomy.updateUser(input),
    { onSuccess: onClose, onError: (value) => setError(humanError(value)) },
  );
  const closeModal = () => {
    if (!mutation.isPending) onClose();
  };
  const deleteMutation = useApiMutation(
    (input: Parameters<typeof window.gastronomy.deleteUser>[0]) =>
      window.gastronomy.deleteUser(input),
    { onSuccess: onClose, onError: (value) => setError(humanError(value)) },
  );
  const isChangingFromDriverToPos =
    user?.roleCode === "DELIVERY_DRIVER" && roleCode !== "DELIVERY_DRIVER";
  return (
    <OperationDialog
      open={Boolean(user)}
      onClose={closeModal}
      closeDisabled={mutation.isPending}
      title={`Editar ${user?.fullName ?? "usuario"}`}
      area="Usuarios"
      crumb="Accesos"
      width={720}
    >
      <div className="grid gap-4" aria-busy={mutation.isPending}>
        <OperationSection title="Cuenta">
          <OperationGrid columns={2}>
            <Field label="Número de usuario">
              <Input
                inputMode="numeric"
                value={staffNumber}
                onChange={(event) =>
                  setStaffNumber(event.target.value.replace(/\D/g, ""))
                }
              />
            </Field>
            <Field label="Rol">
              <Select
                value={roleCode}
                onChange={(event) => {
                  const next = event.target.value as RoleCode;
                  setRoleCode(next);
                  const original = user?.roleCode === next;
                  setFiscalAccess(original ? fiscalPermissions(user.permissions) : defaultFiscalAccess(next));
                  setFiscalChanged(!original);
                }}
              >
                {roles.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </OperationGrid>
          <label className="flex items-center gap-3 rounded-lg border border-slate-200 p-3 text-xs font-semibold">
            <input
              type="checkbox"
              checked={active}
              onChange={(event) => setActive(event.target.checked)}
              className="accent-brand-600"
            />
            Usuario activo
          </label>
        </OperationSection>
        {canConfigureFiscal(roleCode) ? <FiscalAccessFields role={roleCode} value={fiscalAccess} onChange={(value) => { setFiscalAccess(value); setFiscalChanged(true); }} /> : null}
        <OperationSection title="Seguridad y motivo">
          <OperationGrid columns={2}>
            <Field
              label={
                isChangingFromDriverToPos
                  ? "Nuevo PIN (requerido al cambiar de rol)"
                  : "Nuevo PIN (opcional)"
              }
            >
              <Input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={newPin}
                placeholder={
                  isChangingFromDriverToPos ? "Requerido para iniciar sesión" : undefined
                }
                onChange={(event) => setNewPin(event.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <Field label="Motivo">
              <Input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Cambio de función, baja, rotación de PIN…"
              />
            </Field>
            <Field label="PIN de autorización">
              <Input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={authorizerPin}
                onChange={(event) =>
                  setAuthorizerPin(event.target.value.replace(/\D/g, ""))
                }
              />
            </Field>
          </OperationGrid>
        </OperationSection>
        <OperationNote tone="warning">
          Eliminar usuario es una acción independiente y no se activa al guardar cambios.
        </OperationNote>
        {error ? (
          <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{error}</p>
        ) : null}
        {mutation.isPending ? (
          <p role="status" className="text-xs font-semibold text-slate-600">
            Guardando usuario…
          </p>
        ) : null}
        {deleteOpen && user?.id !== "user-admin" ? (
          <div className="grid gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3">
            <p className="text-xs font-semibold text-rose-700">
              Escribí el número {user?.staffNumber} para confirmar la eliminación. Si
              tiene historial, se conservará para auditoría, pero desaparecerá de la lista
              de usuarios.
            </p>
            <Input
              value={deleteConfirmation}
              inputMode="numeric"
              onChange={(event) =>
                setDeleteConfirmation(event.target.value.replace(/\D/g, ""))
              }
              aria-label="Confirmación número de usuario"
            />
          </div>
        ) : null}
        <OperationFooter>
          {user?.id !== "user-admin" ? (
            <Button
              variant="danger"
              disabled={
                mutation.isPending ||
                deleteMutation.isPending ||
                (deleteOpen &&
                  (deleteConfirmation !== String(user?.staffNumber) ||
                    !reason.trim() ||
                    authorizerPin.length < 4))
              }
              onClick={() => {
                if (!deleteOpen) {
                  setDeleteOpen(true);
                  setDeleteConfirmation("");
                  setError(null);
                  return;
                }
                deleteMutation.mutate({
                  userId: user!.id,
                  reason,
                  authorizerPin,
                });
              }}
            >
              <Trash />
              {deleteOpen ? "Confirmar eliminación" : "Eliminar usuario"}
            </Button>
          ) : null}
          <div className="flex-1" />
          <Button variant="secondary" onClick={closeModal} disabled={mutation.isPending}>
            Cancelar
          </Button>
          <Button
            disabled={
              !user ||
              !Number.isSafeInteger(Number(staffNumber)) ||
              Number(staffNumber) <= 0 ||
              !reason.trim() ||
              authorizerPin.length < 4 ||
              (isChangingFromDriverToPos
                ? newPin.length < 4
                : newPin.length > 0 && newPin.length < 4) ||
              mutation.isPending ||
              deleteMutation.isPending
            }
            onClick={() =>
              mutation.mutate({
                userId: user!.id,
                staffNumber: Number(staffNumber),
                roleCode,
                active,
                newPin: newPin || null,
                reason,
                authorizerPin,
                ...(canConfigureFiscal(roleCode) && fiscalChanged ? { fiscalAccess } : {}),
              })
            }
          >
            {mutation.isPending ? "Guardando…" : "Guardar cambios"}
          </Button>
        </OperationFooter>
      </div>
    </OperationDialog>
  );
}
