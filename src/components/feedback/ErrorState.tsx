import { AlertOctagon, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface ErrorStateProps {
  title?: string;
  message: string;
  code?: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ErrorState({
  title = "No se pudo completar la carga",
  message,
  code,
  onRetry,
  retryLabel = "Reintentar",
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-[var(--radius-surface)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-4 md:p-5 text-[var(--status-danger-fg)]"
    >
      <div className="flex items-start gap-3">
        <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <h3 className="text-sm md:text-base font-semibold">{title}</h3>
          <p className="mt-1 text-sm">{message}</p>
          {code ? (
            <p className="mt-1 font-tabular text-xs opacity-90">
              Codigo: {code}
            </p>
          ) : null}
        </div>
      </div>
      {onRetry ? (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="border-[var(--status-danger-border)] bg-white text-[var(--status-danger-fg)] hover:bg-red-50"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}
