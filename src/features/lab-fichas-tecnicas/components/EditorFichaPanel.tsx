"use client";

import { useRef } from "react";
import { Plus, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/components/ui/cn";
import { CATALOGO_ICONOS, COLORES_ACENTO_PRESETS } from "../presets";
import type {
  AtributoIconoId,
  MarcaEmpresaConfig,
  ProductoFichaLab,
} from "../types";
import { AtributoIconoSvg } from "./AtributoIconoSvg";
import {
  ACCEPT_IMAGENES_ESTANDAR,
  convertirImagenAWebp,
  esImagenPermitida,
} from "../webp-utils";

async function leerLogoComoDataUrl(
  archivo: File,
  onReady: (dataUrl: string) => void
): Promise<void> {
  if (!esImagenPermitida(archivo)) return;
  try {
    const res = await convertirImagenAWebp(archivo, {
      maxAncho: 800,
      maxAlto: 800,
      calidad: 0.88,
    });
    onReady(res.dataUrl);
  } catch {
    // Silencioso si el archivo no se pudo decodificar
  }
}

export function EditorFichaPanel({
  producto,
  empresa,
  onActualizarProducto,
  onActualizarEmpresa,
}: {
  producto: ProductoFichaLab;
  empresa: MarcaEmpresaConfig;
  onActualizarProducto: (cambios: Partial<ProductoFichaLab>) => void;
  onActualizarEmpresa: (cambios: Partial<MarcaEmpresaConfig>) => void;
}) {
  const logoEmpRef = useRef<HTMLInputElement>(null);
  const logoFabRef = useRef<HTMLInputElement>(null);

  const toggleIcono = (id: AtributoIconoId) => {
    const existe = producto.iconos.includes(id);
    if (existe) {
      onActualizarProducto({
        iconos: producto.iconos.filter((i) => i !== id),
      });
      return;
    }
    if (producto.iconos.length >= 4) {
      onActualizarProducto({
        iconos: [...producto.iconos.slice(1), id],
      });
      return;
    }
    onActualizarProducto({
      iconos: [...producto.iconos, id],
    });
  };

  const actualizarBullet = (idx: number, valor: string) => {
    const next = [...producto.bullets];
    next[idx] = valor;
    onActualizarProducto({ bullets: next });
  };

  const agregarBullet = () => {
    if (producto.bullets.length >= 3) return;
    onActualizarProducto({ bullets: [...producto.bullets, ""] });
  };

  const eliminarBullet = (idx: number) => {
    onActualizarProducto({
      bullets: producto.bullets.filter((_, i) => i !== idx),
    });
  };

  const actualizarSpec = (id: string, campo: "etiqueta" | "valor", texto: string) => {
    onActualizarProducto({
      especificaciones: producto.especificaciones.map((s) =>
        s.id === id ? { ...s, [campo]: texto } : s
      ),
    });
  };

  const agregarSpec = () => {
    const nuevoId = `spec-${Date.now()}`;
    onActualizarProducto({
      especificaciones: [
        ...producto.especificaciones,
        { id: nuevoId, etiqueta: "NUEVO ATRIBUTO", valor: "Valor" },
      ],
    });
  };

  const eliminarSpec = (id: string) => {
    onActualizarProducto({
      especificaciones: producto.especificaciones.filter((s) => s.id !== id),
    });
  };

  return (
    <div className="space-y-4">
      {/* Branding parametrizable */}
      <Card>
        <CardHeader>
          <CardTitle>Marca / Empresa parametrizable</CardTitle>
          <CardDescription>
            Configura la identidad visual de la ficha para cualquier empresa o catalogo.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Nombre de empresa (Modo Con Logo)
              </label>
              <Input
                value={empresa.nombreEmpresa}
                onChange={(e) => onActualizarEmpresa({ nombreEmpresa: e.target.value })}
                placeholder="Ej. FERREMAX"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Subtitulo corporativo
              </label>
              <Input
                value={empresa.subtituloEmpresa}
                onChange={(e) => onActualizarEmpresa({ subtituloEmpresa: e.target.value })}
                placeholder="Ej. EQUIPOS Y HERRAMIENTAS"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text-secondary)]">
              Color de acento de plantilla
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {COLORES_ACENTO_PRESETS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.nombre}
                  onClick={() => onActualizarEmpresa({ colorAcento: c.hex })}
                  className={cn(
                    "flex h-10 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium",
                    empresa.colorAcento === c.hex
                      ? "border-[var(--text-primary)] bg-[var(--bg-muted)] font-semibold"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  )}
                >
                  <span
                    className="h-4 w-4 rounded-full border border-black/15"
                    style={{ backgroundColor: c.hex }}
                  />
                  <span className="hidden sm:inline">{c.nombre}</span>
                </button>
              ))}
              <input
                type="color"
                aria-label="Color personalizado"
                value={empresa.colorAcento}
                onChange={(e) => onActualizarEmpresa({ colorAcento: e.target.value })}
                className="h-10 w-12 cursor-pointer rounded border border-[var(--border-control)] bg-white p-1"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={logoEmpRef}
              type="file"
              accept={ACCEPT_IMAGENES_ESTANDAR}
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) leerLogoComoDataUrl(f, (url) => onActualizarEmpresa({ logoEmpresaDataUrl: url }));
                e.target.value = "";
              }}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => logoEmpRef.current?.click()}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              Subir logo empresa (PNG/SVG)
            </Button>
            {empresa.logoEmpresaDataUrl && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onActualizarEmpresa({ logoEmpresaDataUrl: null })}
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Quitar logo
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Datos del producto */}
      <Card>
        <CardHeader>
          <CardTitle>Datos tecnicos del producto</CardTitle>
          <CardDescription>
            Cada cambio actualiza en vivo las variantes Con Logo y Sin Logo.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Codigo SKU
              </label>
              <Input
                value={producto.sku}
                onChange={(e) => onActualizarProducto({ sku: e.target.value })}
                className="font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Fabricante / Marca
              </label>
              <div className="flex gap-2">
                <Input
                  value={producto.fabricante}
                  onChange={(e) => onActualizarProducto({ fabricante: e.target.value })}
                />
                <input
                  ref={logoFabRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      leerLogoComoDataUrl(f, (url) =>
                        onActualizarProducto({ logoFabricanteDataUrl: url })
                      );
                    }
                    e.target.value = "";
                  }}
                />
                <Button
                  variant="outline"
                  size="sm"
                  title="Subir logo fabricante"
                  onClick={() => logoFabRef.current?.click()}
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                </Button>
                {producto.logoFabricanteDataUrl && (
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Quitar logo fabricante"
                    onClick={() => onActualizarProducto({ logoFabricanteDataUrl: null })}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Titulo / Modelo destacado
              </label>
              <Input
                value={producto.modelo}
                onChange={(e) => onActualizarProducto({ modelo: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Banda de especificacion principal
              </label>
              <Input
                value={producto.especificacionPrincipal}
                onChange={(e) =>
                  onActualizarProducto({ especificacionPrincipal: e.target.value })
                }
              />
            </div>
          </div>

          {/* Bullets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Texto descriptivo (max. 3)
              </label>
              {producto.bullets.length < 3 && (
                <Button variant="ghost" size="sm" onClick={agregarBullet}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Agregar linea
                </Button>
              )}
            </div>
            <div className="space-y-2">
              {producto.bullets.map((b, idx) => (
                <div key={idx} className="flex gap-2">
                  <Input
                    value={b}
                    onChange={(e) => actualizarBullet(idx, e.target.value)}
                    placeholder={`Beneficio o descripcion ${idx + 1}`}
                  />
                  {producto.bullets.length > 1 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Eliminar linea"
                      onClick={() => eliminarBullet(idx)}
                    >
                      <Trash2 className="h-4 w-4 text-[var(--status-danger-fg)]" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Iconos de atributos */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text-secondary)]">
              Iconos de atributos tecnicos (selecciona hasta 4)
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {CATALOGO_ICONOS.map((ic) => {
                const activo = producto.iconos.includes(ic.id);
                return (
                  <button
                    key={ic.id}
                    type="button"
                    onClick={() => toggleIcono(ic.id)}
                    className={cn(
                      "flex min-h-12 items-center gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors",
                      activo
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] font-semibold text-[var(--brand-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
                    )}
                  >
                    <AtributoIconoSvg id={ic.id} className="h-4 w-4 shrink-0" />
                    <span className="leading-tight">{ic.etiqueta}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tabla tecnica dinamica */}
          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Tabla de especificaciones tecnicas ({producto.especificaciones.length})
              </label>
              <Button variant="outline" size="sm" onClick={agregarSpec}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Agregar fila
              </Button>
            </div>
            <div className="space-y-2">
              {producto.especificaciones.map((spec) => (
                <div key={spec.id} className="grid grid-cols-12 gap-2">
                  <Input
                    className="col-span-5 text-xs uppercase"
                    value={spec.etiqueta}
                    onChange={(e) => actualizarSpec(spec.id, "etiqueta", e.target.value)}
                    placeholder="Etiqueta"
                  />
                  <Input
                    className="col-span-5 text-xs"
                    value={spec.valor}
                    onChange={(e) => actualizarSpec(spec.id, "valor", e.target.value)}
                    placeholder="Valor"
                  />
                  <div className="col-span-2 flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Eliminar ${spec.etiqueta}`}
                      onClick={() => eliminarSpec(spec.id)}
                    >
                      <Trash2 className="h-4 w-4 text-[var(--status-danger-fg)]" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
