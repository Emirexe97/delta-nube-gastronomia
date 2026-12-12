import { useRef, useState } from "react";
import type { UserDto } from "@gastronomy/contracts";
import { SYSTEM_PERMISSIONS } from "@gastronomy/domain";
import { Badge, Button } from "@gastronomy/ui";
import {
  UsersThree,
  UserCheck,
  UserMinus,
  IdentificationBadge,
  MagnifyingGlass,
  FunnelSimple,
  PencilSimple,
  Plus,
  CaretDown,
} from "@phosphor-icons/react";
import { SortHeader, useTableSort } from "../components/table-sort";
import { userPermissionLabels } from "./user-permissions";
import "./users-directory.css";

function permissionCount(user: UserDto) {
  return user.permissions.includes("*")
    ? SYSTEM_PERMISSIONS.length
    : new Set(user.permissions).size;
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-AR")
    .trim();

function Permissions({ user }: { user: UserDto }) {
  const parts = userPermissionLabels(user.permissions);
  if (parts.length <= 2)
    return <span className="ua-perm-copy">{parts.join(" · ")}</span>;
  return (
    <details className="ua-permissions">
      <summary>
        <span>{permissionCount(user)} permisos</span>
        <span className="sr-only"> de {user.fullName}</span>
        <CaretDown size={13} aria-hidden />
      </summary>
      <ul>
        {parts.map((part) => (
          <li key={part}>{part}</li>
        ))}
      </ul>
    </details>
  );
}

export function UsersDirectory({
  users,
  roleOptions,
  onCreate,
  onEdit,
}: {
  users: UserDto[];
  roleOptions: ReadonlyArray<readonly [UserDto["roleCode"], string]>;
  onCreate(): void;
  onEdit(user: UserDto): void;
}) {
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [state, setState] = useState("");
  const sort = useTableSort();
  const searchInput = useRef<HTMLInputElement>(null);
  const assignedRoles = new Map(
    users.map((u) => [u.roleCode, u.roleName] as const),
  );
  const query = fold(search);
  const filtered = users.filter(
    (u) =>
      (!role || u.roleCode === role) &&
      (!state || u.active === (state === "active")) &&
      (fold(u.fullName).includes(query) ||
        ("#" + u.staffNumber).includes(query)),
  );
  const sorted = sort.rows(filtered, {
    number: (user) => user.staffNumber,
    name: (user) => user.fullName,
    role: (user) => user.roleName,
    permissions: permissionCount,
    state: (user) => !user.active,
  });
  const active = users.filter((u) => u.active).length;
  const metrics = [
    {
      title: "Usuarios registrados",
      value: users.length,
      Icon: UsersThree,
      tone: "default",
    },
    {
      title: "Usuarios activos",
      value: active,
      Icon: UserCheck,
      tone: "active",
    },
    {
      title: "Usuarios inactivos",
      value: users.length - active,
      Icon: UserMinus,
      tone: "inactive",
    },
    {
      title: "Roles en uso",
      value: assignedRoles.size,
      Icon: IdentificationBadge,
      tone: "default",
    },
  ] as const;
  const clear = () => {
    setSearch("");
    setRole("");
    setState("");
    searchInput.current?.focus();
  };
  const hasFilters = Boolean(query || role || state);
  return (
    <>
      <header className="ua-head">
        <div>
          <h2>Usuarios y permisos</h2>
        </div>
        <Button variant="secondary" onClick={onCreate}>
          <Plus size={16} aria-hidden />
          Nuevo usuario
        </Button>
      </header>
      <section className="ua-metrics" aria-label="Resumen del equipo">
        {metrics.map(({ title, value, Icon, tone }) => (
          <div className="ua-metric" key={title} data-tone={tone}>
            <Icon size={18} aria-hidden />
            <div>
              <p>{title}</p>
              <strong>{value}</strong>
            </div>
          </div>
        ))}
      </section>
      <section className="ua-card" aria-labelledby="ua-list-heading">
        <header className="ua-card-head">
          <div>
            <p className="ua-kicker">Personal</p>
            <h3 id="ua-list-heading">Directorio del equipo</h3>
          </div>
          <span className="ua-count" role="status">
            {filtered.length} de {users.length} usuarios
          </span>
        </header>
        <div className="ua-filters">
          <label className="ua-search">
            <span>Buscar usuario</span>
            <span className="ua-search-box">
              <MagnifyingGlass size={16} aria-hidden />
              <input
                type="search"
                ref={searchInput}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nombre o número de usuario"
              />
            </span>
          </label>
          <label>
            <span>Rol</span>
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="">Todos los roles</option>
              {roleOptions.map(([code, label]) => (
                <option key={code} value={code}>
                  {assignedRoles.get(code) ?? label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Estado</span>
            <select value={state} onChange={(e) => setState(e.target.value)}>
              <option value="">Todos los estados</option>
              <option value="active">Activos</option>
              <option value="inactive">Inactivos</option>
            </select>
          </label>
          {hasFilters && (
            <button type="button" className="ua-clear" onClick={clear}>
              Limpiar filtros
            </button>
          )}
        </div>
        <div className="ua-table-wrap">
          <table className="ua-table">
            <caption className="sr-only">
              Directorio del equipo: número de usuario, nombre, rol, permisos y
              estado.
            </caption>
            <thead>
              <tr>
                <SortHeader sort={sort} column="number" title="Ordenar por número de usuario">N.º</SortHeader>
                <SortHeader sort={sort} column="name">Usuario</SortHeader>
                <SortHeader sort={sort} column="role">Rol</SortHeader>
                <SortHeader sort={sort} column="permissions" title="Ordenar por cantidad de permisos">Permisos</SortHeader>
                <SortHeader sort={sort} column="state">Estado</SortHeader>
                <th scope="col">Acción</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((u) => (
                <tr key={u.id}>
                  <td>
                    <span className="ua-number">#{u.staffNumber}</span>
                  </td>
                  <th scope="row">
                    <span className="ua-name">{u.fullName}</span>
                  </th>
                  <td className="ua-role-cell">
                    <Badge>{u.roleName}</Badge>
                  </td>
                  <td>
                    <Permissions user={u} />
                  </td>
                  <td className="ua-state-cell" data-active={u.active}>
                    <Badge tone={u.active ? "green" : "slate"}>
                      <i aria-hidden />
                      {u.active ? "Activo" : "Inactivo"}
                    </Badge>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="ua-edit"
                      aria-label={`Editar ${u.fullName}`}
                      onClick={() => onEdit(u)}
                    >
                      <PencilSimple size={15} aria-hidden />
                      Editar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!filtered.length && (
          <div className="ua-empty">
            <FunnelSimple size={25} aria-hidden />
            <strong>
              {users.length
                ? "Ningún usuario coincide con los filtros"
                : "Todavía no hay usuarios cargados"}
            </strong>
            {hasFilters && (
              <button className="ua-clear" onClick={clear}>
                Ver todo el equipo
              </button>
            )}
          </div>
        )}
      </section>
    </>
  );
}
