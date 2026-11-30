import { NextRequest, NextResponse } from "next/server";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { UuidSchema } from "@/lib/validaciones/comunes";
import { exito, fallo, mapearErrorPostgres } from "@/lib/resultado";

const BUCKET_EVIDENCIAS = "evidencias-despacho";
const MAX_BYTES = 5 * 1024 * 1024;
const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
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
  guiaId: string,
  tipo: "guia" | "ticket" | "mercaderia",
  storagePath: string
): string {
  const params = new URLSearchParams({
    guiaId,
    tipo,
    path: storagePath,
    v: String(Date.now()),
  });
  return `/api/almacen/despachos/evidencia?${params.toString()}`;
}

function normalizarListaUrls(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === "string" && v.length > 0);
}

export async function GET(request: NextRequest) {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "ALMACENERO",
    "CAJA_CREDITOS",
    "VENDEDOR",
    "CLIENTE",
  ]);
  if (!sesionRes.ok) {
    return NextResponse.json(sesionRes, {
      status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
    });
  }

  const sp = request.nextUrl.searchParams;
  const parsedGuia = UuidSchema.safeParse(sp.get("guiaId"));
  const tipo = sp.get("tipo");
  if (
    !parsedGuia.success ||
    (tipo !== "guia" && tipo !== "ticket" && tipo !== "mercaderia")
  ) {
    return NextResponse.json(
      fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Parametros de evidencia invalidos.",
        reintentable: false,
      }),
      { status: 400 }
    );
  }

  const supabase = await crearClienteSupabaseServer();
  const { data: guia, error } = await supabase
    .from("guias_remision")
    .select("id, url_foto_guia, url_foto_ticket, fotos_entrega_urls")
    .eq("id", parsedGuia.data)
    .maybeSingle();

  if (error || !guia) {
    return NextResponse.json(
      fallo({
        codigo: "NO_AUTORIZADO",
        mensajeUsuario: "Guia no encontrada o sin autorizacion.",
        reintentable: false,
      }),
      { status: 404 }
    );
  }

  let storagePath: string | null = null;
  if (tipo === "mercaderia") {
    const requestedPath = sp.get("path");
    const fotos = normalizarListaUrls(guia.fotos_entrega_urls);
    const match = fotos.find((u) => extraerPathStorage(u) === requestedPath);
    storagePath = match ? extraerPathStorage(match) : null;
  } else {
    const rawValor =
      tipo === "guia"
        ? (guia.url_foto_guia as string | null)
        : (guia.url_foto_ticket as string | null);
    storagePath = extraerPathStorage(rawValor);
  }
  if (!storagePath) {
    return NextResponse.json(
      fallo({
        codigo: "NO_ENCONTRADO",
        mensajeUsuario: "La guia aun no cuenta con esta fotografia.",
        reintentable: false,
      }),
      { status: 404 }
    );
  }

  const admin = obtenerClienteSupabaseAdmin();
  const { data: blob, error: dlErr } = await admin.storage
    .from(BUCKET_EVIDENCIAS)
    .download(storagePath);

  if (dlErr || !blob) {
    return NextResponse.json(
      fallo({
        codigo: "NO_ENCONTRADO",
        mensajeUsuario: "No se pudo recuperar el archivo desde Storage.",
        reintentable: true,
      }),
      { status: 404 }
    );
  }

  const ext = storagePath.split(".").pop()?.toLowerCase() ?? "jpg";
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
    const guiaIdRaw = String(formData.get("guiaId") ?? "");
    const parsedGuia = UuidSchema.safeParse(guiaIdRaw);
    if (!parsedGuia.success) {
      return NextResponse.json(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario: "Identificador de guia invalido.",
          reintentable: false,
        }),
        { status: 400 }
      );
    }

    const fotoGuia = formData.get("fotoGuia");
    const fotoTicket = formData.get("fotoTicket");
    const fileGuia = fotoGuia instanceof File && fotoGuia.size > 0 ? fotoGuia : null;
    const fileTicket =
      fotoTicket instanceof File && fotoTicket.size > 0 ? fotoTicket : null;
    const filesMercaderia = formData
      .getAll("fotosMercaderia")
      .filter((f): f is File => f instanceof File && f.size > 0);

    let eliminarUrls: string[] = [];
    const eliminarRaw = formData.get("eliminarFotosMercaderia");
    if (typeof eliminarRaw === "string" && eliminarRaw.trim().length > 0) {
      try {
        const parsed = JSON.parse(eliminarRaw);
        eliminarUrls = normalizarListaUrls(parsed);
      } catch {
        eliminarUrls = [];
      }
    }

    if (
      !fileGuia &&
      !fileTicket &&
      filesMercaderia.length === 0 &&
      eliminarUrls.length === 0
    ) {
      return NextResponse.json(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario:
            "Adjunta el documento (ticket + guia) o al menos una foto de la mercaderia entregada.",
          reintentable: false,
        }),
        { status: 400 }
      );
    }

    const validaciones: Array<readonly [string, File | null]> = [
      ["foto de guia/ticket", fileGuia],
      ["foto del ticket", fileTicket],
      ...filesMercaderia.map(
        (f, i) => [`foto de mercaderia #${i + 1}`, f] as const
      ),
    ];

    for (const [etiqueta, archivo] of validaciones) {
      if (!archivo) continue;
      if (archivo.size > MAX_BYTES) {
        return NextResponse.json(
          fallo({
            codigo: "VALIDACION_FALLIDA",
            mensajeUsuario: `La ${etiqueta} excede el maximo permitido de 5 MB.`,
            reintentable: false,
          }),
          { status: 400 }
        );
      }
      if (!MIME_TO_EXT[archivo.type]) {
        return NextResponse.json(
          fallo({
            codigo: "VALIDACION_FALLIDA",
            mensajeUsuario: `La ${etiqueta} debe ser JPG, PNG o WEBP.`,
            reintentable: false,
          }),
          { status: 400 }
        );
      }
    }

    const supabase = await crearClienteSupabaseServer();
    const { data: guia, error: findErr } = await supabase
      .from("guias_remision")
      .select(
        "id, almacen_origen_id, serie, correlativo, url_foto_guia, url_foto_ticket, fotos_entrega_urls"
      )
      .eq("id", parsedGuia.data)
      .maybeSingle();

    if (findErr) {
      return NextResponse.json(fallo(mapearErrorPostgres(findErr)), {
        status: 400,
      });
    }
    if (!guia) {
      return NextResponse.json(
        fallo({
          codigo: "NO_AUTORIZADO",
          mensajeUsuario: "Guia de remision no encontrada o sin acceso.",
          reintentable: false,
        }),
        { status: 404 }
      );
    }

    if (
      sesion.rol === "ALMACENERO" &&
      !sesion.perfil.almacenes_autorizados.includes(
        guia.almacen_origen_id as string
      )
    ) {
      return NextResponse.json(
        fallo({
          codigo: "NO_AUTORIZADO",
          mensajeUsuario: "No autorizado para adjuntar evidencias en esta sede.",
          reintentable: false,
        }),
        { status: 403 }
      );
    }

    const admin = obtenerClienteSupabaseAdmin();
    let nuevaUrlGuia = (guia.url_foto_guia as string | null) ?? null;
    let nuevaUrlTicket = (guia.url_foto_ticket as string | null) ?? null;
    const fotosActuales = normalizarListaUrls(guia.fotos_entrega_urls);
    const eliminarSet = new Set(eliminarUrls);
    const pathsAEliminar: string[] = [];
    let nuevasFotosEntrega = fotosActuales.filter((u) => {
      if (eliminarSet.has(u)) {
        const p = extraerPathStorage(u);
        if (p) pathsAEliminar.push(p);
        return false;
      }
      return true;
    });
    if (pathsAEliminar.length > 0) {
      await admin.storage.from(BUCKET_EVIDENCIAS).remove(pathsAEliminar);
    }

    for (let i = 0; i < filesMercaderia.length; i++) {
      const f = filesMercaderia[i];
      const ext = MIME_TO_EXT[f.type] ?? "webp";
      const storagePath = `guias/${guia.id}/mercaderia-${Date.now()}-${i}.${ext}`;
      const buf = Buffer.from(await f.arrayBuffer());
      const { error: upErr } = await admin.storage
        .from(BUCKET_EVIDENCIAS)
        .upload(storagePath, buf, {
          contentType: f.type,
          upsert: true,
        });
      if (upErr) {
        return NextResponse.json(
          fallo({
            codigo: "ERROR_STORAGE",
            mensajeUsuario: `Error al subir foto de mercaderia: ${upErr.message}`,
            reintentable: true,
          }),
          { status: 500 }
        );
      }
      nuevasFotosEntrega.push(
        construirUrlSegura(guia.id as string, "mercaderia", storagePath)
      );
    }

    if (fileGuia) {
      const ext = MIME_TO_EXT[fileGuia.type] ?? "jpg";
      const storagePath = `guias/${guia.id}/guia-${Date.now()}.${ext}`;
      const buf = Buffer.from(await fileGuia.arrayBuffer());
      const { error: upErr } = await admin.storage
        .from(BUCKET_EVIDENCIAS)
        .upload(storagePath, buf, {
          contentType: fileGuia.type,
          upsert: true,
        });
      if (upErr) {
        return NextResponse.json(
          fallo({
            codigo: "ERROR_STORAGE",
            mensajeUsuario: `Error al subir foto de guia: ${upErr.message}`,
            reintentable: true,
          }),
          { status: 500 }
        );
      }
      const prevPath = extraerPathStorage(guia.url_foto_guia as string | null);
      if (prevPath && prevPath !== storagePath) {
        await admin.storage.from(BUCKET_EVIDENCIAS).remove([prevPath]);
      }
      nuevaUrlGuia = construirUrlSegura(guia.id as string, "guia", storagePath);
    }

    if (fileTicket) {
      const ext = MIME_TO_EXT[fileTicket.type] ?? "jpg";
      const storagePath = `guias/${guia.id}/ticket-${Date.now()}.${ext}`;
      const buf = Buffer.from(await fileTicket.arrayBuffer());
      const { error: upErr } = await admin.storage
        .from(BUCKET_EVIDENCIAS)
        .upload(storagePath, buf, {
          contentType: fileTicket.type,
          upsert: true,
        });
      if (upErr) {
        return NextResponse.json(
          fallo({
            codigo: "ERROR_STORAGE",
            mensajeUsuario: `Error al subir foto del ticket: ${upErr.message}`,
            reintentable: true,
          }),
          { status: 500 }
        );
      }
      const prevPath = extraerPathStorage(
        guia.url_foto_ticket as string | null
      );
      if (prevPath && prevPath !== storagePath) {
        await admin.storage.from(BUCKET_EVIDENCIAS).remove([prevPath]);
      }
      nuevaUrlTicket = construirUrlSegura(
        guia.id as string,
        "ticket",
        storagePath
      );
    }

    const ahoraIso = new Date().toISOString();
    const { error: updErr } = await admin
      .from("guias_remision")
      .update({
        url_foto_guia: nuevaUrlGuia,
        url_foto_ticket: nuevaUrlTicket,
        fotos_entrega_urls: nuevasFotosEntrega,
        evidencia_subida_en: ahoraIso,
        evidencia_subida_por: sesion.usuarioId,
      })
      .eq("id", guia.id as string);

    if (updErr) {
      return NextResponse.json(fallo(mapearErrorPostgres(updErr)), {
        status: 400,
      });
    }

    await admin.from("auditoria_eventos").insert({
      usuario_id: sesion.usuarioId,
      rol_ejecutor: sesion.rol,
      almacen_contexto_id: guia.almacen_origen_id as string,
      modulo: "DESPACHOS",
      accion: "SUBIR_EVIDENCIA_GUIA",
      entidad_tabla: "guias_remision",
      entidad_id: guia.id as string,
      motivo: `Evidencia fotografica adjuntada a guia ${guia.serie}-${guia.correlativo}`,
      estado_anterior: {
        url_foto_guia: guia.url_foto_guia,
        url_foto_ticket: guia.url_foto_ticket,
        fotos_entrega_urls: fotosActuales,
      },
      estado_nuevo: {
        url_foto_guia: nuevaUrlGuia,
        url_foto_ticket: nuevaUrlTicket,
        fotos_entrega_urls: nuevasFotosEntrega,
      },
    });

    return NextResponse.json(
      exito({
        guiaId: guia.id as string,
        urlFotoGuia: nuevaUrlGuia,
        urlFotoTicket: nuevaUrlTicket,
        fotosEntregaUrls: nuevasFotosEntrega,
        evidenciaSubidaEn: ahoraIso,
      })
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error desconocido";
    return NextResponse.json(
      fallo({
        codigo: "ERROR_INTERNO",
        mensajeUsuario: `Error al procesar evidencia fotografica: ${msg}`,
        reintentable: false,
      }),
      { status: 500 }
    );
  }
}
