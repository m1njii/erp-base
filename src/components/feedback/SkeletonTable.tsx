import { Skeleton } from "@/components/ui/skeleton";

export interface SkeletonTableProps {
  rows?: number;
  columns?: number;
  label?: string;
}

export function SkeletonTable({
  rows = 5,
  columns = 5,
  label = "Cargando registros...",
}: SkeletonTableProps) {
  return (
    <div role="status" aria-live="polite" className="w-full space-y-3">
      <p className="text-xs font-medium text-[var(--text-secondary)]">{label}</p>

      {/* Vista movil: tarjetas esqueleto */}
      <div className="grid gap-3 md:hidden">
        {Array.from({ length: Math.min(rows, 4) }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-5 w-20" />
            </div>
            <Skeleton className="h-4 w-3/4" />
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-full" />
            </div>
          </div>
        ))}
      </div>

      {/* Vista escritorio: grilla tabular */}
      <div className="hidden md:block overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="grid gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 py-3"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }).map((_, colIdx) => (
            <Skeleton key={colIdx} className="h-3.5 w-4/5" />
          ))}
        </div>
        <div className="divide-y divide-[var(--border-subtle)]">
          {Array.from({ length: rows }).map((_, rowIdx) => (
            <div
              key={rowIdx}
              className="grid gap-3 px-4 py-3"
              style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: columns }).map((_, colIdx) => (
                <Skeleton key={colIdx} className="h-4 w-full" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
