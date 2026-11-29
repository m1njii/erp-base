"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Camera,
  FileSpreadsheet,
  FlaskConical,
  FolderUp,
  Layers,
  Plus,
  RotateCcw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FOTO_DEMO_AMOLADORA } from "../presets";
import { cargarEstadoLab, guardarEstadoLab, reiniciarEstadoLab } from "../storage-lab";
import type { EstadoLabFichas, MarcaEmpresaConfig, ProductoFichaLab, VarianteFicha } from "../types";
import { CargaDirectaCorelPanel } from "./CargaDirectaCorelPanel";
import { EditorFichaPanel } from "./EditorFichaPanel";
import { FichaTecnicaPreview } from "./FichaTecnicaPreview";
import { FotoProductoUploader } from "./FotoProductoUploader";
import { StockGlobalSimuladoView } from "./StockGlobalSimuladoView";

export function LabFichasStudio() {
  const [estado, setEstado] = useState<EstadoLabFichas | null>(null);
  const [tabActiva, setTabActiva] = useState("ficha");
  const [variante, setVariante] = useState<VarianteFicha>("con-logo");

  useEffect(() => {
    setEstado(cargarEstadoLab());
  }, []);

  useEffect(() => {
    if (estado) {
      guardarEstadoLab(estado);
    }
  }, [estado]);

  if (!estado) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--bg-canvas)] p-6">
        <p className="text-sm text-[var(--text-secondary)]">
          Cargando laboratorio de fichas tecnicas...
        </p>
      </div>
    );
  }

  const productoActivo =
    estado.productos.find((p) => p.id === estado.productoActivoId) ?? estado.productos[0];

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

  const actualizarEmpresa = (cambios: Partial<MarcaEmpresaConfig>) => {
    setEstado((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        empresa: { ...prev.empresa, ...cambios },
      };
    });
  };

  const crearNuevoSku = () => {
    const sufijo = String(Math.floor(100 + Math.random() * 899));
    const nuevoId = `prod-${Date.now()}`;
    const nuevo: ProductoFichaLab = {
      id: nuevoId,
      sku: `09900${sufijo}`,
      nombreProducto: `EQUIPO INDUSTRIAL NUEVO ${sufijo}`,
      fabricante: "MAKFORCE",
      logoFabricanteDataUrl: null,
      modelo: `MODELO PRO-${sufijo}`,
      especificacionPrincipal: "220V • USO INDUSTRIAL • GARANTIA",
      bullets: [
        "Equipo de alto rendimiento disenado para jornadas continuas en taller y obra.",
        "Construccion reforzada con proteccion termica y facil mantenimiento.",
      ],
      iconos: ["uso-industrial", "alta-potencia", "garantia-extendida"],
      especificaciones: [
        { id: `s1-${sufijo}`, etiqueta: "POTENCIA", valor: "1,800 W" },
        { id: `s2-${sufijo}`, etiqueta: "ALIMENTACION", valor: "220V / 60Hz" },
        { id: `s3-${sufijo}`, etiqueta: "PESO NETO", valor: "4.2 kg" },
        { id: `s4-${sufijo}`, etiqueta: "PROTECCION", valor: "IP54" },
      ],
      fotoProductoDataUrl: FOTO_DEMO_AMOLADORA,
      fotoNombreArchivo: `09900${sufijo}-demo.svg`,
      fotoPesoBytes: 1840,
      fotoAjuste: "contain",
      fotoAjusteDetalle: { zoom: 1, offsetX: 0, offsetY: 0 },
      stockSimulado: {
        almacenPrincipal: 24,
        almacenSecundario: 8,
        precioMayorUsd: 95.0,
        precioListaPen: 352.0,
      },
      actualizadoEn: new Date().toISOString(),
    };

    setEstado((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        productos: [nuevo, ...prev.productos],
        productoActivoId: nuevoId,
      };
    });
    setTabActiva("foto");
  };

  const handleReiniciar = () => {
    setEstado(reiniciarEstadoLab());
  };

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Barra superior aislada */}
      <header className="border-b border-[var(--border-subtle)] bg-[var(--brand-slate)] text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-primary)] text-white">
              <FlaskConical className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight sm:text-lg">
                  Laboratorio de Fichas Tecnicas y Fotos
                </h1>
                <Badge variant="success" className="border-emerald-400/40 bg-emerald-950 text-emerald-200">
                  Entorno Aislado
                </Badge>
              </div>
              <p className="text-xs text-slate-300">
                Alterna entre Carga Directa desde CorelDRAW o Generador Web • Conversion automatica a WebP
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
              onClick={handleReiniciar}
              className="border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Restablecer demos
            </Button>
          </div>
        </div>
      </header>

      {/* Selector de SKU activo y barra de flujo */}
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        <section className="flex flex-col gap-3 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="w-full space-y-1 sm:max-w-md">
            <label
              htmlFor="lab-sku-select"
              className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
            >
              Producto activo en laboratorio
            </label>
            <Select
              id="lab-sku-select"
              value={productoActivo.id}
              onChange={(e) =>
                setEstado((prev) =>
                  prev ? { ...prev, productoActivoId: e.target.value } : prev
                )
              }
            >
              {estado.productos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} — {p.nombreProducto}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="brand" size="md" onClick={crearNuevoSku}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nuevo SKU demo
            </Button>
          </div>
        </section>

        {/* Navegacion por pestanas de presentacion */}
        <Tabs value={tabActiva} onValueChange={setTabActiva}>
          <TabsList ariaLabel="Modos de trabajo de fichas tecnicas" className="w-full justify-start">
            <TabsTrigger value="corel-directo">
              <FolderUp className="h-4 w-4" aria-hidden="true" />
              1. Carga Directa (CorelDRAW → WebP)
            </TabsTrigger>
            <TabsTrigger value="foto">
              <Camera className="h-4 w-4" aria-hidden="true" />
              2. Foto y Encuadre (WebP)
            </TabsTrigger>
            <TabsTrigger value="ficha">
              <Layers className="h-4 w-4" aria-hidden="true" />
              3. Generador Web (Plantilla)
            </TabsTrigger>
            <TabsTrigger value="stock-global">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              4. Vista Stock Global
            </TabsTrigger>
          </TabsList>

          <TabsContent value="corel-directo">
            <CargaDirectaCorelPanel
              producto={productoActivo}
              onActualizar={actualizarProductoActivo}
            />
          </TabsContent>

          <TabsContent value="foto">
            <FotoProductoUploader
              producto={productoActivo}
              onActualizar={actualizarProductoActivo}
            />
          </TabsContent>

          <TabsContent value="ficha">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <EditorFichaPanel
                  producto={productoActivo}
                  empresa={estado.empresa}
                  onActualizarProducto={actualizarProductoActivo}
                  onActualizarEmpresa={actualizarEmpresa}
                />
              </div>
              <div className="lg:col-span-7">
                <div className="lg:sticky lg:top-4">
                  <FichaTecnicaPreview
                    producto={productoActivo}
                    empresa={estado.empresa}
                    variante={variante}
                    onCambiarVariante={setVariante}
                  />
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="stock-global">
            <StockGlobalSimuladoView
              producto={productoActivo}
              empresa={estado.empresa}
            />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
