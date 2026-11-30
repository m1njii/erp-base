import { redirect } from "next/navigation";
import {
  ArrowLeftRight,
  FileSpreadsheet,
  Grid2x2,
  Package,
  Truck,
  Wrench,
} from "lucide-react";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import type { RolSistema } from "@/server/security/redact";
import {
  SeccionIndiceGrid,
  type TarjetaSubmodulo,
} from "@/components/erp/SeccionIndiceGrid";

interface SubmoduloAlmacenDef extends TarjetaSubmodulo {
  roles: RolSistema[];
}

const SUBMODULOS_ALMACEN: SubmoduloAlmacenDef[] = [
  {
    id: "productos",
    titulo: "Productos y Catalogo",
    descripcion:
      "Maestro de productos, precios por lista, fichas tecnicas e importacion masiva.",
    href: "/almacen/productos",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: Package,
  },
  {
    id: "kardex",
    titulo: "Kardex Inmutable",
    descripcion:
      "Historial auditado de entradas, salidas, traslados y exportacion Excel.",
    href: "/almacen/kardex",
    roles: ["ADMIN", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: FileSpreadsheet,
  },
  {
    id: "movimientos",
    titulo: "Movimientos y Traslados",
    descripcion:
      "Ingresos de compra, traslados entre sedes, ajustes y recepcion de mercaderia.",
    href: "/almacen/movimientos",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: ArrowLeftRight,
  },
  {
    id: "zonificacion",
    titulo: "Zonificacion / Racks",
    descripcion:
      "Control fisico de ubicaciones, pasillos, niveles y cuadre de stock por zona.",
    href: "/almacen/zonificacion",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO"],
    Icon: Grid2x2,
  },
  {
    id: "despachos",
    titulo: "Despachos y Guias",
    descripcion:
      "Guias de remision electronicas/fisicas, flota, choferes y seguimiento de entrega.",
    href: "/almacen/despachos",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: Truck,
  },
  {
    id: "contenedores",
    titulo: "Control de Contenedores",
    descripcion:
      "Registro fotografico de llegada, candado, voucher del proveedor, apertura y descarga.",
    href: "/almacen/contenedores",
    roles: ["ADMIN", "ALMACENERO", "VENDEDOR", "CAJA_CREDITOS"],
    Icon: Package,
  },
  {
    id: "herramientas",
    titulo: "Herramientas de Almacen",
    descripcion:
      "Liberacion de reservas vencidas, utilidades operativas y verificacion de inventario.",
    href: "/almacen/herramientas",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: Wrench,
  },
];

export default async function AlmacenIndicePage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const rol = contextoRes.datos.perfil.rol;
  const tarjetas = SUBMODULOS_ALMACEN.filter((item) =>
    item.roles.includes(rol)
  );

  return (
    <SeccionIndiceGrid
      eyebrow="Modulo Logistico"
      titulo="Almacen e Inventario"
      descripcion="Seleccione un submodulo operativo para gestionar catalogo, racks, kardex, traslados o despachos."
      tarjetas={tarjetas}
    />
  );
}
