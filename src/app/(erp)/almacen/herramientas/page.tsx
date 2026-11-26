import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarBandejaVentasAction } from "@/features/ventas-pedidos/actions";
import { HerramientasClient } from "./_components/HerramientasClient";

export const dynamic = "force-dynamic";

export default async function AlmacenHerramientasPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const contexto = contextoRes.datos;
  const almId = contexto.almacenActivo?.id ?? null;

  const [sepRes, aprRes] = await Promise.all([
    listarBandejaVentasAction({
      almacenId: almId,
      estado: "SEPARADO",
      limit: 100,
    }),
    listarBandejaVentasAction({
      almacenId: almId,
      estado: "APROBADO",
      limit: 100,
    }),
  ]);

  const pedidosIniciales = [
    ...(sepRes.ok ? sepRes.datos.pedidos : []),
    ...(aprRes.ok ? aprRes.datos.pedidos : []),
  ].sort((a, b) =>
    b.pedido.fecha_emision.localeCompare(a.pedido.fecha_emision)
  );

  const errorInicial = !sepRes.ok
    ? sepRes.error.mensajeUsuario
    : !aprRes.ok
      ? aprRes.error.mensajeUsuario
      : null;

  return (
    <HerramientasClient
      contextoInicial={contexto}
      pedidosIniciales={pedidosIniciales}
      errorInicial={errorInicial}
    />
  );
}
