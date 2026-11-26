import { forwardRef, type SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "./cn";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, children, hasError = false, ...props }, ref) => {
    return (
      <div className="relative w-full">
        <select
          ref={ref}
          aria-invalid={hasError || undefined}
          className={cn(
            "w-full min-h-11 appearance-none rounded-[var(--radius-control)] bg-[var(--bg-surface)] py-2 pl-3 pr-9 text-base md:text-sm text-[var(--text-primary)] border transition-colors cursor-pointer",
            hasError
              ? "border-[var(--status-danger-border)]"
              : "border-[var(--border-control)] focus-visible:border-[var(--brand-steel)]",
            "disabled:cursor-not-allowed disabled:bg-[var(--bg-muted)] disabled:opacity-70",
            className
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
        />
      </div>
    );
  }
);

Select.displayName = "Select";
