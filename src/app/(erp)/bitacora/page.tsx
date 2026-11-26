import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import {
  buscarClientesAction,
  listarBitacoraAction,
} from "@/features/creditos-clientes/actions";
import { ErrorState } from "@/components/feedback/ErrorState";
import { BitacoraClient } from "./_components/BitacoraClient";

export const dynamic = "force-dynamic";

export default async function BitacoraPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const rol = contextoRes.datos.perfil.rol;
  const restringido = rol === "ALMACENERO" || rol === "CLIENTE";
  if (restringido) {
    return (
      <ErrorState
        title="Acceso restringido a Bitacora CRM"
        message={`Su rol (${rol}) no tiene permisos para consultar ni registrar gestiones comerciales o de cobranza.`}
        code="NO_AUTORIZADO"
      />
    );
  }

  const [bitacoraRes, clientesRes] = await Promise.all([
    listarBitacoraAction({ limit: 100 }),
    buscarClientesAction(""),
  ]);

  return (
    <BitacoraClient
      contextoInicial={contextoRes.datos}
      clientesIniciales={clientesRes.ok ? clientesRes.datos : []}
      bitacoraInicial={
        bitacoraRes && bitacoraRes.ok ? bitacoraRes.datos : []
      }
      errorInicial={
        bitacoraRes && !bitacoraRes.ok
          ? bitacoraRes.error.mensajeUsuario
          : null
      }
    />
  );
}
