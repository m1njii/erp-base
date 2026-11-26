"use client";

import { useState, type ReactNode } from "react";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState, type EmptyStateProps } from "@/components/feedback/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/components/feedback/ErrorState";
import { SkeletonTable } from "@/components/feedback/SkeletonTable";
import { cn } from "@/components/ui/cn";

export interface ResponsiveDataGridProps<TData> {
  data: TData[];
  columns: ColumnDef<TData, unknown>[];
  getRowId?: (row: TData, index: number) => string;
  renderMobileCard: (row: TData, index: number) => ReactNode;
  isLoading?: boolean;
  loadingLabel?: string;
  error?: ErrorStateProps | null;
  empty?: EmptyStateProps;
  initialSorting?: SortingState;
  rowClassName?: (row: TData) => string | undefined;
  caption?: string;
}

export function ResponsiveDataGrid<TData>({
  data,
  columns,
  getRowId,
  renderMobileCard,
  isLoading = false,
  loadingLabel = "Cargando registros...",
  error = null,
  empty = {
    title: "Sin registros disponibles",
    description: "No se encontraron resultados para los criterios actuales.",
  },
  initialSorting = [],
  rowClassName,
  caption,
}: ResponsiveDataGridProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);

  const table = useReactTable({
    data,
    columns,
    getRowId,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  if (isLoading) {
    return (
      <SkeletonTable
        rows={5}
        columns={Math.max(columns.length, 4)}
        label={loadingLabel}
      />
    );
  }

  if (error) {
    return <ErrorState {...error} />;
  }

  if (data.length === 0) {
    return <EmptyState {...empty} />;
  }

  return (
    <div className="w-full">
      {/* Movil (< 768px): tarjetas apiladas limpias, cero scroll horizontal */}
      <div className="grid gap-3 md:hidden">
        {table.getRowModel().rows.map((row, idx) => (
          <div
            key={row.id}
            className={cn(
              "rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs",
              rowClassName?.(row.original)
            )}
          >
            {renderMobileCard(row.original, idx)}
          </div>
        ))}
      </div>

      {/* Escritorio (>= 768px): tabla densa legible */}
      <div className="hidden md:block">
        <Table>
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="hover:bg-transparent">
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      aria-sort={
                        sorted === "asc"
                          ? "ascending"
                          : sorted === "desc"
                          ? "descending"
                          : canSort
                          ? "none"
                          : undefined
                      }
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )}
                          {sorted === "asc" ? (
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : sorted === "desc" ? (
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowUpDown
                              className="h-3.5 w-3.5 opacity-55"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      ) : (
                        flexRender(
                          header.column.columnDef.header,
                          header.getContext()
                        )
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow
                key={row.id}
                className={rowClassName?.(row.original)}
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
