import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type BadgeVariant =
  | "neutral"
  | "brand"
  | "steel"
  | "success"
  | "warning"
  | "danger";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral:
    "bg-[var(--bg-muted)] text-[var(--text-primary)] border-[var(--border-subtle)]",
  brand:
    "bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)] border-[#99f6e4]",
  steel:
    "bg-[var(--brand-steel-soft)] text-[var(--brand-steel)] border-[#cbd5e1]",
  success:
    "bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border-[var(--status-success-border)]",
  warning:
    "bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--status-warning-border)]",
  danger:
    "bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] border-[var(--status-danger-border)]",
};

export function Badge({
  className,
  variant = "neutral",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-semibold leading-5",
        VARIANT_CLASSES[variant],
        className
      )}
      {...props}
    />
  );
}
