import type { ContextoOperativoDTO } from "@/server/security/redact";

const CONTEXTO_TTL_MS = 20_000;
const MAX_CACHE_ENTRIES = 500;

interface EntradaContextoCache {
  data: ContextoOperativoDTO;
  almacenId: string | null;
  expiraEn: number;
}

const globalForCache = globalThis as typeof globalThis & {
  __erpContextoOperativoCache?: Map<string, EntradaContextoCache>;
};

function getCacheStore(): Map<string, EntradaContextoCache> {
  if (!globalForCache.__erpContextoOperativoCache) {
    globalForCache.__erpContextoOperativoCache = new Map();
  }
  return globalForCache.__erpContextoOperativoCache;
}

function buildKey(usuarioId: string, almacenActivoId: string | null): string {
  return `${usuarioId}:${almacenActivoId ?? "DEFAULT"}`;
}

export function obtenerContextoOperativoCache(
  usuarioId: string,
  almacenActivoId: string | null
): ContextoOperativoDTO | null {
  const store = getCacheStore();
  const key = buildKey(usuarioId, almacenActivoId);
  const entry = store.get(key);
  if (!entry) return null;

  if (entry.expiraEn <= Date.now()) {
    store.delete(key);
    return null;
  }

  return entry.data;
}

export function guardarContextoOperativoCache(
  usuarioId: string,
  almacenActivoId: string | null,
  data: ContextoOperativoDTO
): void {
  const store = getCacheStore();
  if (store.size >= MAX_CACHE_ENTRIES) {
    const ahora = Date.now();
    for (const [k, v] of store.entries()) {
      if (v.expiraEn <= ahora) {
        store.delete(k);
      }
    }
    if (store.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = store.keys().next().value;
      if (oldestKey) store.delete(oldestKey);
    }
  }

  store.set(buildKey(usuarioId, almacenActivoId), {
    data,
    almacenId: data.almacenActivo?.id ?? almacenActivoId,
    expiraEn: Date.now() + CONTEXTO_TTL_MS,
  });
}

export function invalidarContextoOperativoPorUsuario(usuarioId: string): void {
  const store = getCacheStore();
  const prefix = `${usuarioId}:`;
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

export function invalidarContextoOperativoPorAlmacen(almacenId: string): void {
  const store = getCacheStore();
  for (const [key, entry] of store.entries()) {
    if (
      entry.almacenId === almacenId ||
      entry.data.almacenActivo?.id === almacenId ||
      key.endsWith(`:${almacenId}`)
    ) {
      store.delete(key);
    }
  }
}
