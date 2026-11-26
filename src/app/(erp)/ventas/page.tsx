import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarBandejaVentasAction } from "@/features/ventas-pedidos/actions";
import { BandejaVentasClient } from "./_components/BandejaVentasClient";

export const dynamic = "force-dynamic";

export default async function BandejaVentasPage() {
  const [contextoRes, bandejaRes] = await Promise.all([
    obtenerContextoOperativo(),
    listarBandejaVentasAction({ limit: 30 }),
  ]);

  if (!contextoRes.ok) {
    redirect("/login");
  }

  return (
    <BandejaVentasClient
      contextoInicial={contextoRes.datos}
      bandejaInicial={
        bandejaRes.ok
          ? bandejaRes.datos
          : {
              pedidos: [],
              cursorSiguiente: null,
              correlativosTienda: [],
              resumenEstado: {
                PENDIENTE_APROBACION: 0,
                SEPARADO: 0,
                APROBADO: 0,
                FACTURADO: 0,
                LIBERADO: 0,
                ANULADO: 0,
              },
              almacenFiltroId: contextoRes.datos.almacenActivo?.id ?? null,
            }
      }
      errorInicial={bandejaRes.ok ? null : bandejaRes.error.mensajeUsuario}
    />
  );
}
