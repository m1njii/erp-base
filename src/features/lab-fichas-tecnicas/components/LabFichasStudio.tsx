"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  CloudUpload,
  FlaskConical,
  FolderUp,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  ACCEPT_IMAGENES_ESTANDAR,
  convertirArchivoAWebp,
  esImagenPermitida,
} from "@/lib/imagen-webp";
import { Dialog } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { FOTO_DEMO_AMOLADORA } from "../presets";
import { cargarEstadoLab, guardarEstadoLab, reiniciarEstadoLab } from "../storage-lab";
import type { EstadoLabFichas, ProductoFichaLab } from "../types";
import { CargaDirectaCorelPanel } from "./CargaDirectaCorelPanel";
import { FotoProductoUploader } from "./FotoProductoUploader";

interface ClienteErpConexion {
  id: string;
  nombre: string;
  baseUrl: string;
  token: string;
}

interface ProductoErpRemoto {
  id: string;
  codigo: string;
  descripcion: string;
  marca: string;
  modelo: string | null;
  url_foto: string | null;
  url_ficha_tecnica: string | null;
  url_ficha_tecnica_sin_logo?: string | null;
}

interface ItemCargaMasiva {
  archivo: File;
  skuDetectado: string;
  tipoDestino: "ficha_tecnica" | "ficha_tecnica_sin_logo";
  producto: ProductoErpRemoto | null;
  sobreescribe: boolean;
  estado: "LISTO" | "SKU_NO_ENCONTRADO" | "SUBIENDO" | "OK" | "ERROR";
  mensaje?: string;
}

function extraerSkuDesdeNombre(nombreArchivo: string): string {
  const sinExt = nombreArchivo.replace(/\.[^/.]+$/, "").trim();
  const sinSufijo = sinExt
    .replace(/([_-](sin[_-]?logo|con[_-]?logo))$/i, "")
    .trim();
  const matchOcho = sinSufijo.match(/([0-9]{8})/);
  if (matchOcho) return matchOcho[1];
  return sinSufijo.toUpperCase();
}

const STORAGE_CONEXIONES_KEY = "erp_estudio_multicliente_conexiones_v1";

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(",");
  const mimeMatch = header?.match(/data:([^;]+);base64/);
  const mime = mimeMatch?.[1] ?? "image/webp";
  const bin = atob(base64 ?? "");
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function LabFichasStudio() {
  const [estado, setEstado] = useState<EstadoLabFichas | null>(null);

  // Multi-cliente API connections
  const [conexiones, setConexiones] = useState<ClienteErpConexion[]>([]);
  const [conexionActivaId, setConexionActivaId] = useState<string>("");
  const [nuevaNombre, setNuevaNombre] = useState("");
  const [nuevaUrl, setNuevaUrl] = useState("http://localhost:3000");
  const [nuevoToken, setNuevoToken] = useState("");
  const [mostrarFormConexion, setMostrarFormConexion] = useState(false);

  // Catalogo remoto del cliente seleccionado
  const [skusRemotos, setSkusRemotos] = useState<ProductoErpRemoto[]>([]);
  const [skuRemotoSeleccionado, setSkuRemotoSeleccionado] = useState("");
  const [subidasMes, setSubidasMes] = useState<number | null>(null);
  const [cargandoConexion, setCargandoConexion] = useState(false);
  const [subiendoTipo, setSubiendoTipo] = useState<"foto" | "ficha_tecnica" | null>(null);
  const [errorSync, setErrorSync] = useState<string | null>(null);
  const [okSync, setOkSync] = useState<string | null>(null);

  // Carga masiva por SKU
  const inputMasivoRef = useRef<HTMLInputElement>(null);
  const [modalMasivoAbierto, setModalMasivoAbierto] = useState(false);
  const [modoMasivo, setModoMasivo] = useState<
    "ficha_tecnica" | "ficha_tecnica_sin_logo"
  >("ficha_tecnica");
  const [itemsMasivos, setItemsMasivos] = useState<ItemCargaMasiva[]>([]);
  const [subiendoMasivo, setSubiendoMasivo] = useState(false);
  const [progresoMasivo, setProgresoMasivo] = useState({ actual: 0, total: 0 });

  useEffect(() => {
    setEstado(cargarEstadoLab());
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
      setNuevaUrl(origin);
      const raw = window.localStorage.getItem(STORAGE_CONEXIONES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ClienteErpConexion[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setConexiones(parsed);
          setConexionActivaId(parsed[0].id);
          return;
        }
      }
      const def: ClienteErpConexion = {
        id: "erp-local",
        nombre: "ERP Actual (Sesion / Token)",
        baseUrl: origin,
        token: "",
      };
      setConexiones([def]);
      setConexionActivaId(def.id);
    } catch {
      // ignorar almacenamiento inaccesible
    }
  }, []);

  useEffect(() => {
    if (estado) {
      guardarEstadoLab(estado);
    }
  }, [estado]);

  const persistirConexiones = (lista: ClienteErpConexion[]) => {
    setConexiones(lista);
    try {
      window.localStorage.setItem(STORAGE_CONEXIONES_KEY, JSON.stringify(lista));
    } catch {
      // ignorar
    }
  };

  if (!estado) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--bg-canvas)] p-6">
        <p className="text-sm text-[var(--text-secondary)]">
          Cargando estudio multimedia...
        </p>
      </div>
    );
  }

  const productoActivo =
    estado.productos.find((p) => p.id === estado.productoActivoId) ?? estado.productos[0];
  const conexionActiva =
    conexiones.find((c) => c.id === conexionActivaId) ?? conexiones[0] ?? null;

  const actualizarProductoActivo = (cambios: Partial<ProductoFichaLab>) => {
    setEstado((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        productos: prev.productos.map((p) =>
          p.id === productoActivo.id ? { ...p, ...cambios } : p
        ),
      };
    });
  };

  const agregarConexionCliente = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorSync(null);
    const nom = nuevaNombre.trim();
    const base = nuevaUrl.trim().replace(/\/+$/, "");
    if (!nom || !base) {
      setErrorSync("Indique nombre de empresa y URL base del ERP.");
      return;
    }
    const nueva: ClienteErpConexion = {
      id: `cli-${Date.now()}`,
      nombre: nom,
      baseUrl: base,
      token: nuevoToken.trim(),
    };
    const next = [...conexiones, nueva];
    persistirConexiones(next);
    setConexionActivaId(nueva.id);
    setNuevaNombre("");
    setNuevoToken("");
    setMostrarFormConexion(false);
  };

  const eliminarConexion = (id: string) => {
    if (conexiones.length <= 1) return;
    const next = conexiones.filter((c) => c.id !== id);
    persistirConexiones(next);
    if (conexionActivaId === id) {
      setConexionActivaId(next[0]?.id ?? "");
    }
  };

  const sincronizarSkusCliente = async () => {
    if (!conexionActiva) return;
    setErrorSync(null);
    setOkSync(null);
    setCargandoConexion(true);
    try {
      const headers: Record<string, string> = {};
      if (conexionActiva.token.trim()) {
        headers.Authorization = `Bearer ${conexionActiva.token.trim()}`;
      }
      const res = await fetch(`${conexionActiva.baseUrl}/api/catalogo/sync`, {
        method: "GET",
        headers,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        datos?: {
          empresa?: { razon_social?: string };
          resumenMes?: { totalSubidasMes?: number };
          productos?: ProductoErpRemoto[];
        };
        error?: { mensajeUsuario?: string };
      };
      if (!res.ok || !json.ok || !json.datos) {
        setErrorSync(
          json.error?.mensajeUsuario ??
            "No se pudo conectar con la API del cliente. Verifique URL y Token."
        );
        return;
      }
      const lista = json.datos.productos ?? [];
      setSkusRemotos(lista);
      setSubidasMes(json.datos.resumenMes?.totalSubidasMes ?? 0);
      if (lista[0]) {
        setSkuRemotoSeleccionado(lista[0].codigo);
        actualizarProductoActivo({
          sku: lista[0].codigo,
          nombreProducto: lista[0].descripcion,
          fabricante: lista[0].marca,
          modelo: lista[0].modelo ?? "",
        });
      }
      setOkSync(
        `Conectado a ${json.datos.empresa?.razon_social ?? conexionActiva.nombre}: ${lista.length} SKUs cargados.`
      );
    } catch {
      setErrorSync("Error de red al consultar /api/catalogo/sync del cliente.");
    } finally {
      setCargandoConexion(false);
    }
  };

  const subirMultimediaAlErp = async (tipoArchivo: "foto" | "ficha_tecnica") => {
    if (!conexionActiva) return;
    setErrorSync(null);
    setOkSync(null);

    const skuObjetivo = (skuRemotoSeleccionado || productoActivo.sku).trim();
    if (!/^[0-9]{8}$/.test(skuObjetivo)) {
      setErrorSync("Seleccione un SKU valido de 8 digitos antes de sincronizar.");
      return;
    }

    const dataUrl =
      tipoArchivo === "foto"
        ? productoActivo.fotoProductoDataUrl
        : productoActivo.fichaConLogoSubida?.dataUrl ??
          productoActivo.fichaSinLogoSubida?.dataUrl ??
          null;

    if (!dataUrl || !dataUrl.startsWith("data:")) {
      setErrorSync(
        tipoArchivo === "foto"
          ? "Cargue primero una fotografia en el bloque de Foto y Encuadre."
          : "Cargue primero un afiche/ficha WebP en el bloque de Carga Directa."
      );
      return;
    }

    setSubiendoTipo(tipoArchivo);
    try {
      const blob = dataUrlToBlob(dataUrl);
      const fd = new FormData();
      fd.append("file", blob, `${skuObjetivo}-${tipoArchivo}.webp`);
      fd.append("codigoSku", skuObjetivo);
      fd.append("tipoArchivo", tipoArchivo);
      fd.append(
        "notas",
        `Publicado desde Estudio Externo (${conexionActiva.nombre})`
      );

      const headers: Record<string, string> = {};
      if (conexionActiva.token.trim()) {
        headers.Authorization = `Bearer ${conexionActiva.token.trim()}`;
      }

      const res = await fetch(`${conexionActiva.baseUrl}/api/catalogo/sync`, {
        method: "POST",
        headers,
        body: fd,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        datos?: { urlPublica?: string };
        error?: { mensajeUsuario?: string };
      };

      if (!res.ok || !json.ok) {
        setErrorSync(json.error?.mensajeUsuario ?? "No se pudo subir el archivo al ERP.");
        return;
      }

      setSubidasMes((prev) => (prev !== null ? prev + 1 : 1));
      setSkusRemotos((prev) =>
        prev.map((p) =>
          p.codigo === skuObjetivo
            ? {
                ...p,
                url_foto: tipoArchivo === "foto" ? json.datos?.urlPublica ?? p.url_foto : p.url_foto,
                url_ficha_tecnica:
                  tipoArchivo === "ficha_tecnica"
                    ? json.datos?.urlPublica ?? p.url_ficha_tecnica
                    : p.url_ficha_tecnica,
              }
            : p
        )
      );
      setOkSync(
        `${tipoArchivo === "foto" ? "Foto" : "Afiche / Ficha"} sincronizado en ${conexionActiva.nombre} (SKU ${skuObjetivo}).`
      );
    } catch {
      setErrorSync("Error de red subiendo archivo a la API del cliente.");
    } finally {
      setSubiendoTipo(null);
    }
  };

  const prepararArchivosMasivos = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const mapaSkus = new Map(
      skusRemotos.map((p) => [p.codigo.toUpperCase(), p])
    );

    const lista: ItemCargaMasiva[] = Array.from(files)
      .filter((f) => esImagenPermitida(f))
      .map((archivo) => {
        const lower = archivo.name.toLowerCase();
        const tipoDestino: "ficha_tecnica" | "ficha_tecnica_sin_logo" =
          /([_-]sin[_-]?logo)\.[^/.]+$/i.test(lower)
            ? "ficha_tecnica_sin_logo"
            : /([_-]con[_-]?logo)\.[^/.]+$/i.test(lower)
              ? "ficha_tecnica"
              : modoMasivo;
        const skuDetectado = extraerSkuDesdeNombre(archivo.name);
        const prod = mapaSkus.get(skuDetectado) ?? null;
        const sobreescribe = Boolean(
          prod &&
            (tipoDestino === "ficha_tecnica_sin_logo"
              ? prod.url_ficha_tecnica_sin_logo
              : prod.url_ficha_tecnica)
        );
        return {
          archivo,
          skuDetectado,
          tipoDestino,
          producto: prod,
          sobreescribe,
          estado: prod ? "LISTO" : "SKU_NO_ENCONTRADO",
        };
      });

    setItemsMasivos(lista);
  };

  const ejecutarCargaMasiva = async () => {
    if (!conexionActiva) return;
    const validos = itemsMasivos
      .map((it, idx) => ({ it, idx }))
      .filter(({ it }) => it.estado === "LISTO");
    if (validos.length === 0) return;

    setSubiendoMasivo(true);
    setProgresoMasivo({ actual: 0, total: validos.length });
    let completados = 0;

    const procesarUno = async (item: ItemCargaMasiva, idx: number) => {
      setItemsMasivos((prev) =>
        prev.map((x, i) => (i === idx ? { ...x, estado: "SUBIENDO" } : x))
      );
      try {
        const webp = await convertirArchivoAWebp(item.archivo, {
          maxAncho: 1600,
          maxAlto: 1800,
          calidad: 0.86,
        });
        const fd = new FormData();
        fd.append("file", webp.file);
        fd.append("codigoSku", item.skuDetectado);
        fd.append("tipoArchivo", item.tipoDestino);
        fd.append(
          "notas",
          `Carga masiva WebP (${item.tipoDestino}) desde Estudio Externo`
        );

        const headers: Record<string, string> = {};
        if (conexionActiva.token.trim()) {
          headers.Authorization = `Bearer ${conexionActiva.token.trim()}`;
        }

        const res = await fetch(`${conexionActiva.baseUrl}/api/catalogo/sync`, {
          method: "POST",
          headers,
          body: fd,
        });
        const json = (await res.json()) as {
          ok?: boolean;
          datos?: { urlPublica?: string };
          error?: { mensajeUsuario?: string };
        };

        if (!res.ok || !json.ok) {
          setItemsMasivos((prev) =>
            prev.map((x, i) =>
              i === idx
                ? {
                    ...x,
                    estado: "ERROR",
                    mensaje: json.error?.mensajeUsuario ?? "Error al subir",
                  }
                : x
            )
          );
          return;
        }

        const urlPublica = json.datos?.urlPublica ?? null;
        setSkusRemotos((prev) =>
          prev.map((p) =>
            p.codigo === item.skuDetectado
              ? {
                  ...p,
                  url_ficha_tecnica:
                    item.tipoDestino === "ficha_tecnica"
                      ? urlPublica ?? p.url_ficha_tecnica
                      : p.url_ficha_tecnica,
                  url_ficha_tecnica_sin_logo:
                    item.tipoDestino === "ficha_tecnica_sin_logo"
                      ? urlPublica ?? p.url_ficha_tecnica_sin_logo
                      : p.url_ficha_tecnica_sin_logo,
                }
              : p
          )
        );
        setSubidasMes((prev) => (prev !== null ? prev + 1 : 1));
        setItemsMasivos((prev) =>
          prev.map((x, i) => (i === idx ? { ...x, estado: "OK" } : x))
        );
      } catch (err) {
        setItemsMasivos((prev) =>
          prev.map((x, i) =>
            i === idx
              ? {
                  ...x,
                  estado: "ERROR",
                  mensaje:
                    err instanceof Error ? err.message : "Error WebP/red",
                }
              : x
          )
        );
      } finally {
        completados += 1;
        setProgresoMasivo({ actual: completados, total: validos.length });
      }
    };

    // Lotes de 3 en paralelo
    for (let i = 0; i < validos.length; i += 3) {
      const lote = validos.slice(i, i + 3);
      await Promise.all(lote.map(({ it, idx }) => procesarUno(it, idx)));
    }
    setSubiendoMasivo(false);
  };

  const crearNuevoSkuDemo = () => {
    const sufijo = String(Math.floor(100 + Math.random() * 899));
    const nuevoId = `prod-${Date.now()}`;
    const nuevo: ProductoFichaLab = {
      id: nuevoId,
      sku: `09900${sufijo}`,
      nombreProducto: `EQUIPO INDUSTRIAL ${sufijo}`,
      fabricante: "BOSCH",
      logoFabricanteDataUrl: null,
      modelo: `PRO-${sufijo}`,
      especificacionPrincipal: "220V • USO INDUSTRIAL",
      bullets: ["Equipo industrial de alto rendimiento."],
      iconos: ["uso-industrial"],
      especificaciones: [],
      fotoProductoDataUrl: FOTO_DEMO_AMOLADORA,
      fotoNombreArchivo: `09900${sufijo}-demo.svg`,
      fotoPesoBytes: 1840,
      fotoAjuste: "contain",
      fotoAjusteDetalle: { zoom: 1, offsetX: 0, offsetY: 0 },
      stockSimulado: {
        almacenPrincipal: 0,
        almacenSecundario: 0,
        precioMayorUsd: 0,
        precioListaPen: 0,
      },
      actualizadoEn: new Date().toISOString(),
    };
    setEstado((prev) =>
      prev ? { ...prev, productos: [nuevo, ...prev.productos], productoActivoId: nuevoId } : prev
    );
  };

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--brand-slate)] text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-primary)] text-white">
              <FlaskConical className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight sm:text-lg">
                  Estudio Multimedia Multi-Cliente (WebP + Sync API)
                </h1>
                <Badge variant="success" className="border-emerald-400/40 bg-emerald-950 text-emerald-200">
                  Pestana Unica
                </Badge>
              </div>
              <p className="text-xs text-slate-300">
                Unifica Carga Directa CorelDRAW (WebP) y Foto/Encuadre (WebP) con sincronizacion directa por API
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/menu"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-600 bg-slate-800 px-3 text-xs font-medium text-slate-100 hover:bg-slate-700 sm:min-h-9"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Volver al ERP
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEstado(reiniciarEstadoLab())}
              className="border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Restablecer local
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        {/* Panel Multi-Cliente y Seleccion de SKU */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Link2 className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                  <span>1. Conexion a Empresa Cliente (API /api/catalogo/sync)</span>
                </CardTitle>
                <CardDescription>
                  Seleccione el ERP destino, cargue sus SKUs reales y publique fotos o afiches WebP con trazabilidad mensual.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {subidasMes !== null ? (
                  <Badge variant="steel" className="font-tabular">
                    Subidas este mes: {subidasMes}
                  </Badge>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMostrarFormConexion((v) => !v)}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Agregar Cliente</span>
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {mostrarFormConexion ? (
              <form
                onSubmit={agregarConexionCliente}
                className="grid grid-cols-1 gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 sm:grid-cols-4"
              >
                <Input
                  placeholder="Nombre cliente (ej. Ferreteria Norte)"
                  value={nuevaNombre}
                  onChange={(e) => setNuevaNombre(e.target.value)}
                  required
                />
                <Input
                  placeholder="https://erp-cliente.vercel.app"
                  value={nuevaUrl}
                  onChange={(e) => setNuevaUrl(e.target.value)}
                  required
                />
                <Input
                  placeholder="Bearer Token (cat_live_...)"
                  value={nuevoToken}
                  onChange={(e) => setNuevoToken(e.target.value)}
                />
                <Button type="submit" variant="primary">
                  Guardar Conexion
                </Button>
              </form>
            ) : null}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
              <div className="space-y-1 md:col-span-5">
                <label
                  htmlFor="studio-conexion-select"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Empresa Cliente Destino
                </label>
                <div className="flex gap-2">
                  <Select
                    id="studio-conexion-select"
                    value={conexionActiva?.id ?? ""}
                    onChange={(e) => {
                      setConexionActivaId(e.target.value);
                      setSkusRemotos([]);
                      setSubidasMes(null);
                    }}
                  >
                    {conexiones.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre} ({c.baseUrl})
                      </option>
                    ))}
                  </Select>
                  {conexiones.length > 1 && conexionActiva ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => eliminarConexion(conexionActiva.id)}
                      aria-label="Eliminar conexion"
                    >
                      <Trash2 className="h-4 w-4 text-[var(--status-danger-fg)]" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="space-y-1 md:col-span-4">
                <label
                  htmlFor="studio-sku-select"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  {skusRemotos.length > 0
                    ? `SKU real del ERP (${skusRemotos.length})`
                    : "SKU de trabajo local"}
                </label>
                {skusRemotos.length > 0 ? (
                  <Select
                    id="studio-sku-select"
                    value={skuRemotoSeleccionado}
                    onChange={(e) => {
                      const cod = e.target.value;
                      setSkuRemotoSeleccionado(cod);
                      const found = skusRemotos.find((x) => x.codigo === cod);
                      if (found) {
                        actualizarProductoActivo({
                          sku: found.codigo,
                          nombreProducto: found.descripcion,
                          fabricante: found.marca,
                          modelo: found.modelo ?? "",
                        });
                      }
                    }}
                  >
                    {skusRemotos.map((p) => (
                      <option key={p.id} value={p.codigo}>
                        {p.codigo} - {p.descripcion}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <div className="flex gap-2">
                    <Select
                      id="studio-sku-select"
                      value={productoActivo.id}
                      onChange={(e) =>
                        setEstado((prev) =>
                          prev ? { ...prev, productoActivoId: e.target.value } : prev
                        )
                      }
                    >
                      {estado.productos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} - {p.nombreProducto}
                        </option>
                      ))}
                    </Select>
                    <Button type="button" variant="outline" size="sm" onClick={crearNuevoSkuDemo}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>

              <div className="md:col-span-3">
                <Button
                  type="button"
                  variant="brand"
                  className="w-full min-h-11 md:min-h-10"
                  disabled={cargandoConexion}
                  onClick={sincronizarSkusCliente}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>{cargandoConexion ? "Conectando..." : "Cargar SKUs del ERP"}</span>
                </Button>
              </div>
            </div>

            {errorSync ? (
              <div
                role="alert"
                className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
              >
                {errorSync}
              </div>
            ) : null}

            {okSync ? (
              <div
                role="status"
                className="flex items-center gap-2 rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-2 text-xs font-semibold text-[var(--status-success-fg)]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{okSync}</span>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Pestana Unica Unificada: Puntos 1 y 2 + Publicacion directa */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  A. Afiche / Ficha Tecnica (CorelDRAW a WebP)
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Publica directo a <code>productos.url_ficha_tecnica</code>
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setItemsMasivos([]);
                  setModalMasivoAbierto(true);
                }}
              >
                <FolderUp className="h-4 w-4" aria-hidden="true" />
                <span>Carga Masiva por SKU</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={subiendoTipo !== null}
                onClick={() => subirMultimediaAlErp("ficha_tecnica")}
              >
                <CloudUpload className="h-4 w-4" aria-hidden="true" />
                <span>
                  {subiendoTipo === "ficha_tecnica"
                    ? "Subiendo..."
                    : "Publicar Afiche al ERP"}
                </span>
              </Button>
            </div>
            <CargaDirectaCorelPanel
              producto={productoActivo}
              onActualizar={actualizarProductoActivo}
            />
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  B. Foto de Producto y Encuadre (WebP)
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Publica directo a <code>productos.url_foto</code>
                </p>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={subiendoTipo !== null}
                onClick={() => subirMultimediaAlErp("foto")}
              >
                <CloudUpload className="h-4 w-4" aria-hidden="true" />
                <span>
                  {subiendoTipo === "foto" ? "Subiendo..." : "Publicar Foto al ERP"}
                </span>
              </Button>
            </div>
            <FotoProductoUploader
              producto={productoActivo}
              onActualizar={actualizarProductoActivo}
            />
          </div>
        </div>
      </main>

      {/* Modal Carga Masiva de Fichas Tecnicas por SKU */}
      <Dialog
        open={modalMasivoAbierto}
        onClose={() => {
          if (!subiendoMasivo) setModalMasivoAbierto(false);
        }}
        title="Carga Masiva de Fichas Tecnicas por SKU"
        description="Selecciona multiples imagenes (PNG/JPG/JPEG/WebP) nombradas con el SKU (ej: 10100102.png o 10100102_SINLOGO.jpg)."
        className="md:max-w-3xl"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={subiendoMasivo}
              onClick={() => setModalMasivoAbierto(false)}
            >
              Cerrar
            </Button>
            <Button
              type="button"
              variant="brand"
              loading={subiendoMasivo}
              disabled={
                subiendoMasivo ||
                itemsMasivos.filter((i) => i.estado === "LISTO").length === 0
              }
              onClick={ejecutarCargaMasiva}
            >
              <CloudUpload className="h-4 w-4" aria-hidden="true" />
              <span>
                {subiendoMasivo
                  ? `Subiendo ${progresoMasivo.actual}/${progresoMasivo.total}...`
                  : `Convertir a WebP y Subir (${
                      itemsMasivos.filter((i) => i.estado === "LISTO").length
                    })`}
              </span>
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Destino por defecto
              </label>
              <Select
                value={modoMasivo}
                disabled={subiendoMasivo}
                onChange={(e) =>
                  setModoMasivo(
                    e.target.value === "ficha_tecnica_sin_logo"
                      ? "ficha_tecnica_sin_logo"
                      : "ficha_tecnica"
                  )
                }
              >
                <option value="ficha_tecnica">Ficha Con Logo (url_ficha_tecnica)</option>
                <option value="ficha_tecnica_sin_logo">
                  Ficha Sin Logo (url_ficha_tecnica_sin_logo)
                </option>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Seleccionar archivos ({skusRemotos.length} SKUs en catalogo)
              </label>
              <input
                ref={inputMasivoRef}
                type="file"
                multiple
                accept={ACCEPT_IMAGENES_ESTANDAR}
                className="sr-only"
                onChange={(e) => {
                  prepararArchivosMasivos(e.target.files);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={subiendoMasivo}
                onClick={() => inputMasivoRef.current?.click()}
                className="w-full"
              >
                <FolderUp className="h-4 w-4" aria-hidden="true" />
                <span>Elegir Imagenes por SKU</span>
              </Button>
            </div>
          </div>

          {itemsMasivos.length > 0 ? (
            <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border-subtle)] p-2.5">
              {itemsMasivos.map((it, idx) => (
                <div
                  key={`${it.archivo.name}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--text-primary)]">
                      {it.archivo.name}
                    </p>
                    <p className="font-tabular text-[11px] text-[var(--text-secondary)]">
                      SKU: <strong>{it.skuDetectado}</strong> ·{" "}
                      {it.tipoDestino === "ficha_tecnica_sin_logo"
                        ? "Sin Logo"
                        : "Con Logo"}
                      {it.producto ? ` · ${it.producto.descripcion}` : ""}
                      {it.sobreescribe ? " · (Sobreescribe existente)" : ""}
                    </p>
                  </div>
                  <Badge
                    variant={
                      it.estado === "OK"
                        ? "success"
                        : it.estado === "ERROR" ||
                            it.estado === "SKU_NO_ENCONTRADO"
                          ? "danger"
                          : it.estado === "SUBIENDO"
                            ? "warning"
                            : "steel"
                    }
                  >
                    {it.estado === "SKU_NO_ENCONTRADO"
                      ? "SKU no encontrado"
                      : it.estado === "ERROR"
                        ? it.mensaje ?? "Error"
                        : it.estado}
                  </Badge>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-[var(--radius-control)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-muted)] p-4 text-center text-xs text-[var(--text-secondary)]">
              Elige varias imagenes nombradas con el SKU del producto para validar coincidencias antes de convertirlas a WebP y publicarlas.
            </p>
          )}
        </div>
      </Dialog>
    </div>
  );
}
