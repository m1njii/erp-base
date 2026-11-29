export default function ErpLoading() {
  return (
    <div
      className="space-y-4 animate-pulse"
      role="status"
      aria-label="Cargando modulo"
    >
      <div className="h-20 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-28 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
        <div className="h-28 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
        <div className="h-28 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
      </div>
    </div>
  );
}
