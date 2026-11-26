import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "./cn";

export type ButtonVariant =
  | "primary"
  | "brand"
  | "secondary"
  | "outline"
  | "ghost"
  | "danger";

export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--brand-steel)] text-[var(--text-inverse)] hover:bg-[var(--brand-steel-hover)] active:bg-[var(--brand-steel-hover)] border border-transparent shadow-xs",
  brand:
    "bg-[var(--brand-crimson)] text-[var(--text-inverse)] hover:bg-[var(--brand-crimson-hover)] active:bg-[var(--brand-crimson-hover)] border border-transparent shadow-xs",
  secondary:
    "bg-[var(--bg-muted)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] border border-[var(--border-subtle)]",
  outline:
    "bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-muted)] border border-[var(--border-control)]",
  ghost:
    "bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-muted)] border border-transparent",
  danger:
    "bg-[#b91c1c] text-white hover:bg-[#991b1b] active:bg-[#7f1d1d] border border-transparent shadow-xs",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-11 md:min-h-9 px-3 text-sm gap-1.5",
  md: "min-h-11 px-4 text-sm font-medium gap-2",
  lg: "min-h-12 px-5 text-base font-semibold gap-2",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      type = "button",
      loading = false,
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={cn(
          "inline-flex items-center justify-center rounded-[var(--radius-control)] font-medium transition-colors duration-150 cursor-pointer select-none disabled:opacity-55 disabled:cursor-not-allowed",
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          className
        )}
        {...props}
      >
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";
