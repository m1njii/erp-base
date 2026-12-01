"use client";

import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  actualizarUsuarioAction,
  crearUsuarioAction,
  eliminarUsuarioAction,
  type UsuarioConfigDTO,
} from "@/features/usuarios/actions";
import type { AlmacenDTO } from "@/server/security/redact";
import type { RolUsuarioInput } from "@/lib/validaciones/usuarios";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export interface ClienteBasicoDTO {
  id: string;
  numero_documento: string;
  razon_social: string;
}

const ROLES_DISPONIBLES: Array<{ value: RolUsuarioInput; label: string }> = [
  { value: "ADMIN", label: "ADMIN - Control total multitienda" },
  { value: "VENDEDOR", label: "VENDEDOR - Pedidos y cotizaciones" },
  { value: "ALMACENERO", label: "ALMACENERO - Zonas, kardex y despachos" },
  { value: "CAJA_CREDITOS", label: "CAJA_CREDITOS - Caja, T.C. y cobranzas" },
  { value: "CLIENTE", label: "CLIENTE - Portal B2B autogestion" },
];

export function UsuariosManager({
  usuarios,
  almacenes,
  clientes,
  usuarioActualId,
  isLoading,
  onMutated,
}: {
  usuarios: UsuarioConfigDTO[];
  almacenes: AlmacenDTO[];
  clientes: ClienteBasicoDTO[];
  usuarioActualId: string;
  isLoading: boolean;
  onMutated: () => Promise<void>;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [filtroRol, setFiltroRol] = useState("TODOS");
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  // Estado Modal Crear/Editar
  const [modalOpen, setModalOpen] = useState(false);
  const [modoEdicion, setModoEdicion] = useState<UsuarioConfigDTO | null>(null);
  const [codigoEmpleado, setCodigoEmpleado] = useState("");
  const [username, setUsername] = useState("");
  const [nombresCompletos, setNombresCompletos] = useState("");
  const [emailLogin, setEmailLogin] = useState("");
  const [password, setPassword] = useState("");
  const [mostrarPass, setMostrarPass] = useState(false);
  const [rol, setRol] = useState<RolUsuarioInput>("VENDEDOR");
  const [almacenDefectoId, setAlmacenDefectoId] = useState(
    almacenes[0]?.id ?? ""
  );
  const [almacenesAutorizados, setAlmacenesAutorizados] = useState<string[]>(
    almacenes[0]?.id ? [almacenes[0].id] : []
  );
  const [clienteId, setClienteId] = useState(clientes[0]?.id ?? "");
  const [fechaNacimiento, setFechaNacimiento] = useState("");
  const [pinAutorizacion, setPinAutorizacion] = useState("");
  const [activo, setActivo] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  // Estado Modal Eliminar
  const [usuarioEliminar, setUsuarioEliminar] =
    useState<UsuarioConfigDTO | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);
  const [puedeDesactivarEnLugar, setPuedeDesactivarEnLugar] = useState(false);

  const almMap = useMemo(
    () =>
      new Map(
        almacenes.map((a) => [a.id, `${a.codigo_tienda}: ${a.nombre}`])
      ),
    [almacenes]
  );

  const cliMap = useMemo(
    () =>
      new Map(
        clientes.map((c) => [c.id, `${c.numero_documento} - ${c.razon_social}`])
      ),
    [clientes]
  );

  const usuariosFiltrados = useMemo(() => {
    const term = busqueda.trim().toUpperCase();
    return usuarios.filter((u) => {
      if (filtroRol !== "TODOS" && u.rol !== filtroRol) return false;
      if (!term) return true;
      return (
        u.nombres_completos.toUpperCase().includes(term) ||
        u.username.toUpperCase().includes(term) ||
        u.email_login.toUpperCase().includes(term) ||
        (u.codigo_empleado ?? "").toUpperCase().includes(term)
      );
    });
  }, [usuarios, busqueda, filtroRol]);

  const abrirModalCrear = () => {
    setModoEdicion(null);
    setCodigoEmpleado("");
    setUsername("");
    setNombresCompletos("");
    setEmailLogin("");
    setPassword("");
    setMostrarPass(false);
    setRol("VENDEDOR");
    const sedeIni = almacenes[0]?.id ?? "";
    setAlmacenDefectoId(sedeIni);
    setAlmacenesAutorizados(sedeIni ? [sedeIni] : []);
    setClienteId(clientes[0]?.id ?? "");
    setFechaNacimiento("");
    setPinAutorizacion("");
    setActivo(true);
    setErrorForm(null);
    setModalOpen(true);
  };

  const abrirModalEditar = (u: UsuarioConfigDTO) => {
    setModoEdicion(u);
    setCodigoEmpleado(u.codigo_empleado ?? "");
    setUsername(u.username);
    setNombresCompletos(u.nombres_completos);
    setEmailLogin(u.email_login);
    setPassword("");
    setMostrarPass(false);
    setRol(u.rol as RolUsuarioInput);
    const sedeDef = u.almacen_defecto_id ?? almacenes[0]?.id ?? "";
    setAlmacenDefectoId(sedeDef);
    setAlmacenesAutorizados(
      u.almacenes_autorizados.length > 0
        ? u.almacenes_autorizados
        : sedeDef
          ? [sedeDef]
          : []
    );
    setClienteId(u.cliente_id ?? clientes[0]?.id ?? "");
    setFechaNacimiento(u.fecha_nacimiento ?? "");
    setPinAutorizacion("");
    setActivo(u.activo);
    setErrorForm(null);
    setModalOpen(true);
  };

  const toggleAlmacenAutorizado = (id: string) => {
    setAlmacenesAutorizados((prev) => {
      if (prev.includes(id)) {
        if (id === almacenDefectoId) return prev;
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const manejarCambioSedePrincipal = (nuevoId: string) => {
    setAlmacenDefectoId(nuevoId);
    if (nuevoId) {
      setAlmacenesAutorizados((prev) =>
        prev.includes(nuevoId) ? prev : [nuevoId, ...prev]
      );
    }
  };

  const manejarGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorForm(null);
    setMensajeOk(null);
    setGuardando(true);

    try {
      const esCliente = rol === "CLIENTE";
      const almObj = almacenes.find((a) => a.id === almacenDefectoId);

      if (modoEdicion) {
        const res = await actualizarUsuarioAction({
          id: modoEdicion.id,
          codigoEmpleado: codigoEmpleado.trim() || null,
          username,
          emailLogin,
          nombresCompletos,
          password: password.trim() || undefined,
          rol,
          empresaDefectoId: esCliente
            ? modoEdicion.empresa_defecto_id
            : (almObj?.empresa_id ?? modoEdicion.empresa_defecto_id),
          almacenDefectoId: esCliente ? null : almacenDefectoId || null,
          almacenesAutorizados: esCliente ? [] : almacenesAutorizados,
          clienteId: esCliente ? clienteId || null : null,
          fechaNacimiento: fechaNacimiento.trim() || null,
          pinAutorizacion: pinAutorizacion.trim() || undefined,
          activo,
        });

        if (!res.ok) {
          setErrorForm(res.error.mensajeUsuario);
          return;
        }

        setModalOpen(false);
        await onMutated();
        setMensajeOk(
          `Usuario @${res.datos.username} actualizado correctamente.`
        );
      } else {
        const res = await crearUsuarioAction({
          codigoEmpleado: codigoEmpleado.trim() || null,
          username,
          emailLogin,
          nombresCompletos,
          password,
          rol,
          empresaDefectoId: esCliente ? null : (almObj?.empresa_id ?? null),
          almacenDefectoId: esCliente ? null : almacenDefectoId || null,
          almacenesAutorizados: esCliente ? [] : almacenesAutorizados,
          clienteId: esCliente ? clienteId || null : null,
          fechaNacimiento: fechaNacimiento.trim() || null,
          pinAutorizacion: pinAutorizacion.trim() || undefined,
          activo,
        });

        if (!res.ok) {
          setErrorForm(res.error.mensajeUsuario);
          return;
        }

        setModalOpen(false);
        await onMutated();
        setMensajeOk(`Usuario @${res.datos.username} creado correctamente.`);
      }
    } finally {
      setGuardando(false);
    }
  };

  const abrirConfirmarEliminar = (u: UsuarioConfigDTO) => {
    setUsuarioEliminar(u);
    setErrorEliminar(null);
    setPuedeDesactivarEnLugar(false);
  };

  const manejarEliminar = async () => {
    if (!usuarioEliminar) return;
    setErrorEliminar(null);
    setPuedeDesactivarEnLugar(false);
    setEliminando(true);

    try {
      const res = await eliminarUsuarioAction({ id: usuarioEliminar.id });
      if (!res.ok) {
        setErrorEliminar(res.error.mensajeUsuario);
        if (
          res.error.codigo === "DOCUMENTO_INMUTABLE" &&
          usuarioEliminar.activo
        ) {
          setPuedeDesactivarEnLugar(true);
        }
        return;
      }

      const usernameBorrado = usuarioEliminar.username;
      setUsuarioEliminar(null);
      await onMutated();
      setMensajeOk(`Usuario @${usernameBorrado} eliminado del sistema.`);
    } finally {
      setEliminando(false);
    }
  };

  const manejarDesactivarDesdeEliminar = async () => {
    if (!usuarioEliminar) return;
    setErrorEliminar(null);
    setEliminando(true);

    try {
      const esCliente = usuarioEliminar.rol === "CLIENTE";
      const res = await actualizarUsuarioAction({
        id: usuarioEliminar.id,
        codigoEmpleado: usuarioEliminar.codigo_empleado,
        username: usuarioEliminar.username,
        emailLogin: usuarioEliminar.email_login,
        nombresCompletos: usuarioEliminar.nombres_completos,
        rol: usuarioEliminar.rol as RolUsuarioInput,
        empresaDefectoId: usuarioEliminar.empresa_defecto_id,
        almacenDefectoId: esCliente
          ? null
          : usuarioEliminar.almacen_defecto_id ?? almacenes[0]?.id ?? null,
        almacenesAutorizados: esCliente
          ? []
          : usuarioEliminar.almacenes_autorizados,
        clienteId: esCliente ? usuarioEliminar.cliente_id : null,
        activo: false,
      });

      if (!res.ok) {
        setErrorEliminar(res.error.mensajeUsuario);
        return;
      }

      setUsuarioEliminar(null);
      await onMutated();
      setMensajeOk(
        `Usuario @${res.datos.username} desactivado correctamente.`
      );
    } finally {
      setEliminando(false);
    }
  };

  const colUsuarios: ColumnDef<UsuarioConfigDTO, unknown>[] = [
    {
      accessorKey: "codigo_empleado",
      header: "Codigo",
      cell: ({ row }) => (
        <span className="font-tabular font-bold">
          {row.original.codigo_empleado ?? "-"}
        </span>
      ),
    },
    {
      accessorKey: "nombres_completos",
      header: "Usuario y Correo",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.nombres_completos}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            @{row.original.username} | {row.original.email_login}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "rol",
      header: "Rol",
      cell: ({ row }) => <Badge variant="brand">{row.original.rol}</Badge>,
    },
    {
      id: "alcance",
      header: "Sede / Cliente Asignado",
      cell: ({ row }) => {
        const u = row.original;
        if (u.rol === "CLIENTE") {
          return (
            <span className="text-xs text-[var(--text-secondary)]">
              {u.cliente_id
                ? cliMap.get(u.cliente_id) ?? "Cliente vinculado"
                : "Sin cliente"}
            </span>
          );
        }
        return (
          <div className="text-xs">
            <p className="font-medium text-[var(--text-primary)]">
              {u.almacen_defecto_id
                ? almMap.get(u.almacen_defecto_id) ?? "Sede asignada"
                : "Sin sede"}
            </p>
            <p className="font-tabular text-[var(--text-secondary)]">
              {u.almacenes_autorizados.length} sede(s) autorizada(s)
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: "activo",
      header: "Estado",
      cell: ({ row }) => (
        <Badge variant={row.original.activo ? "success" : "danger"}>
          {row.original.activo ? "Activo" : "Inactivo"}
        </Badge>
      ),
    },
    {
      id: "acciones",
      header: "Acciones",
      cell: ({ row }) => {
        const u = row.original;
        const esPropio = u.id === usuarioActualId;
        return (
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => abrirModalEditar(u)}
              aria-label={`Editar usuario ${u.username}`}
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Editar</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={esPropio}
              onClick={() => abrirConfirmarEliminar(u)}
              title={
                esPropio
                  ? "No puede eliminar su propia cuenta actual"
                  : "Eliminar usuario"
              }
              aria-label={`Eliminar usuario ${u.username}`}
              className="border-[var(--status-danger-border)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] disabled:opacity-45"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Eliminar</span>
            </Button>
          </div>
        );
      },
    },
  ];

  const esEdicionPropia = modoEdicion?.id === usuarioActualId;

  return (
    <div className="space-y-4">
      {mensajeOk ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-2.5 text-xs font-medium text-[var(--status-success-fg)]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{mensajeOk}</span>
          </span>
          <button
            type="button"
            onClick={() => setMensajeOk(null)}
            className="font-bold underline cursor-pointer"
          >
            Ocultar
          </button>
        </div>
      ) : null}

      {/* Barra de filtros y boton Nuevo Usuario */}
      <div className="flex flex-col gap-3 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre, @usuario o correo..."
              aria-label="Buscar usuarios"
              className="pl-9"
            />
          </div>

          <div className="sm:w-48">
            <Select
              value={filtroRol}
              onChange={(e) => setFiltroRol(e.target.value)}
              aria-label="Filtrar usuarios por rol"
            >
              <option value="TODOS">Todos los roles</option>
              {ROLES_DISPONIBLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.value}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <Button type="button" variant="primary" onClick={abrirModalCrear}>
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          <span>Nuevo Usuario</span>
        </Button>
      </div>

      <ResponsiveDataGrid
        data={usuariosFiltrados}
        columns={colUsuarios}
        getRowId={(r) => r.id}
        isLoading={isLoading}
        empty={{
          title: "Sin usuarios que coincidan",
          description:
            "Ajuste los filtros de busqueda o registre un nuevo usuario.",
          icon: <Users className="h-6 w-6" aria-hidden="true" />,
        }}
        renderMobileCard={(u) => {
          const esPropio = u.id === usuarioActualId;
          return (
            <div className="space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {u.nombres_completos}
                  </p>
                  <p className="truncate text-[var(--text-secondary)]">
                    @{u.username} | {u.email_login}
                  </p>
                </div>
                <Badge variant={u.activo ? "success" : "danger"}>
                  {u.activo ? "Activo" : "Inactivo"}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="brand">{u.rol}</Badge>
                {u.codigo_empleado ? (
                  <span className="font-tabular text-[var(--text-secondary)]">
                    Cod. {u.codigo_empleado}
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  onClick={() => abrirModalEditar(u)}
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Editar</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1 border-[var(--status-danger-border)] text-[var(--status-danger-fg)]"
                  disabled={esPropio}
                  onClick={() => abrirConfirmarEliminar(u)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Eliminar</span>
                </Button>
              </div>
            </div>
          );
        }}
      />

      {/* Modal Crear / Editar Usuario */}
      <Dialog
        open={modalOpen}
        onClose={() => !guardando && setModalOpen(false)}
        title={
          modoEdicion
            ? `Editar Usuario (@${modoEdicion.username})`
            : "Registrar Nuevo Usuario"
        }
        description={
          modoEdicion
            ? "Actualice credenciales, rol o sedes autorizadas. Los cambios sincronizan con Supabase Auth."
            : "Cree una cuenta de acceso para personal interno o cliente B2B."
        }
        className="md:max-w-2xl"
      >
        <form id="form-usuario-crud" onSubmit={manejarGuardar} className="space-y-4">
          {errorForm ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorForm}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="usr-username"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Username *
              </label>
              <Input
                id="usr-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="EJ: LUCIA.PEREZ"
                required
                minLength={3}
                maxLength={50}
              />
            </div>

            <div>
              <label
                htmlFor="usr-codigo"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Codigo de Empleado (opcional)
              </label>
              <Input
                id="usr-codigo"
                value={codigoEmpleado}
                onChange={(e) => setCodigoEmpleado(e.target.value)}
                placeholder="EJ: EMP-009"
                maxLength={20}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="usr-nombres"
              className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
            >
              Nombres Completos *
            </label>
            <Input
              id="usr-nombres"
              value={nombresCompletos}
              onChange={(e) => setNombresCompletos(e.target.value)}
              placeholder="NOMBRES Y APELLIDOS"
              required
              minLength={3}
              maxLength={150}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="usr-email"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Correo de Acceso *
              </label>
              <Input
                id="usr-email"
                type="email"
                value={emailLogin}
                onChange={(e) => setEmailLogin(e.target.value)}
                placeholder="usuario@ferremax.pe"
                required
                maxLength={150}
              />
            </div>

            <div>
              <label
                htmlFor="usr-password"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                {modoEdicion
                  ? "Nueva Contrasena (opcional)"
                  : "Contrasena Inicial *"}
              </label>
              <div className="relative">
                <Input
                  id="usr-password"
                  type={mostrarPass ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    modoEdicion
                      ? "Dejar vacio para mantener"
                      : "Minimo 8 caracteres"
                  }
                  required={!modoEdicion}
                  minLength={modoEdicion ? undefined : 8}
                  maxLength={128}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setMostrarPass((p) => !p)}
                  aria-label={
                    mostrarPass ? "Ocultar contrasena" : "Mostrar contrasena"
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {mostrarPass ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="usr-fecha-nac"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Fecha de Nacimiento
              </label>
              <Input
                id="usr-fecha-nac"
                type="date"
                value={fechaNacimiento}
                onChange={(e) => setFechaNacimiento(e.target.value)}
              />
            </div>
            <div>
              <label
                htmlFor="usr-pin"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                PIN Autorizacion Caja (4-8 digitos, opcional)
              </label>
              <Input
                id="usr-pin"
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4,8}"
                maxLength={8}
                value={pinAutorizacion}
                onChange={(e) =>
                  setPinAutorizacion(e.target.value.replace(/\D/g, ""))
                }
                placeholder={
                  modoEdicion ? "Dejar vacio para mantener" : "Ej: 4821"
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="usr-rol"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Rol en el Sistema *
              </label>
              <Select
                id="usr-rol"
                value={rol}
                disabled={esEdicionPropia}
                onChange={(e) => setRol(e.target.value as RolUsuarioInput)}
              >
                {ROLES_DISPONIBLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
              {esEdicionPropia ? (
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  No puede cambiar su propio rol de administrador.
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="usr-estado"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Estado de Cuenta
              </label>
              <Select
                id="usr-estado"
                value={activo ? "ACTIVO" : "INACTIVO"}
                disabled={esEdicionPropia}
                onChange={(e) => setActivo(e.target.value === "ACTIVO")}
              >
                <option value="ACTIVO">Activo (Acceso permitido)</option>
                <option value="INACTIVO">Inactivo (Acceso bloqueado)</option>
              </Select>
            </div>
          </div>

          {rol === "CLIENTE" ? (
            <div>
              <label
                htmlFor="usr-cliente"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Cliente B2B Vinculado *
              </label>
              <Select
                id="usr-cliente"
                value={clienteId}
                onChange={(e) => setClienteId(e.target.value)}
                required
              >
                <option value="">Seleccione un cliente...</option>
                {clientes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.numero_documento} - {c.razon_social}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <div className="space-y-3 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3">
              <div>
                <label
                  htmlFor="usr-sede-principal"
                  className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Sede / Almacen Principal *
                </label>
                <Select
                  id="usr-sede-principal"
                  value={almacenDefectoId}
                  onChange={(e) => manejarCambioSedePrincipal(e.target.value)}
                  required
                >
                  <option value="">Seleccione sede principal...</option>
                  {almacenes.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.codigo_tienda} - {a.nombre}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Sedes Autorizadas ({almacenesAutorizados.length})
                  </span>
                  <div className="flex gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setAlmacenesAutorizados(almacenes.map((a) => a.id))
                      }
                      className="font-semibold text-[var(--brand-primary)] hover:underline cursor-pointer"
                    >
                      Todas
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAlmacenesAutorizados(
                          almacenDefectoId ? [almacenDefectoId] : []
                        )
                      }
                      className="font-semibold text-[var(--text-secondary)] hover:underline cursor-pointer"
                    >
                      Solo principal
                    </button>
                  </div>
                </div>

                <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                  {almacenes.map((a) => {
                    const checked = almacenesAutorizados.includes(a.id);
                    const esPrincipal = a.id === almacenDefectoId;
                    return (
                      <label
                        key={a.id}
                        className="flex cursor-pointer items-center gap-2 rounded border border-[var(--border-subtle)] bg-white px-2.5 py-1.5 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={esPrincipal}
                          onChange={() => toggleAlmacenAutorizado(a.id)}
                          className="h-4 w-4 accent-[#0f766e]"
                        />
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {a.codigo_tienda}: {a.nombre}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-subtle)] pt-3 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={guardando}
              onClick={() => setModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" loading={guardando}>
              {modoEdicion ? "Guardar Cambios" : "Crear Usuario"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Confirmar Eliminacion */}
      <Dialog
        open={Boolean(usuarioEliminar)}
        onClose={() => !eliminando && setUsuarioEliminar(null)}
        title="Eliminar Usuario"
        description="Esta accion eliminara permanentemente el acceso y perfil del usuario."
        className="md:max-w-md"
      >
        {usuarioEliminar ? (
          <div className="space-y-4">
            <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs">
              <p className="font-bold text-[var(--text-primary)]">
                {usuarioEliminar.nombres_completos}
              </p>
              <p className="text-[var(--text-secondary)]">
                @{usuarioEliminar.username} | {usuarioEliminar.email_login} |
                Rol: {usuarioEliminar.rol}
              </p>
            </div>

            {errorEliminar ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3 text-xs font-medium text-[var(--status-danger-fg)]"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorEliminar}</span>
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                Si el usuario ya registro pedidos, aperturas de caja o
                movimientos de Kardex, el sistema resguardara el historial y te
                permitira desactivar su acceso.
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={eliminando}
                onClick={() => setUsuarioEliminar(null)}
              >
                Cancelar
              </Button>
              {puedeDesactivarEnLugar ? (
                <Button
                  type="button"
                  variant="primary"
                  loading={eliminando}
                  onClick={manejarDesactivarDesdeEliminar}
                >
                  Desactivar Usuario
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="danger"
                  loading={eliminando}
                  onClick={manejarEliminar}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Confirmar Eliminacion</span>
                </Button>
              )}
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
