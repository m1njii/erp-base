"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Cake,
  Coins,
  CreditCard,
  FilePlus2,
  PackageSearch,
  ShoppingBag,
  Warehouse,
} from "lucide-react";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { queryKeys } from "@/lib/query-keys";
import type { ContextoOperativoDTO, RolSistema } from "@/server/security/redact";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface AccesoRapido {
  id: string;
  titulo: string;
  descripcion: string;
  href: string;
  roles: RolSistema[];
  Icon: typeof Coins;
}

const ACCESOS_RAPIDOS: AccesoRapido[] = [
  {
    id: "caja-inicial",
    titulo: "Caja Inicial / T.C.",
    descripcion:
      "Apertura diaria de caja, Tipo de Cambio Tienda y SUNAT e historico operativo.",
    href: "/ventas/caja-inicial",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: Coins,
  },
  {
    id: "ventas-pedidos",
    titulo: "Ventas / Pedidos",
    descripcion:
      "Bandeja comercial de ferreteria industrial, correlativos por sede y separaciones.",
    href: "/ventas/bandeja",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: ShoppingBag,
  },
  {
    id: "nueva-factura",
    titulo: "Nueva Factura / Proforma",
    descripcion:
      "Editor bimoneda con IGV para maquinaria y herramientas, calculo por racks y emision.",
    href: "/ventas/pedidos/nuevo",
    roles: ["ADMIN", "VENDEDOR", "CAJA_CREDITOS"],
    Icon: FilePlus2,
  },
  {
    id: "stock-global",
    titulo: "Stock Global",
    descripcion:
      "Disponibilidad de maquinaria, herramientas y accesorios en todas las sedes y en transito.",
    href: "/ventas/stock-global",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: PackageSearch,
  },
  {
    id: "almacen-kardex",
    titulo: "Almacen / Kardex / Zonas",
    descripcion:
      "Catalogo tecnico industrial, traslados entre racks, kardex inmutable y despachos.",
    href: "/almacen/productos",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: Warehouse,
  },
  {
    id: "clientes-creditos",
    titulo: "Clientes / Creditos",
    descripcion:
      "Maestro de clientes industriales, lineas de credito, letras, abonos y morosidad.",
    href: "/creditos",
    roles: ["ADMIN", "VENDEDOR", "CAJA_CREDITOS"],
    Icon: CreditCard,
  },
];

export function MenuLauncher({
  contextoInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
}) {
  const { data: contexto } = useQuery({
    queryKey: queryKeys.contextoOperativo,
    queryFn: async () => {
      const res = await obtenerContextoOperativo();
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData: contextoInicial,
    staleTime: 60_000,
  });

  const accesosFiltrados = ACCESOS_RAPIDOS.filter((a) =>
    a.roles.includes(contexto.perfil.rol)
  );

  return (
    <div className="space-y-6">
      {/* Cabecera de bienvenida y contexto rapido */}
      <section className="flex flex-col gap-4 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-primary)]">
            Ferremax Industrial ERP
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Bienvenido(a): {contexto.perfil.nombres_completos}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {contexto.almacenActivo
              ? `Operando en sede ${contexto.almacenActivo.codigo_tienda}:${contexto.almacenActivo.nombre}`
              : "Sin sede operativa seleccionada"}
            {contexto.tcVigente
              ? ` | T.C. Tienda S/ ${contexto.tcVigente.tc_tienda_venta.toFixed(2)}`
              : " | Tipo de cambio del dia pendiente"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="success">Sesion activa</Badge>
          <Badge variant="steel">
            {contexto.almacenesAutorizados.length}{" "}
            {contexto.almacenesAutorizados.length === 1
              ? "sede autorizada"
              : "sedes autorizadas"}
          </Badge>
        </div>
      </section>

      {/* Banner informativo de cumpleanos RR.HH. */}
      <section
        aria-label="Avisos de Recursos Humanos"
        className={
          contexto.cumpleanosHoy.length > 0
            ? "rounded-[var(--radius-surface)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 text-[var(--status-warning-fg)]"
            : "rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-sm text-[var(--text-secondary)]"
        }
      >
        <div className="flex items-start gap-3">
          <Cake className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-semibold">
              {contexto.cumpleanosHoy.length > 0
                ? "Aviso de RR.HH.: Cumpleanos del dia"
                : "Aviso de RR.HH."}
            </p>
            {contexto.cumpleanosHoy.length > 0 ? (
              <p className="mt-0.5 text-sm">
                Hoy celebra su cumpleanos:{" "}
                <strong className="font-bold">
                  {contexto.cumpleanosHoy
                    .map((p) =>
                      p.codigo_empleado
                        ? `${p.nombres_completos} (${p.codigo_empleado})`
                        : p.nombres_completos
                    )
                    .join(", ")}
                </strong>
                .
              </p>
            ) : (
              <p className="mt-0.5 text-xs">
                No hay cumpleanos de personal registrados para la fecha de hoy.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Grilla de accesos rapidos por rol */}
      <section aria-labelledby="titulo-accesos-rapidos" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="titulo-accesos-rapidos"
            className="text-base font-semibold text-[var(--text-primary)] sm:text-lg"
          >
            Accesos Operativos
          </h2>
          <span className="text-xs text-[var(--text-secondary)]">
            Modulos habilitados para su rol
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {accesosFiltrados.map((item) => {
            const Icon = item.Icon;
            return (
              <Link
                key={item.id}
                href={item.href}
                className="group block rounded-[var(--radius-surface)] focus-visible:outline-2"
              >
                <Card className="h-full border-[var(--brand-primary)]/35 transition-colors hover:border-[var(--brand-primary)] hover:bg-[var(--brand-primary-soft)]/50">
                  <CardHeader className="border-b-0 pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--brand-primary)] text-white">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <Badge variant="success">Operativo</Badge>
                    </div>
                    <CardTitle className="mt-3 flex items-center justify-between text-base">
                      <span>{item.titulo}</span>
                      <ArrowRight
                        className="h-4 w-4 text-[var(--brand-primary)] transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <CardDescription>{item.descripcion}</CardDescription>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
