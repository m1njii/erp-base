import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export interface TarjetaSubmodulo {
  id: string;
  titulo: string;
  descripcion: string;
  href: string;
  Icon: LucideIcon;
  badgeCount?: number;
  badgeLabel?: string;
}

export function SeccionIndiceGrid({
  eyebrow,
  titulo,
  descripcion,
  tarjetas,
}: {
  eyebrow: string;
  titulo: string;
  descripcion: string;
  tarjetas: TarjetaSubmodulo[];
}) {
  return (
    <div className="space-y-6">
      <section className="rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-primary)]">
          {eyebrow}
        </p>
        <h1 className="mt-1 text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
          {titulo}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {descripcion}
        </p>
      </section>

      <section aria-label={`Submodulos de ${titulo}`}>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {tarjetas.map((item) => {
            const Icon = item.Icon;
            const tieneBadge =
              typeof item.badgeCount === "number" && item.badgeCount > 0;
            return (
              <Link
                key={item.id}
                href={item.href}
                prefetch={true}
                className="group block rounded-[var(--radius-surface)] focus-visible:outline-2"
              >
                <Card className="h-full border-[var(--brand-primary)]/35 transition-colors hover:border-[var(--brand-primary)] hover:bg-[var(--brand-primary-soft)]/50">
                  <CardHeader className="border-b-0 pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--brand-primary)] text-white">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      {tieneBadge ? (
                        <Badge variant="warning" className="font-tabular">
                          {item.badgeCount}{" "}
                          {item.badgeLabel ?? "nuevos"}
                        </Badge>
                      ) : (
                        <Badge variant="success">Operativo</Badge>
                      )}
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
