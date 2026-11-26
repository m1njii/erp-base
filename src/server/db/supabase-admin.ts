import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let adminClientSingleton: SupabaseClient | null = null;

/**
 * Cliente Service Role restringido exclusivamente a resolución de login por username
 * y tareas de sistema en servidor. Nunca exponer ni importar en componentes cliente.
 */
export function obtenerClienteSupabaseAdmin(): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error(
      "PROHIBIDO: supabase-admin no puede ejecutarse en el navegador."
    );
  }

  if (adminClientSingleton) {
    return adminClientSingleton;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Faltan variables NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY"
    );
  }

  adminClientSingleton = createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  return adminClientSingleton;
}
