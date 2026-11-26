import { createHash } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import {
  PerfilPublicoDTOSchema,
  type PerfilPublicoDTO,
  type RolSistema,
} from "@/server/security/redact";
import { exito, fallo, type Resultado } from "@/lib/resultado";

export const COOKIE_TIENDA_ACTIVA = "erp_tienda_activa_id";

const SESION_CACHE_TTL_MS = 30_000;
const SESION_CACHE_MAX_SIZE = 500;

interface EntradaSesionCache {
  usuarioId: string;
  perfil: PerfilPublicoDTO;
  expiraEn: number;
}

const globalForSesionCache = globalThis as typeof globalThis & {
  __erpSesionActualCache?: Map<string, EntradaSesionCache>;
};

function getSesionCache(): Map<string, EntradaSesionCache> {
  if (!globalForSesionCache.__erpSesionActualCache) {
    globalForSesionCache.__erpSesionActualCache = new Map();
  }
  return globalForSesionCache.__erpSesionActualCache;
}

function hashAuthCookies(
  cookiesList: Array<{ name: string; value: string }>
): string | null {
  const authCookies = cookiesList
    .filter((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (authCookies.length === 0) return null;
  const raw = authCookies.map((c) => `${c.name}=${c.value}`).join("|");
  return createHash("sha256").update(raw).digest("hex");
}

function guardarSesionCache(key: string, entry: EntradaSesionCache): void {
  const cacheStore = getSesionCache();
  if (cacheStore.size >= SESION_CACHE_MAX_SIZE) {
    const ahora = Date.now();
    for (const [k, v] of cacheStore.entries()) {
      if (v.expiraEn <= ahora) {
        cacheStore.delete(k);
      }
    }
    if (cacheStore.size >= SESION_CACHE_MAX_SIZE) {
      const oldestKey = cacheStore.keys().next().value;
      if (oldestKey) cacheStore.delete(oldestKey);
    }
  }
  cacheStore.set(key, entry);
}

export function invalidarCacheSesionUsuario(usuarioId: string): void {
  const cacheStore = getSesionCache();
  for (const [k, v] of cacheStore.entries()) {
    if (v.usuarioId === usuarioId) {
      cacheStore.delete(k);
    }
  }
}

export async function invalidarCacheSesionActual(): Promise<void> {
  const cookieStore = await cookies();
  const key = hashAuthCookies(cookieStore.getAll());
  if (key) {
    getSesionCache().delete(key);
  }
}

export interface SesionActual {
  usuarioId: string;
  perfil: PerfilPublicoDTO;
  rol: RolSistema;
  almacenActivoId: string | null;
}

const obtenerIdentidadYPerfilMemo = cache(
  async (): Promise<{ usuarioId: string; perfil: PerfilPublicoDTO } | null> => {
    const cookieStore = await cookies();
    const cacheKey = hashAuthCookies(cookieStore.getAll());

    if (!cacheKey) {
      return null;
    }

    const cached = getSesionCache().get(cacheKey);
    if (cached && cached.expiraEn > Date.now()) {
      return {
        usuarioId: cached.usuarioId,
        perfil: cached.perfil,
      };
    }
    if (cached) {
      getSesionCache().delete(cacheKey);
    }

    const supabase = await crearClienteSupabaseServer();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return null;
    }

    const { data: perfilRaw, error: perfilError } = await supabase
      .from("perfiles_usuario")
      .select(
        "id, codigo_empleado, username, email_login, nombres_completos, rol, empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, cliente_id, activo"
      )
      .eq("id", user.id)
      .single();

    if (perfilError || !perfilRaw || !perfilRaw.activo) {
      return null;
    }

    const perfil = PerfilPublicoDTOSchema.parse(perfilRaw);

    guardarSesionCache(cacheKey, {
      usuarioId: user.id,
      perfil,
      expiraEn: Date.now() + SESION_CACHE_TTL_MS,
    });

    return {
      usuarioId: user.id,
      perfil,
    };
  }
);

export async function obtenerSesionActual(): Promise<SesionActual | null> {
  const base = await obtenerIdentidadYPerfilMemo();
  if (!base) {
    return null;
  }

  const { usuarioId, perfil } = base;
  let almacenActivoId: string | null = perfil.almacen_defecto_id;

  if (perfil.rol !== "CLIENTE") {
    const cookieStore = await cookies();
    const tiendaCookie = cookieStore.get(COOKIE_TIENDA_ACTIVA)?.value;
    if (
      tiendaCookie &&
      (perfil.rol === "ADMIN" ||
        perfil.almacenes_autorizados.includes(tiendaCookie))
    ) {
      almacenActivoId = tiendaCookie;
    }
  } else {
    almacenActivoId = null;
  }

  return {
    usuarioId,
    perfil,
    rol: perfil.rol,
    almacenActivoId,
  };
}

export async function requerirSesion(
  rolesPermitidos?: readonly RolSistema[]
): Promise<Resultado<SesionActual>> {
  const sesion = await obtenerSesionActual();
  if (!sesion) {
    return fallo({
      codigo: "NO_AUTENTICADO",
      mensajeUsuario: "Su sesion ha expirado. Inicie sesion nuevamente.",
      reintentable: false,
    });
  }

  if (rolesPermitidos && !rolesPermitidos.includes(sesion.rol)) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario:
        "No tiene permisos suficientes para ejecutar esta operacion.",
      reintentable: false,
    });
  }

  return exito(sesion);
}
