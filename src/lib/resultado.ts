export type CodigoErrorDominio =
  | "VALIDACION_FALLIDA"
  | "NO_AUTENTICADO"
  | "NO_AUTORIZADO"
  | "CAJA_O_TC_NO_APERTURADO"
  | "STOCK_INSUFICIENTE_ZONA"
  | "CLIENTE_MOROSO_REQUIERE_AUTORIZACION"
  | "CONFLICTO_CONCURRENCIA"
  | "DOCUMENTO_INMUTABLE"
  | "INTEGRACION_TRIBUTARIA_ERROR"
  | "ERROR_INTERNO";

export interface ErrorDominio {
  codigo: CodigoErrorDominio;
  mensajeUsuario: string;
  detallesTecnicos?: Record<string, string>;
  reintentable: boolean;
}

export type Resultado<T, E = ErrorDominio> =
  | {
      ok: true;
      datos: T;
      meta?: { latenciaMs: number; cursorSiguiente?: string | null };
    }
  | { ok: false; error: E };

export function exito<T>(
  datos: T,
  meta?: { latenciaMs: number; cursorSiguiente?: string | null }
): Resultado<T> {
  return meta ? { ok: true, datos, meta } : { ok: true, datos };
}

export function fallo<E = ErrorDominio>(error: E): Resultado<never, E> {
  return { ok: false, error };
}

const CODIGOS_VALIDOS = new Set<CodigoErrorDominio>([
  "VALIDACION_FALLIDA",
  "NO_AUTENTICADO",
  "NO_AUTORIZADO",
  "CAJA_O_TC_NO_APERTURADO",
  "STOCK_INSUFICIENTE_ZONA",
  "CLIENTE_MOROSO_REQUIERE_AUTORIZACION",
  "CONFLICTO_CONCURRENCIA",
  "DOCUMENTO_INMUTABLE",
  "INTEGRACION_TRIBUTARIA_ERROR",
  "ERROR_INTERNO",
]);

export function mapearErrorPostgres(err: unknown): ErrorDominio {
  const rawMessage =
    typeof err === "object" && err !== null && "message" in err
      ? String((err as { message: unknown }).message)
      : String(err ?? "Error desconocido");

  const match = rawMessage.match(/^\[([A-Z0-9_]+)\]\s*(.*)$/);
  if (match) {
    const candidato = match[1] as CodigoErrorDominio;
    const codigo = CODIGOS_VALIDOS.has(candidato) ? candidato : "ERROR_INTERNO";
    return {
      codigo,
      mensajeUsuario: match[2] || rawMessage,
      reintentable: codigo === "CONFLICTO_CONCURRENCIA",
    };
  }

  if (
    rawMessage.includes("movimientos_kardex") ||
    rawMessage.includes("auditoria_eventos") ||
    rawMessage.includes("append-only")
  ) {
    return {
      codigo: "DOCUMENTO_INMUTABLE",
      mensajeUsuario:
        "El registro es inmutable por auditoria contable. Genere un asiento compensatorio.",
      reintentable: false,
    };
  }

  if (rawMessage.includes("permission denied")) {
    return {
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "No cuenta con permisos para acceder a este recurso.",
      reintentable: false,
    };
  }

  return {
    codigo: "ERROR_INTERNO",
    mensajeUsuario:
      "Ocurrio un error inesperado al procesar la operacion en el servidor.",
    detallesTecnicos: { detalle: rawMessage },
    reintentable: false,
  };
}

export async function ejecutarMutacionOptimista<T>(config: {
  estadoActual: T;
  estadoOptimista: T;
  aplicarEstado: (nuevo: T) => void;
  peticionRemota: (idempotencyKey: string) => Promise<Resultado<T>>;
  alFallar?: (error: ErrorDominio) => void;
}): Promise<Resultado<T>> {
  const copiaSeguridad = structuredClone(config.estadoActual);
  const claveIdempotencia = crypto.randomUUID();
  config.aplicarEstado(config.estadoOptimista);

  const respuesta = await config.peticionRemota(claveIdempotencia);
  if (!respuesta.ok) {
    config.aplicarEstado(copiaSeguridad);
    config.alFallar?.(respuesta.error);
    return respuesta;
  }

  config.aplicarEstado(respuesta.datos);
  return respuesta;
}
