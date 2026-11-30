"use client";

import { useRef, useState, type DragEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ImagePlus,
  RotateCcw,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { exportarFotoProducto } from "../exportador";
import { FOTO_DEMO_AMOLADORA, FOTO_DEMO_COMPRESOR, FOTO_DEMO_TALADRO } from "../presets";
import type { ProductoFichaLab } from "../types";
import {
  ACCEPT_IMAGENES_ESTANDAR,
  convertirImagenAWebp,
  esImagenPermitida,
  formatearBytes,
} from "../webp-utils";

const MAX_BYTES = 10 * 1024 * 1024;

export function FotoProductoUploader({
  producto,
  onActualizar,
}: {
  producto: ProductoFichaLab;
  onActualizar: (cambios: Partial<ProductoFichaLab>) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dimensiones, setDimensiones] = useState<{ w: number; h: number } | null>(
    producto.fotoDimensiones ?? null
  );
  const [exportando, setExportando] = useState<"jpg" | "png" | "webp" | null>(null);

  const ajusteDetalle = producto.fotoAjusteDetalle ?? {
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
  };

  const procesarArchivo = async (archivo: File) => {
    setError(null);
    if (!esImagenPermitida(archivo)) {
      setError("Formato no admitido. Sube unicamente PNG, JPG, JPEG o WebP.");
      return;
    }
    if (archivo.size > MAX_BYTES) {
      setError("El archivo supera el limite de 10 MB.");
      return;
    }

    try {
      setProcesando(true);
      const res = await convertirImagenAWebp(archivo, {
        maxAncho: 1200,
        maxAlto: 1200,
        calidad: 0.86,
      });
      setDimensiones({ w: res.anchoPx, h: res.altoPx });
      onActualizar({
        fotoProductoDataUrl: res.dataUrl,
        fotoNombreArchivo: `${producto.sku}.webp`,
        fotoPesoBytes: res.pesoWebpBytes,
        fotoPesoOriginalBytes: res.pesoOriginalBytes,
        fotoFormatoOriginal: res.formatoOriginal,
        fotoDimensiones: { w: res.anchoPx, h: res.altoPx },
        actualizadoEn: new Date().toISOString(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error convirtiendo la imagen a WebP.");
    } finally {
      setProcesando(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setArrastrando(false);
    const archivo = e.dataTransfer.files?.[0];
    if (archivo) void procesarArchivo(archivo);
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
      fotoPesoOriginalBytes: null,
      fotoFormatoOriginal: null,
      fotoDimensiones: null,
      fotoAjusteDetalle: { zoom: 1, offsetX: 0, offsetY: 0 },
      actualizadoEn: new Date().toISOString(),
    });
  };

  const handleExportar = async (formato: "jpg" | "png" | "webp") => {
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

  const ahorroPct =
    producto.fotoPesoOriginalBytes && producto.fotoPesoBytes
      ? Math.round(
          ((producto.fotoPesoOriginalBytes - producto.fotoPesoBytes) /
            producto.fotoPesoOriginalBytes) *
            100
        )
      : null;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle>Foto del producto (catalogo-foto → WebP)</CardTitle>
          <CardDescription>
            Sube PNG, JPG o WebP: se optimiza automaticamente a <strong>WebP</strong> para mantener
            el catalogo ligero. Medida recomendada: <strong>1000 × 1000 px</strong> (cuadrado 1:1,
            minimo 600 × 600 px).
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
              "flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-7 text-center transition-colors",
              arrastrando
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]"
                : "border-[var(--border-control)] bg-[var(--bg-muted)]"
            )}
          >
            <ImagePlus className="mb-2.5 h-9 w-9 text-[var(--brand-primary)]" aria-hidden="true" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Arrastra aqui la foto fisica del producto
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Cualquier JPG, PNG o WebP (hasta 10 MB) → salida automatica en WebP
            </p>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT_IMAGENES_ESTANDAR}
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void procesarArchivo(f);
                e.target.value = "";
              }}
            />
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button
                variant="brand"
                size="md"
                loading={procesando}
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
                <p className="font-medium">
                  Salida catalogo-foto lista{" "}
                  {ahorroPct !== null && ahorroPct > 0 ? `(ahorro -${ahorroPct}% en WebP)` : ""}
                </p>
                <p className="truncate text-xs opacity-90">
                  {producto.fotoPesoOriginalBytes
                    ? `${producto.fotoFormatoOriginal}: ${formatearBytes(
                        producto.fotoPesoOriginalBytes
                      )} → WebP: ${formatearBytes(producto.fotoPesoBytes)}`
                    : `Destino: /catalogo-foto/${producto.sku}.webp`}
                </p>
              </div>
            </div>
          )}

          {/* Controles de encuadre y posicion para el disenador */}
          <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                Ajuste de encuadre del disenador
              </p>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  onActualizar({
                    fotoAjuste: "contain",
                    fotoAjusteDetalle: { zoom: 1, offsetX: 0, offsetY: 0 },
                  })
                }
              >
                Centrar
              </Button>
            </div>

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

            <div className="space-y-2 pt-1">
              <label className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Zoom en ficha</span>
                <span className="font-mono font-semibold text-[var(--text-primary)]">
                  {Math.round(ajusteDetalle.zoom * 100)}%
                </span>
              </label>
              <input
                type="range"
                min={0.75}
                max={1.5}
                step={0.05}
                value={ajusteDetalle.zoom}
                onChange={(e) =>
                  onActualizar({
                    fotoAjusteDetalle: { ...ajusteDetalle, zoom: Number(e.target.value) },
                  })
                }
                className="w-full accent-[var(--brand-primary)]"
              />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>Pos. X</span>
                    <span className="font-mono">{ajusteDetalle.offsetX}%</span>
                  </label>
                  <input
                    type="range"
                    min={-25}
                    max={25}
                    step={1}
                    value={ajusteDetalle.offsetX}
                    onChange={(e) =>
                      onActualizar({
                        fotoAjusteDetalle: { ...ajusteDetalle, offsetX: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-[var(--brand-primary)]"
                  />
                </div>
                <div>
                  <label className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>Pos. Y</span>
                    <span className="font-mono">{ajusteDetalle.offsetY}%</span>
                  </label>
                  <input
                    type="range"
                    min={-25}
                    max={25}
                    step={1}
                    value={ajusteDetalle.offsetY}
                    onChange={(e) =>
                      onActualizar({
                        fotoAjusteDetalle: { ...ajusteDetalle, offsetY: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-[var(--brand-primary)]"
                  />
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-7">
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Vista previa de foto fisica</CardTitle>
            <CardDescription>
              {producto.fotoNombreArchivo ?? "Sin archivo"} • {formatearBytes(producto.fotoPesoBytes)}
              {dimensiones ? ` • ${dimensiones.w}×${dimensiones.h}px` : ""}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="brand"
              size="sm"
              loading={exportando === "webp"}
              onClick={() => handleExportar("webp")}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              WebP
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={exportando === "jpg"}
              onClick={() => handleExportar("jpg")}
            >
              JPG
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={exportando === "png"}
              onClick={() => handleExportar("png")}
            >
              PNG
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex min-h-[320px] items-center justify-center overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-white p-4 sm:min-h-[420px]">
            {producto.fotoProductoDataUrl ? (
              <img
                src={producto.fotoProductoDataUrl}
                alt={producto.nombreProducto}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth && img.naturalHeight && !dimensiones) {
                    setDimensiones({ w: img.naturalWidth, h: img.naturalHeight });
                  }
                }}
                style={{
                  transform: `translate(${ajusteDetalle.offsetX}%, ${ajusteDetalle.offsetY}%) scale(${ajusteDetalle.zoom})`,
                }}
                className={cn(
                  "max-h-[360px] w-full rounded transition-transform",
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
