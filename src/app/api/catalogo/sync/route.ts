import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { CACHE_TAGS, invalidarTagsCache } from "@/server/cache/vercel-cache";
import { exito, fallo, mapearErrorPostgres } from "@/lib/resultado";
import {
  estaBloqueada,
  ipDesdeHeaders,
  limpiarFallos,
  registrarFallo,
} from "@/lib/limite-intentos";

export const runtime = "nodejs";

const BUCKET_CATALOGO = "catalogo-multimedia";
const MAX_BYTES = 10 * 1024 * 1024;
const MIME_TO_EXT: Record<string, string> = {
  "image/webp": "webp",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-estudio-key",
};

function responderJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

interface AuthResultado {
  empresaId: string;
  empresaNombre: string;
  usuarioId: string | null;
  rol: "ADMIN" | "VENDEDOR" | "ALMACENERO" | "CAJA_CREDITOS" | "CLIENTE";
  origen: "API_TOKEN" | "SESION_INTERNA";
}

async function autenticarEstudio(
  request: NextRequest
): Promise<AuthResultado | NextResponse> {
  const authHeader = request.headers.get("authorization") ?? "";
  const admin = obtenerClienteSupabaseAdmin();

  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const claveLimite = `token-api:${ipDesdeHeaders(request.headers)}`;
    if (estaBloqueada(claveLimite)) {
      return responderJson(
        fallo({
          codigo: "NO_AUTORIZADO",
          mensajeUsuario: "Demasiados intentos fallidos. Espera unos minutos.",
          reintentable: true,
        }),
        429
      );
    }

    const token = authHeader.slice(7).trim();
    if (token.length < 16) {
      registrarFallo(claveLimite);
      return responderJson(
        fallo({
          codigo: "NO_AUTENTICADO",
          mensajeUsuario: "Token API invalido.",
          reintentable: false,
        }),
        401
      );
    }

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { data: configs } = await admin
      .from("configuracion_operativa_empresa")
      .select(
        "empresa_id, habilitar_api_catalogo_externo, api_catalogo_token_hash, empresas(id, razon_social)"
      )
      .eq("habilitar_api_catalogo_externo", true)
      .not("api_catalogo_token_hash", "is", null);

    const hashBuf = Buffer.from(tokenHash, "utf8");
    const match = (configs ?? []).find((cfg) => {
      const stored = String(cfg.api_catalogo_token_hash ?? "");
      if (stored.length !== tokenHash.length) return false;
      return timingSafeEqual(hashBuf, Buffer.from(stored, "utf8"));
    });

    if (!match) {
      registrarFallo(claveLimite);
      return responderJson(
        fallo({
          codigo: "NO_AUTORIZADO",
          mensajeUsuario:
            "Token API no autorizado o la API externa esta desactivada en Configuracion.",
          reintentable: false,
        }),
        401
      );
    }

    limpiarFallos(claveLimite);
    const empRel = match.empresas as
      | { razon_social?: string }
      | { razon_social?: string }[]
      | null;
    const empObj = Array.isArray(empRel) ? empRel[0] : empRel;

    return {
      empresaId: match.empresa_id as string,
      empresaNombre: empObj?.razon_social ?? "Empresa ERP",
      usuarioId: null,
      rol: "ADMIN" as const,
      origen: "API_TOKEN",
    };
  }

  // Fallback para pruebas mismo-origen como ADMIN o ALMACENERO
  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) {
    return responderJson(sesionRes, {
      status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
    }.status);
  }

  const empresaId = sesionRes.datos.perfil.empresa_defecto_id ?? "";
  if (!empresaId) {
    return responderJson(
      fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Sin empresa activa asociada al usuario.",
        reintentable: false,
      }),
      400
    );
  }

  const { data: emp } = await admin
    .from("empresas")
    .select("razon_social")
    .eq("id", empresaId)
    .maybeSingle();

  return {
    empresaId,
    empresaNombre: (emp?.razon_social as string | undefined) ?? "Empresa ERP",
    usuarioId: sesionRes.datos.usuarioId,
    rol: sesionRes.datos.rol,
    origen: "SESION_INTERNA",
  };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  const auth = await autenticarEstudio(request);
  if (auth instanceof NextResponse) return auth;

  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
  const admin = obtenerClienteSupabaseAdmin();

  let prodQuery = admin
    .from("productos")
    .select(
      "id, codigo, descripcion, marca, modelo, medida_busqueda, url_foto, url_ficha_tecnica, url_ficha_tecnica_sin_logo, actualizado_en"
    )
    .eq("activo", true)
    .order("codigo", { ascending: true })
    .limit(100);

  if (q.length > 0) {
    const clean = q.replace(/[%(),]/g, " ").trim();
    prodQuery = prodQuery.or(
      `codigo.ilike.%${clean}%,descripcion.ilike.%${clean}%,marca.ilike.%${clean}%,modelo.ilike.%${clean}%`
    );
  }

  const inicioMes = new Date();
  inicioMes.setUTCDate(1);
  inicioMes.setUTCHours(0, 0, 0, 0);

  const [prodsRes, auditMesRes] = await Promise.all([
    prodQuery,
    admin
      .from("auditoria_eventos")
      .select("id", { count: "exact", head: true })
      .eq("modulo", "CATALOGO_VISUAL")
      .gte("ocurrido_en", inicioMes.toISOString()),
  ]);

  if (prodsRes.error) {
    return responderJson(fallo(mapearErrorPostgres(prodsRes.error)), 400);
  }

  return responderJson(
    exito({
      empresa: {
        id: auth.empresaId,
        razon_social: auth.empresaNombre,
      },
      resumenMes: {
        totalSubidasMes: auditMesRes.count ?? 0,
      },
      productos: prodsRes.data ?? [],
    })
  );
}

export async function POST(request: NextRequest) {
  const auth = await autenticarEstudio(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const formData = await request.formData();
    const archivo = formData.get("file");
    const codigoSku = String(formData.get("codigoSku") ?? "").trim();
    const tipoArchivo = String(formData.get("tipoArchivo") ?? "").trim();
    const notas = String(formData.get("notas") ?? "").trim();

    if (!/^[0-9]{8}$/.test(codigoSku)) {
      return responderJson(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario: "El codigo SKU debe tener exactamente 8 digitos.",
          reintentable: false,
        }),
        400
      );
    }

    if (
      tipoArchivo !== "foto" &&
      tipoArchivo !== "ficha_tecnica" &&
      tipoArchivo !== "ficha_tecnica_sin_logo"
    ) {
      return responderJson(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario:
            "tipoArchivo debe ser 'foto', 'ficha_tecnica' o 'ficha_tecnica_sin_logo'.",
          reintentable: false,
        }),
        400
      );
    }

    if (!(archivo instanceof File)) {
      return responderJson(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario: "Adjunte la imagen WebP/PNG/JPG a subir.",
          reintentable: false,
        }),
        400
      );
    }

    if (archivo.size === 0 || archivo.size > MAX_BYTES) {
      return responderJson(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario: "El archivo debe pesar entre 1 byte y 10 MB.",
          reintentable: false,
        }),
        400
      );
    }

    const ext = MIME_TO_EXT[archivo.type.toLowerCase()];
    if (!ext) {
      return responderJson(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario: "Formato permitido: WebP, PNG o JPG.",
          reintentable: false,
        }),
        400
      );
    }

    const admin = obtenerClienteSupabaseAdmin();
    const { data: prod, error: errProd } = await admin
      .from("productos")
      .select(
        "id, codigo, descripcion, url_foto, url_ficha_tecnica, url_ficha_tecnica_sin_logo"
      )
      .eq("codigo", codigoSku)
      .maybeSingle();

    if (errProd || !prod) {
      return responderJson(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario: `No existe ningun producto activo con SKU ${codigoSku}.`,
          reintentable: false,
        }),
        404
      );
    }

    const carpeta =
      tipoArchivo === "ficha_tecnica"
        ? "con-logo"
        : tipoArchivo === "ficha_tecnica_sin_logo"
          ? "sin-logo"
          : "fotos";
    const storagePath = `${carpeta}/${codigoSku}-${Date.now()}.${ext}`;
    const bytes = new Uint8Array(await archivo.arrayBuffer());

    const { error: errUpload } = await admin.storage
      .from(BUCKET_CATALOGO)
      .upload(storagePath, bytes, {
        contentType: archivo.type,
        upsert: true,
      });

    if (errUpload) {
      return responderJson(
        fallo({
          codigo: "ERROR_INTERNO",
          mensajeUsuario: "No se pudo guardar el archivo en Storage.",
          reintentable: true,
        }),
        500
      );
    }

    const { data: pubData } = admin.storage
      .from(BUCKET_CATALOGO)
      .getPublicUrl(storagePath);
    const urlPublica = pubData.publicUrl;

    const { data: cfgEmpresa } = await admin
      .from("configuracion_operativa_empresa")
      .select("requerir_aprobacion_fichas_multimedia")
      .eq("empresa_id", auth.empresaId)
      .maybeSingle();

    const requiereAprobacion = Boolean(
      cfgEmpresa?.requerir_aprobacion_fichas_multimedia
    );

    if (requiereAprobacion) {
      const { error: errPend } = await admin
        .from("fichas_multimedia_pendientes")
        .insert({
          empresa_id: auth.empresaId,
          producto_id: prod.id as string,
          codigo_sku: codigoSku,
          tipo_archivo: tipoArchivo,
          storage_path: storagePath,
          url_publica: urlPublica,
          estado: "PENDIENTE",
          notas: notas || null,
          creado_por: auth.usuarioId,
        });

      if (errPend) {
        return responderJson(fallo(mapearErrorPostgres(errPend)), 400);
      }

      await admin.from("auditoria_eventos").insert({
        usuario_id: auth.usuarioId,
        rol_ejecutor: auth.rol,
        modulo: "CATALOGO_VISUAL",
        accion: "SOLICITAR_APROBACION_FICHA",
        entidad_tabla: "productos",
        entidad_id: prod.id as string,
        motivo:
          notas ||
          `Ficha ${tipoArchivo} (${carpeta}) enviada a aprobacion para SKU ${codigoSku}`,
        estado_nuevo: { storage_path: storagePath, url_publica: urlPublica },
      });

      return responderJson(
        exito({
          productoId: prod.id as string,
          codigoSku,
          tipoArchivo,
          urlPublica,
          estadoAprobacion: "PENDIENTE" as const,
        })
      );
    }

    const campo =
      tipoArchivo === "foto"
        ? "url_foto"
        : tipoArchivo === "ficha_tecnica_sin_logo"
          ? "url_ficha_tecnica_sin_logo"
          : "url_ficha_tecnica";
    const valorAnterior =
      tipoArchivo === "foto"
        ? prod.url_foto
        : tipoArchivo === "ficha_tecnica_sin_logo"
          ? prod.url_ficha_tecnica_sin_logo
          : prod.url_ficha_tecnica;

    const { error: errUpd } = await admin
      .from("productos")
      .update({ [campo]: urlPublica })
      .eq("id", prod.id);

    if (errUpd) {
      return responderJson(fallo(mapearErrorPostgres(errUpd)), 400);
    }

    await admin.from("auditoria_eventos").insert({
      usuario_id: auth.usuarioId,
      rol_ejecutor: auth.rol,
      modulo: "CATALOGO_VISUAL",
      accion: tipoArchivo === "foto" ? "SUBIR_FOTO_API" : "SUBIR_AFICHE_API",
      entidad_tabla: "productos",
      entidad_id: prod.id as string,
      motivo:
        notas ||
        `Sincronizacion ${tipoArchivo} (${ext.toUpperCase()}) para SKU ${codigoSku} via ${auth.origen}`,
      estado_anterior: { [campo]: valorAnterior },
      estado_nuevo: { [campo]: urlPublica, bytes: archivo.size },
    });

    await invalidarTagsCache([CACHE_TAGS.MAESTROS_PEDIDO]);

    return responderJson(
      exito({
        productoId: prod.id as string,
        codigoSku,
        tipoArchivo,
        urlPublica,
        estadoAprobacion: "PUBLICADO" as const,
      })
    );
  } catch {
    return responderJson(
      fallo({
        codigo: "ERROR_INTERNO",
        mensajeUsuario: "Error inesperado procesando la sincronizacion multimedia.",
        reintentable: true,
      }),
      500
    );
  }
}
