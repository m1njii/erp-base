import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarControlContenedoresAction } from "@/features/almacen-contenedores/actions";
import { ContenedoresClient } from "./_components/ContenedoresClient";

export default async function ControlContenedoresPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const almacenInicial =
    contextoRes.datos.perfil.rol === "ADMIN"
      ? null
      : contextoRes.datos.almacenActivo?.id ?? null;

  const listaRes = await listarControlContenedoresAction(almacenInicial);

  return (
    <ContenedoresClient
      contextoInicial={contextoRes.datos}
      datosIniciales={listaRes.ok ? listaRes.datos : []}
      errorInicial={listaRes.ok ? null : listaRes.error.mensajeUsuario}
    />
  );
}
