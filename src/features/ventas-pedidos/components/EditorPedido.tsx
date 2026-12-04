"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkCheck,
  CheckCircle2,
  Download,
  FileCheck2,
  FileText,
  MapPin,
  Plus,
  Printer,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  UserCheck,
} from "lucide-react";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import {
  buscarClientesAction,
  guardarReceptorRapidoAction,
  listarMaestrosPedidoAction,
  type ClienteMaestroDTO,
} from "@/features/creditos-clientes/actions";
import {
  buscarStockGlobalAction,
  type ProductoStockGlobalDTO,
} from "@/features/stock-catalogo/actions";
import {
  editarPedidoAprobadoAdminAction,
  guardarPedidoAction,
  type PedidoDetalleDTO,
} from "@/features/ventas-pedidos/actions";
import {
  calcularLineaPedido,
  calcularTotalesPedido,
  redondear,
  type ResultadoLineaFiscal,
} from "@/lib/calculo-fiscal";
import { queryKeys } from "@/lib/query-keys";
import type {
  ContextoOperativoDTO,
  PedidoAdminDTO,
  PedidoComercialDTO,
  PedidoSegunRolDTO,
} from "@/server/security/redact";
import { SemaforoPrecioBadge } from "@/components/feedback/SemaforoPrecioBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/components/ui/cn";
import {
  generarUuidSeguro,
  ModalAgenciaRapida,
  ModalAprobarPedido,
  ModalClienteRapido,
  ModalFacturarPedido,
  ModalSelectorZonas,
  type MaestrosPedidoData,
  type ZonaAsignadaLinea,
  type ZonaDisponibleItem,
} from "./EditorPedidoModales";

interface LineaEditor {
  localId: string;
  productoId: string;
  codigo: string;
  descripcion: string;
  medidaBusqueda: string | null;
  pesoUnitarioKg: number;
  cantidad: number;
  puUsdConIgv: number;
  costoUnitarioUsd: number;
  precioListaUsd: number;
  precioMinimoUsd: number;
  stockDisponibleTienda: number;
  zonas: ZonaAsignadaLinea[];
  zonasEditadasManualmente: boolean;
  stockZonasDisponibles: ZonaDisponibleItem[];
}

function autoAsignarZonasParaCantidad(
  cantidad: number,
  zonasDisponibles: ZonaDisponibleItem[]
): ZonaAsignadaLinea[] {
  let restante = Math.max(0, Math.trunc(cantidad));
  const resultado: ZonaAsignadaLinea[] = [];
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
    resultado.push({
      zonaId: z.zona_id,
      codigoZona: z.codigo_zona,
      cantidadAsignada: tomar,
    });
    restante -= tomar;
  }

  return resultado;
}

function construirLineasIniciales(
  detalle: PedidoDetalleDTO | null,
  esAdmin: boolean
): LineaEditor[] {
  if (!detalle) return [];
  return detalle.items.map(
    ({ item, producto, stockDisponibleTienda, zonasAsignadas, stockZonasDisponibles }) => {
      const costo =
        esAdmin && "costo_unitario_usd" in item && item.costo_unitario_usd !== null
          ? Number(item.costo_unitario_usd)
          : 0;
      const stockTienda = Number(
        stockDisponibleTienda ??
          stockZonasDisponibles.reduce(
            (acc, z) => acc + Number(z.cantidad_disponible ?? 0),
            0
          )
      );
      const pu = Number(item.pu_usd_con_igv);
      const precioLista =
        item.semaforo_precio === "OPTIMO" ? pu : redondear(pu * 1.05, 4);
      const precioMinimo =
        item.semaforo_precio === "REQUIERE_AUTORIZACION"
          ? redondear(pu * 1.02, 4)
          : pu;

      return {
        localId: item.id,
        productoId: item.producto_id,
        codigo: producto?.codigo ?? "00000000",
        descripcion: producto?.descripcion ?? "Producto",
        medidaBusqueda: producto?.medida_busqueda ?? null,
        pesoUnitarioKg: producto?.peso_kg ?? Number(item.peso_unitario_kg ?? 0),
        cantidad: Number(item.cantidad),
        puUsdConIgv: pu,
        costoUnitarioUsd: costo,
        precioListaUsd: precioLista,
        precioMinimoUsd: precioMinimo,
        stockDisponibleTienda: stockTienda,
        zonas: zonasAsignadas.map((z) => ({
          zonaId: z.zona_id,
          codigoZona: z.codigo_zona,
          cantidadAsignada: z.cantidad_asignada,
        })),
        zonasEditadasManualmente: false,
        stockZonasDisponibles,
      };
    }
  );
}

function clienteDesdeDetalle(
  detalle: PedidoDetalleDTO | null
): ClienteMaestroDTO | null {
  if (!detalle?.cliente) return null;
  const c = detalle.cliente;
  const linea = Number(c.linea_credito_usd ?? 0);
  const deuda = Number(c.deuda_actual_usd ?? 0);
  return {
    id: c.id,
    tipo_documento: c.tipo_documento,
    numero_documento: c.numero_documento,
    razon_social: c.razon_social,
    nombre_comercial: c.nombre_comercial,
    direccion_fiscal: c.direccion_fiscal,
    ubigeo: c.ubigeo,
    email_facturacion: c.email_facturacion,
    celular: c.celular,
    lista_precio_id: c.lista_precio_id,
    lista_precio_codigo: null,
    lista_precio_nombre: null,
    vendedor_asignado_id:
      "vendedor_id" in detalle.pedido ? detalle.pedido.vendedor_id : null,
    condicion_habitual:
      c.condicion_habitual === "CREDITO" ? "CREDITO" : "CONTADO",
    dias_credito_autorizados: c.dias_credito_autorizados,
    linea_credito_usd: linea,
    deuda_actual_usd: deuda,
    credito_disponible_usd: Math.max(0, redondear(linea - deuda, 2)),
    es_moroso: c.es_moroso,
    bloqueado_venta: c.bloqueado_venta,
    direcciones: c.direcciones,
    contactos: c.contactos,
  };
}

function esPedidoInterno(
  p: PedidoSegunRolDTO | null
): p is PedidoAdminDTO | PedidoComercialDTO {
  return (
    p !== null &&
    "lista_precio_id" in p &&
    typeof (p as { lista_precio_id?: unknown }).lista_precio_id === "string"
  );
}

export function EditorPedido({
  contextoInicial,
  maestrosIniciales,
  detalleInicial,
  modoInicial,
  productoPreseleccionado,
  fechaHoyLima,
}: {
  contextoInicial: ContextoOperativoDTO;
  maestrosIniciales: MaestrosPedidoData;
  detalleInicial: PedidoDetalleDTO | null;
  modoInicial: "pedido" | "separacion";
  productoPreseleccionado: ProductoStockGlobalDTO | null;
  fechaHoyLima: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data: contexto } = useQuery({
    queryKey: queryKeys.contextoOperativo,
    queryFn: async () => {
      const res = await obtenerContextoOperativo();
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData: contextoInicial,
    staleTime: 60_000,
  });

  const esAdmin = contexto.perfil.rol === "ADMIN";
  const habilitarExportacionFob =
    contexto.configuracionOperativa.habilitar_exportacion_fob;
  const aprobacionesRequeridas =
    detalleInicial?.aprobacionesRequeridas ??
    contexto.configuracionOperativa.aprobaciones_requeridas_pedido;
  const aprobacionesRegistradas = detalleInicial?.aprobaciones ?? [];
  const esUsuarioAprobacionDirecta =
    contexto.configuracionOperativa.usuarios_aprobacion_directa.includes(
      contexto.perfil.id
    );
  const usuarioYaAprobo = aprobacionesRegistradas.some(
    (ap) => ap.usuario_id === contexto.perfil.id
  );

  const puedeCrearOEditar =
    contexto.perfil.rol === "ADMIN" ||
    contexto.perfil.rol === "VENDEDOR" ||
    contexto.perfil.rol === "CAJA_CREDITOS";
  const puedeAprobarOFacturar =
    contexto.perfil.rol === "ADMIN" ||
    contexto.perfil.rol === "CAJA_CREDITOS";
  const puedeAprobarPedido =
    puedeAprobarOFacturar ||
    esUsuarioAprobacionDirecta ||
    (aprobacionesRequeridas > 1 && contexto.perfil.rol === "VENDEDOR");

  const pedidoActual = detalleInicial?.pedido ?? null;
  const pedidoInterno = esPedidoInterno(pedidoActual) ? pedidoActual : null;
  const esEdicionAdminAprobado =
    esAdmin && pedidoActual?.estado === "APROBADO";
  const esEditablePorEstado =
    !pedidoActual ||
    [
      "BORRADOR",
      "PROFORMA",
      "SEPARADO",
      "PENDIENTE_APROBACION",
      "RECHAZADO",
    ].includes(pedidoActual.estado) ||
    esEdicionAdminAprobado;
  const editable = puedeCrearOEditar && esEditablePorEstado;

  // Estado de cabecera comercial, crediticia y logistica
  const [almacenId, setAlmacenId] = useState<string>(
    pedidoActual?.almacen_id ??
      maestrosIniciales.almacenId ??
      contexto.almacenActivo?.id ??
      ""
  );
  const [maestros, setMaestros] =
    useState<MaestrosPedidoData>(maestrosIniciales);

  const [clienteSeleccionado, setClienteSeleccionado] =
    useState<ClienteMaestroDTO | null>(() =>
      clienteDesdeDetalle(detalleInicial)
    );
  const [busquedaCliente, setBusquedaCliente] = useState("");
  const [clientesSugeridos, setClientesSugeridos] = useState<
    ClienteMaestroDTO[]
  >([]);
  const [cargandoClientes, setCargandoClientes] = useState(false);
  const [dropdownClientesAbierto, setDropdownClientesAbierto] = useState(false);
  const clienteBoxRef = useRef<HTMLDivElement>(null);

  const [receptorNombre, setReceptorNombre] = useState<string>(
    pedidoInterno?.receptor_nombre ?? ""
  );
  const [receptorDni, setReceptorDni] = useState<string>(
    pedidoInterno?.receptor_dni ?? ""
  );
  const [guardandoReceptor, setGuardandoReceptor] = useState(false);

  const [puntoEntregaDireccion, setPuntoEntregaDireccion] = useState<string>(
    pedidoActual?.punto_entrega_direccion ?? ""
  );
  const [puntoEntregaUbigeo, setPuntoEntregaUbigeo] = useState<string>(
    pedidoActual?.punto_entrega_ubigeo ?? ""
  );
  const [agenciaTransporteId, setAgenciaTransporteId] = useState<string>(
    pedidoActual && "agencia_transporte_id" in pedidoActual
      ? pedidoActual.agencia_transporte_id ?? ""
      : ""
  );
  const [tipoTransporte, setTipoTransporte] = useState<"PRIVADO" | "PUBLICO">(
    pedidoActual && "tipo_transporte" in pedidoActual && pedidoActual.tipo_transporte === "PUBLICO"
      ? "PUBLICO"
      : "PRIVADO"
  );

  const [condicionVenta, setCondicionVenta] = useState<"CONTADO" | "CREDITO">(
    pedidoActual?.condicion_venta ?? "CONTADO"
  );
  const [diasVencimiento, setDiasVencimiento] = useState<number>(
    pedidoActual?.dias_vencimiento ?? 0
  );
  const [modalidadCobroCredito, setModalidadCobroCredito] = useState<string>(
    pedidoInterno?.modalidad_cobro_credito ?? "CONFIANZA"
  );
  const [monedaFacturacion, setMonedaFacturacion] = useState<"USD" | "PEN">(
    pedidoActual?.moneda_facturacion ?? "USD"
  );
  const [esExportacionFob, setEsExportacionFob] = useState<boolean>(
    pedidoActual?.es_exportacion_fob ?? false
  );
  const [listaPrecioId, setListaPrecioId] = useState<string>(
    pedidoInterno?.lista_precio_id ??
      maestrosIniciales.listasPrecios[0]?.id ??
      ""
  );
  const [vendedorId, setVendedorId] = useState<string>(
    pedidoInterno?.vendedor_id ?? contexto.perfil.id
  );
  const [fechaDespachoProgramada, setFechaDespachoProgramada] = useState<string>(
    pedidoActual?.fecha_despacho_programada ?? fechaHoyLima
  );
  const [notaRuta, setNotaRuta] = useState<string>(
    pedidoActual?.nota_ruta ?? ""
  );
  const [ordenCompraCliente, setOrdenCompraCliente] = useState<string>(
    pedidoActual && "orden_compra_cliente" in pedidoActual
      ? pedidoActual.orden_compra_cliente ?? ""
      : ""
  );
  const [observacionesDespachoPago, setObservacionesDespachoPago] =
    useState<string>(
      pedidoActual && "observaciones_despacho_pago" in pedidoActual
        ? pedidoActual.observaciones_despacho_pago ?? ""
        : ""
    );
  const [adelantoUsd, setAdelantoUsd] = useState<string>(() => {
    const val =
      pedidoActual && "adelanto_usd" in pedidoActual
        ? Number(pedidoActual.adelanto_usd ?? 0)
        : 0;
    return val > 0 ? val.toFixed(2) : "0";
  });
  const [requiereGuia, setRequiereGuia] = useState<boolean>(
    pedidoInterno ? pedidoInterno.requiere_guia : true
  );

  // Grilla de items
  const [lineas, setLineas] = useState<LineaEditor[]>(() =>
    construirLineasIniciales(detalleInicial, esAdmin)
  );
  const preloadedRef = useRef(false);

  // Buscador autocompletado de productos
  const [busquedaProducto, setBusquedaProducto] = useState("");
  const [productosSugeridos, setProductosSugeridos] = useState<
    ProductoStockGlobalDTO[]
  >([]);
  const [cargandoProductos, setCargandoProductos] = useState(false);
  const [dropdownProductosAbierto, setDropdownProductosAbierto] =
    useState(false);
  const productoBoxRef = useRef<HTMLDivElement>(null);

  // Modales
  const [modalClienteAbierto, setModalClienteAbierto] = useState(false);
  const [modalAgenciaAbierto, setModalAgenciaAbierto] = useState(false);
  const [lineaEditandoZonasId, setLineaEditandoZonasId] = useState<
    string | null
  >(null);
  const [modalAprobarAbierto, setModalAprobarAbierto] = useState(false);
  const [modalFacturarAbierto, setModalFacturarAbierto] = useState(false);

  // Estado de transaccion / feedback
  const [enviandoAccion, setEnviandoAccion] = useState<string | null>(null);
  const [mensajeError, setMensajeError] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);

  const tcTienda =
    pedidoActual?.tc_tienda_aplicado ??
    contexto.tcVigente?.tc_tienda_venta ??
    3.51;
  const tcSunat =
    pedidoActual?.tc_sunat_aplicado ??
    contexto.tcVigente?.tc_sunat_venta ??
    3.51;

  // Cerrar dropdowns al hacer clic fuera
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (
        dropdownClientesAbierto &&
        clienteBoxRef.current &&
        !clienteBoxRef.current.contains(e.target as Node)
      ) {
        setDropdownClientesAbierto(false);
      }
      if (
        dropdownProductosAbierto &&
        productoBoxRef.current &&
        !productoBoxRef.current.contains(e.target as Node)
      ) {
        setDropdownProductosAbierto(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [dropdownClientesAbierto, dropdownProductosAbierto]);

  // Refrescar maestros cuando cambia la tienda despachadora en pedido nuevo
  useEffect(() => {
    if (!almacenId || almacenId === maestros.almacenId) return;
    let cancelado = false;
    listarMaestrosPedidoAction(almacenId).then((res) => {
      if (!cancelado && res.ok) {
        setMaestros(res.datos);
      }
    });
    return () => {
      cancelado = true;
    };
  }, [almacenId, maestros.almacenId]);

  // Precargar producto si viene desde Stock Global (?productoId=...)
  useEffect(() => {
    if (
      preloadedRef.current ||
      !productoPreseleccionado ||
      detalleInicial !== null
    ) {
      return;
    }
    preloadedRef.current = true;
    agregarProductoALinea(productoPreseleccionado);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productoPreseleccionado, detalleInicial]);

  // Busqueda de clientes debounced
  useEffect(() => {
    if (!dropdownClientesAbierto) return;
    let cancelado = false;
    setCargandoClientes(true);
    const t = window.setTimeout(async () => {
      try {
        const res = await buscarClientesAction(busquedaCliente.trim());
        if (!cancelado && res.ok) {
          setClientesSugeridos(res.datos);
        }
      } finally {
        if (!cancelado) setCargandoClientes(false);
      }
    }, 200);
    return () => {
      cancelado = true;
      window.clearTimeout(t);
    };
  }, [busquedaCliente, dropdownClientesAbierto]);

  // Busqueda de productos debounced
  useEffect(() => {
    if (!dropdownProductosAbierto) return;
    let cancelado = false;
    setCargandoProductos(true);
    const t = window.setTimeout(async () => {
      try {
        const res = await buscarStockGlobalAction(
          busquedaProducto.trim(),
          almacenId || null
        );
        if (!cancelado && res.ok) {
          setProductosSugeridos(res.datos.productos);
        }
      } finally {
        if (!cancelado) setCargandoProductos(false);
      }
    }, 200);
    return () => {
      cancelado = true;
      window.clearTimeout(t);
    };
  }, [busquedaProducto, dropdownProductosAbierto, almacenId]);

  const seleccionarCliente = (cli: ClienteMaestroDTO) => {
    setClienteSeleccionado(cli);
    setDropdownClientesAbierto(false);
    setBusquedaCliente("");
    setCondicionVenta(cli.condicion_habitual);
    setDiasVencimiento(
      cli.condicion_habitual === "CREDITO" ? cli.dias_credito_autorizados : 0
    );
    if (cli.lista_precio_id) {
      setListaPrecioId(cli.lista_precio_id);
    }
    if (cli.vendedor_asignado_id) {
      setVendedorId(cli.vendedor_asignado_id);
    }
    const dirPrincipal =
      cli.direcciones.find((d) => d.es_principal) ?? cli.direcciones[0];
    setPuntoEntregaDireccion(
      dirPrincipal?.direccion_entrega ?? cli.direccion_fiscal
    );
    setPuntoEntregaUbigeo(dirPrincipal?.ubigeo ?? cli.ubigeo ?? "");

    const receptorDef =
      cli.contactos.find((c) => c.es_receptor_autorizado) ?? cli.contactos[0];
    if (receptorDef) {
      setReceptorNombre(receptorDef.nombres_completos);
      setReceptorDni(receptorDef.dni);
    }
  };

  const agregarProductoALinea = (prod: ProductoStockGlobalDTO) => {
    const stSede = prod.stockPorAlmacen.find(
      (s) => "almacen_id" in s && s.almacen_id === almacenId
    );
    const stockDisp =
      stSede && "stock_disponible" in stSede
        ? Number(stSede.stock_disponible)
        : 0;

    if (stockDisp <= 0) {
      setMensajeError(
        `El producto ${prod.codigo} no tiene stock disponible en la sede activa (En stock: 0).`
      );
      setDropdownProductosAbierto(false);
      return;
    }

    const costoUsd =
      esAdmin && stSede && "costo_promedio_usd" in stSede
        ? Number(stSede.costo_promedio_usd)
        : 0;

    const precioListaObj =
      prod.precios.find((p) => p.lista_precio_id === listaPrecioId) ??
      prod.precios[0];
    const precioListaUsd = precioListaObj?.precio_usd_con_igv ?? 0;
    const precioMinimoUsd =
      precioListaObj?.precio_minimo_usd_con_igv ?? precioListaUsd;

    const zonasSede: ZonaDisponibleItem[] = prod.zonasPorAlmacen
      .filter((z) => z.almacen_id === almacenId && z.cantidad_disponible > 0)
      .map((z) => ({
        zona_id: z.zona_id,
        codigo_zona: z.codigo_zona,
        es_zona_defecto: z.es_zona_defecto,
        cantidad_fisica: z.cantidad_fisica,
        cantidad_reservada: z.cantidad_reservada,
        cantidad_disponible: z.cantidad_disponible,
      }));

    const zonasIniciales = autoAsignarZonasParaCantidad(1, zonasSede);

    setMensajeError(null);
    setLineas((prev) => [
      ...prev,
      {
        localId: generarUuidSeguro(),
        productoId: prod.id,
        codigo: prod.codigo,
        descripcion: prod.descripcion,
        medidaBusqueda: prod.medida_busqueda,
        pesoUnitarioKg: prod.peso_kg,
        cantidad: 1,
        puUsdConIgv: precioListaUsd,
        costoUnitarioUsd: costoUsd,
        precioListaUsd,
        precioMinimoUsd,
        stockDisponibleTienda: stockDisp,
        zonas: zonasIniciales,
        zonasEditadasManualmente: false,
        stockZonasDisponibles: zonasSede,
      },
    ]);
    setDropdownProductosAbierto(false);
    setBusquedaProducto("");
  };

  const actualizarCantidadLinea = (localId: string, rawValue: string) => {
    const parsed = Number.parseInt(rawValue || "1", 10);
    const baseQty = Number.isFinite(parsed) ? Math.max(1, parsed) : 1;

    setLineas((prev) =>
      prev.map((x) => {
        if (x.localId !== localId) return x;
        const maxPermitido = Math.max(0, x.stockDisponibleTienda);
        if (maxPermitido > 0 && baseQty > maxPermitido) {
          setMensajeError(
            `Stock insuficiente para ${x.codigo}: maximo disponible en sede es ${maxPermitido}.`
          );
          const qtyTope = maxPermitido;
          return {
            ...x,
            cantidad: qtyTope,
            zonas: x.zonasEditadasManualmente
              ? x.zonas
              : autoAsignarZonasParaCantidad(qtyTope, x.stockZonasDisponibles),
          };
        }
        if (maxPermitido === 0) {
          setMensajeError(
            `El producto ${x.codigo} tiene 0 unidades disponibles en la sede activa.`
          );
          return x;
        }
        setMensajeError(null);
        return {
          ...x,
          cantidad: baseQty,
          zonas: x.zonasEditadasManualmente
            ? x.zonas
            : autoAsignarZonasParaCantidad(baseQty, x.stockZonasDisponibles),
        };
      })
    );
  };

  // Calculo fiscal bimoneda en tiempo real usando src/lib/calculo-fiscal.ts
  const calculosPorLinea = useMemo<ResultadoLineaFiscal[]>(() => {
    return lineas.map((l) =>
      calcularLineaPedido({
        cantidad: l.cantidad,
        puUsdConIgv: l.puUsdConIgv,
        tcTienda,
        pesoUnitarioKg: l.pesoUnitarioKg,
        costoUnitarioUsd: l.costoUnitarioUsd,
        precioListaUsd: l.precioListaUsd,
        precioMinimoUsd: l.precioMinimoUsd,
      })
    );
  }, [lineas, tcTienda]);

  const fobsAplicable = habilitarExportacionFob && esExportacionFob;
  const totales = useMemo(
    () => calcularTotalesPedido(calculosPorLinea, fobsAplicable),
    [calculosPorLinea, fobsAplicable]
  );

  const guardarReceptorRapido = async () => {
    if (!clienteSeleccionado) {
      setMensajeError("Seleccione primero un cliente para guardar el receptor.");
      return;
    }
    if (receptorNombre.trim().length < 3 || receptorDni.trim().length < 8) {
      setMensajeError(
        "Ingrese nombre completo (>= 3 chars) y DNI/doc (>= 8 chars) del receptor."
      );
      return;
    }
    setMensajeError(null);
    setGuardandoReceptor(true);
    try {
      const res = await guardarReceptorRapidoAction({
        clienteId: clienteSeleccionado.id,
        nombresCompletos: receptorNombre.trim(),
        dni: receptorDni.trim(),
      });
      if (!res.ok) {
        setMensajeError(res.error.mensajeUsuario);
        return;
      }
      setMensajeExito(
        `Receptor "${res.datos.nombres_completos}" guardado en la ficha del cliente.`
      );
    } finally {
      setGuardandoReceptor(false);
    }
  };

  const ejecutarAccionPedido = async (
    accion:
      | "GUARDAR_BORRADOR"
      | "GENERAR_PROFORMA"
      | "GENERAR_SEPARACION"
      | "ENVIAR_APROBACION"
  ) => {
    setMensajeError(null);
    setMensajeExito(null);

    if (!clienteSeleccionado) {
      setMensajeError("Seleccione un cliente antes de guardar.");
      return;
    }
    if (!almacenId) {
      setMensajeError("Seleccione una tienda despachadora.");
      return;
    }
    if (lineas.length === 0) {
      setMensajeError("Agregue al menos un producto al pedido.");
      return;
    }

    for (const l of lineas) {
      if (l.cantidad > l.stockDisponibleTienda) {
        setMensajeError(
          `El producto ${l.codigo} excede el stock disponible en sede (${l.cantidad} > ${l.stockDisponibleTienda}).`
        );
        return;
      }
    }

    if (accion === "GENERAR_SEPARACION") {
      for (const l of lineas) {
        const sumaZonas = l.zonas.reduce(
          (acc, z) => acc + z.cantidadAsignada,
          0
        );
        if (sumaZonas !== l.cantidad) {
          setMensajeError(
            `Para separar stock, el producto ${l.codigo} debe tener zonas asignadas sumando exactamente ${l.cantidad} unidades (asignado: ${sumaZonas}).`
          );
          return;
        }
      }
    }

    setEnviandoAccion(accion);
    try {
      const res = await guardarPedidoAction({
        pedidoId: pedidoActual?.id ?? null,
        accion,
        idempotencyKey: generarUuidSeguro(),
        cabecera: {
          empresaId: contexto.empresa.id,
          almacenId,
          clienteId: clienteSeleccionado.id,
          vendedorId: vendedorId || null,
          condicionVenta,
          diasVencimiento: condicionVenta === "CREDITO" ? diasVencimiento : 0,
          modalidadCobroCredito:
            condicionVenta === "CREDITO"
              ? modalidadCobroCredito || undefined
              : undefined,
          listaPrecioId: listaPrecioId || undefined,
          monedaFacturacion,
          esExportacionFob: fobsAplicable,
          adelantoUsd: Math.max(0, Number(adelantoUsd || 0)),
          ordenCompraCliente: ordenCompraCliente.trim() || undefined,
          observacionesDespachoPago:
            observacionesDespachoPago.trim() || undefined,
          requiereGuia,
          puntoEntregaDireccion: puntoEntregaDireccion.trim() || undefined,
          puntoEntregaUbigeo: puntoEntregaUbigeo.trim() || undefined,
          receptorNombre: receptorNombre.trim() || undefined,
          receptorDni: receptorDni.trim() || undefined,
          agenciaTransporteId: agenciaTransporteId || null,
          tipoTransporte,
          fechaDespachoProgramada: fechaDespachoProgramada || undefined,
          notaRuta: notaRuta.trim() || undefined,
        },
        items: lineas.map((l) => ({
          productoId: l.productoId,
          cantidad: l.cantidad,
          puUsdConIgv: l.puUsdConIgv,
          zonas: l.zonas.map((z) => ({
            zonaId: z.zonaId,
            cantidadAsignada: z.cantidadAsignada,
          })),
        })),
      });

      if (!res.ok) {
        setMensajeError(res.error.mensajeUsuario);
        return;
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.bandejaVentas() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.pedido(res.datos.id) }),
      ]);

      setMensajeExito(
        `Operacion completada: Pedido #${res.datos.numero_pedido} en estado ${res.datos.estado}.`
      );

      if (!pedidoActual) {
        router.replace(`/ventas/pedidos/${res.datos.id}`);
      } else {
        router.refresh();
      }
    } finally {
      setEnviandoAccion(null);
    }
  };

  const generarBorradorPdf = async () => {
    setMensajeError(null);
    setMensajeExito(null);

    if (!clienteSeleccionado) {
      setMensajeError("Seleccione un cliente antes de generar el borrador PDF.");
      return;
    }
    if (!almacenId) {
      setMensajeError("Seleccione una tienda despachadora.");
      return;
    }
    if (lineas.length === 0) {
      setMensajeError(
        "Agregue al menos un producto para generar el borrador PDF."
      );
      return;
    }

    const sedeSel = contexto.almacenesAutorizados.find(
      (a) => a.id === almacenId
    );
    const vendSel = maestros.vendedores.find((v) => v.id === vendedorId);

    setEnviandoAccion("GUARDAR_BORRADOR");
    try {
      const resp = await fetch("/api/documentos/borrador/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sedeNombre: sedeSel
            ? `${sedeSel.codigo_tienda} - ${sedeSel.nombre}`
            : undefined,
          cliente: {
            razonSocial: clienteSeleccionado.razon_social,
            tipoDocumento: clienteSeleccionado.tipo_documento,
            numeroDocumento: clienteSeleccionado.numero_documento,
            direccion: clienteSeleccionado.direccion_fiscal,
          },
          condicion: condicionVenta,
          diasVencimiento: condicionVenta === "CREDITO" ? diasVencimiento : 0,
          moneda: monedaFacturacion,
          tcTienda,
          esFob: fobsAplicable,
          observacion: observacionesDespachoPago.trim() || undefined,
          vendedorNombre: vendSel?.nombres_completos,
          lineas: lineas.map((l) => ({
            codigo: l.codigo,
            descripcion: l.descripcion,
            unidad: "NIU",
            cantidad: l.cantidad,
            puUsdConIgv: l.puUsdConIgv,
            pesoUnitarioKg: l.pesoUnitarioKg,
          })),
        }),
      });

      if (!resp.ok) {
        let errTxt = "No se pudo generar el borrador PDF.";
        try {
          const j = (await resp.json()) as {
            error?: { mensajeUsuario?: string };
          };
          if (j?.error?.mensajeUsuario) errTxt = j.error.mensajeUsuario;
        } catch {
          // respuesta no JSON
        }
        setMensajeError(errTxt);
        return;
      }

      const blob = await resp.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cotizacion-borrador-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      setMensajeExito(
        "Cotizacion borrador descargada en PDF (sin guardar en base de datos)."
      );
    } catch {
      setMensajeError("Error de red al generar el borrador PDF.");
    } finally {
      setEnviandoAccion(null);
    }
  };

  const lineaEditandoZonas = useMemo(
    () => lineas.find((l) => l.localId === lineaEditandoZonasId) ?? null,
    [lineas, lineaEditandoZonasId]
  );

  // Alertas de morosidad / precio para modal Aprobar
  const hayPrecioBajoMinimo = calculosPorLinea.some(
    (c) => c.semaforoPrecio === "REQUIERE_AUTORIZACION"
  );
  const alertaCreditoCliente = useMemo(() => {
    if (!clienteSeleccionado) return null;
    if (condicionVenta !== "CREDITO") return null;
    const razones: string[] = [];
    if (clienteSeleccionado.es_moroso) razones.push("Cliente marcado como MOROSO");
    if (clienteSeleccionado.bloqueado_venta)
      razones.push("Cliente BLOQUEADO para venta");
    if (
      clienteSeleccionado.deuda_actual_usd + totales.totalUsd >
      clienteSeleccionado.linea_credito_usd
    ) {
      razones.push(
        `Supera linea de credito (Disp: US$ ${clienteSeleccionado.credito_disponible_usd.toFixed(2)})`
      );
    }
    if (hayPrecioBajoMinimo) {
      razones.push("Contiene items debajo del precio minimo");
    }
    return razones.length > 0 ? razones.join(" · ") : null;
  }, [clienteSeleccionado, condicionVenta, totales.totalUsd, hayPrecioBajoMinimo]);

  const tipoPdfPedido =
    pedidoActual?.tipo === "PROFORMA" ? "proforma" : "pedido";

  return (
    <div className="space-y-5">
      {/* Barra Superior de Identidad + Acciones */}
      <section className="flex flex-col gap-3 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/ventas/bandeja"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Listado de Pedidos</span>
              </Link>
              <Badge
                variant={
                  pedidoActual?.estado === "APROBADO" ||
                  pedidoActual?.estado === "FACTURADO"
                    ? "success"
                    : pedidoActual?.estado === "PENDIENTE_APROBACION"
                      ? "danger"
                      : "steel"
                }
              >
                {pedidoActual
                  ? `${pedidoActual.tipo} · ${pedidoActual.estado}`
                  : modoInicial === "separacion"
                    ? "NUEVA SEPARACION"
                    : "NUEVO PEDIDO / PROFORMA"}
              </Badge>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
              {pedidoActual
                ? `Pedido #${pedidoActual.numero_pedido}`
                : modoInicial === "separacion"
                  ? "Generar Separacion de Stock"
                  : "Editor de Pedido / Proforma"}
            </h1>
            <p className="font-tabular text-xs text-[var(--text-secondary)]">
              T.C. Tienda: <strong>S/ {tcTienda.toFixed(3)}</strong> · T.C.
              SUNAT: <strong>S/ {tcSunat.toFixed(3)}</strong>
              {pedidoInterno?.expira_separacion_en
                ? ` · Reserva vigente hasta ${new Date(pedidoInterno.expira_separacion_en).toLocaleString("es-PE")}`
                : ""}
            </p>
          </div>

          {/* Botones Transaccionales */}
          <div className="flex flex-wrap items-center gap-2">
            {editable && esEdicionAdminAprobado ? (
              <Button
                variant="brand"
                size="sm"
                loading={enviandoAccion === "EDITAR_ADMIN_APROBADO"}
                disabled={Boolean(enviandoAccion) || lineas.length === 0 || !clienteSeleccionado}
                onClick={async () => {
                  if (!pedidoActual || !clienteSeleccionado) return;
                  setMensajeError(null);
                  setMensajeExito(null);
                  for (const l of lineas) {
                    const sumaZonas = l.zonas.reduce(
                      (acc, z) => acc + z.cantidadAsignada,
                      0
                    );
                    if (sumaZonas !== l.cantidad) {
                      setMensajeError(
                        `El producto ${l.codigo} debe tener zonas asignadas sumando exactamente ${l.cantidad} unidades (asignado: ${sumaZonas}).`
                      );
                      return;
                    }
                  }
                  setEnviandoAccion("EDITAR_ADMIN_APROBADO");
                  try {
                    const res = await editarPedidoAprobadoAdminAction({
                      pedidoId: pedidoActual.id,
                      accion: "GUARDAR_BORRADOR",
                      idempotencyKey: generarUuidSeguro(),
                      cabecera: {
                        empresaId: contexto.empresa.id,
                        almacenId,
                        clienteId: clienteSeleccionado.id,
                        vendedorId: vendedorId || null,
                        condicionVenta,
                        diasVencimiento:
                          condicionVenta === "CREDITO" ? diasVencimiento : 0,
                        modalidadCobroCredito:
                          condicionVenta === "CREDITO"
                            ? modalidadCobroCredito || undefined
                            : undefined,
                        listaPrecioId: listaPrecioId || undefined,
                        monedaFacturacion,
                        esExportacionFob: fobsAplicable,
                        adelantoUsd: Math.max(0, Number(adelantoUsd || 0)),
                        ordenCompraCliente:
                          ordenCompraCliente.trim() || undefined,
                        observacionesDespachoPago:
                          observacionesDespachoPago.trim() || undefined,
                        requiereGuia,
                        puntoEntregaDireccion:
                          puntoEntregaDireccion.trim() || undefined,
                        puntoEntregaUbigeo:
                          puntoEntregaUbigeo.trim() || undefined,
                        receptorNombre: receptorNombre.trim() || undefined,
                        receptorDni: receptorDni.trim() || undefined,
                        agenciaTransporteId: agenciaTransporteId || null,
                        tipoTransporte,
                        fechaDespachoProgramada:
                          fechaDespachoProgramada || undefined,
                        notaRuta: notaRuta.trim() || undefined,
                      },
                      items: lineas.map((l) => ({
                        productoId: l.productoId,
                        cantidad: l.cantidad,
                        puUsdConIgv: l.puUsdConIgv,
                        zonas: l.zonas.map((z) => ({
                          zonaId: z.zonaId,
                          cantidadAsignada: z.cantidadAsignada,
                        })),
                      })),
                    });
                    if (!res.ok) {
                      setMensajeError(res.error.mensajeUsuario);
                      return;
                    }
                    await Promise.all([
                      queryClient.invalidateQueries({
                        queryKey: queryKeys.bandejaVentas(),
                      }),
                      queryClient.invalidateQueries({
                        queryKey: queryKeys.pedido(res.datos.id),
                      }),
                    ]);
                    setMensajeExito(
                      `Pedido aprobado #${res.datos.numero_pedido} actualizado por Administrador.`
                    );
                    router.refresh();
                  } finally {
                    setEnviandoAccion(null);
                  }
                }}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Guardar Cambios (Admin)</span>
              </Button>
            ) : editable ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={Boolean(enviandoAccion) || lineas.length === 0}
                  onClick={() => {
                    if (
                      window.confirm("¿Deseas vaciar todas las lineas del pedido?")
                    ) {
                      setLineas([]);
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Vaciar</span>
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  loading={enviandoAccion === "GENERAR_PROFORMA"}
                  disabled={Boolean(enviandoAccion)}
                  onClick={() => ejecutarAccionPedido("GENERAR_PROFORMA")}
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <span>Generar Proforma</span>
                </Button>

                <Button
                  variant="primary"
                  size="sm"
                  loading={enviandoAccion === "GUARDAR_BORRADOR"}
                  disabled={Boolean(enviandoAccion)}
                  onClick={generarBorradorPdf}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Generar Borrador (PDF)</span>
                </Button>

                <Button
                  variant={modoInicial === "separacion" ? "brand" : "outline"}
                  size="sm"
                  loading={enviandoAccion === "GENERAR_SEPARACION"}
                  disabled={Boolean(enviandoAccion)}
                  onClick={() => ejecutarAccionPedido("GENERAR_SEPARACION")}
                >
                  <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Generar Separacion</span>
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  loading={enviandoAccion === "ENVIAR_APROBACION"}
                  disabled={Boolean(enviandoAccion)}
                  onClick={() => ejecutarAccionPedido("ENVIAR_APROBACION")}
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Enviar a Aprobacion</span>
                </Button>
              </>
            ) : null}

            {pedidoActual &&
            puedeAprobarOFacturar &&
            pedidoActual.estado === "FACTURADO" ? (
              <Link
                href="/ventas/anular"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--brand-crimson)] bg-[var(--brand-crimson)]/10 px-3 text-xs font-semibold text-[var(--brand-crimson)] hover:bg-[var(--brand-crimson)]/15"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>Emitir Nota de Credito</span>
              </Link>
            ) : null}

            {pedidoActual &&
            puedeAprobarPedido &&
            !usuarioYaAprobo &&
            ["BORRADOR", "SEPARADO", "PENDIENTE_APROBACION"].includes(
              pedidoActual.estado
            ) ? (
              <Button
                variant="brand"
                size="sm"
                onClick={() => setModalAprobarAbierto(true)}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>
                  {aprobacionesRequeridas > 1 && !esUsuarioAprobacionDirecta
                    ? `Aprobar (${aprobacionesRegistradas.length}/${aprobacionesRequeridas})`
                    : "Aprobar Pedido"}
                </span>
              </Button>
            ) : null}

            {pedidoActual &&
            puedeAprobarOFacturar &&
            pedidoActual.estado === "APROBADO" ? (
              <Button
                variant="brand"
                size="sm"
                onClick={() => setModalFacturarAbierto(true)}
              >
                <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                <span>Facturar Pedido</span>
              </Button>
            ) : null}
          </div>
        </div>

        {/* Enlaces Directos PDF A4 / Ticket + Descarga Binaria + WhatsApp */}
        {pedidoActual ? (
          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--text-secondary)]">
                Documentos:
              </span>
              <a
                href={`/api/documentos/${tipoPdfPedido}/${pedidoActual.id}/pdf?formato=a4&download=1`}
                download={`${pedidoActual.tipo.toLowerCase()}-${pedidoActual.numero_pedido}.pdf`}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-[var(--brand-primary)] px-3 font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Descargar {pedidoActual.tipo} PDF</span>
              </a>
              <a
                href={`/api/documentos/${tipoPdfPedido}/${pedidoActual.id}/pdf?formato=a4`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pedidoActual.tipo} A4</span>
              </a>
              <a
                href={`/api/documentos/${tipoPdfPedido}/${pedidoActual.id}/pdf?formato=ticket`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pedidoActual.tipo} Ticket</span>
              </a>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Hola, te comparto ${pedidoActual.tipo} #${pedidoActual.numero_pedido} por ${
                    monedaFacturacion === "PEN"
                      ? `S/ ${totales.totalPen.toFixed(2)}`
                      : `US$ ${totales.totalUsd.toFixed(2)}`
                  }. Te adjunto el PDF por este medio.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-emerald-600/40 bg-emerald-50 px-3 font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>WhatsApp</span>
              </a>

              {detalleInicial?.comprobantes.map((comp) => (
                <div key={comp.id} className="inline-flex flex-wrap items-center gap-1.5">
                  <a
                    href={`/api/documentos/${comp.tipo.toLowerCase()}/${comp.id}/pdf?formato=a4&download=1`}
                    download={`${comp.numero_formateado}.pdf`}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-[var(--brand-primary)] px-3 font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>PDF {comp.numero_formateado}</span>
                  </a>
                  <a
                    href={`/api/documentos/${comp.tipo.toLowerCase()}/${comp.id}/pdf?formato=a4`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-[var(--brand-steel)] px-3 font-semibold text-white"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {comp.numero_formateado} A4 ({comp.estado_tributario})
                    </span>
                  </a>
                  <a
                    href={`/api/documentos/${comp.tipo.toLowerCase()}/${comp.id}/pdf?formato=ticket`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--brand-steel)] px-2.5 font-semibold text-[var(--brand-steel)]"
                  >
                    <span>Ticket</span>
                  </a>
                </div>
              ))}

              {detalleInicial?.guias.map((g) => (
                <div key={g.id} className="inline-flex flex-wrap items-center gap-1.5">
                  <a
                    href={`/api/documentos/guia/${g.id}/pdf?formato=a4&download=1`}
                    download={`guia-${g.serie}-${g.correlativo}.pdf`}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-[var(--brand-crimson)] px-3 font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      PDF Guia {g.serie}-{g.correlativo}
                    </span>
                  </a>
                  <a
                    href={`/api/documentos/guia/${g.id}/pdf?formato=a4`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--brand-crimson)] px-3 font-semibold text-[var(--brand-crimson)]"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>A4</span>
                  </a>
                  <a
                    href={`/api/documentos/guia/${g.id}/pdf?formato=ticket`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--border-control)] px-2.5 font-semibold text-[var(--text-primary)]"
                  >
                    <span>Ticket</span>
                  </a>
                </div>
              ))}
            </div>

            {aprobacionesRegistradas.length > 0 ||
            aprobacionesRequeridas > 1 ? (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  <ShieldCheck
                    className="h-4 w-4 text-[var(--brand-primary)]"
                    aria-hidden="true"
                  />
                  <span>
                    Aprobaciones ({aprobacionesRegistradas.length}/
                    {aprobacionesRequeridas}):
                  </span>
                </span>
                {aprobacionesRegistradas.length === 0 ? (
                  <span className="text-[var(--text-secondary)]">
                    Sin aprobaciones registradas aun.
                  </span>
                ) : (
                  aprobacionesRegistradas.map((ap) => (
                    <Badge key={ap.id} variant="success" className="font-tabular">
                      {ap.usuario_nombre}
                      {ap.es_aprobacion_directa ? " · Directa" : ""} ·{" "}
                      {new Date(ap.creado_en).toLocaleString("es-PE", {
                        timeZone: "America/Lima",
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </Badge>
                  ))
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        {mensajeError ? (
          <div
            role="alert"
            className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3 text-xs sm:text-sm font-medium text-[var(--status-danger-fg)]"
          >
            {mensajeError}
          </div>
        ) : null}

        {mensajeExito ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-3 text-xs sm:text-sm font-medium text-[var(--status-success-fg)]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{mensajeExito}</span>
          </div>
        ) : null}
      </section>

      {/* Cabecera Comercial, Crediticia y Logistica */}
      <Card className={dropdownClientesAbierto ? "relative z-30" : undefined}>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            Cabecera Comercial, Crediticia y Logistica
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Seleccion de Cliente + Alta Rapida (+) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Cliente (RUC / DNI / Razon Social) *
              </label>
              <div ref={clienteBoxRef} className="relative">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                      aria-hidden="true"
                    />
                    <Input
                      value={busquedaCliente}
                      disabled={!editable}
                      onFocus={() => setDropdownClientesAbierto(true)}
                      onChange={(e) => {
                        setBusquedaCliente(e.target.value);
                        setDropdownClientesAbierto(true);
                      }}
                      placeholder={
                        clienteSeleccionado
                          ? `${clienteSeleccionado.numero_documento} - ${clienteSeleccionado.razon_social}`
                          : "Buscar cliente por RUC, DNI o nombre..."
                      }
                      className="pl-9"
                    />
                  </div>
                  {editable ? (
                    <Button
                      variant="brand"
                      size="md"
                      onClick={() => setModalClienteAbierto(true)}
                      title="Alta rapida de cliente"
                      aria-label="Alta rapida de cliente"
                      className="shrink-0 px-3"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>

                {dropdownClientesAbierto && editable ? (
                  <div className="absolute left-0 right-12 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] shadow-xl divide-y divide-[var(--border-subtle)]">
                    {cargandoClientes ? (
                      <p className="p-3 text-xs text-[var(--text-secondary)]">
                        Cargando clientes...
                      </p>
                    ) : clientesSugeridos.length === 0 ? (
                      <p className="p-3 text-xs text-[var(--text-secondary)]">
                        No se encontraron clientes. Use + para crear uno nuevo.
                      </p>
                    ) : (
                      clientesSugeridos.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => seleccionarCliente(c)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-muted)] cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-bold text-[var(--text-primary)]">
                              {c.razon_social}
                            </p>
                            <p className="font-tabular text-[var(--text-secondary)]">
                              {c.tipo_documento} {c.numero_documento} ·{" "}
                              {c.condicion_habitual}
                            </p>
                          </div>
                          {c.es_moroso ? (
                            <Badge variant="danger">Moroso</Badge>
                          ) : null}
                        </button>
                      ))
                    )}
                  </div>
                ) : null}
              </div>

              {clienteSeleccionado ? (
                <div className="mt-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-[var(--text-primary)]">
                        {clienteSeleccionado.razon_social}
                      </span>
                      <span className="ml-2 font-tabular text-[var(--text-secondary)]">
                        {clienteSeleccionado.tipo_documento}{" "}
                        {clienteSeleccionado.numero_documento}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 font-tabular">
                      <Badge variant="neutral">
                        Linea: US${" "}
                        {clienteSeleccionado.linea_credito_usd.toFixed(2)}
                      </Badge>
                      <Badge
                        variant={
                          clienteSeleccionado.credito_disponible_usd > 0
                            ? "success"
                            : "warning"
                        }
                      >
                        Disp: US${" "}
                        {clienteSeleccionado.credito_disponible_usd.toFixed(2)}
                      </Badge>
                      {clienteSeleccionado.es_moroso ? (
                        <Badge variant="danger">MOROSO</Badge>
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-1 text-[var(--text-secondary)]">
                    Dir. Fiscal: {clienteSeleccionado.direccion_fiscal}
                    {clienteSeleccionado.celular
                      ? ` · Cel: ${clienteSeleccionado.celular}`
                      : ""}
                    {clienteSeleccionado.email_facturacion
                      ? ` · ${clienteSeleccionado.email_facturacion}`
                      : ""}
                  </p>
                </div>
              ) : null}
            </div>

            {/* Tienda, Vendedor, Moneda, Lista de Precios */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-6">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Tienda Despachadora *
                </label>
                <Select
                  value={almacenId}
                  disabled={!editable || Boolean(pedidoActual)}
                  onChange={(e) => setAlmacenId(e.target.value)}
                >
                  {contexto.almacenesAutorizados.map((alm) => (
                    <option key={alm.id} value={alm.id}>
                      {alm.codigo_tienda}:{alm.nombre}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Vendedor
                </label>
                <Select
                  value={vendedorId}
                  disabled={!editable}
                  onChange={(e) => setVendedorId(e.target.value)}
                >
                  {maestros.vendedores.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nombres_completos} ({v.rol})
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Moneda Facturacion
                </label>
                <Select
                  value={monedaFacturacion}
                  disabled={!editable}
                  onChange={(e) =>
                    setMonedaFacturacion(e.target.value as "USD" | "PEN")
                  }
                >
                  <option value="USD">Dolares (US$)</option>
                  <option value="PEN">Soles (S/)</option>
                </Select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Lista de Precios
                </label>
                <Select
                  value={listaPrecioId}
                  disabled={!editable}
                  onChange={(e) => setListaPrecioId(e.target.value)}
                >
                  {maestros.listasPrecios.map((lp) => (
                    <option key={lp.id} value={lp.id}>
                      {lp.nombre} ({lp.codigo})
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </div>

          {/* Condicion de Venta + Credito + Fecha Despacho + OC */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Condicion Venta
              </label>
              <Select
                value={condicionVenta}
                disabled={!editable}
                onChange={(e) => {
                  const val = e.target.value as "CONTADO" | "CREDITO";
                  setCondicionVenta(val);
                  if (val === "CONTADO") setDiasVencimiento(0);
                  else if (diasVencimiento === 0)
                    setDiasVencimiento(
                      clienteSeleccionado?.dias_credito_autorizados || 30
                    );
                }}
              >
                <option value="CONTADO">CONTADO</option>
                <option value="CREDITO">CREDITO</option>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Dias Vencimiento
              </label>
              <Input
                type="number"
                min={0}
                max={365}
                disabled={!editable || condicionVenta === "CONTADO"}
                value={condicionVenta === "CONTADO" ? 0 : diasVencimiento}
                onChange={(e) =>
                  setDiasVencimiento(
                    Math.max(0, Number.parseInt(e.target.value || "0", 10))
                  )
                }
                className="font-tabular"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Modalidad Cobro
              </label>
              <Select
                value={modalidadCobroCredito}
                disabled={!editable || condicionVenta === "CONTADO"}
                onChange={(e) => setModalidadCobroCredito(e.target.value)}
              >
                <option value="CONFIANZA">Confianza / Factura</option>
                <option value="LETRA">Canje por Letra</option>
                <option value="CHEQUE">Cheque Diferido</option>
                <option value="CONTRAENTREGA">Contraentrega</option>
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Fecha Despacho
              </label>
              <Input
                type="date"
                disabled={!editable}
                value={fechaDespachoProgramada}
                onChange={(e) => setFechaDespachoProgramada(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Nota / Motivo de Ruta
              </label>
              <Input
                disabled={!editable}
                value={notaRuta}
                onChange={(e) => setNotaRuta(e.target.value)}
                placeholder="Ej: Salir a ruta lunes por entrega urgente"
                maxLength={500}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                # Orden de Compra
              </label>
              <Input
                disabled={!editable}
                value={ordenCompraCliente}
                onChange={(e) => setOrdenCompraCliente(e.target.value)}
                placeholder="OC-2026-..."
              />
            </div>

            <div className="flex flex-col justify-end gap-1.5">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  disabled={!editable}
                  checked={requiereGuia}
                  onChange={(e) => setRequiereGuia(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand-crimson)]"
                />
                <span>Imprimir Guia</span>
              </label>
            </div>
          </div>

          {/* Logistica: Direccion Entrega, Ubigeo, Agencia (+), Receptor (+ Guardar Rapido) */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Punto de Entrega Impreso en Guia
              </label>
              {clienteSeleccionado &&
              clienteSeleccionado.direcciones.length > 1 &&
              editable ? (
                <Select
                  className="mb-1.5"
                  value=""
                  onChange={(e) => {
                    const dir = clienteSeleccionado.direcciones.find(
                      (d) => d.id === e.target.value
                    );
                    if (dir) {
                      setPuntoEntregaDireccion(dir.direccion_entrega);
                      setPuntoEntregaUbigeo(dir.ubigeo);
                    }
                  }}
                >
                  <option value="">Elegir sede guardada del cliente...</option>
                  {clienteSeleccionado.direcciones.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.etiqueta}: {d.direccion_entrega}
                    </option>
                  ))}
                </Select>
              ) : null}
              <Input
                disabled={!editable}
                value={puntoEntregaDireccion}
                onChange={(e) => setPuntoEntregaDireccion(e.target.value)}
                placeholder="Direccion de entrega o agencia"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Ubigeo (6 dig.)
              </label>
              <Input
                disabled={!editable}
                value={puntoEntregaUbigeo}
                onChange={(e) => setPuntoEntregaUbigeo(e.target.value)}
                maxLength={6}
                placeholder="150101"
                className="font-tabular"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Tipo de Transporte
              </label>
              <Select
                disabled={!editable || !esAdmin}
                value={tipoTransporte}
                onChange={(e) =>
                  setTipoTransporte(
                    e.target.value === "PUBLICO" ? "PUBLICO" : "PRIVADO"
                  )
                }
                aria-label="Tipo de transporte"
              >
                <option value="PRIVADO">Privado</option>
                <option value="PUBLICO">Publico</option>
              </Select>
              {!esAdmin ? (
                <p className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                  Solo Admin cambia a Publico
                </p>
              ) : null}
            </div>

            <div className="lg:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Agencia de Transporte
              </label>
              <div className="flex gap-2">
                <Select
                  disabled={!editable}
                  value={agenciaTransporteId}
                  onChange={(e) => setAgenciaTransporteId(e.target.value)}
                >
                  <option value="">Entrega en tienda / propio</option>
                  {maestros.agenciasTransporte.map((ag) => (
                    <option key={ag.id} value={ag.id}>
                      {ag.razon_social} ({ag.ruc})
                    </option>
                  ))}
                </Select>
                {editable ? (
                  <Button
                    variant="outline"
                    size="md"
                    onClick={() => setModalAgenciaAbierto(true)}
                    title="Nueva agencia de transporte"
                    aria-label="Nueva agencia de transporte"
                    className="shrink-0 px-3"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="lg:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Receptor Autorizado (Nombre / DNI)
              </label>
              <div className="flex gap-1.5">
                <Input
                  disabled={!editable}
                  value={receptorNombre}
                  onChange={(e) => setReceptorNombre(e.target.value)}
                  placeholder="Nombre receptor"
                  className="flex-1"
                />
                <Input
                  disabled={!editable}
                  value={receptorDni}
                  onChange={(e) => setReceptorDni(e.target.value)}
                  placeholder="DNI"
                  maxLength={12}
                  className="w-24 font-tabular"
                />
                {editable ? (
                  <Button
                    variant="outline"
                    size="md"
                    loading={guardandoReceptor}
                    onClick={guardarReceptorRapido}
                    title="Guardar receptor rapido en cliente"
                    aria-label="Guardar receptor rapido en cliente"
                    className="shrink-0 px-2.5"
                  >
                    <UserCheck className="h-4 w-4" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          {/* Observaciones + Adelanto Separacion + Exportacion FOB */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className={habilitarExportacionFob ? "lg:col-span-6" : "lg:col-span-9"}>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Observaciones de Despacho o Pagos
              </label>
              <Input
                disabled={!editable}
                value={observacionesDespachoPago}
                onChange={(e) => setObservacionesDespachoPago(e.target.value)}
                placeholder="Indicaciones de entrega, horario, voucher o referencia..."
              />
            </div>
            <div className="lg:col-span-3">
              <label
                htmlFor="editor-adelanto-usd"
                className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Adelanto Separacion (US$)
              </label>
              <Input
                id="editor-adelanto-usd"
                type="number"
                min={0}
                step="0.01"
                disabled={!editable}
                value={adelantoUsd}
                onChange={(e) => setAdelantoUsd(e.target.value)}
                className="font-tabular"
              />
            </div>
            {habilitarExportacionFob ? (
              <div className="flex items-end lg:col-span-3">
                <label className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    disabled={!editable}
                    checked={esExportacionFob}
                    onChange={(e) => setEsExportacionFob(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand-steel)]"
                  />
                  <span>Exportacion FOB (IGV 0%)</span>
                </label>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Grilla de Items Bimoneda + Selector de Zonas */}
      <Card className={dropdownProductosAbierto ? "relative z-30" : undefined}>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <CardTitle className="text-base">
              Detalle de Productos Bimoneda ({lineas.length}{" "}
              {lineas.length === 1 ? "item" : "items"})
            </CardTitle>

            {editable ? (
              <div ref={productoBoxRef} className="relative w-full md:max-w-md">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                  aria-hidden="true"
                />
                <Input
                  value={busquedaProducto}
                  onFocus={() => setDropdownProductosAbierto(true)}
                  onChange={(e) => {
                    setBusquedaProducto(e.target.value);
                    setDropdownProductosAbierto(true);
                  }}
                  placeholder='Agregar producto: codigo, especificacion (18V, 1/2"), marca...'
                  className="pl-9"
                />

                {dropdownProductosAbierto ? (
                  <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] shadow-xl divide-y divide-[var(--border-subtle)]">
                    {cargandoProductos ? (
                      <p className="p-3 text-xs text-[var(--text-secondary)]">
                        Cargando productos...
                      </p>
                    ) : productosSugeridos.length === 0 ? (
                      <p className="p-3 text-xs text-[var(--text-secondary)]">
                        Sin productos encontrados.
                      </p>
                    ) : (
                      productosSugeridos.map((prod) => {
                        const st = prod.stockPorAlmacen.find(
                          (s) => "almacen_id" in s && s.almacen_id === almacenId
                        );
                        const disp =
                          st && "stock_disponible" in st
                            ? Number(st.stock_disponible)
                            : 0;
                        const pr =
                          prod.precios.find(
                            (p) => p.lista_precio_id === listaPrecioId
                          ) ?? prod.precios[0];
                        return (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => agregarProductoALinea(prod)}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-muted)] cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="font-tabular font-bold text-[var(--brand-crimson)]">
                                {prod.codigo} ·{" "}
                                {prod.medida_busqueda ?? prod.marca}
                              </p>
                              <p className="truncate font-medium text-[var(--text-primary)]">
                                {prod.descripcion}
                              </p>
                            </div>
                            <div className="shrink-0 text-right font-tabular">
                              <p className="font-bold text-[var(--text-primary)]">
                                US$ {(pr?.precio_usd_con_igv ?? 0).toFixed(2)}
                              </p>
                              <p
                                className={cn(
                                  "text-[11px]",
                                  disp > 0
                                    ? "text-[var(--status-success-fg)]"
                                    : "text-[var(--status-danger-fg)]"
                                )}
                              >
                                Tienda: {disp} · Global:{" "}
                                {prod.stockTotalDisponible}
                              </p>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {lineas.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-muted)]/40 py-10 text-center text-sm text-[var(--text-secondary)]">
              Usa el buscador superior para agregar maquinaria, herramientas o accesorios al pedido.
            </div>
          ) : (
            <>
              {/* Movil (< 768px): Tarjetas de Linea */}
              <div className="grid gap-3 md:hidden">
                {lineas.map((linea, idx) => {
                  const calc = calculosPorLinea[idx];
                  const resumenZonas =
                    linea.zonas.length > 0
                      ? linea.zonas
                          .map((z) => `${z.codigoZona}: ${z.cantidadAsignada}`)
                          .join(", ")
                      : "Sin asignar";
                  const sumaZonas = linea.zonas.reduce(
                    (a, z) => a + z.cantidadAsignada,
                    0
                  );
                  const utilPct =
                    esAdmin && calc.puUsdConIgv > 0
                      ? redondear(
                          ((calc.puUsdConIgv / 1.18 - calc.costoUnitarioUsd) /
                            (calc.puUsdConIgv / 1.18)) *
                            100,
                          2
                        )
                      : 0;

                  return (
                    <div
                      key={linea.localId}
                      className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-tabular text-xs font-bold text-[var(--brand-crimson)]">
                            #{idx + 1} · {linea.codigo}
                          </span>
                          <p className="text-sm font-semibold text-[var(--text-primary)]">
                            {linea.descripcion}
                          </p>
                          <p
                            className={cn(
                              "mt-0.5 font-tabular text-xs font-semibold",
                              linea.stockDisponibleTienda > 0
                                ? "text-[var(--status-success-fg)]"
                                : "text-[var(--status-danger-fg)]"
                            )}
                          >
                            En stock: {linea.stockDisponibleTienda}
                          </p>
                        </div>
                        {editable ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLineas((prev) =>
                                prev.filter((x) => x.localId !== linea.localId)
                              )
                            }
                            aria-label={`Eliminar item ${linea.codigo}`}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                            Cant.
                          </label>
                          <Input
                            type="number"
                            min={1}
                            max={Math.max(1, linea.stockDisponibleTienda)}
                            disabled={!editable}
                            value={linea.cantidad}
                            onChange={(e) =>
                              actualizarCantidadLinea(linea.localId, e.target.value)
                            }
                            className="font-tabular text-right"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                            P.U. US$
                          </label>
                          <Input
                            type="number"
                            step="0.01"
                            min={0}
                            disabled={!editable}
                            value={linea.puUsdConIgv}
                            onChange={(e) => {
                              const val = Math.max(
                                0,
                                Number.parseFloat(e.target.value || "0")
                              );
                              setLineas((prev) =>
                                prev.map((x) =>
                                  x.localId === linea.localId
                                    ? {
                                        ...x,
                                        puUsdConIgv: Number.isFinite(val)
                                          ? val
                                          : 0,
                                      }
                                    : x
                                )
                              );
                            }}
                            className="font-tabular text-right"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                            P.U. S/
                          </label>
                          <Input
                            type="number"
                            step="0.01"
                            min={0}
                            disabled={!editable}
                            value={calc.puPenConIgv}
                            onChange={(e) => {
                              const pen = Math.max(
                                0,
                                Number.parseFloat(e.target.value || "0")
                              );
                              const usd =
                                tcTienda > 0
                                  ? redondear(pen / tcTienda, 4)
                                  : 0;
                              setLineas((prev) =>
                                prev.map((x) =>
                                  x.localId === linea.localId
                                    ? { ...x, puUsdConIgv: usd }
                                    : x
                                )
                              );
                            }}
                            className="font-tabular text-right"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <SemaforoPrecioBadge estado={calc.semaforoPrecio} />
                        <div className="font-tabular text-right">
                          <strong className="text-[var(--text-primary)]">
                            US$ {calc.totalLineaUsd.toFixed(2)}
                          </strong>{" "}
                          <span className="text-[var(--text-secondary)]">
                            / S/ {calc.totalLineaPen.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {esAdmin ? (
                        <div className="flex items-center justify-between rounded bg-[var(--brand-crimson-soft)]/50 px-2.5 py-1.5 font-tabular text-xs text-[var(--brand-crimson)]">
                          <span>
                            Costo U: US$ {calc.costoUnitarioUsd.toFixed(2)}
                          </span>
                          <span>Util: {utilPct.toFixed(2)}%</span>
                        </div>
                      ) : null}

                      <Button
                        variant={
                          sumaZonas === linea.cantidad ? "outline" : "secondary"
                        }
                        size="sm"
                        disabled={!editable}
                        onClick={() => setLineaEditandoZonasId(linea.localId)}
                        className="w-full justify-between"
                      >
                        <span className="flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Zonas: {resumenZonas}</span>
                        </span>
                        <span className="font-tabular text-xs">
                          {sumaZonas}/{linea.cantidad}
                        </span>
                      </Button>
                    </div>
                  );
                })}
              </div>

              {/* Desktop (>= 768px): Tabla de Alta Precision */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead>Codigo / Producto</TableHead>
                      <TableHead className="w-24 text-right">Cant.</TableHead>
                      {esAdmin ? (
                        <>
                          <TableHead className="text-right">Costo U.</TableHead>
                          <TableHead className="text-right">Util. %</TableHead>
                        </>
                      ) : null}
                      <TableHead className="w-28 text-right">P.U. US$</TableHead>
                      <TableHead className="text-right">Total US$</TableHead>
                      <TableHead className="w-28 text-right">P.U. S/</TableHead>
                      <TableHead className="text-right">Total S/</TableHead>
                      <TableHead className="text-right">Peso U.</TableHead>
                      <TableHead>Semaforo</TableHead>
                      <TableHead>Zona</TableHead>
                      {editable ? <TableHead></TableHead> : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lineas.map((linea, idx) => {
                      const calc = calculosPorLinea[idx];
                      const resumenZonas =
                        linea.zonas.length > 0
                          ? linea.zonas
                              .map(
                                (z) => `${z.codigoZona}: ${z.cantidadAsignada}`
                              )
                              .join(", ")
                          : "Asignar";
                      const sumaZonas = linea.zonas.reduce(
                        (a, z) => a + z.cantidadAsignada,
                        0
                      );
                      const utilPct =
                        esAdmin && calc.puUsdConIgv > 0
                          ? redondear(
                              ((calc.puUsdConIgv / 1.18 -
                                calc.costoUnitarioUsd) /
                                (calc.puUsdConIgv / 1.18)) *
                                100,
                              2
                            )
                          : 0;

                      return (
                        <TableRow key={linea.localId}>
                          <TableCell className="font-tabular text-xs text-[var(--text-secondary)]">
                            {idx + 1}
                          </TableCell>
                          <TableCell className="min-w-[210px]">
                            <div className="font-tabular text-xs font-bold text-[var(--brand-crimson)]">
                              {linea.codigo}
                            </div>
                            <div className="text-xs font-semibold text-[var(--text-primary)]">
                              {linea.descripcion}
                            </div>
                            <div
                              className={cn(
                                "mt-0.5 font-tabular text-[11px] font-semibold",
                                linea.stockDisponibleTienda > 0
                                  ? "text-[var(--status-success-fg)]"
                                  : "text-[var(--status-danger-fg)]"
                              )}
                            >
                              En stock: {linea.stockDisponibleTienda}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min={1}
                              max={Math.max(1, linea.stockDisponibleTienda)}
                              disabled={!editable}
                              value={linea.cantidad}
                              onChange={(e) =>
                                actualizarCantidadLinea(linea.localId, e.target.value)
                              }
                              className="min-h-9 w-20 text-right font-tabular text-xs"
                              aria-label={`Cantidad para ${linea.codigo}`}
                            />
                          </TableCell>

                          {esAdmin ? (
                            <>
                              <TableCell className="text-right font-tabular text-xs text-[var(--text-secondary)]">
                                {calc.costoUnitarioUsd.toFixed(2)}
                              </TableCell>
                              <TableCell className="text-right font-tabular text-xs font-semibold">
                                <span
                                  className={
                                    utilPct >= 5
                                      ? "text-[var(--status-success-fg)]"
                                      : "text-[var(--status-danger-fg)]"
                                  }
                                >
                                  {utilPct.toFixed(2)}%
                                </span>
                              </TableCell>
                            </>
                          ) : null}

                          <TableCell>
                            <Input
                              type="number"
                              step="0.01"
                              min={0}
                              disabled={!editable}
                              value={linea.puUsdConIgv}
                              onChange={(e) => {
                                const val = Math.max(
                                  0,
                                  Number.parseFloat(e.target.value || "0")
                                );
                                setLineas((prev) =>
                                  prev.map((x) =>
                                    x.localId === linea.localId
                                      ? {
                                          ...x,
                                          puUsdConIgv: Number.isFinite(val)
                                            ? val
                                            : 0,
                                        }
                                      : x
                                  )
                                );
                              }}
                              className="min-h-9 w-24 text-right font-tabular text-xs"
                              aria-label={`Precio unitario USD para ${linea.codigo}`}
                            />
                          </TableCell>
                          <TableCell className="text-right font-tabular text-xs font-bold whitespace-nowrap">
                            {calc.totalLineaUsd.toFixed(2)}
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              step="0.01"
                              min={0}
                              disabled={!editable}
                              value={calc.puPenConIgv}
                              onChange={(e) => {
                                const pen = Math.max(
                                  0,
                                  Number.parseFloat(e.target.value || "0")
                                );
                                const usd =
                                  tcTienda > 0
                                    ? redondear(pen / tcTienda, 4)
                                    : 0;
                                setLineas((prev) =>
                                  prev.map((x) =>
                                    x.localId === linea.localId
                                      ? { ...x, puUsdConIgv: usd }
                                      : x
                                  )
                                );
                              }}
                              className="min-h-9 w-24 text-right font-tabular text-xs"
                              aria-label={`Precio unitario Soles para ${linea.codigo}`}
                            />
                          </TableCell>
                          <TableCell className="text-right font-tabular text-xs font-bold text-[var(--brand-steel)] whitespace-nowrap">
                            {calc.totalLineaPen.toFixed(2)}
                          </TableCell>
                          <TableCell className="text-right font-tabular text-xs text-[var(--text-secondary)] whitespace-nowrap">
                            {calc.pesoUnitarioKg.toFixed(2)} kg
                          </TableCell>
                          <TableCell>
                            <SemaforoPrecioBadge estado={calc.semaforoPrecio} />
                          </TableCell>
                          <TableCell>
                            <Button
                              variant={
                                sumaZonas === linea.cantidad
                                  ? "outline"
                                  : "secondary"
                              }
                              size="sm"
                              disabled={!editable}
                              onClick={() =>
                                setLineaEditandoZonasId(linea.localId)
                              }
                              className="min-h-9 px-2.5 text-xs font-tabular whitespace-nowrap"
                            >
                              <MapPin
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>{resumenZonas}</span>
                            </Button>
                          </TableCell>
                          {editable ? (
                            <TableCell>
                              <button
                                type="button"
                                onClick={() =>
                                  setLineas((prev) =>
                                    prev.filter(
                                      (x) => x.localId !== linea.localId
                                    )
                                  )
                                }
                                aria-label={`Eliminar ${linea.codigo}`}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </TableCell>
                          ) : null}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Triple Resumen Financiero: Soles / Rentabilidad (Solo ADMIN) / Dolares */}
      <section
        aria-label="Resumen financiero del pedido"
        className={cn(
          "grid grid-cols-1 gap-4",
          esAdmin ? "lg:grid-cols-3" : "lg:grid-cols-2"
        )}
      >
        {/* Bloque Soles */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm uppercase tracking-wider text-[var(--brand-steel)]">
              Resumen en Soles (S/)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 font-tabular text-sm">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">
                Subtotal S/ (sin IGV):
              </span>
              <strong>S/ {totales.subtotalPen.toFixed(2)}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">
                I.G.V. ({fobsAplicable ? "0%" : "18%"}):
              </span>
              <strong>S/ {totales.igvPen.toFixed(2)}</strong>
            </div>
            <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2 text-base font-bold text-[var(--brand-steel)]">
              <span>TOTAL S/:</span>
              <span>S/ {totales.totalPen.toFixed(2)}</span>
            </div>
          </CardContent>
        </Card>

        {/* Bloque Rentabilidad: ESTRICTAMENTE SOLO ADMIN */}
        {esAdmin ? (
          <Card className="border-[var(--brand-crimson)]/40 bg-[var(--brand-crimson-soft)]/30">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm uppercase tracking-wider text-[var(--brand-crimson)]">
                Rentabilidad Interna (Solo Admin)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 font-tabular text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">
                  Costo Total US$ (sin IGV):
                </span>
                <strong>US$ {totales.costoTotalUsd.toFixed(2)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">
                  Utilidad Neta US$:
                </span>
                <strong
                  className={
                    totales.utilidadNetaUsd >= 0
                      ? "text-[var(--status-success-fg)]"
                      : "text-[var(--status-danger-fg)]"
                  }
                >
                  US$ {totales.utilidadNetaUsd.toFixed(2)}
                </strong>
              </div>
              <div className="flex justify-between border-t border-[var(--brand-crimson)]/25 pt-2 text-base font-bold">
                <span>% Utilidad Total:</span>
                <span>{totales.porcentajeUtilidad.toFixed(2)}%</span>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* Bloque Dolares */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm uppercase tracking-wider text-[var(--text-primary)]">
              Resumen en Dolares (US$)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 font-tabular text-sm">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">
                Subtotal US$ (sin IGV):
              </span>
              <strong>US$ {totales.subtotalUsd.toFixed(2)}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">
                I.G.V. ({fobsAplicable ? "0%" : "18%"}):
              </span>
              <strong>US$ {totales.igvUsd.toFixed(2)}</strong>
            </div>
            <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2 text-base font-bold text-[var(--text-primary)]">
              <span>TOTAL US$:</span>
              <span>US$ {totales.totalUsd.toFixed(2)}</span>
            </div>
            <div className="pt-1 text-right text-xs text-[var(--text-secondary)]">
              Peso Bruto Total: <strong>{totales.pesoTotalKg.toFixed(2)} kg</strong>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Modales Operativos */}
      <ModalClienteRapido
        open={modalClienteAbierto}
        onClose={() => setModalClienteAbierto(false)}
        listasPrecios={maestros.listasPrecios}
        onCreado={(nuevoCli) => seleccionarCliente(nuevoCli)}
      />

      <ModalAgenciaRapida
        open={modalAgenciaAbierto}
        onClose={() => setModalAgenciaAbierto(false)}
        onCreada={(nuevaAg) => {
          setMaestros((prev) => ({
            ...prev,
            agenciasTransporte: [...prev.agenciasTransporte, nuevaAg],
          }));
          setAgenciaTransporteId(nuevaAg.id);
        }}
      />

      {lineaEditandoZonas ? (
        <ModalSelectorZonas
          open={Boolean(lineaEditandoZonas)}
          onClose={() => setLineaEditandoZonasId(null)}
          productoCodigo={lineaEditandoZonas.codigo}
          productoDescripcion={lineaEditandoZonas.descripcion}
          cantidadRequerida={lineaEditandoZonas.cantidad}
          zonasDisponibles={lineaEditandoZonas.stockZonasDisponibles}
          zonasActuales={lineaEditandoZonas.zonas}
          onAplicar={(zonas, editadoManualmente) => {
            setLineas((prev) =>
              prev.map((x) =>
                x.localId === lineaEditandoZonas.localId
                  ? { ...x, zonas, zonasEditadasManualmente: editadoManualmente }
                  : x
              )
            );
          }}
        />
      ) : null}

      {pedidoActual ? (
        <>
          <ModalAprobarPedido
            open={modalAprobarAbierto}
            onClose={() => setModalAprobarAbierto(false)}
            pedidoId={pedidoActual.id}
            numeroPedido={pedidoActual.numero_pedido}
            requiereExcepcionSugerida={Boolean(alertaCreditoCliente)}
            razonAlerta={alertaCreditoCliente}
            aprobaciones={aprobacionesRegistradas}
            aprobacionesRequeridas={aprobacionesRequeridas}
            esUsuarioAprobacionDirecta={esUsuarioAprobacionDirecta}
            onAprobado={(resAprob) => {
              setMensajeExito(
                resAprob.estado === "APROBADO"
                  ? `Pedido #${pedidoActual.numero_pedido} aprobado${
                      resAprob.confirmacionInmediata
                        ? " con aprobacion directa inmediata"
                        : ""
                    }.`
                  : `Aprobacion ${resAprob.aprobacionesActuales} de ${resAprob.aprobacionesRequeridas} registrada. Pendiente de aprobaciones adicionales.`
              );
              queryClient.invalidateQueries({
                queryKey: queryKeys.bandejaVentas(),
              });
              queryClient.invalidateQueries({
                queryKey: queryKeys.pedido(pedidoActual.id),
              });
              router.refresh();
            }}
          />

          <ModalFacturarPedido
            open={modalFacturarAbierto}
            onClose={() => setModalFacturarAbierto(false)}
            pedidoId={pedidoActual.id}
            numeroPedido={pedidoActual.numero_pedido}
            clienteTipoDoc={clienteSeleccionado?.tipo_documento ?? "RUC"}
            requiereGuiaInicial={requiereGuia}
            seriesActivas={maestros.seriesActivas}
            choferesVehiculos={maestros.choferesVehiculos}
            fechaHoyLima={fechaHoyLima}
            onFacturado={() => {
              queryClient.invalidateQueries({
                queryKey: queryKeys.bandejaVentas(),
              });
              queryClient.invalidateQueries({
                queryKey: queryKeys.pedido(pedidoActual.id),
              });
              router.refresh();
            }}
          />
        </>
      ) : null}
    </div>
  );
}
