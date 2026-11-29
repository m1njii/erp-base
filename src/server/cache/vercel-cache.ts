import { revalidateTag, unstable_cache } from "next/cache";

export const CACHE_TAGS = {
  PERFILES: "erp:perfiles",
  perfil: (userId: string) => `erp:perfil:${userId}`,
  CONTEXTO_OPERATIVO: "erp:contexto-operativo",
  TC: "erp:tc",
  CAJA: "erp:caja",
  ALMACENES: "erp:almacenes",
  EMPRESAS: "erp:empresas",
  almacen: (almacenId: string) => `erp:almacen:${almacenId}`,
  MAESTROS_PEDIDO: "erp:maestros-pedido",
  PORTAL_PENDIENTES: "erp:portal-pendientes",
  CONFIG_OPERATIVA: "erp:config-operativa",
} as const;

interface UpstashConfig {
  url: string;
  token: string;
}

function getUpstashConfig(): UpstashConfig | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ""), token };
}

async function upstashPipeline(
  cfg: UpstashConfig,
  commands: Array<Array<string | number>>
): Promise<Array<{ result?: unknown; error?: string }> | null> {
  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(commands),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as Array<{ result?: unknown; error?: string }>;
  } catch {
    return null;
  }
}

async function resolverVersionTagsUpstash(
  cfg: UpstashConfig,
  tags: string[]
): Promise<string> {
  if (tags.length === 0) return "0";
  const keys = tags.map((t) => `tagver:${t}`);
  const resp = await upstashPipeline(cfg, [["MGET", ...keys]]);
  const vals = Array.isArray(resp?.[0]?.result)
    ? (resp[0].result as Array<string | number | null>)
    : [];
  return vals.map((v) => (v == null ? "0" : String(v))).join(".");
}

/**
 * Envuelve una consulta de servidor con cache compatible con Vercel Serverless:
 * - Capa principal: `unstable_cache` + `revalidateTag` de Next.js.
 * - Capa opcional: Upstash Redis REST (si UPSTASH_REDIS_REST_URL/TOKEN estan presentes)
 *   con versionado por tags para invalidacion inmediata multi-region.
 */
export function crearConsultaCacheada<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
  keyParts: string[],
  options: {
    tags: string[];
    revalidateSeconds: number;
  }
): (...args: TArgs) => Promise<TResult> {
  const cachedNext = unstable_cache(fn, keyParts, {
    tags: options.tags,
    revalidate: options.revalidateSeconds,
  });

  return async (...args: TArgs): Promise<TResult> => {
    const cfg = getUpstashConfig();
    if (!cfg) {
      return cachedNext(...args);
    }

    const versionSuffix = await resolverVersionTagsUpstash(cfg, options.tags);
    const redisKey = `erp:${keyParts.join(":")}:${JSON.stringify(args)}:v${versionSuffix}`;

    try {
      const getResp = await upstashPipeline(cfg, [["GET", redisKey]]);
      const raw = getResp?.[0]?.result;
      if (typeof raw === "string" && raw.length > 0) {
        return JSON.parse(raw) as TResult;
      }
    } catch {
      // Fallback transparente a unstable_cache si Redis falla
    }

    const fresh = await cachedNext(...args);

    try {
      await upstashPipeline(cfg, [
        ["SET", redisKey, JSON.stringify(fresh), "EX", options.revalidateSeconds],
      ]);
    } catch {
      // Ignorar fallo de escritura en cache distribuido
    }

    return fresh;
  };
}

/**
 * Invalida inmediatamente los tags en Next.js Data Cache y en Upstash Redis (si aplica).
 */
export async function invalidarTagsCache(tags: string[]): Promise<void> {
  const unicos = Array.from(new Set(tags.filter(Boolean)));
  if (unicos.length === 0) return;

  for (const tag of unicos) {
    try {
      revalidateTag(tag);
    } catch {
      // Puede ocurrir si se invoca fuera de un request/action activo
    }
  }

  const cfg = getUpstashConfig();
  if (cfg) {
    await upstashPipeline(
      cfg,
      unicos.map((tag) => ["INCR", `tagver:${tag}`])
    );
  }
}
