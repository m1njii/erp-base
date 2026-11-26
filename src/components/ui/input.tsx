import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "./cn";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", hasError = false, ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        aria-invalid={hasError || undefined}
        className={cn(
          "flex w-full min-h-11 rounded-[var(--radius-control)] bg-[var(--bg-surface)] px-3 py-2 text-base md:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] border transition-colors",
          hasError
            ? "border-[var(--status-danger-border)] focus-visible:outline-[var(--status-danger-border)]"
            : "border-[var(--border-control)] focus-visible:border-[var(--brand-steel)]",
          "disabled:cursor-not-allowed disabled:bg-[var(--bg-muted)] disabled:opacity-70",
          className
        )}
        {...props}
      />
    );
  }
);

Input.displayName = "Input";
