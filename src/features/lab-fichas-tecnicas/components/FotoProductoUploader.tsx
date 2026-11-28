"use client";

import { useRef, useState, type DragEvent } from "react";
import { CheckCircle2, Download, ImagePlus, RotateCcw, Upload, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { exportarFotoProducto } from "../exportador";
import { FOTO_DEMO_AMOLADORA, FOTO_DEMO_COMPRESOR, FOTO_DEMO_TALADRO } from "../presets";
import type { ProductoFichaLab } from "../types";

const MAX_BYTES = 5 * 1024 * 1024;
const FORMATOS_PERMITIDOS = ["image/jpeg", "image/png", "image/webp"];

function formatearPeso(bytes: number | null): string {
  if (!bytes) return "Demo SVG";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FotoProductoUploader({
  producto,
  onActualizar,
}: {
  producto: ProductoFichaLab;
  onActualizar: (cambios: Partial<ProductoFichaLab>) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dimensiones, setDimensiones] = useState<{ w: number; h: number } | null>(null);
  const [exportando, setExportando] = useState<"jpg" | "png" | null>(null);

  const procesarArchivo = (archivo: File) => {
    setError(null);
    if (!FORMATOS_PERMITIDOS.includes(archivo.type)) {
      setError("Formato no admitido. Usa JPG, PNG o WebP.");
      return;
    }
    if (archivo.size > MAX_BYTES) {
      setError("El archivo supera el limite de 5 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) {
        setError("No se pudo leer la imagen.");
        return;
      }
      onActualizar({
        fotoProductoDataUrl: dataUrl,
        fotoNombreArchivo: archivo.name,
        fotoPesoBytes: archivo.size,
        actualizadoEn: new Date().toISOString(),
      });
    };
    reader.onerror = () => setError("Error leyendo el archivo seleccionado.");
    reader.readAsDataURL(archivo);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setArrastrando(false);
    const archivo = e.dataTransfer.files?.[0];
    if (archivo) procesarArchivo(archivo);
  };

  const restaurarDemo = () => {
    setError(null);
    const demo =
      producto.sku === "09200145"
        ? FOTO_DEMO_TALADRO
        : producto.sku === "09300088"
        ? FOTO_DEMO_COMPRESOR
        : FOTO_DEMO_AMOLADORA;

    onActualizar({
      fotoProductoDataUrl: demo,
      fotoNombreArchivo: `${producto.sku}-demo.svg`,
      fotoPesoBytes: 1650,
      actualizadoEn: new Date().toISOString(),
    });
  };

  const handleExportar = async (formato: "jpg" | "png") => {
    try {
      setExportando(formato);
      setError(null);
      await exportarFotoProducto(producto, formato);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al exportar foto.");
    } finally {
      setExportando(null);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle>1. Carga directa (catalogo-foto)</CardTitle>
          <CardDescription>
            Reemplaza la subida por WinSCP a la carpeta <code className="font-mono text-xs">catalogo-foto/</code>.
            Se vincula directamente al SKU <span className="font-mono font-semibold">{producto.sku}</span>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setArrastrando(true);
            }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={onDrop}
            className={cn(
              "flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors",
              arrastrando
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]"
                : "border-[var(--border-control)] bg-[var(--bg-muted)]"
            )}
          >
            <ImagePlus className="mb-3 h-9 w-9 text-[var(--brand-primary)]" aria-hidden="true" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Arrastra aqui la foto fisica del producto
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              JPG, PNG o WebP • Maximo 5 MB
            </p>
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) procesarArchivo(f);
                e.target.value = "";
              }}
            />
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button
                variant="brand"
                size="md"
                onClick={() => inputRef.current?.click()}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                Seleccionar foto
              </Button>
              <Button variant="outline" size="md" onClick={restaurarDemo}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Foto demo
              </Button>
            </div>
          </div>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3 text-sm text-[var(--status-danger-fg)]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-3 text-sm text-[var(--status-success-fg)]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-medium">Salida catalogo-foto lista</p>
                <p className="truncate text-xs opacity-90">
                  Destino equivalente: /catalogo-foto/{producto.sku}.jpg
                </p>
              </div>
            </div>
          )}

          <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Encuadre en ficha y catalogo
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant={producto.fotoAjuste === "contain" ? "primary" : "outline"}
                size="sm"
                onClick={() => onActualizar({ fotoAjuste: "contain" })}
              >
                Ajustar completo
              </Button>
              <Button
                variant={producto.fotoAjuste === "cover" ? "primary" : "outline"}
                size="sm"
                onClick={() => onActualizar({ fotoAjuste: "cover" })}
              >
                Llenar marco
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-7">
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Vista previa de foto fisica</CardTitle>
            <CardDescription>
              {producto.fotoNombreArchivo ?? "Sin archivo"} • {formatearPeso(producto.fotoPesoBytes)}
              {dimensiones ? ` • ${dimensiones.w}×${dimensiones.h}px` : ""}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={exportando === "jpg"}
              onClick={() => handleExportar("jpg")}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Descargar JPG
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={exportando === "png"}
              onClick={() => handleExportar("png")}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              PNG
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex min-h-[320px] items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-white p-4 sm:min-h-[400px]">
            {producto.fotoProductoDataUrl ? (
              <img
                src={producto.fotoProductoDataUrl}
                alt={producto.nombreProducto}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth && img.naturalHeight) {
                    setDimensiones({ w: img.naturalWidth, h: img.naturalHeight });
                  }
                }}
                className={cn(
                  "max-h-[360px] w-full rounded",
                  producto.fotoAjuste === "cover" ? "h-[360px] object-cover" : "object-contain"
                )}
              />
            ) : (
              <p className="text-sm text-[var(--text-secondary)]">
                No hay imagen cargada para este SKU.
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
