import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarStockPorZonasAction } from "@/features/almacen-zonas/actions";
import { ZonificacionClient } from "./_components/ZonificacionClient";

export const dynamic = "force-dynamic";

export default async function AlmacenZonificacionPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const contexto = contextoRes.datos;
  const almId =
    contexto.almacenActivo?.id ?? contexto.almacenesAutorizados[0]?.id ?? null;
  const restringido =
    contexto.perfil.rol === "CAJA_CREDITOS" || contexto.perfil.rol === "CLIENTE";

  const zonasRes =
    almId && !restringido
      ? await listarStockPorZonasAction(almId, "")
      : null;

  return (
    <ZonificacionClient
      contextoInicial={contexto}
      dataInicial={zonasRes && zonasRes.ok ? zonasRes.datos : null}
      errorInicial={
        zonasRes && !zonasRes.ok ? zonasRes.error.mensajeUsuario : null
      }
    />
  );
}
