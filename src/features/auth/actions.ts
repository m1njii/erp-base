"use server";

import { cookies, headers } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import {
  COOKIE_TIENDA_ACTIVA,
  invalidarCacheSesionActual,
  invalidarCacheSesionUsuario,
  requerirSesion,
} from "@/server/security/sesion-actual";
import { invalidarContextoOperativoPorUsuario } from "@/server/cache/contexto-operativo-cache";
import {
  AlmacenDTOSchema,
  PerfilPublicoDTOSchema,
  TcDTOSchema,
  type AlmacenDTO,
  type PerfilPublicoDTO,
  type TcDTO,
} from "@/server/security/redact";
import {
  CambiarMiPasswordSchema,
  CambiarTiendaSchema,
  IniciarSesionSchema,
  type CambiarMiPasswordInput,
  type CambiarTiendaInput,
  type IniciarSesionInput,
} from "@/lib/validaciones/auth";
import { exito, fallo, type Resultado } from "@/lib/resultado";

const MAX_INTENTOS_FALLIDOS = 5;
const VENTANA_INTENTOS_MS = 10 * 60 * 1000;
const DURACION_BLOQUEO_MS = 15 * 60 * 1000;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

interface IntentoLoginRow {
  clave: string;
  intentos: number;
  primer_intento_en: string;
  bloqueado_hasta: string | null;
}

async function obtenerIpCliente(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) {
    const primera = forwarded.split(",")[0]?.trim();
    if (primera) return primera.slice(0, 64);
  }
  const realIp = h.get("x-real-ip") ?? h.get("cf-connecting-ip");
  return realIp ? realIp.trim().slice(0, 64) : "unknown";
}

function construirClavesRateLimit(identificador: string, ip: string): string[] {
  const claves = [`ident:${identificador.toUpperCase()}`];
  if (ip && ip !== "unknown") {
    claves.push(`ip:${ip}`);
  }
  return claves;
}

async function verificarBloqueoLogin(
  admin: ReturnType<typeof obtenerClienteSupabaseAdmin>,
  claves: string[]
): Promise<{
  bloqueado: boolean;
  minutosRestantes: number;
  existentes: Map<string, IntentoLoginRow>;
}> {
  const { data } = await admin
    .from("auth_login_intentos")
    .select("clave, intentos, primer_intento_en, bloqueado_hasta")
    .in("clave", claves);

  const existentes = new Map<string, IntentoLoginRow>();
  const ahora = Date.now();
  let maxHastaMs = 0;

  for (const row of (data ?? []) as IntentoLoginRow[]) {
    existentes.set(row.clave, row);
    if (row.bloqueado_hasta) {
      const ms = new Date(row.bloqueado_hasta).getTime();
      if (ms > ahora && ms > maxHastaMs) {
        maxHastaMs = ms;
      }
    }
  }

  return {
    bloqueado: maxHastaMs > ahora,
    minutosRestantes:
      maxHastaMs > ahora
        ? Math.max(1, Math.ceil((maxHastaMs - ahora) / 60000))
        : 0,
    existentes,
  };
}

async function registrarIntentoFallido(
  admin: ReturnType<typeof obtenerClienteSupabaseAdmin>,
  claves: string[],
  existentes: Map<string, IntentoLoginRow>,
  meta: { identificador: string; usuarioId?: string }
): Promise<{ recienBloqueado: boolean; restantes: number }> {
  const ahora = Date.now();
  const ahoraIso = new Date(ahora).toISOString();
  let maxIntentos = 0;
  let recienBloqueado = false;

  const upserts = claves.map((clave) => {
    const prev = existentes.get(clave);
    const ventanaMs = prev ? new Date(prev.primer_intento_en).getTime() : 0;
    const bloqueadoPrevMs = prev?.bloqueado_hasta
      ? new Date(prev.bloqueado_hasta).getTime()
      : 0;
    const reiniciar =
      !prev ||
      ahora - ventanaMs > VENTANA_INTENTOS_MS ||
      (bloqueadoPrevMs > 0 && bloqueadoPrevMs <= ahora);

    const intentos = reiniciar ? 1 : prev.intentos + 1;
    const bloqueadoHasta =
      intentos >= MAX_INTENTOS_FALLIDOS
        ? new Date(ahora + DURACION_BLOQUEO_MS).toISOString()
        : null;

    if (intentos > maxIntentos) maxIntentos = intentos;
    if (bloqueadoHasta) recienBloqueado = true;

    return {
      clave,
      intentos,
      primer_intento_en: reiniciar ? ahoraIso : prev.primer_intento_en,
      bloqueado_hasta: bloqueadoHasta,
      actualizado_en: ahoraIso,
    };
  });

  const { error: upsertErr } = await admin
    .from("auth_login_intentos")
    .upsert(upserts, { onConflict: "clave" });
  if (upsertErr) {
    console.error("[rate-limit] Error guardando intento:", upsertErr.message);
  }

  if (recienBloqueado) {
    try {
      await admin.from("auditoria_eventos").insert({
        usuario_id: meta.usuarioId ?? null,
        rol_ejecutor: null,
        modulo: "SEGURIDAD",
        accion: "LOGIN_BLOQUEADO_RATE_LIMIT",
        entidad_tabla: "perfiles_usuario",
        entidad_id: meta.usuarioId ?? NIL_UUID,
        motivo: `Bloqueo temporal por ${MAX_INTENTOS_FALLIDOS} intentos fallidos de acceso`,
        estado_nuevo: {
          identificador: meta.identificador,
          intentos_limite: MAX_INTENTOS_FALLIDOS,
          bloqueo_minutos: 15,
          claves,
        },
      });
    } catch {
      // No interrumpir respuesta si falla log de auditoria
    }
  }

  return {
    recienBloqueado,
    restantes: Math.max(0, MAX_INTENTOS_FALLIDOS - maxIntentos),
  };
}

export async function iniciarSesionAction(
  input: IniciarSesionInput
): Promise<
  Resultado<{
    redireccion: "/menu" | "/portal/catalogo";
    perfil: PerfilPublicoDTO;
  }>
> {
  const validacion = IniciarSesionSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Credenciales invalidas.",
      reintentable: false,
    });
  }

  const identificador = validacion.data.identificador.trim();
  const esEmail = identificador.includes("@");

  const admin = obtenerClienteSupabaseAdmin();
  const ip = await obtenerIpCliente();
  const claves = construirClavesRateLimit(identificador, ip);
  const estadoRate = await verificarBloqueoLogin(admin, claves);

  if (estadoRate.bloqueado) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: `Demasiados intentos fallidos consecutivos. Acceso bloqueado temporalmente por ${estadoRate.minutosRestantes} minuto(s).`,
      reintentable: true,
    });
  }

  const queryPerfil = admin
    .from("perfiles_usuario")
    .select(
      "id, codigo_empleado, username, email_login, nombres_completos, rol, empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, cliente_id, activo"
    );

  const { data: perfilEncontrado, error: errLookup } = esEmail
    ? await queryPerfil.ilike("email_login", identificador).maybeSingle()
    : await queryPerfil
        .ilike("username", identificador.toUpperCase())
        .maybeSingle();

  if (errLookup || !perfilEncontrado) {
    const intento = await registrarIntentoFallido(
      admin,
      claves,
      estadoRate.existentes,
      { identificador }
    );
    return fallo({
      codigo: intento.recienBloqueado ? "NO_AUTORIZADO" : "NO_AUTENTICADO",
      mensajeUsuario: intento.recienBloqueado
        ? "Demasiados intentos fallidos consecutivos. Por seguridad, el acceso quedo bloqueado temporalmente por 15 minutos."
        : `Usuario o contrasena incorrectos. Quedan ${intento.restantes} intento(s) antes del bloqueo temporal.`,
      reintentable: intento.recienBloqueado,
    });
  }

  if (!perfilEncontrado.activo) {
    const intento = await registrarIntentoFallido(
      admin,
      claves,
      estadoRate.existentes,
      { identificador, usuarioId: perfilEncontrado.id }
    );
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: intento.recienBloqueado
        ? "Demasiados intentos fallidos consecutivos. Acceso bloqueado temporalmente por 15 minutos."
        : "Su cuenta se encuentra inactiva. Contacte al administrador.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();
  const { error: authError } = await supabase.auth.signInWithPassword({
    email: perfilEncontrado.email_login,
    password: validacion.data.password,
  });

  if (authError) {
    const intento = await registrarIntentoFallido(
      admin,
      claves,
      estadoRate.existentes,
      { identificador, usuarioId: perfilEncontrado.id }
    );
    return fallo({
      codigo: intento.recienBloqueado ? "NO_AUTORIZADO" : "NO_AUTENTICADO",
      mensajeUsuario: intento.recienBloqueado
        ? "Demasiados intentos fallidos consecutivos. Por seguridad, el acceso quedo bloqueado temporalmente por 15 minutos."
        : `Usuario o contrasena incorrectos. Quedan ${intento.restantes} intento(s) antes del bloqueo temporal.`,
      reintentable: intento.recienBloqueado,
    });
  }

  await Promise.all([
    admin
      .from("perfiles_usuario")
      .update({ ultimo_acceso_en: new Date().toISOString() })
      .eq("id", perfilEncontrado.id),
    admin.from("auth_login_intentos").delete().in("clave", claves),
  ]);

  const perfilDto = PerfilPublicoDTOSchema.parse(perfilEncontrado);

  const cookieStore = await cookies();
  if (perfilDto.rol !== "CLIENTE" && perfilDto.almacen_defecto_id) {
    cookieStore.set(COOKIE_TIENDA_ACTIVA, perfilDto.almacen_defecto_id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
  } else {
    cookieStore.delete(COOKIE_TIENDA_ACTIVA);
  }

  const redireccion =
    perfilDto.rol === "CLIENTE" ? "/portal/catalogo" : "/menu";

  await Promise.all([
    invalidarCacheSesionUsuario(perfilDto.id),
    invalidarContextoOperativoPorUsuario(perfilDto.id),
  ]);

  return exito({ redireccion, perfil: perfilDto });
}

export async function cerrarSesionAction(): Promise<
  Resultado<{ redireccion: "/login" }>
> {
  await invalidarCacheSesionActual();

  const supabase = await crearClienteSupabaseServer();
  await supabase.auth.signOut();

  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_TIENDA_ACTIVA);

  return exito({ redireccion: "/login" });
}

export async function cambiarTiendaActivaAction(
  input: CambiarTiendaInput
): Promise<Resultado<{ almacenActivo: AlmacenDTO; tcVigente: TcDTO | null }>> {
  const validacion = CambiarTiendaSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Identificador de tienda invalido.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) {
    return sesionRes;
  }

  const sesion = sesionRes.datos;
  const { almacenId } = validacion.data;

  if (
    sesion.rol !== "ADMIN" &&
    !sesion.perfil.almacenes_autorizados.includes(almacenId)
  ) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "No tiene autorizacion para operar en esta tienda.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();
  const { data: almacenRaw, error: errAlmacen } = await supabase
    .from("locales_almacenes")
    .select(
      "id, empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo"
    )
    .eq("id", almacenId)
    .eq("activo", true)
    .single();

  if (errAlmacen || !almacenRaw) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "La tienda seleccionada no existe o esta inactiva.",
      reintentable: false,
    });
  }

  const almacenActivo = AlmacenDTOSchema.parse(almacenRaw);

  const { data: tcRaw } = await supabase
    .from("tipos_cambio_diario")
    .select(
      "id, fecha, tc_sunat_compra, tc_sunat_venta, tc_tienda_venta, motivo_cambio, vigente, almacen_id"
    )
    .eq("empresa_id", almacenActivo.empresa_id)
    .eq("vigente", true)
    .or(`almacen_id.eq.${almacenId},almacen_id.is.null`)
    .order("fecha", { ascending: false })
    .order("almacen_id", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_TIENDA_ACTIVA, almacenActivo.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });

  await invalidarContextoOperativoPorUsuario(sesion.usuarioId);

  return exito({
    almacenActivo,
    tcVigente: tcRaw ? TcDTOSchema.parse(tcRaw) : null,
  });
}

export async function cambiarMiPasswordAction(
  input: CambiarMiPasswordInput
): Promise<Resultado<{ actualizado: true }>> {
  const validacion = CambiarMiPasswordSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Verifique los datos de la nueva contrasena.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion();
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return fallo({
      codigo: "ERROR_INTERNO",
      mensajeUsuario: "Falta configuracion de autenticacion en el servidor.",
      reintentable: false,
    });
  }

  const verificador = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: errActual } = await verificador.auth.signInWithPassword({
    email: sesion.perfil.email_login,
    password: d.passwordActual,
  });

  if (errActual) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "La contrasena actual es incorrecta.",
      reintentable: false,
    });
  }

  const admin = obtenerClienteSupabaseAdmin();
  const { error: errUpdate } = await admin.auth.admin.updateUserById(
    sesion.usuarioId,
    { password: d.nuevaPassword }
  );

  if (errUpdate) {
    return fallo({
      codigo: "ERROR_INTERNO",
      mensajeUsuario: "No se pudo actualizar la contrasena.",
      reintentable: true,
    });
  }

  try {
    await admin.from("auditoria_eventos").insert({
      usuario_id: sesion.usuarioId,
      rol_ejecutor: sesion.rol,
      almacen_contexto_id: sesion.almacenActivoId,
      modulo: "SEGURIDAD",
      accion: "CAMBIO_PASSWORD_PROPIO",
      entidad_tabla: "perfiles_usuario",
      entidad_id: sesion.usuarioId,
      motivo: "Actualizacion de contrasena propia verificando clave actual",
    });
  } catch {
    // No bloquear confirmacion si falla log de auditoria
  }

  return exito({ actualizado: true });
}
