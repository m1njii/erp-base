import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  compararConstante,
  estaBloqueada,
  ipDesdeHeaders,
  registrarFallo,
} from "@/lib/limite-intentos";

// /api/catalogo/sync ya no es publica: exige Bearer + x-estudio-key (ver bloque abajo).
const RUTAS_PUBLICAS = ["/login", "/api/integraciones/nubefact/webhook"];
const AUTH_CACHE_TTL_MS = 30_000;
const AUTH_CACHE_MAX_SIZE = 1000;

interface AuthSessionCacheEntry {
  userId: string;
  rol: string;
  expiraEn: number;
}

const globalForAuthCache = globalThis as typeof globalThis & {
  __erpMiddlewareAuthCache?: Map<string, AuthSessionCacheEntry>;
};

function getAuthSessionCache(): Map<string, AuthSessionCacheEntry> {
  if (!globalForAuthCache.__erpMiddlewareAuthCache) {
    globalForAuthCache.__erpMiddlewareAuthCache = new Map();
  }
  return globalForAuthCache.__erpMiddlewareAuthCache;
}

function extraerCookieSesionRaw(
  cookiesList: Array<{ name: string; value: string }>
): string {
  const authCookies = cookiesList
    .filter((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (authCookies.length === 0) return "";
  return authCookies.map((c) => `${c.name}=${c.value}`).join("|");
}

async function hashCookieSesion(raw: string): Promise<string> {
  const prefix = raw.slice(0, 24);
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${prefix}:${hex}`;
}

function guardarAuthCache(key: string, entry: AuthSessionCacheEntry): void {
  const cache = getAuthSessionCache();
  if (cache.size >= AUTH_CACHE_MAX_SIZE) {
    const ahora = Date.now();
    for (const [k, v] of cache.entries()) {
      if (v.expiraEn <= ahora) {
        cache.delete(k);
      }
    }
    if (cache.size >= AUTH_CACHE_MAX_SIZE) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) cache.delete(oldestKey);
    }
  }
  cache.set(key, entry);
}

function esRutaPublica(pathname: string): boolean {
  return RUTAS_PUBLICAS.some(
    (ruta) => pathname === ruta || pathname.startsWith(`${ruta}/`)
  );
}

function esRutaPortal(pathname: string): boolean {
  return pathname === "/portal" || pathname.startsWith("/portal/");
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return response;
  }

  const allCookies = request.cookies.getAll();
  const authCookieRaw = extraerCookieSesionRaw(allCookies);
  const cacheKey = authCookieRaw ? await hashCookieSesion(authCookieRaw) : "";

  let userId: string | null = null;
  let rol = "CLIENTE";

  if (cacheKey) {
    const cached = getAuthSessionCache().get(cacheKey);
    if (cached && cached.expiraEn > Date.now()) {
      userId = cached.userId;
      rol = cached.rol;
    } else if (cached) {
      getAuthSessionCache().delete(cacheKey);
    }
  }

  if (!userId && authCookieRaw) {
    const refreshedAuthCookies: Array<{ name: string; value: string }> = [];

    const supabase = createServerClient(url, anonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: { name: string; value: string; options: CookieOptions }[]
        ) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
            if (name.startsWith("sb-") && name.includes("-auth-token")) {
              refreshedAuthCookies.push({ name, value });
            }
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    });

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      userId = user.id;
      rol =
        typeof user.app_metadata?.rol === "string"
          ? user.app_metadata.rol
          : "CLIENTE";

      const entry: AuthSessionCacheEntry = {
        userId,
        rol,
        expiraEn: Date.now() + AUTH_CACHE_TTL_MS,
      };
      guardarAuthCache(cacheKey, entry);

      if (refreshedAuthCookies.length > 0) {
        const refreshedRaw = extraerCookieSesionRaw(request.cookies.getAll());
        if (refreshedRaw && refreshedRaw !== authCookieRaw) {
          const refreshedKey = await hashCookieSesion(refreshedRaw);
          guardarAuthCache(refreshedKey, entry);
        }
      }
    }
  }

  if (!userId) {
    if (pathname === "/api/catalogo/sync") {
      const ip = ipDesdeHeaders(request.headers);
      const claveLimite = `estudio-key:${ip}`;
      const claveConfigurada = process.env.ESTUDIO_SHARED_KEY ?? "";
      const claveRecibida = request.headers.get("x-estudio-key") ?? "";
      const traeBearer = (request.headers.get("authorization") ?? "")
        .toLowerCase()
        .startsWith("bearer ");

      if (estaBloqueada(claveLimite)) {
        return NextResponse.json(
          {
            ok: false,
            error: {
              codigo: "NO_AUTORIZADO",
              mensajeUsuario: "Demasiados intentos fallidos. Espera unos minutos.",
              reintentable: true,
            },
          },
          { status: 429 }
        );
      }

      if (
        claveConfigurada.length >= 24 &&
        traeBearer &&
        compararConstante(claveRecibida, claveConfigurada)
      ) {
        return response;
      }

      registrarFallo(claveLimite);
    } else if (
      esRutaPublica(pathname) ||
      (pathname.startsWith("/api/documentos/") &&
        request.nextUrl.searchParams.has("token"))
    ) {
      return response;
    }
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            codigo: "NO_AUTENTICADO",
            mensajeUsuario: "Sesion requerida para acceder a este recurso.",
            reintentable: false,
          },
        },
        { status: 401 }
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    return NextResponse.redirect(loginUrl);
  }

  // Aislamiento estricto del Rol CLIENTE hacia /portal/*
  if (rol === "CLIENTE") {
    const permitidoParaCliente =
      esRutaPortal(pathname) ||
      pathname.startsWith("/api/documentos/") ||
      pathname.startsWith("/api/portal/");

    if (!permitidoParaCliente) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          {
            ok: false,
            error: {
              codigo: "NO_AUTORIZADO",
              mensajeUsuario: "Acceso denegado al ERP interno.",
              reintentable: false,
            },
          },
          { status: 403 }
        );
      }
      const portalUrl = request.nextUrl.clone();
      portalUrl.pathname = "/portal/catalogo";
      portalUrl.search = "";
      return NextResponse.redirect(portalUrl);
    }
    return response;
  }

  // Personal interno (ADMIN, VENDEDOR, ALMACENERO, CAJA_CREDITOS)
  if (pathname === "/" || pathname === "/login" || esRutaPortal(pathname)) {
    const erpUrl = request.nextUrl.clone();
    erpUrl.pathname = "/menu";
    erpUrl.search = "";
    return NextResponse.redirect(erpUrl);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
