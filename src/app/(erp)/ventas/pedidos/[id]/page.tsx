import Link from "next/link";
import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarMaestrosPedidoAction } from "@/features/creditos-clientes/actions";
import { obtenerPedidoDetalleAction } from "@/features/ventas-pedidos/actions";
import { EditorPedido } from "@/features/ventas-pedidos/components/EditorPedido";
import { ErrorState } from "@/components/feedback/ErrorState";

export const dynamic = "force-dynamic";

function obtenerFechaHoyLima(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());
}

export default async function DetallePedidoPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [contextoRes, detalleRes] = await Promise.all([
    obtenerContextoOperativo(),
    obtenerPedidoDetalleAction(id),
  ]);

  if (!contextoRes.ok) {
    redirect("/login");
  }

  if (!detalleRes.ok) {
    return (
      <div className="space-y-4">
        <ErrorState
          title="No se pudo abrir el pedido"
          message={detalleRes.error.mensajeUsuario}
          code={detalleRes.error.codigo}
        />
        <div>
          <Link
            href="/ventas"
            className="inline-flex min-h-11 items-center rounded-[var(--radius-control)] bg-[var(--brand-steel)] px-4 text-sm font-semibold text-white"
          >
            Volver a Bandeja de Ventas
          </Link>
        </div>
      </div>
    );
  }

  const maestrosRes = await listarMaestrosPedidoAction(
    detalleRes.datos.pedido.almacen_id
  );

  if (!maestrosRes.ok) {
    return (
      <ErrorState
        title="No se pudieron cargar los maestros de la sede"
        message={maestrosRes.error.mensajeUsuario}
        code={maestrosRes.error.codigo}
      />
    );
  }

  return (
    <EditorPedido
      contextoInicial={contextoRes.datos}
      maestrosIniciales={maestrosRes.datos}
      detalleInicial={detalleRes.datos}
      modoInicial={
        detalleRes.datos.pedido.tipo === "SEPARACION" ? "separacion" : "pedido"
      }
      productoPreseleccionado={null}
      fechaHoyLima={obtenerFechaHoyLima()}
    />
  );
}
