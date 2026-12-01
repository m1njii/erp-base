"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  MapPin,
  Printer,
  ShieldCheck,
  Truck,
  UserPlus,
} from "lucide-react";
import {
  crearAgenciaRapidaAction,
  crearClienteRapidoAction,
  type ClienteMaestroDTO,
} from "@/features/creditos-clientes/actions";
import { facturarPedidoAction } from "@/features/facturacion-guias/actions";
import {
  aprobarPedidoAction,
  rechazarPedidoAction,
  type PedidoAprobacionDTO,
} from "@/features/ventas-pedidos/actions";
import type { ComprobanteDTO, GuiaRemisionDTO } from "@/server/security/redact";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export interface ZonaDisponibleItem {
  zona_id: string;
  codigo_zona: string;
  es_zona_defecto: boolean;
  cantidad_fisica: number;
  cantidad_reservada: number;
  cantidad_disponible: number;
}

export interface ZonaAsignadaLinea {
  zonaId: string;
  codigoZona: string;
  cantidadAsignada: number;
}

export interface MaestrosPedidoData {
  almacenId: string | null;
  listasPrecios: Array<{
    id: string;
    codigo: string;
    nombre: string;
    orden_visual: number;
  }>;
  agenciasTransporte: Array<{
    id: string;
    ruc: string;
    razon_social: string;
    direccion_agencia: string;
    ubigeo: string | null;
  }>;
  choferesVehiculos: Array<{
    id: string;
    dni_conductor: string;
    nombres_conductor: string;
    licencia_conducir: string;
    placa_tracto: string;
    marca_vehiculo: string | null;
  }>;
  vendedores: Array<{
    id: string;
    codigo_empleado: string | null;
    username: string;
    nombres_completos: string;
    rol: string;
  }>;
  seriesActivas: Array<{
    id: string;
    tipo_documento: string;
    serie: string;
    ultimo_correlativo: number;
    es_electronica: boolean;
  }>;
  zonasAlmacen: Array<{
    id: string;
    codigo_zona: string;
    pasillo: string | null;
    nivel: string | null;
    es_zona_defecto: boolean;
  }>;
}

export function generarUuidSeguro(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ---------------------------------------------------------------------------
// 1. Modal Alta Rapida de Cliente (+)
// ---------------------------------------------------------------------------
export function ModalClienteRapido({
  open,
  onClose,
  listasPrecios,
  onCreado,
}: {
  open: boolean;
  onClose: () => void;
  listasPrecios: MaestrosPedidoData["listasPrecios"];
  onCreado: (cliente: ClienteMaestroDTO) => void;
}) {
  const [tipoDocumento, setTipoDocumento] = useState<"RUC" | "DNI" | "CE" | "PAS">("RUC");
  const [numeroDocumento, setNumeroDocumento] = useState("");
  const [razonSocial, setRazonSocial] = useState("");
  const [nombreComercial, setNombreComercial] = useState("");
  const [direccionFiscal, setDireccionFiscal] = useState("");
  const [ubigeo, setUbigeo] = useState("150101");
  const [emailFacturacion, setEmailFacturacion] = useState("");
  const [celular, setCelular] = useState("");
  const [listaPrecioId, setListaPrecioId] = useState(
    listasPrecios[0]?.id ?? ""
  );
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && !listaPrecioId && listasPrecios[0]?.id) {
      setListaPrecioId(listasPrecios[0].id);
    }
  }, [open, listaPrecioId, listasPrecios]);

  const manejarGuardar = async () => {
    setError(null);
    setGuardando(true);
    try {
      const res = await crearClienteRapidoAction({
        tipoDocumento,
        numeroDocumento: numeroDocumento.trim(),
        razonSocial: razonSocial.trim(),
        nombreComercial: nombreComercial.trim() || null,
        direccionFiscal: direccionFiscal.trim(),
        ubigeo: ubigeo.trim() || null,
        emailFacturacion: emailFacturacion.trim() || null,
        celular: celular.trim() || null,
        listaPrecioId: listaPrecioId || undefined,
      });
      if (!res.ok) {
        setError(res.error.mensajeUsuario);
        return;
      }
      onCreado(res.datos);
      setNumeroDocumento("");
      setRazonSocial("");
      setNombreComercial("");
      setDireccionFiscal("");
      setEmailFacturacion("");
      setCelular("");
      onClose();
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Alta Rapida de Cliente"
      description="Registra un nuevo cliente con su direccion principal y tarifa comercial."
      className="md:max-w-xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={guardando}>
            Cancelar
          </Button>
          <Button
            variant="brand"
            loading={guardando}
            onClick={manejarGuardar}
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>{guardando ? "Registrando..." : "Crear Cliente"}</span>
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? (
          <div
            role="alert"
            className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2.5 text-xs font-medium text-[var(--status-danger-fg)]"
          >
            {error}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Tipo Doc.
            </label>
            <Select
              value={tipoDocumento}
              onChange={(e) =>
                setTipoDocumento(
                  e.target.value as "RUC" | "DNI" | "CE" | "PAS"
                )
              }
            >
              <option value="RUC">RUC (11)</option>
              <option value="DNI">DNI (8)</option>
              <option value="CE">C.E.</option>
              <option value="PAS">Pasaporte</option>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Numero Documento *
            </label>
            <Input
              value={numeroDocumento}
              onChange={(e) => setNumeroDocumento(e.target.value)}
              placeholder="Ej. 20615435725"
              className="font-tabular"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
            Razon Social / Nombre Completo *
          </label>
          <Input
            value={razonSocial}
            onChange={(e) => setRazonSocial(e.target.value)}
            placeholder="Ej. CONSTRUCTORA ANDES INDUSTRIAL S.A.C."
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Nombre Comercial
            </label>
            <Input
              value={nombreComercial}
              onChange={(e) => setNombreComercial(e.target.value)}
              placeholder="Opcional"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Lista de Precios
            </label>
            <Select
              value={listaPrecioId}
              onChange={(e) => setListaPrecioId(e.target.value)}
            >
              {listasPrecios.map((lp) => (
                <option key={lp.id} value={lp.id}>
                  {lp.nombre} ({lp.codigo})
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Direccion Fiscal *
            </label>
            <Input
              value={direccionFiscal}
              onChange={(e) => setDireccionFiscal(e.target.value)}
              placeholder="Av. / Jr. / Mz. ..."
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Ubigeo (6 dig.)
            </label>
            <Input
              value={ubigeo}
              onChange={(e) => setUbigeo(e.target.value)}
              maxLength={6}
              className="font-tabular"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              E-mail Facturacion
            </label>
            <Input
              type="email"
              value={emailFacturacion}
              onChange={(e) => setEmailFacturacion(e.target.value)}
              placeholder="facturacion@empresa.pe"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Celular
            </label>
            <Input
              value={celular}
              onChange={(e) => setCelular(e.target.value)}
              placeholder="999 999 999"
            />
          </div>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// 2. Modal Alta Rapida de Agencia de Transporte (+)
// ---------------------------------------------------------------------------
export function ModalAgenciaRapida({
  open,
  onClose,
  onCreada,
}: {
  open: boolean;
  onClose: () => void;
  onCreada: (agencia: MaestrosPedidoData["agenciasTransporte"][number]) => void;
}) {
  const [ruc, setRuc] = useState("");
  const [razonSocial, setRazonSocial] = useState("");
  const [direccionAgencia, setDireccionAgencia] = useState("");
  const [ubigeo, setUbigeo] = useState("150101");
  const [telefono, setTelefono] = useState("");
  const [registroMtc, setRegistroMtc] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const manejarGuardar = async () => {
    setError(null);
    setGuardando(true);
    try {
      const res = await crearAgenciaRapidaAction({
        ruc: ruc.trim(),
        razonSocial: razonSocial.trim(),
        direccionAgencia: direccionAgencia.trim(),
        ubigeo: ubigeo.trim() || null,
        telefono: telefono.trim() || null,
        registroMtc: registroMtc.trim() || null,
      });
      if (!res.ok) {
        setError(res.error.mensajeUsuario);
        return;
      }
      onCreada({
        id: res.datos.id,
        ruc: res.datos.ruc,
        razon_social: res.datos.razon_social,
        direccion_agencia: res.datos.direccion_agencia,
        ubigeo: res.datos.ubigeo,
      });
      setRuc("");
      setRazonSocial("");
      setDireccionAgencia("");
      setTelefono("");
      setRegistroMtc("");
      onClose();
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Alta Rapida de Agencia de Transporte"
      description="Registra una empresa transportista para despacho y Guia de Remision."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={guardando}>
            Cancelar
          </Button>
          <Button variant="primary" loading={guardando} onClick={manejarGuardar}>
            <Truck className="h-4 w-4" aria-hidden="true" />
            <span>{guardando ? "Guardando..." : "Guardar Agencia"}</span>
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? (
          <div
            role="alert"
            className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2.5 text-xs font-medium text-[var(--status-danger-fg)]"
          >
            {error}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              R.U.C. (11 dig.) *
            </label>
            <Input
              value={ruc}
              onChange={(e) => setRuc(e.target.value)}
              maxLength={11}
              className="font-tabular"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Razon Social *
            </label>
            <Input
              value={razonSocial}
              onChange={(e) => setRazonSocial(e.target.value)}
              placeholder="Ej. TRANSPORTES SHALOM S.A.C."
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Direccion de Agencia *
            </label>
            <Input
              value={direccionAgencia}
              onChange={(e) => setDireccionAgencia(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Ubigeo (6 dig.)
            </label>
            <Input
              value={ubigeo}
              onChange={(e) => setUbigeo(e.target.value)}
              maxLength={6}
              className="font-tabular"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Telefono
            </label>
            <Input
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Registro MTC
            </label>
            <Input
              value={registroMtc}
              onChange={(e) => setRegistroMtc(e.target.value)}
            />
          </div>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// 3. Modal Selector de Zonas / Racks por Item
// ---------------------------------------------------------------------------
export function ModalSelectorZonas({
  open,
  onClose,
  productoCodigo,
  productoDescripcion,
  cantidadRequerida,
  zonasDisponibles,
  zonasActuales,
  onAplicar,
}: {
  open: boolean;
  onClose: () => void;
  productoCodigo: string;
  productoDescripcion: string;
  cantidadRequerida: number;
  zonasDisponibles: ZonaDisponibleItem[];
  zonasActuales: ZonaAsignadaLinea[];
  onAplicar: (zonas: ZonaAsignadaLinea[], editadoManualmente: boolean) => void;
}) {
  const [cantidades, setCantidades] = useState<Record<string, number>>({});
  const [fueEditadoManual, setFueEditadoManual] = useState(false);

  useEffect(() => {
    if (!open) return;
    const init: Record<string, number> = {};
    for (const z of zonasActuales) {
      init[z.zonaId] = z.cantidadAsignada;
    }
    setCantidades(init);
    setFueEditadoManual(false);
  }, [open, zonasActuales]);

  const totalAsignado = Object.values(cantidades).reduce(
    (acc, val) => acc + (Number.isFinite(val) ? val : 0),
    0
  );

  const autoAsignar = () => {
    let restante = cantidadRequerida;
    const next: Record<string, number> = {};
    const ordenadas = [...zonasDisponibles].sort((a, b) => {
      if (a.es_zona_defecto !== b.es_zona_defecto) {
        return a.es_zona_defecto ? -1 : 1;
      }
      return b.cantidad_disponible - a.cantidad_disponible;
    });
    for (const z of ordenadas) {
      if (restante <= 0) break;
      if (z.cantidad_disponible <= 0) continue;
      const tomar = Math.min(restante, z.cantidad_disponible);
      next[z.zona_id] = tomar;
      restante -= tomar;
    }
    setCantidades(next);
    setFueEditadoManual(false);
  };

  const manejarConfirmar = () => {
    const resultado: ZonaAsignadaLinea[] = [];
    for (const z of zonasDisponibles) {
      const qty = Math.max(0, Math.trunc(cantidades[z.zona_id] ?? 0));
      if (qty > 0) {
        resultado.push({
          zonaId: z.zona_id,
          codigoZona: z.codigo_zona,
          cantidadAsignada: qty,
        });
      }
    }
    onAplicar(resultado, fueEditadoManual);
    onClose();
  };

  const coincide = totalAsignado === cantidadRequerida;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Asignar Zonas — ${productoCodigo}`}
      description={productoDescripcion}
      className="md:max-w-xl"
      footer={
        <>
          <Button variant="outline" onClick={autoAsignar}>
            Auto-asignar
          </Button>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={totalAsignado > 0 && !coincide}
            onClick={manejarConfirmar}
          >
            <MapPin className="h-4 w-4" aria-hidden="true" />
            <span>Aplicar ({totalAsignado}/{cantidadRequerida})</span>
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs">
          <span>
            Cantidad solicitada en linea:{" "}
            <strong className="font-tabular text-sm text-[var(--text-primary)]">
              {cantidadRequerida} unid.
            </strong>
          </span>
          <Badge variant={coincide ? "success" : "warning"}>
            Asignado: {totalAsignado} / {cantidadRequerida}
          </Badge>
        </div>

        {zonasDisponibles.length === 0 ? (
          <p className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-fg)]">
            No hay stock registrado por zonas para este producto en la sede seleccionada.
          </p>
        ) : (
          <div className="space-y-2">
            {zonasDisponibles.map((z) => {
              const val = cantidades[z.zona_id] ?? 0;
              return (
                <div
                  key={z.zona_id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-tabular text-sm font-bold text-[var(--brand-steel)]">
                        {z.codigo_zona}
                      </span>
                      {z.es_zona_defecto ? (
                        <Badge variant="neutral" className="px-1.5 py-0 text-[10px]">
                          Defecto
                        </Badge>
                      ) : null}
                    </div>
                    <p className="font-tabular text-xs text-[var(--text-secondary)]">
                      Disp: <strong>{z.cantidad_disponible}</strong> · Fis:{" "}
                      {z.cantidad_fisica} · Res: {z.cantidad_reservada}
                    </p>
                  </div>

                  <div className="w-28">
                    <Input
                      type="number"
                      min={0}
                      max={z.cantidad_disponible}
                      value={val}
                      onChange={(e) => {
                        const n = Number.parseInt(e.target.value || "0", 10);
                        setFueEditadoManual(true);
                        setCantidades((prev) => ({
                          ...prev,
                          [z.zona_id]: Number.isFinite(n)
                            ? Math.max(0, Math.min(z.cantidad_disponible, n))
                            : 0,
                        }));
                      }}
                      className="text-right font-tabular"
                      aria-label={`Cantidad a extraer de zona ${z.codigo_zona}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// 4. Modal Aprobar Pedido (con Excepcion de Morosidad/Credito)
// ---------------------------------------------------------------------------
export function ModalAprobarPedido({
  open,
  onClose,
  pedidoId,
  numeroPedido,
  requiereExcepcionSugerida,
  razonAlerta,
  aprobaciones = [],
  aprobacionesRequeridas = 1,
  esUsuarioAprobacionDirecta = false,
  onAprobado,
}: {
  open: boolean;
  onClose: () => void;
  pedidoId: string;
  numeroPedido: number;
  requiereExcepcionSugerida: boolean;
  razonAlerta: string | null;
  aprobaciones?: PedidoAprobacionDTO[];
  aprobacionesRequeridas?: number;
  esUsuarioAprobacionDirecta?: boolean;
  onAprobado: (resultado: {
    estado: string;
    aprobacionesActuales: number;
    aprobacionesRequeridas: number;
    confirmacionInmediata: boolean;
  }) => void;
}) {
  const [autorizarExcepcion, setAutorizarExcepcion] = useState(
    requiereExcepcionSugerida
  );
  const [motivo, setMotivo] = useState("");
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setAutorizarExcepcion(requiereExcepcionSugerida);
      setMotivo("");
      setError(null);
    }
  }, [open, requiereExcepcionSugerida]);

  const manejarAprobar = async () => {
    setError(null);
    setProcesando(true);
    try {
      const res = await aprobarPedidoAction({
        pedidoId,
        autorizarExcepcion,
        motivo: motivo.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error.mensajeUsuario);
        return;
      }
      onAprobado({
        estado: res.datos.pedido.estado,
        aprobacionesActuales: res.datos.aprobacionesActuales,
        aprobacionesRequeridas: res.datos.aprobacionesRequeridas,
        confirmacionInmediata: res.datos.confirmacionInmediata,
      });
      onClose();
    } finally {
      setProcesando(false);
    }
  };

  const manejarRechazar = async () => {
    if (motivo.trim().length < 3) {
      setError("Ingresa un motivo (minimo 3 caracteres) para rechazar el pedido.");
      return;
    }
    setError(null);
    setProcesando(true);
    try {
      const res = await rechazarPedidoAction({
        pedidoId,
        motivo: motivo.trim(),
      });
      if (!res.ok) {
        setError(res.error.mensajeUsuario);
        return;
      }
      onAprobado({
        estado: "RECHAZADO",
        aprobacionesActuales: 0,
        aprobacionesRequeridas,
        confirmacionInmediata: false,
      });
      onClose();
    } finally {
      setProcesando(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Aprobar Pedido #${numeroPedido}`}
      description={
        aprobacionesRequeridas > 1
          ? `Regla activa: requiere ${aprobacionesRequeridas} aprobaciones distintas (o aprobacion directa inmediata).`
          : "Compromete el stock en almacen y zonas para habilitar la facturacion."
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={procesando}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={procesando}
            onClick={manejarRechazar}
          >
            Rechazar Pedido
          </Button>
          <Button
            variant="brand"
            loading={procesando}
            onClick={manejarAprobar}
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>
              {procesando
                ? "Registrando..."
                : esUsuarioAprobacionDirecta
                  ? "Confirmar Inmediatamente"
                  : "Confirmar Aprobacion"}
            </span>
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {aprobacionesRequeridas > 1 || aprobaciones.length > 0 ? (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)]">
                Progreso de aprobaciones: {aprobaciones.length} /{" "}
                {aprobacionesRequeridas}
              </span>
              {esUsuarioAprobacionDirecta ? (
                <Badge variant="success">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  <span>Aprobacion directa habilitada</span>
                </Badge>
              ) : null}
            </div>
            {aprobaciones.length > 0 ? (
              <ul className="space-y-1 border-t border-[var(--border-subtle)] pt-2">
                {aprobaciones.map((ap) => (
                  <li
                    key={ap.id}
                    className="flex flex-wrap items-center justify-between gap-1 text-[11px]"
                  >
                    <span className="font-semibold text-[var(--text-primary)]">
                      {ap.usuario_nombre} ({ap.rol_aprobador})
                    </span>
                    <span className="font-tabular text-[var(--text-secondary)]">
                      {new Date(ap.creado_en).toLocaleString("es-PE", {
                        timeZone: "America/Lima",
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {error ? (
          <div
            role="alert"
            className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2.5 text-xs font-medium text-[var(--status-danger-fg)]"
          >
            {error}
          </div>
        ) : null}

        {razonAlerta ? (
          <div className="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-fg)]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-bold">Alerta Crediticia / Precio</p>
                <p className="mt-0.5">{razonAlerta}</p>
              </div>
            </div>
          </div>
        ) : null}

        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)]">
          <input
            type="checkbox"
            checked={autorizarExcepcion}
            onChange={(e) => setAutorizarExcepcion(e.target.checked)}
            className="h-4 w-4 accent-[var(--brand-crimson)]"
          />
          <span>
            Autorizar excepcion de morosidad o limite de credito (auditado)
          </span>
        </label>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
            Motivo / Nota de aprobacion {autorizarExcepcion ? "(recomendado)" : "(opcional)"}
          </label>
          <Input
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ej. Gerencia autoriza despacho excepcional"
          />
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// 5. Modal Facturar Pedido (Comprobante + Guia de Remision)
// ---------------------------------------------------------------------------
export function ModalFacturarPedido({
  open,
  onClose,
  pedidoId,
  numeroPedido,
  clienteTipoDoc,
  requiereGuiaInicial,
  seriesActivas,
  choferesVehiculos,
  fechaHoyLima,
  onFacturado,
}: {
  open: boolean;
  onClose: () => void;
  pedidoId: string;
  numeroPedido: number;
  clienteTipoDoc: string;
  requiereGuiaInicial: boolean;
  seriesActivas: MaestrosPedidoData["seriesActivas"];
  choferesVehiculos: MaestrosPedidoData["choferesVehiculos"];
  fechaHoyLima: string;
  onFacturado: (res: {
    comprobante: ComprobanteDTO;
    guia: GuiaRemisionDTO | null;
  }) => void;
}) {
  const [tipoComprobante, setTipoComprobante] = useState<"FACTURA" | "BOLETA">(
    clienteTipoDoc === "RUC" ? "FACTURA" : "BOLETA"
  );
  const [serieId, setSerieId] = useState("");
  const [emitirGuia, setEmitirGuia] = useState(requiereGuiaInicial);
  const [serieGuiaId, setSerieGuiaId] = useState("");
  const [modalidadTransporte, setModalidadTransporte] = useState<"01" | "02">(
    "01"
  );
  const [fechaInicioTraslado, setFechaInicioTraslado] = useState(fechaHoyLima);
  const [numeroBultos, setNumeroBultos] = useState(1);
  const [choferVehiculoId, setChoferVehiculoId] = useState("");
  const [facturando, setFacturando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emitido, setEmitido] = useState<{
    comprobante: ComprobanteDTO;
    guia: GuiaRemisionDTO | null;
  } | null>(null);

  const seriesComprobante = seriesActivas.filter(
    (s) => s.tipo_documento === tipoComprobante
  );
  const seriesGuia = seriesActivas.filter(
    (s) =>
      s.tipo_documento === "GUIA_ELECTRONICA" ||
      s.tipo_documento === "GUIA_FISICA"
  );

  useEffect(() => {
    if (!open) return;
    setEmitido(null);
    setError(null);
    setEmitirGuia(requiereGuiaInicial);
    setFechaInicioTraslado(fechaHoyLima);
    setTipoComprobante(clienteTipoDoc === "RUC" ? "FACTURA" : "BOLETA");
  }, [open, requiereGuiaInicial, fechaHoyLima, clienteTipoDoc]);

  useEffect(() => {
    const primera = seriesComprobante[0]?.id ?? "";
    if (!seriesComprobante.some((s) => s.id === serieId)) {
      setSerieId(primera);
    }
  }, [tipoComprobante, seriesComprobante, serieId]);

  useEffect(() => {
    if (emitirGuia && !seriesGuia.some((s) => s.id === serieGuiaId)) {
      setSerieGuiaId(seriesGuia[0]?.id ?? "");
    }
  }, [emitirGuia, seriesGuia, serieGuiaId]);

  const manejarFacturar = async () => {
    setError(null);
    if (!serieId) {
      setError(`No hay serie activa configurada para ${tipoComprobante}.`);
      return;
    }
    if (emitirGuia && !serieGuiaId) {
      setError("Seleccione una serie de Guia de Remision.");
      return;
    }

    setFacturando(true);
    try {
      const res = await facturarPedidoAction({
        pedidoId,
        tipoComprobante,
        serieId,
        emitirGuia,
        serieGuiaId: emitirGuia ? serieGuiaId : null,
        idempotencyKey: generarUuidSeguro(),
        transporte: emitirGuia
          ? {
              modalidadTransporte,
              fechaInicioTraslado: fechaInicioTraslado || undefined,
              numeroBultos: Math.max(1, numeroBultos),
              choferVehiculoId: choferVehiculoId || null,
            }
          : undefined,
      });

      if (!res.ok) {
        setError(res.error.mensajeUsuario);
        return;
      }

      setEmitido({
        comprobante: res.datos.comprobante,
        guia: res.datos.guia,
      });
      onFacturado({
        comprobante: res.datos.comprobante,
        guia: res.datos.guia,
      });
    } finally {
      setFacturando(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        emitido
          ? `Comprobante Emitido — ${emitido.comprobante.numero_formateado}`
          : `Facturar Pedido #${numeroPedido}`
      }
      description={
        emitido
          ? "Emision fiscal y descarga de stock/Kardex completadas."
          : "Seleccione tipo de comprobante, serie y guia de remision si corresponde."
      }
      className="md:max-w-xl"
      footer={
        emitido ? (
          <Button variant="primary" onClick={onClose}>
            Cerrar
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={facturando}>
              Cancelar
            </Button>
            <Button
              variant="brand"
              loading={facturando}
              onClick={manejarFacturar}
            >
              <FileCheck2 className="h-4 w-4" aria-hidden="true" />
              <span>{facturando ? "Emitiendo..." : "Emitir Comprobante"}</span>
            </Button>
          </>
        )
      }
    >
      {emitido ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-4 text-[var(--status-success-fg)]">
            <div className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span>
                {emitido.comprobante.tipo}{" "}
                {emitido.comprobante.numero_formateado} generada
              </span>
            </div>
            <p className="mt-1 font-tabular text-xs">
              Total: US$ {emitido.comprobante.total_usd.toFixed(2)} / S/{" "}
              {emitido.comprobante.total_pen.toFixed(2)}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/documentos/${emitido.comprobante.tipo.toLowerCase()}/${emitido.comprobante.id}/pdf?formato=a4&download=1`}
              download={`${emitido.comprobante.numero_formateado}.pdf`}
              className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--brand-primary)] px-4 text-xs font-semibold text-white"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Descargar PDF</span>
            </a>
            <a
              href={`/api/documentos/${emitido.comprobante.tipo.toLowerCase()}/${emitido.comprobante.id}/pdf?formato=a4`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--brand-steel)] px-4 text-xs font-semibold text-white"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span>Imprimir {emitido.comprobante.tipo} A4</span>
            </a>
            <a
              href={`/api/documentos/${emitido.comprobante.tipo.toLowerCase()}/${emitido.comprobante.id}/pdf?formato=ticket`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)]"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span>Ticket 80mm</span>
            </a>

            {emitido.guia ? (
              <>
                <a
                  href={`/api/documentos/guia/${emitido.guia.id}/pdf?formato=a4&download=1`}
                  download={`guia-${emitido.guia.serie}-${emitido.guia.correlativo}.pdf`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--brand-crimson)] px-4 text-xs font-semibold text-white"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>
                    PDF Guia {emitido.guia.serie}-{emitido.guia.correlativo}
                  </span>
                </a>
                <a
                  href={`/api/documentos/guia/${emitido.guia.id}/pdf?formato=ticket`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)]"
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  <span>Guia Ticket</span>
                </a>
              </>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {error ? (
            <div
              role="alert"
              className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2.5 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              {error}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Tipo de Comprobante
              </label>
              <Select
                value={tipoComprobante}
                onChange={(e) =>
                  setTipoComprobante(e.target.value as "FACTURA" | "BOLETA")
                }
              >
                <option value="FACTURA">FACTURA ELECTRONICA</option>
                <option value="BOLETA">BOLETA DE VENTA</option>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Serie Activa
              </label>
              <Select
                value={serieId}
                onChange={(e) => setSerieId(e.target.value)}
              >
                {seriesComprobante.length === 0 ? (
                  <option value="">Sin serie configurada</option>
                ) : (
                  seriesComprobante.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.serie} (Sig: {s.ultimo_correlativo + 1})
                    </option>
                  ))
                )}
              </Select>
            </div>
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={emitirGuia}
              onChange={(e) => setEmitirGuia(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand-crimson)]"
            />
            <span>Emitir Guia de Remision junto al comprobante</span>
          </label>

          {emitirGuia ? (
            <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)]/40 p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    Serie Guia (Electronica / Fisica)
                  </label>
                  <Select
                    value={serieGuiaId}
                    onChange={(e) => setSerieGuiaId(e.target.value)}
                  >
                    {seriesGuia.length === 0 ? (
                      <option value="">Sin serie de guia</option>
                    ) : (
                      seriesGuia.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.serie} (
                          {s.es_electronica ? "Electronica" : "Fisica"} · Sig:{" "}
                          {s.ultimo_correlativo + 1})
                        </option>
                      ))
                    )}
                  </Select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    Modalidad Transporte SUNAT
                  </label>
                  <Select
                    value={modalidadTransporte}
                    onChange={(e) =>
                      setModalidadTransporte(e.target.value as "01" | "02")
                    }
                  >
                    <option value="01">01 - Transporte Publico (Agencia)</option>
                    <option value="02">02 - Transporte Privado (Propio)</option>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    Inicio Traslado
                  </label>
                  <Input
                    type="date"
                    value={fechaInicioTraslado}
                    onChange={(e) => setFechaInicioTraslado(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    N° Bultos
                  </label>
                  <Input
                    type="number"
                    min={1}
                    value={numeroBultos}
                    onChange={(e) =>
                      setNumeroBultos(
                        Math.max(1, Number.parseInt(e.target.value || "1", 10))
                      )
                    }
                    className="font-tabular"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    Chofer / Vehiculo
                  </label>
                  <Select
                    value={choferVehiculoId}
                    onChange={(e) => setChoferVehiculoId(e.target.value)}
                  >
                    <option value="">Sin chofer asignado</option>
                    {choferesVehiculos.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.nombres_conductor} ({ch.placa_tracto})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
