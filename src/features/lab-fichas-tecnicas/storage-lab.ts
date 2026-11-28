import { crearEstadoInicialLab } from "./presets";
import type { EstadoLabFichas } from "./types";

const STORAGE_KEY = "erp-lab:fichas-tecnicas:v1";

export function cargarEstadoLab(): EstadoLabFichas {
  if (typeof window === "undefined") {
    return crearEstadoInicialLab();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return crearEstadoInicialLab();
    const parsed = JSON.parse(raw) as EstadoLabFichas;
    if (!parsed || !Array.isArray(parsed.productos) || parsed.productos.length === 0) {
      return crearEstadoInicialLab();
    }
    return parsed;
  } catch {
    return crearEstadoInicialLab();
  }
}

export function guardarEstadoLab(estado: EstadoLabFichas): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(estado));
  } catch {
    // Silencioso si localStorage excede cuota
  }
}

export function reiniciarEstadoLab(): EstadoLabFichas {
  const inicial = crearEstadoInicialLab();
  guardarEstadoLab(inicial);
  return inicial;
}
