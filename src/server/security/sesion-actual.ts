import { cache } from "react";
import { cookies } from "next/headers";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import {
  CACHE_TAGS,
  crearConsultaCacheada,
  invalidarTagsCache,
} from "@/server/cache/vercel-cache";
import {
  PerfilPublicoDTOSchema,
  type PerfilPublicoDTO,
  type RolSistema,
} from "@/server/security/redact";
import { exito, fallo, type Resultado } from "@/lib/resultado";

export const COOKIE_TIENDA_ACTIVA = "erp_tienda_activa_id";

async function consultarPerfilUsuarioPorId(
  usuarioId: string
): Promise<PerfilPublicoDTO | null> {
  const admin = obtenerClienteSupabaseAdmin();
  const { data: perfilRaw, error: perfilError } = await admin
    .from("perfiles_usuario")
    .select(
      "id, codigo_empleado, username, email_login, nombres_completos, rol, empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, cliente_id, activo"
    )
    .eq("id", usuarioId)
    .single();

  if (perfilError || !perfilRaw || !perfilRaw.activo) {
    return null;
  }

  return PerfilPublicoDTOSchema.parse(perfilRaw);
}

const obtenerPerfilUsuarioCached = (usuarioId: string) =>
  crearConsultaCacheada(
    consultarPerfilUsuarioPorId,
    ["perfil-usuario", usuarioId],
    {
      tags: [CACHE_TAGS.PERFILES, CACHE_TAGS.perfil(usuarioId)],
      revalidateSeconds: 60,
    }
  )(usuarioId);

export async function invalidarCacheSesionUsuario(
  usuarioId: string
): Promise<void> {
  await invalidarTagsCache([
    CACHE_TAGS.PERFILES,
    CACHE_TAGS.perfil(usuarioId),
    CACHE_TAGS.CONTEXTO_OPERATIVO,
  ]);
}

export async function invalidarCacheSesionActual(): Promise<void> {
  try {
    const supabase = await crearClienteSupabaseServer();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user?.id) {
      await invalidarCacheSesionUsuario(user.id);
    }
  } catch {
    // Ignorar si ya no hay sesion activa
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
    const supabase = await crearClienteSupabaseServer();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return null;
    }

    const perfil = await obtenerPerfilUsuarioCached(user.id);
    if (!perfil) {
      return null;
    }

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
