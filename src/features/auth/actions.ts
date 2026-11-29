"use server";

import { cookies } from "next/headers";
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
  CambiarTiendaSchema,
  IniciarSesionSchema,
  type CambiarTiendaInput,
  type IniciarSesionInput,
} from "@/lib/validaciones/auth";
import { exito, fallo, type Resultado } from "@/lib/resultado";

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
    return fallo({
      codigo: "NO_AUTENTICADO",
      mensajeUsuario: "Usuario o contrasena incorrectos.",
      reintentable: false,
    });
  }

  if (!perfilEncontrado.activo) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario:
        "Su cuenta se encuentra inactiva. Contacte al administrador.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();
  const { error: authError } = await supabase.auth.signInWithPassword({
    email: perfilEncontrado.email_login,
    password: validacion.data.password,
  });

  if (authError) {
    return fallo({
      codigo: "NO_AUTENTICADO",
      mensajeUsuario: "Usuario o contrasena incorrectos.",
      reintentable: false,
    });
  }

  await admin
    .from("perfiles_usuario")
    .update({ ultimo_acceso_en: new Date().toISOString() })
    .eq("id", perfilEncontrado.id);

  const perfilDto = PerfilPublicoDTOSchema.parse(perfilEncontrado);

  const cookieStore = await cookies();
  if (perfilDto.rol !== "CLIENTE" && perfilDto.almacen_defecto_id) {
    cookieStore.set(COOKIE_TIENDA_ACTIVA, perfilDto.almacen_defecto_id, {
      httpOnly: true,
      sameSite: "lax",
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
    path: "/",
  });

  await invalidarContextoOperativoPorUsuario(sesion.usuarioId);

  return exito({
    almacenActivo,
    tcVigente: tcRaw ? TcDTOSchema.parse(tcRaw) : null,
  });
}
