"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, KeyRound, Save, Search, ShieldCheck, SlidersHorizontal } from "lucide-react";
import {
  generarTokenApiCatalogoAction,
  guardarConfiguracionOperativaAction,
  obtenerConfiguracionOperativaAction,
} from "@/features/configuracion-operativa/actions";
import {
  actualizarMiPinAutorizacionAction,
  type UsuarioConfigDTO,
} from "@/features/usuarios/actions";
import {
  GuardarConfiguracionOperativaSchema,
  type ConfiguracionOperativaDTO,
} from "@/lib/validaciones/configuracion-operativa";
import { queryKeys } from "@/lib/query-keys";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ErrorState } from "@/components/feedback/ErrorState";
import { cn } from "@/components/ui/cn";

interface EmpresaOpcion {
  id: string;
  codigo: string;
  ruc: string;
  razon_social: string;
}

function SwitchControl({
  id,
  checked,
  onChange,
  label,
  description,
}: {
  id: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="min-w-0">
        <label
          htmlFor={id}
          className="block text-sm font-semibold text-[var(--text-primary)] cursor-pointer"
        >
          {label}
        </label>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-11 w-16 shrink-0 items-center rounded-full border p-1 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]",
          checked
            ? "border-[#0f766e] bg-[#0f766e]"
            : "border-[var(--border-control)] bg-slate-200"
        )}
      >
        <span
          className={cn(
            "inline-block h-8 w-8 rounded-full bg-white shadow-xs transition-transform",
            checked ? "translate-x-5" : "translate-x-0"
          )}
        />
      </button>
    </div>
  );
}

export function ParametrosOperativosManager({
  empresas,
  empresaInicialId,
  configInicial,
  usuarios,
}: {
  empresas: EmpresaOpcion[];
  empresaInicialId: string;
  configInicial: ConfiguracionOperativaDTO | null;
  usuarios: UsuarioConfigDTO[];
}) {
  const queryClient = useQueryClient();
  const [empresaId, setEmpresaId] = useState(
    empresaInicialId || empresas[0]?.id || ""
  );

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.configuracionOperativa(empresaId),
    queryFn: async () => {
      const res = await obtenerConfiguracionOperativaAction(empresaId);
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    enabled: Boolean(empresaId),
    initialData:
      configInicial && configInicial.empresa_id === empresaId
        ? configInicial
        : undefined,
    staleTime: 60_000,
  });

  const [habilitarBorradores, setHabilitarBorradores] = useState(false);
  const [habilitarFob, setHabilitarFob] = useState(false);
  const [habilitarApiCatalogo, setHabilitarApiCatalogo] = useState(false);
  const [requerirAprobacionFichas, setRequerirAprobacionFichas] = useState(false);
  const [tokenPrefijo, setTokenPrefijo] = useState<string | null>(null);
  const [tokenRecienGenerado, setTokenRecienGenerado] = useState<string | null>(null);
  const [generandoToken, setGenerandoToken] = useState(false);
  const [aprobacionesReq, setAprobacionesReq] = useState("1");
  const [usuariosDirectos, setUsuariosDirectos] = useState<string[]>([]);
  const [cajaMinPen, setCajaMinPen] = useState("0");
  const [cajaMaxPen, setCajaMaxPen] = useState("50000");
  const [filtroUsuario, setFiltroUsuario] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);
  const [miPinNuevo, setMiPinNuevo] = useState("");
  const [miPinConfirm, setMiPinConfirm] = useState("");
  const [guardandoPin, setGuardandoPin] = useState(false);
  const [errorPin, setErrorPin] = useState<string | null>(null);
  const [okPin, setOkPin] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setHabilitarBorradores(data.habilitar_borradores_ventas);
    setHabilitarFob(data.habilitar_exportacion_fob);
    setHabilitarApiCatalogo(data.habilitar_api_catalogo_externo);
    setRequerirAprobacionFichas(data.requerir_aprobacion_fichas_multimedia);
    setTokenPrefijo(data.api_catalogo_token_prefijo ?? null);
    setAprobacionesReq(String(data.aprobaciones_requeridas_pedido));
    setUsuariosDirectos(data.usuarios_aprobacion_directa);
    setCajaMinPen(String(data.caja_monto_minimo_pen));
    setCajaMaxPen(String(data.caja_monto_maximo_pen));
  }, [data]);

  const usuariosInternos = useMemo(() => {
    const q = filtroUsuario.trim().toLowerCase();
    const rolesAprobadores = new Set(["ADMIN", "CAJA_CREDITOS", "VENDEDOR"]);
    return usuarios
      .filter((u) => u.activo && rolesAprobadores.has(u.rol))
      .filter((u) => {
        if (!q) return true;
        return (
          u.nombres_completos.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.rol.toLowerCase().includes(q)
        );
      });
  }, [usuarios, filtroUsuario]);

  const toggleUsuarioDirecto = (usuarioId: string) => {
    setUsuariosDirectos((prev) =>
      prev.includes(usuarioId)
        ? prev.filter((id) => id !== usuarioId)
        : [...prev, usuarioId]
    );
  };

  const manejarGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorForm(null);
    setMensajeOk(null);

    const parsed = GuardarConfiguracionOperativaSchema.safeParse({
      empresaId,
      habilitarBorradoresVentas: habilitarBorradores,
      habilitarExportacionFob: habilitarFob,
      habilitarApiCatalogoExterno: habilitarApiCatalogo,
      requerirAprobacionFichasMultimedia: requerirAprobacionFichas,
      aprobacionesRequeridasPedido: aprobacionesReq,
      usuariosAprobacionDirecta: usuariosDirectos,
      cajaMontoMinimoPen: cajaMinPen,
      cajaMontoMaximoPen: cajaMaxPen,
    });

    if (!parsed.success) {
      setErrorForm(
        parsed.error.issues[0]?.message ?? "Revise los valores ingresados."
      );
      return;
    }

    setGuardando(true);
    try {
      const res = await guardarConfiguracionOperativaAction(parsed.data);
      if (!res.ok) {
        setErrorForm(res.error.mensajeUsuario);
        return;
      }

      queryClient.setQueryData(
        queryKeys.configuracionOperativa(empresaId),
        res.datos
      );
      setMensajeOk("Parametros operativos guardados correctamente.");
    } finally {
      setGuardando(false);
    }
  };

  if (error) {
    return (
      <ErrorState
        title="No se pudo cargar la configuracion operativa"
        message={error.message}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <form onSubmit={manejarGuardar} className="space-y-5">
      {empresas.length > 1 ? (
        <Card>
          <CardContent className="pt-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <label
                htmlFor="selector-empresa-flags"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                Empresa a configurar
              </label>
              <div className="w-full sm:w-80">
                <Select
                  id="selector-empresa-flags"
                  value={empresaId}
                  onChange={(e) => {
                    setMensajeOk(null);
                    setErrorForm(null);
                    setEmpresaId(e.target.value);
                  }}
                >
                  {empresas.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.codigo} - {emp.razon_social}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Feature Flags de Ventas */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <SlidersHorizontal
                className="h-4 w-4 text-[var(--brand-primary)]"
                aria-hidden="true"
              />
              <span>Modulos Comerciales Activables</span>
            </CardTitle>
            <CardDescription>
              Habilite o desactive funcionalidades de ventas segun la operacion de la empresa.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <SwitchControl
              id="flag-borradores-ventas"
              checked={habilitarBorradores}
              onChange={setHabilitarBorradores}
              label="Habilitar borradores en ventas"
              description="Permite guardar pedidos en estado BORRADOR antes de emitirlos o separarlos (desactivado por defecto)."
            />
            <SwitchControl
              id="flag-exportacion-fob"
              checked={habilitarFob}
              onChange={setHabilitarFob}
              label="Habilitar exportacion FOB"
              description="Activa la opcion de facturacion de exportacion FOB sin IGV en el editor de pedidos (desactivado por defecto)."
            />
            <SwitchControl
              id="flag-api-catalogo-externo"
              checked={habilitarApiCatalogo}
              onChange={setHabilitarApiCatalogo}
              label="API Externa de Estudio Multimedia"
              description="Habilita /api/catalogo/sync con token Bearer para sincronizar fotos y afiches WebP desde el estudio multi-cliente."
            />
            <SwitchControl
              id="flag-aprobacion-fichas"
              checked={requerirAprobacionFichas}
              onChange={setRequerirAprobacionFichas}
              label="Requerir aprobacion de fichas multimedia"
              description="Desactivado por defecto: las fichas subidas desde Estudio Multimedia se publican al instante. Si lo activas, quedaran pendientes hasta que un ADMIN las apruebe en Catalogo de Productos."
            />
            <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">
                    Token API de Catalogo Visual
                  </p>
                  <p className="font-tabular text-[var(--text-secondary)]">
                    Prefijo actual: {tokenPrefijo ?? "Sin token generado"} · Endpoint: /api/catalogo/sync
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={generandoToken || !empresaId}
                  onClick={async () => {
                    setErrorForm(null);
                    setGenerandoToken(true);
                    try {
                      const res = await generarTokenApiCatalogoAction(empresaId);
                      if (!res.ok) {
                        setErrorForm(res.error.mensajeUsuario);
                        return;
                      }
                      setHabilitarApiCatalogo(true);
                      setTokenPrefijo(res.datos.prefijo);
                      setTokenRecienGenerado(res.datos.tokenPlano);
                      setMensajeOk("Token API generado. Copielo ahora; no se volvera a mostrar completo.");
                      await refetch();
                    } finally {
                      setGenerandoToken(false);
                    }
                  }}
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{generandoToken ? "Generando..." : "Generar / Rotar Token"}</span>
                </Button>
              </div>
              {tokenRecienGenerado ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/40 bg-emerald-950/90 px-3 py-2 text-emerald-100">
                  <code className="break-all font-mono text-[11px]">{tokenRecienGenerado}</code>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => navigator.clipboard?.writeText(tokenRecienGenerado)}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copiar</span>
                  </Button>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>

        {/* Topes de Caja */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Topes de Apertura de Caja (PEN)
            </CardTitle>
            <CardDescription>
              Rango permitido para registrar el monto de apertura diaria en Soles.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="caja-monto-minimo"
                  className="block text-sm font-medium text-[var(--text-primary)]"
                >
                  Monto minimo (S/)
                </label>
                <Input
                  id="caja-monto-minimo"
                  type="number"
                  min={0}
                  step="0.01"
                  value={cajaMinPen}
                  onChange={(e) => setCajaMinPen(e.target.value)}
                  className="font-tabular"
                  disabled={isLoading}
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="caja-monto-maximo"
                  className="block text-sm font-medium text-[var(--text-primary)]"
                >
                  Monto maximo (S/)
                </label>
                <Input
                  id="caja-monto-maximo"
                  type="number"
                  min={0}
                  step="0.01"
                  value={cajaMaxPen}
                  onChange={(e) => setCajaMaxPen(e.target.value)}
                  className="font-tabular"
                  disabled={isLoading}
                />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Flujo de Aprobaciones de Pedido */}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck
                  className="h-4 w-4 text-[var(--brand-primary)]"
                  aria-hidden="true"
                />
                <span>Aprobaciones de Pedidos y Autorizacion Directa</span>
              </CardTitle>
              <CardDescription>
                Defina cuantas aprobaciones requiere un pedido y que usuarios confirman de inmediato aunque X sea mayor a 1.
              </CardDescription>
            </div>
            <Badge variant="steel" className="font-tabular self-start">
              {usuariosDirectos.length} con aprobacion directa
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-xs space-y-1.5">
            <label
              htmlFor="aprobaciones-requeridas"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              Aprobaciones requeridas por pedido (X)
            </label>
            <Input
              id="aprobaciones-requeridas"
              type="number"
              min={1}
              max={10}
              step={1}
              value={aprobacionesReq}
              onChange={(e) => setAprobacionesReq(e.target.value)}
              className="font-tabular"
              disabled={isLoading}
            />
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Usuarios con permiso de aprobacion directa inmediata
              </p>
              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  value={filtroUsuario}
                  onChange={(e) => setFiltroUsuario(e.target.value)}
                  placeholder="Filtrar usuario..."
                  aria-label="Filtrar usuarios con aprobacion directa"
                  className="pl-9"
                />
              </div>
            </div>

            {usuariosInternos.length === 0 ? (
              <p className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs text-[var(--text-secondary)]">
                No hay usuarios internos activos que coincidan con el filtro.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {usuariosInternos.map((u) => {
                  const marcado = usuariosDirectos.includes(u.id);
                  return (
                    <label
                      key={u.id}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center gap-3 rounded-[var(--radius-control)] border px-3 py-2.5 transition-colors",
                        marcado
                          ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]/60"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-muted)]"
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={marcado}
                        onChange={() => toggleUsuarioDirecto(u.id)}
                        className="h-4 w-4 accent-[#0f766e]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">
                          {u.nombres_completos}
                        </span>
                        <span className="block truncate font-tabular text-xs text-[var(--text-secondary)]">
                          @{u.username} | {u.rol}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {errorForm ? (
        <div
          role="alert"
          className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
        >
          {errorForm}
        </div>
      ) : null}

      {mensajeOk ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-medium text-[var(--status-success-fg)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{mensajeOk}</span>
        </div>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" loading={guardando} disabled={isLoading || !empresaId}>
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>Guardar Parametros</span>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            Mi PIN de Autorizacion (ADMIN)
          </CardTitle>
          <CardDescription>
            Define tu propio PIN numerico (4 a 8 digitos) para autorizar aperturas o excepciones de caja sin usar el PIN semilla por defecto.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="admin-pin-nuevo"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Nuevo PIN (4-8 digitos)
              </label>
              <Input
                id="admin-pin-nuevo"
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={miPinNuevo}
                onChange={(e) => setMiPinNuevo(e.target.value.replace(/\D/g, ""))}
                placeholder="Ej: 4821"
              />
            </div>
            <div>
              <label
                htmlFor="admin-pin-confirm"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Confirmar PIN
              </label>
              <Input
                id="admin-pin-confirm"
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={miPinConfirm}
                onChange={(e) => setMiPinConfirm(e.target.value.replace(/\D/g, ""))}
                placeholder="Repite tu PIN"
              />
            </div>
          </div>

          {errorPin ? (
            <p className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]">
              {errorPin}
            </p>
          ) : null}
          {okPin ? (
            <p className="rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-2 text-xs font-medium text-[var(--status-success-fg)]">
              {okPin}
            </p>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              loading={guardandoPin}
              onClick={async () => {
                setErrorPin(null);
                setOkPin(null);
                if (!/^[0-9]{4,8}$/.test(miPinNuevo)) {
                  setErrorPin("El PIN debe tener entre 4 y 8 digitos numericos.");
                  return;
                }
                if (miPinNuevo !== miPinConfirm) {
                  setErrorPin("La confirmacion no coincide con el nuevo PIN.");
                  return;
                }
                setGuardandoPin(true);
                try {
                  const res = await actualizarMiPinAutorizacionAction(miPinNuevo);
                  if (!res.ok) {
                    setErrorPin(res.error.mensajeUsuario);
                    return;
                  }
                  setMiPinNuevo("");
                  setMiPinConfirm("");
                  setOkPin("Tu PIN de autorizacion fue actualizado.");
                } finally {
                  setGuardandoPin(false);
                }
              }}
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>Actualizar Mi PIN</span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
