import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { buscarClientesAction } from "@/features/creditos-clientes/actions";
import { ErrorState } from "@/components/feedback/ErrorState";
import { CreditosClient } from "./_components/CreditosClient";

export const dynamic = "force-dynamic";

export default async function CreditosPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const rol = contextoRes.datos.perfil.rol;
  if (rol === "ALMACENERO" || rol === "CLIENTE") {
    return (
      <ErrorState
        title="Acceso restringido a Creditos y Cartera"
        message={`Su rol (${rol}) no tiene acceso a la consulta de cartera, deuda ni lineas de credito de clientes.`}
        code="NO_AUTORIZADO"
      />
    );
  }

  const res = await buscarClientesAction("");

  return (
    <CreditosClient
      contextoInicial={contextoRes.datos}
      clientesIniciales={res.ok ? res.datos : []}
      errorInicial={res.ok ? null : res.error.mensajeUsuario}
    />
  );
}
