"use server";

import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import {
  invalidarCacheSesionUsuario,
  requerirSesion,
} from "@/server/security/sesion-actual";
import { invalidarContextoOperativoPorUsuario } from "@/server/cache/contexto-operativo-cache";
import { invalidarMaestrosPedidoCache } from "@/server/cache/maestros-pedido-cache";
import {
  ActualizarUsuarioSchema,
  CrearUsuarioSchema,
  EliminarUsuarioSchema,
  type ActualizarUsuarioInput,
  type CrearUsuarioInput,
  type EliminarUsuarioInput,
} from "@/lib/validaciones/usuarios";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";

export interface UsuarioConfigDTO {
  id: string;
  codigo_empleado: string | null;
  username: string;
  email_login: string;
  nombres_completos: string;
  rol: string;
  empresa_defecto_id: string | null;
  almacen_defecto_id: string | null;
  almacenes_autorizados: string[];
  cliente_id: string | null;
  fecha_nacimiento: string | null;
  activo: boolean;
  ultimo_acceso_en: string | null;
}

export async function actualizarMiPinAutorizacionAction(
  pinNuevo: string
): Promise<Resultado<{ ok: boolean }>> {
  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;

  const pin = pinNuevo.trim();
  if (!/^[0-9]{4,8}$/.test(pin)) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "El PIN debe tener entre 4 y 8 digitos numericos.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();
  const { error } = await supabase.rpc("rpc_actualizar_mi_pin_autorizacion", {
    p_pin_nuevo: pin,
  });

  if (error) return fallo(mapearErrorPostgres(error));
  return exito({ ok: true });
}

async function resolverAsignacionSedes(
  rol: string,
  almacenDefectoId: string | null | undefined,
  almacenesAutorizados: string[],
  empresaDefectoId: string | null | undefined,
  clienteId: string | null | undefined
): Promise<
  Resultado<{
    empresaDefectoId: string | null;
    almacenDefectoId: string | null;
    almacenesAutorizados: string[];
    clienteId: string | null;
  }>
> {
  const admin = obtenerClienteSupabaseAdmin();

  if (rol === "CLIENTE") {
    const { data: cli } = await admin
      .from("clientes")
      .select("id")
      .eq("id", clienteId ?? "")
      .maybeSingle();

    if (!cli) {
      return fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "El cliente seleccionado no existe en el maestro.",
        reintentable: false,
      });
    }

    let empId = empresaDefectoId ?? null;
    if (!empId) {
      const { data: emp } = await admin
        .from("empresas")
        .select("id")
        .eq("activo", true)
        .order("codigo", { ascending: true })
        .limit(1)
        .maybeSingle();
      empId = (emp?.id as string | undefined) ?? null;
    }

    return exito({
      empresaDefectoId: empId,
      almacenDefectoId: null,
      almacenesAutorizados: [],
      clienteId: cli.id as string,
    });
  }

  const { data: alm } = await admin
    .from("locales_almacenes")
    .select("id, empresa_id")
    .eq("id", almacenDefectoId ?? "")
    .eq("activo", true)
    .maybeSingle();

  if (!alm) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "La sede principal seleccionada no existe o esta inactiva.",
      reintentable: false,
    });
  }

  const setAutorizados = new Set<string>([
    alm.id as string,
    ...almacenesAutorizados,
  ]);

  return exito({
    empresaDefectoId: (empresaDefectoId ?? (alm.empresa_id as string)) || null,
    almacenDefectoId: alm.id as string,
    almacenesAutorizados: Array.from(setAutorizados),
    clienteId: null,
  });
}

function mapearErrorAuth(mensaje: string | undefined): string {
  const msg = (mensaje ?? "").toLowerCase();
  if (msg.includes("already been registered") || msg.includes("already exists")) {
    return "Ya existe una cuenta registrada con ese correo electronico.";
  }
  if (msg.includes("password")) {
    return "La contrasena no cumple los requisitos minimos de seguridad.";
  }
  return mensaje || "Error en el servicio de autenticacion.";
}

export async function crearUsuarioAction(
  input: CrearUsuarioInput
): Promise<Resultado<UsuarioConfigDTO>> {
  const validacion = CrearUsuarioSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de usuario invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;
  const sesion = sesionRes.datos;

  const d = validacion.data;
  const usernameNorm = d.username.toUpperCase();
  const emailNorm = d.emailLogin.toLowerCase();
  const codigoNorm = d.codigoEmpleado?.trim()
    ? d.codigoEmpleado.trim().toUpperCase()
    : null;
  const nombresNorm = d.nombresCompletos.toUpperCase();

  const admin = obtenerClienteSupabaseAdmin();

  // Validar duplicados legibles antes de crear en Auth
  const [{ data: dupUser }, { data: dupEmail }, { data: dupCod }] =
    await Promise.all([
      admin
        .from("perfiles_usuario")
        .select("id")
        .ilike("username", usernameNorm)
        .maybeSingle(),
      admin
        .from("perfiles_usuario")
        .select("id")
        .ilike("email_login", emailNorm)
        .maybeSingle(),
      codigoNorm
        ? admin
            .from("perfiles_usuario")
            .select("id")
            .ilike("codigo_empleado", codigoNorm)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

  if (dupUser) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: `El username ${usernameNorm} ya se encuentra en uso.`,
      reintentable: false,
    });
  }
  if (dupEmail) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: `El correo ${emailNorm} ya se encuentra registrado.`,
      reintentable: false,
    });
  }
  if (dupCod) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: `El codigo de empleado ${codigoNorm} ya pertenece a otro usuario.`,
      reintentable: false,
    });
  }

  const asigRes = await resolverAsignacionSedes(
    d.rol,
    d.almacenDefectoId,
    d.almacenesAutorizados,
    d.empresaDefectoId,
    d.clienteId
  );
  if (!asigRes.ok) return asigRes;
  const asig = asigRes.datos;

  const { data: authData, error: authError } =
    await admin.auth.admin.createUser({
      email: emailNorm,
      password: d.password,
      email_confirm: true,
      user_metadata: {
        nombres_completos: nombresNorm,
        username: usernameNorm,
      },
      app_metadata: {
        rol: d.rol,
        cliente_id: asig.clienteId,
        empresa_defecto_id: asig.empresaDefectoId,
        almacen_defecto_id: asig.almacenDefectoId,
        almacenes_autorizados: asig.almacenesAutorizados,
        activo: d.activo,
      },
    });

  if (authError || !authData.user) {
    return fallo({
      codigo: "ERROR_INTERNO",
      mensajeUsuario: mapearErrorAuth(authError?.message),
      reintentable: false,
    });
  }

  const nuevoId = authData.user.id;

  const { data: perfilCreado, error: insertError } = await admin
    .from("perfiles_usuario")
    .insert({
      id: nuevoId,
      codigo_empleado: codigoNorm,
      username: usernameNorm,
      email_login: emailNorm,
      nombres_completos: nombresNorm,
      rol: d.rol,
      empresa_defecto_id: asig.empresaDefectoId,
      almacen_defecto_id: asig.almacenDefectoId,
      almacenes_autorizados: asig.almacenesAutorizados,
      cliente_id: asig.clienteId,
      fecha_nacimiento: d.fechaNacimiento?.trim() || null,
      activo: d.activo,
    })
    .select(
      "id, codigo_empleado, username, email_login, nombres_completos, rol, empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, cliente_id, fecha_nacimiento, activo, ultimo_acceso_en"
    )
    .single();

  if (insertError || !perfilCreado) {
    // Rollback manual en Auth si falla el perfil para no dejar cuentas huerfanas
    await admin.auth.admin.deleteUser(nuevoId);
    return fallo(mapearErrorPostgres(insertError));
  }

  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    almacen_contexto_id: sesion.almacenActivoId,
    modulo: "CONFIGURACION",
    accion: "CREAR_USUARIO",
    entidad_tabla: "perfiles_usuario",
    entidad_id: nuevoId,
    motivo: `Alta de usuario @${usernameNorm} con rol ${d.rol}`,
    estado_nuevo: {
      username: usernameNorm,
      email_login: emailNorm,
      rol: d.rol,
      activo: d.activo,
    },
  });

  await invalidarMaestrosPedidoCache();

  if (d.pinAutorizacion?.trim()) {
    const supabase = await crearClienteSupabaseServer();
    await supabase.rpc("rpc_admin_actualizar_pin_usuario", {
      p_usuario_id: nuevoId,
      p_pin_nuevo: d.pinAutorizacion.trim(),
    });
  }

  return exito({
    id: perfilCreado.id as string,
    codigo_empleado: (perfilCreado.codigo_empleado as string | null) ?? null,
    username: perfilCreado.username as string,
    email_login: perfilCreado.email_login as string,
    nombres_completos: perfilCreado.nombres_completos as string,
    rol: perfilCreado.rol as string,
    empresa_defecto_id:
      (perfilCreado.empresa_defecto_id as string | null) ?? null,
    almacen_defecto_id:
      (perfilCreado.almacen_defecto_id as string | null) ?? null,
    almacenes_autorizados: Array.isArray(perfilCreado.almacenes_autorizados)
      ? (perfilCreado.almacenes_autorizados as string[])
      : [],
    cliente_id: (perfilCreado.cliente_id as string | null) ?? null,
    fecha_nacimiento:
      (perfilCreado.fecha_nacimiento as string | null) ?? null,
    activo: Boolean(perfilCreado.activo),
    ultimo_acceso_en:
      (perfilCreado.ultimo_acceso_en as string | null) ?? null,
  });
}

export async function actualizarUsuarioAction(
  input: ActualizarUsuarioInput
): Promise<Resultado<UsuarioConfigDTO>> {
  const validacion = ActualizarUsuarioSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de usuario invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;
  const sesion = sesionRes.datos;

  const d = validacion.data;
  if (d.id === sesion.usuarioId && (d.rol !== "ADMIN" || !d.activo)) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario:
        "No puede degradar su propio rol ni desactivar su cuenta activa de administrador.",
      reintentable: false,
    });
  }

  const usernameNorm = d.username.toUpperCase();
  const emailNorm = d.emailLogin.toLowerCase();
  const codigoNorm = d.codigoEmpleado?.trim()
    ? d.codigoEmpleado.trim().toUpperCase()
    : null;
  const nombresNorm = d.nombresCompletos.toUpperCase();
  const passwordNueva = d.password && d.password.trim().length > 0 ? d.password : null;

  const admin = obtenerClienteSupabaseAdmin();

  const { data: actual } = await admin
    .from("perfiles_usuario")
    .select(
      "id, codigo_empleado, username, email_login, nombres_completos, rol, almacen_defecto_id, almacenes_autorizados, cliente_id, activo"
    )
    .eq("id", d.id)
    .maybeSingle();

  if (!actual) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "El usuario no existe o ya fue eliminado.",
      reintentable: false,
    });
  }

  const asigRes = await resolverAsignacionSedes(
    d.rol,
    d.almacenDefectoId,
    d.almacenesAutorizados,
    d.empresaDefectoId,
    d.clienteId
  );
  if (!asigRes.ok) return asigRes;
  const asig = asigRes.datos;

  // Actualizar Auth si cambia correo o se proporciona nueva contrasena
  const authUpdates: {
    email?: string;
    password?: string;
    email_confirm?: boolean;
    user_metadata?: { nombres_completos: string; username: string };
  } = {
    user_metadata: {
      nombres_completos: nombresNorm,
      username: usernameNorm,
    },
  };

  if (emailNorm !== (actual.email_login as string).toLowerCase()) {
    authUpdates.email = emailNorm;
    authUpdates.email_confirm = true;
  }
  if (passwordNueva) {
    authUpdates.password = passwordNueva;
  }

  const { error: authErr } = await admin.auth.admin.updateUserById(
    d.id,
    authUpdates
  );
  if (authErr) {
    return fallo({
      codigo: "ERROR_INTERNO",
      mensajeUsuario: mapearErrorAuth(authErr.message),
      reintentable: false,
    });
  }

  const { data: actualizado, error: updateErr } = await admin
    .from("perfiles_usuario")
    .update({
      codigo_empleado: codigoNorm,
      username: usernameNorm,
      email_login: emailNorm,
      nombres_completos: nombresNorm,
      rol: d.rol,
      empresa_defecto_id: asig.empresaDefectoId,
      almacen_defecto_id: asig.almacenDefectoId,
      almacenes_autorizados: asig.almacenesAutorizados,
      cliente_id: asig.clienteId,
      fecha_nacimiento: d.fechaNacimiento?.trim() || null,
      activo: d.activo,
    })
    .eq("id", d.id)
    .select(
      "id, codigo_empleado, username, email_login, nombres_completos, rol, empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, cliente_id, fecha_nacimiento, activo, ultimo_acceso_en"
    )
    .single();

  if (updateErr || !actualizado) {
    return fallo(mapearErrorPostgres(updateErr));
  }

  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    almacen_contexto_id: sesion.almacenActivoId,
    modulo: "CONFIGURACION",
    accion: "ACTUALIZAR_USUARIO",
    entidad_tabla: "perfiles_usuario",
    entidad_id: d.id,
    motivo: `Actualizacion de usuario @${usernameNorm}${passwordNueva ? " (incluye cambio de contrasena)" : ""}`,
    estado_anterior: {
      username: actual.username,
      email_login: actual.email_login,
      rol: actual.rol,
      activo: actual.activo,
    },
    estado_nuevo: {
      username: usernameNorm,
      email_login: emailNorm,
      rol: d.rol,
      activo: d.activo,
    },
  });

  await Promise.all([
    invalidarCacheSesionUsuario(d.id),
    invalidarContextoOperativoPorUsuario(d.id),
    invalidarMaestrosPedidoCache(),
  ]);

  if (d.pinAutorizacion?.trim()) {
    const supabase = await crearClienteSupabaseServer();
    const { error: errPin } = await supabase.rpc(
      "rpc_admin_actualizar_pin_usuario",
      {
        p_usuario_id: d.id,
        p_pin_nuevo: d.pinAutorizacion.trim(),
      }
    );
    if (errPin) return fallo(mapearErrorPostgres(errPin));
  }

  return exito({
    id: actualizado.id as string,
    codigo_empleado: (actualizado.codigo_empleado as string | null) ?? null,
    username: actualizado.username as string,
    email_login: actualizado.email_login as string,
    nombres_completos: actualizado.nombres_completos as string,
    rol: actualizado.rol as string,
    empresa_defecto_id:
      (actualizado.empresa_defecto_id as string | null) ?? null,
    almacen_defecto_id:
      (actualizado.almacen_defecto_id as string | null) ?? null,
    almacenes_autorizados: Array.isArray(actualizado.almacenes_autorizados)
      ? (actualizado.almacenes_autorizados as string[])
      : [],
    cliente_id: (actualizado.cliente_id as string | null) ?? null,
    fecha_nacimiento:
      (actualizado.fecha_nacimiento as string | null) ?? null,
    activo: Boolean(actualizado.activo),
    ultimo_acceso_en:
      (actualizado.ultimo_acceso_en as string | null) ?? null,
  });
}

export async function eliminarUsuarioAction(
  input: EliminarUsuarioInput
): Promise<Resultado<{ eliminadoId: string }>> {
  const validacion = EliminarUsuarioSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Identificador de usuario invalido.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;
  const sesion = sesionRes.datos;

  const { id } = validacion.data;
  if (id === sesion.usuarioId) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "No puede eliminar su propia cuenta de administrador.",
      reintentable: false,
    });
  }

  const admin = obtenerClienteSupabaseAdmin();
  const { data: previo } = await admin
    .from("perfiles_usuario")
    .select("id, username, email_login, rol")
    .eq("id", id)
    .maybeSingle();

  if (!previo) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "El usuario ya no existe.",
      reintentable: false,
    });
  }

  const { error: deletePerfilErr } = await admin
    .from("perfiles_usuario")
    .delete()
    .eq("id", id);

  if (deletePerfilErr) {
    if (deletePerfilErr.code === "23503") {
      return fallo({
        codigo: "DOCUMENTO_INMUTABLE",
        mensajeUsuario:
          "No es posible borrar fisicamente este usuario porque tiene operaciones historicas auditables (pedidos, caja, kardex o auditoria). Puede desactivarlo para bloquear su acceso.",
        reintentable: false,
      });
    }
    return fallo(mapearErrorPostgres(deletePerfilErr));
  }

  const { error: deleteAuthErr } = await admin.auth.admin.deleteUser(id);
  if (deleteAuthErr) {
    return fallo({
      codigo: "ERROR_INTERNO",
      mensajeUsuario: mapearErrorAuth(deleteAuthErr.message),
      reintentable: false,
    });
  }

  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    almacen_contexto_id: sesion.almacenActivoId,
    modulo: "CONFIGURACION",
    accion: "ELIMINAR_USUARIO",
    entidad_tabla: "perfiles_usuario",
    entidad_id: id,
    motivo: `Eliminacion completa de usuario @${previo.username}`,
    estado_anterior: {
      username: previo.username,
      email_login: previo.email_login,
      rol: previo.rol,
    },
  });

  await Promise.all([
    invalidarCacheSesionUsuario(id),
    invalidarContextoOperativoPorUsuario(id),
    invalidarMaestrosPedidoCache(),
  ]);

  return exito({ eliminadoId: id });
}
