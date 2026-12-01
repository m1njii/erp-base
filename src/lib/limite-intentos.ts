interface Registro {
  fallos: number;
  inicio: number;
}

const globalForLimite = globalThis as typeof globalThis & {
  __erpLimiteIntentos?: Map<string, Registro>;
};

function mapa(): Map<string, Registro> {
  if (!globalForLimite.__erpLimiteIntentos) {
    globalForLimite.__erpLimiteIntentos = new Map();
  }
  return globalForLimite.__erpLimiteIntentos;
}

const VENTANA_MS = 10 * 60 * 1000;
const MAX_FALLOS = 10;
const MAX_ENTRADAS = 2000;

export function ipDesdeHeaders(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]?.trim() || "desconocida";
  return headers.get("x-real-ip")?.trim() || "desconocida";
}

export function estaBloqueada(clave: string): boolean {
  const m = mapa();
  const r = m.get(clave);
  if (!r) return false;
  if (Date.now() - r.inicio > VENTANA_MS) {
    m.delete(clave);
    return false;
  }
  return r.fallos >= MAX_FALLOS;
}

export function registrarFallo(clave: string): void {
  const m = mapa();
  const ahora = Date.now();
  const r = m.get(clave);
  if (!r || ahora - r.inicio > VENTANA_MS) {
    if (m.size >= MAX_ENTRADAS) {
      const primera = m.keys().next().value;
      if (primera) m.delete(primera);
    }
    m.set(clave, { fallos: 1, inicio: ahora });
    return;
  }
  r.fallos += 1;
}

export function limpiarFallos(clave: string): void {
  mapa().delete(clave);
}

export function compararConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
