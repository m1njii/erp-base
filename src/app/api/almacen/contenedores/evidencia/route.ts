import { NextRequest, NextResponse } from "next/server";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { UuidSchema } from "@/lib/validaciones/comunes";
import { exito, fallo, mapearErrorPostgres } from "@/lib/resultado";

const BUCKET_CONTENEDORES = "contenedores-evidencias";
const MAX_BYTES = 5 * 1024 * 1024;
const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

type TipoFotoContenedor = "candado" | "voucher" | "apertura" | "descarga";

const CAMPO_POR_TIPO: Record<TipoFotoContenedor, string> = {
  candado: "url_foto_candado",
  voucher: "url_foto_voucher",
  apertura: "url_foto_apertura",
  descarga: "url_foto_descarga_completa",
};

function extraerPathStorage(valor: string | null | undefined): string | null {
  if (!valor) return null;
  if (valor.startsWith("/api/")) {
    try {
      const parsed = new URL(valor, "http://localhost");
      return parsed.searchParams.get("path");
    } catch {
      return null;
    }
  }
  return valor;
}

function construirUrlSegura(
  contenedorId: string,
  tipo: TipoFotoContenedor,
  storagePath: string
): string {
  const params = new URLSearchParams({
    id: contenedorId,
    tipo,
    path: storagePath,
    v: String(Date.now()),
  });
  return `/api/almacen/contenedores/evidencia?${params.toString()}`;
}

export async function GET(request: NextRequest) {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "ALMACENERO",
    "VENDEDOR",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) {
    return NextResponse.json(sesionRes, {
      status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
    });
  }

  const sp = request.nextUrl.searchParams;
  const parsedId = UuidSchema.safeParse(sp.get("id"));
  const tipo = sp.get("tipo") as TipoFotoContenedor | null;
  if (!parsedId.success || !tipo || !(tipo in CAMPO_POR_TIPO)) {
    return NextResponse.json(
      fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Parametros de evidencia de contenedor invalidos.",
        reintentable: false,
      }),
      { status: 400 }
    );
  }

  const supabase = await crearClienteSupabaseServer();
  const { data: registro, error } = await supabase
    .from("control_contenedores")
    .select(
      "id, url_foto_candado, url_foto_voucher, url_foto_apertura, url_foto_descarga_completa"
    )
    .eq("id", parsedId.data)
    .maybeSingle();

  if (error || !registro) {
    return NextResponse.json(
      fallo({
        codigo: "NO_AUTORIZADO",
        mensajeUsuario: "Registro de contenedor no encontrado o sin acceso.",
        reintentable: false,
      }),
      { status: 404 }
    );
  }

  const col = CAMPO_POR_TIPO[tipo];
  const rawValor = (registro as Record<string, unknown>)[col] as string | null;
  const storagePath = extraerPathStorage(rawValor);
  if (!storagePath) {
    return NextResponse.json(
      fallo({
        codigo: "NO_ENCONTRADO",
        mensajeUsuario: "Este contenedor aun no cuenta con esta fotografia.",
        reintentable: false,
      }),
      { status: 404 }
    );
  }

  const admin = obtenerClienteSupabaseAdmin();
  const { data: blob, error: dlErr } = await admin.storage
    .from(BUCKET_CONTENEDORES)
    .download(storagePath);

  if (dlErr || !blob) {
    return NextResponse.json(
      fallo({
        codigo: "NO_ENCONTRADO",
        mensajeUsuario: "No se pudo recuperar la fotografia desde Storage.",
        reintentable: true,
      }),
      { status: 404 }
    );
  }

  const ext = storagePath.split(".").pop()?.toLowerCase() ?? "webp";
  const contentType =
    blob.type ||
    (ext === "png"
      ? "image/png"
      : ext === "webp"
        ? "image/webp"
        : "image/jpeg");

  const arrayBuffer = await blob.arrayBuffer();
  return new NextResponse(Buffer.from(arrayBuffer), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, max-age=300",
    },
  });
}

export async function POST(request: NextRequest) {
  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) {
    return NextResponse.json(sesionRes, {
      status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
    });
  }

  const sesion = sesionRes.datos;

  try {
    const formData = await request.formData();
    const contenedorIdRaw = String(formData.get("contenedorId") ?? "").trim();
    const almacenIdRaw = String(formData.get("almacenId") ?? "").trim();
    const codigoContenedor = String(formData.get("codigoContenedor") ?? "")
      .trim()
      .toUpperCase();
    const observaciones = String(formData.get("observaciones") ?? "").trim();

    const archivos: Record<TipoFotoContenedor, File | null> = {
      candado:
        formData.get("fotoCandado") instanceof File &&
        (formData.get("fotoCandado") as File).size > 0
          ? (formData.get("fotoCandado") as File)
          : null,
      voucher:
        formData.get("fotoVoucher") instanceof File &&
        (formData.get("fotoVoucher") as File).size > 0
          ? (formData.get("fotoVoucher") as File)
          : null,
      apertura:
        formData.get("fotoApertura") instanceof File &&
        (formData.get("fotoApertura") as File).size > 0
          ? (formData.get("fotoApertura") as File)
          : null,
      descarga:
        formData.get("fotoDescarga") instanceof File &&
        (formData.get("fotoDescarga") as File).size > 0
          ? (formData.get("fotoDescarga") as File)
          : null,
    };

    for (const [tipo, archivo] of Object.entries(archivos) as Array<
      [TipoFotoContenedor, File | null]
    >) {
      if (!archivo) continue;
      if (archivo.size > MAX_BYTES) {
        return NextResponse.json(
          fallo({
            codigo: "VALIDACION_FALLIDA",
            mensajeUsuario: `La foto de ${tipo} excede el maximo de 5 MB.`,
            reintentable: false,
          }),
          { status: 400 }
        );
      }
      if (!MIME_TO_EXT[archivo.type]) {
        return NextResponse.json(
          fallo({
            codigo: "VALIDACION_FALLIDA",
            mensajeUsuario: `La foto de ${tipo} debe ser PNG, JPG, JPEG o WebP.`,
            reintentable: false,
          }),
          { status: 400 }
        );
      }
    }

    const admin = obtenerClienteSupabaseAdmin();
    const ahoraIso = new Date().toISOString();
    let registroId = "";
    let almacenTargetId = "";
    let codigoFinal = codigoContenedor;
    let prevData: Record<string, unknown> | null = null;

    if (contenedorIdRaw) {
      const parsedId = UuidSchema.safeParse(contenedorIdRaw);
      if (!parsedId.success) {
        return NextResponse.json(
          fallo({
            codigo: "VALIDACION_FALLIDA",
            mensajeUsuario: "Identificador de contenedor invalido.",
            reintentable: false,
          }),
          { status: 400 }
        );
      }
      const { data: existing, error: findErr } = await admin
        .from("control_contenedores")
        .select("*")
        .eq("id", parsedId.data)
        .maybeSingle();

      if (findErr || !existing) {
        return NextResponse.json(
          fallo({
            codigo: "NO_ENCONTRADO",
            mensajeUsuario: "Control de contenedor no encontrado.",
            reintentable: false,
          }),
          { status: 404 }
        );
      }
      prevData = existing as Record<string, unknown>;
      registroId = existing.id as string;
      almacenTargetId = existing.almacen_id as string;
      codigoFinal =
        codigoContenedor || (existing.codigo_contenedor as string);
    } else {
      const parsedAlm = UuidSchema.safeParse(almacenIdRaw);
      if (!parsedAlm.success || codigoContenedor.length < 3) {
        return NextResponse.json(
          fallo({
            codigo: "VALIDACION_FALLIDA",
            mensajeUsuario:
              "Ingresa el codigo del contenedor (min. 3 caracteres) y la sede.",
            reintentable: false,
          }),
          { status: 400 }
        );
      }
      almacenTargetId = parsedAlm.data;

      if (
        sesion.rol === "ALMACENERO" &&
        !sesion.perfil.almacenes_autorizados.includes(almacenTargetId)
      ) {
        return NextResponse.json(
          fallo({
            codigo: "NO_AUTORIZADO",
            mensajeUsuario: "No autorizado para registrar contenedores en esta sede.",
            reintentable: false,
          }),
          { status: 403 }
        );
      }

      const { data: almRow } = await admin
        .from("locales_almacenes")
        .select("empresa_id")
        .eq("id", almacenTargetId)
        .maybeSingle();

      const empresaId =
        (almRow?.empresa_id as string | undefined) ??
        sesion.perfil.empresa_defecto_id;
      if (!empresaId) {
        return NextResponse.json(
          fallo({
            codigo: "VALIDACION_FALLIDA",
            mensajeUsuario: "No se pudo determinar la empresa de la sede.",
            reintentable: false,
          }),
          { status: 400 }
        );
      }

      const { data: inserted, error: insErr } = await admin
        .from("control_contenedores")
        .insert({
          empresa_id: empresaId,
          almacen_id: almacenTargetId,
          codigo_contenedor: codigoFinal,
          hora_inicio: ahoraIso,
          estado: archivos.apertura || archivos.descarga ? "EN_DESCARGA" : "RECEPCION",
          observaciones: observaciones || null,
          registrado_por: sesion.usuarioId,
          registrado_por_nombre: sesion.perfil.nombres_completos,
          actualizado_por: sesion.usuarioId,
        })
        .select("*")
        .single();

      if (insErr || !inserted) {
        return NextResponse.json(
          fallo(insErr ? mapearErrorPostgres(insErr) : {
            codigo: "ERROR_INTERNO",
            mensajeUsuario: "No se pudo crear el registro del contenedor.",
            reintentable: true,
          }),
          { status: 400 }
        );
      }
      prevData = inserted as Record<string, unknown>;
      registroId = inserted.id as string;
    }

    if (
      sesion.rol === "ALMACENERO" &&
      !sesion.perfil.almacenes_autorizados.includes(almacenTargetId)
    ) {
      return NextResponse.json(
        fallo({
          codigo: "NO_AUTORIZADO",
          mensajeUsuario: "No autorizado para editar contenedores de esta sede.",
          reintentable: false,
        }),
        { status: 403 }
      );
    }

    const updates: Record<string, unknown> = {
      codigo_contenedor: codigoFinal,
      actualizado_por: sesion.usuarioId,
      actualizado_en: ahoraIso,
    };
    if (observaciones) {
      updates.observaciones = observaciones;
    }

    for (const [tipo, archivo] of Object.entries(archivos) as Array<
      [TipoFotoContenedor, File | null]
    >) {
      if (!archivo) continue;
      const ext = MIME_TO_EXT[archivo.type] ?? "webp";
      const storagePath = `contenedores/${registroId}/${tipo}-${Date.now()}.${ext}`;
      const buf = Buffer.from(await archivo.arrayBuffer());
      const { error: upErr } = await admin.storage
        .from(BUCKET_CONTENEDORES)
        .upload(storagePath, buf, {
          contentType: archivo.type,
          upsert: true,
        });
      if (upErr) {
        return NextResponse.json(
          fallo({
            codigo: "ERROR_STORAGE",
            mensajeUsuario: `Error al subir foto (${tipo}): ${upErr.message}`,
            reintentable: true,
          }),
          { status: 500 }
        );
      }
      const col = CAMPO_POR_TIPO[tipo];
      const prevPath = extraerPathStorage(prevData?.[col] as string | null);
      if (prevPath && prevPath !== storagePath) {
        await admin.storage.from(BUCKET_CONTENEDORES).remove([prevPath]);
      }
      updates[col] = construirUrlSegura(registroId, tipo, storagePath);
    }

    const tieneApertura = Boolean(
      updates.url_foto_apertura ?? prevData?.url_foto_apertura
    );
    const tieneDescarga = Boolean(
      updates.url_foto_descarga_completa ?? prevData?.url_foto_descarga_completa
    );
    if (!prevData?.hora_inicio) {
      updates.hora_inicio = ahoraIso;
    }
    if (archivos.descarga && !prevData?.hora_fin) {
      updates.hora_fin = ahoraIso;
    }
    if (tieneDescarga) {
      updates.estado = "COMPLETADO";
      if (!prevData?.hora_fin && !updates.hora_fin) {
        updates.hora_fin = ahoraIso;
      }
    } else if (tieneApertura) {
      updates.estado = "EN_DESCARGA";
    }

    const { data: updated, error: updErr } = await admin
      .from("control_contenedores")
      .update(updates)
      .eq("id", registroId)
      .select("*")
      .single();

    if (updErr || !updated) {
      return NextResponse.json(
        fallo(updErr ? mapearErrorPostgres(updErr) : {
          codigo: "ERROR_INTERNO",
          mensajeUsuario: "No se pudo actualizar el control del contenedor.",
          reintentable: true,
        }),
        { status: 400 }
      );
    }

    await admin.from("auditoria_eventos").insert({
      usuario_id: sesion.usuarioId,
      rol_ejecutor: sesion.rol,
      almacen_contexto_id: almacenTargetId,
      modulo: "ALMACEN_CONTENEDORES",
      accion: contenedorIdRaw ? "ACTUALIZAR_CONTENEDOR" : "CREAR_CONTENEDOR",
      entidad_tabla: "control_contenedores",
      entidad_id: registroId,
      motivo: `Control fotografico contenedor ${codigoFinal}`,
      estado_nuevo: updated,
    });

    return NextResponse.json(exito(updated));
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error desconocido";
    return NextResponse.json(
      fallo({
        codigo: "ERROR_INTERNO",
        mensajeUsuario: `Error al procesar control de contenedor: ${msg}`,
        reintentable: false,
      }),
      { status: 500 }
    );
  }
}
