import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarMaestrosPedidoAction } from "@/features/creditos-clientes/actions";
import {
  buscarStockGlobalAction,
  type ProductoStockGlobalDTO,
} from "@/features/stock-catalogo/actions";
import { EditorPedido } from "@/features/ventas-pedidos/components/EditorPedido";
import { ErrorState } from "@/components/feedback/ErrorState";

export const dynamic = "force-dynamic";

function obtenerFechaHoyLima(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());
}

export default async function NuevoPedidoPage({
  searchParams,
}: {
  searchParams: Promise<{ modo?: string; productoId?: string }>;
}) {
  const sp = await searchParams;
  const modoInicial = sp.modo === "separacion" ? "separacion" : "pedido";

  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const rol = contextoRes.datos.perfil.rol;
  if (rol === "ALMACENERO" || rol === "CLIENTE") {
    return (
      <ErrorState
        title="Acceso restringido al Editor Comercial"
        message={`Su rol (${rol}) no tiene permisos para crear pedidos, proformas ni separaciones comerciales.`}
        code="NO_AUTORIZADO"
      />
    );
  }

  const almacenId = contextoRes.datos.almacenActivo?.id ?? null;

  const [maestrosRes, stockRes] = await Promise.all([
    listarMaestrosPedidoAction(almacenId),
    sp.productoId
      ? buscarStockGlobalAction("", almacenId)
      : Promise.resolve(null),
  ]);

  if (!maestrosRes.ok) {
    return (
      <ErrorState
        title="No se pudieron cargar los maestros del pedido"
        message={maestrosRes.error.mensajeUsuario}
        code={maestrosRes.error.codigo}
      />
    );
  }

  let productoPreseleccionado: ProductoStockGlobalDTO | null = null;
  if (sp.productoId && stockRes && stockRes.ok) {
    productoPreseleccionado =
      stockRes.datos.productos.find((p) => p.id === sp.productoId) ?? null;
  }

  return (
    <EditorPedido
      contextoInicial={contextoRes.datos}
      maestrosIniciales={maestrosRes.datos}
      detalleInicial={null}
      modoInicial={modoInicial}
      productoPreseleccionado={productoPreseleccionado}
      fechaHoyLima={obtenerFechaHoyLima()}
    />
  );
}
