"use client";

import {
  createContext,
  useContext,
  useId,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "./cn";

interface TabsContextValue {
  activeValue: string;
  onChange: (value: string) => void;
  baseId: string;
}

const TabsContext = createContext<TabsContextValue | null>(null);

export interface TabsProps {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  className?: string;
}

export function Tabs({ value, onValueChange, children, className }: TabsProps) {
  const baseId = useId();
  return (
    <TabsContext.Provider
      value={{ activeValue: value, onChange: onValueChange, baseId }}
    >
      <div className={cn("w-full", className)}>{children}</div>
    </TabsContext.Provider>
  );
}

export function TabsList({
  children,
  className,
  ariaLabel = "Pestanas de seccion",
}: {
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const tabs = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []
    );
    if (tabs.length === 0) return;

    const currentIdx = tabs.findIndex((el) => el === document.activeElement);
    if (currentIdx === -1) return;

    event.preventDefault();
    const nextIdx =
      event.key === "ArrowRight"
        ? (currentIdx + 1) % tabs.length
        : (currentIdx - 1 + tabs.length) % tabs.length;
    tabs[nextIdx]?.focus();
    tabs[nextIdx]?.click();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={cn(
        "flex w-full flex-wrap gap-1.5 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-1.5",
        className
      )}
    >
      {children}
    </div>
  );
}

export function TabsTrigger({
  value,
  children,
  className,
}: {
  value: string;
  children: ReactNode;
  className?: string;
}) {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error("TabsTrigger debe usarse dentro de Tabs");

  const isSelected = ctx.activeValue === value;
  const tabId = `${ctx.baseId}-tab-${value}`;
  const panelId = `${ctx.baseId}-panel-${value}`;

  return (
    <button
      id={tabId}
      type="button"
      role="tab"
      aria-selected={isSelected}
      aria-controls={panelId}
      tabIndex={isSelected ? 0 : -1}
      onClick={() => ctx.onChange(value)}
      className={cn(
        "flex-1 sm:flex-initial min-h-11 px-4 py-2 rounded-[var(--radius-control)] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap",
        isSelected
          ? "bg-[var(--brand-crimson)] text-[var(--text-inverse)] shadow-xs"
          : "bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-surface)]",
        className
      )}
    >
      {children}
    </button>
  );
}

export function TabsContent({
  value,
  children,
  className,
}: {
  value: string;
  children: ReactNode;
  className?: string;
}) {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error("TabsContent debe usarse dentro de Tabs");

  if (ctx.activeValue !== value) return null;

  const tabId = `${ctx.baseId}-tab-${value}`;
  const panelId = `${ctx.baseId}-panel-${value}`;

  return (
    <div
      id={panelId}
      role="tabpanel"
      aria-labelledby={tabId}
      tabIndex={0}
      className={cn("mt-4 focus:outline-none", className)}
    >
      {children}
    </div>
  );
}
