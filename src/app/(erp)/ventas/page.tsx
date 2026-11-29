import { redirect } from "next/navigation";
import {
  Coins,
  FilePlus2,
  FileX2,
  Package,
  PackageSearch,
  ShoppingCart,
} from "lucide-react";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import type { RolSistema } from "@/server/security/redact";
import {
  SeccionIndiceGrid,
  type TarjetaSubmodulo,
} from "@/components/erp/SeccionIndiceGrid";

interface SubmoduloVentasDef extends TarjetaSubmodulo {
  roles: RolSistema[];
}

export default async function VentasIndicePage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const rol = contextoRes.datos.perfil.rol;
  const portalPendientes = contextoRes.datos.pedidosPortalPendientesCount;

  const submodulos: SubmoduloVentasDef[] = [
    {
      id: "bandeja",
      titulo: "Bandeja de Pedidos",
      descripcion:
        "Pedidos internos, solicitudes del portal de clientes, aprobaciones y facturacion.",
      href: "/ventas/bandeja",
      roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
      Icon: ShoppingCart,
      badgeCount: portalPendientes,
      badgeLabel: portalPendientes === 1 ? "del portal" : "del portal",
    },
    {
      id: "nuevo-pedido",
      titulo: "Nuevo Pedido / Proforma",
      descripcion:
        "Editor comercial bimoneda con IGV, semaforo de precios y asignacion por racks.",
      href: "/ventas/pedidos/nuevo",
      roles: ["ADMIN", "VENDEDOR", "CAJA_CREDITOS"],
      Icon: FilePlus2,
    },
    {
      id: "separacion",
      titulo: "Separacion de Mercaderia",
      descripcion:
        "Reserva temporal de stock por sede con fecha de expiracion controlada.",
      href: "/ventas/pedidos/nuevo?modo=separacion",
      roles: ["ADMIN", "VENDEDOR", "CAJA_CREDITOS"],
      Icon: Package,
    },
    {
      id: "stock-global",
      titulo: "Stock Global Multisede",
      descripcion:
        "Consulta rapida de disponibilidad por tienda, transito de importaciones y precios.",
      href: "/ventas/stock-global",
      roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
      Icon: PackageSearch,
    },
    {
      id: "anular",
      titulo: "Anular Comprobante / NC",
      descripcion:
        "Emision de notas de credito, anulaciones tributarias y reversion de stock.",
      href: "/ventas/anular",
      roles: ["ADMIN", "CAJA_CREDITOS"],
      Icon: FileX2,
    },
    {
      id: "caja-inicial",
      titulo: "Caja Inicial / T.C.",
      descripcion:
        "Apertura diaria de caja por sede y registro de Tipo de Cambio Tienda y SUNAT.",
      href: "/ventas/caja-inicial",
      roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
      Icon: Coins,
    },
  ];

  const tarjetas = submodulos.filter((item) => item.roles.includes(rol));

  return (
    <SeccionIndiceGrid
      eyebrow="Modulo Comercial"
      titulo="Ventas y Facturacion"
      descripcion="Acceda a la bandeja comercial, emision de pedidos, separaciones, stock multisede o apertura de caja."
      tarjetas={tarjetas}
    />
  );
}
