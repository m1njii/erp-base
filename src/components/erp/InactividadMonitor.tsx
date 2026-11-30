"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, LogIn } from "lucide-react";
import { cerrarSesionAction } from "@/features/auth/actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

const INACTIVIDAD_MS_DEFAULT = 5 * 60 * 1000;

export function InactividadMonitor({
  timeoutMs = INACTIVIDAD_MS_DEFAULT,
}: {
  timeoutMs?: number;
}) {
  const router = useRouter();
  const [modalAbierto, setModalAbierto] = useState(false);
  const ultimaActividadRef = useRef<number>(Date.now());
  const cerradoRef = useRef<boolean>(false);

  const ejecutarCierrePorInactividad = useCallback(async () => {
    if (cerradoRef.current) return;
    cerradoRef.current = true;
    setModalAbierto(true);
    try {
      await cerrarSesionAction();
    } catch {
      // Aunque falle la red, mantenemos el bloqueo visual y enviamos a /login
    }
  }, []);

  useEffect(() => {
    let timerId: number | null = null;

    const programarTimer = () => {
      if (cerradoRef.current) return;
      if (timerId !== null) window.clearTimeout(timerId);
      const transcurrido = Date.now() - ultimaActividadRef.current;
      const restante = Math.max(0, timeoutMs - transcurrido);
      timerId = window.setTimeout(() => {
        void ejecutarCierrePorInactividad();
      }, restante);
    };

    const registrarActividad = () => {
      if (cerradoRef.current) return;
      ultimaActividadRef.current = Date.now();
      programarTimer();
    };

    const verificarExpiracion = () => {
      if (cerradoRef.current) return;
      if (Date.now() - ultimaActividadRef.current >= timeoutMs) {
        void ejecutarCierrePorInactividad();
      }
    };

    const eventos: Array<keyof WindowEventMap> = [
      "mousemove",
      "mousedown",
      "keydown",
      "touchstart",
      "scroll",
    ];

    for (const ev of eventos) {
      window.addEventListener(ev, registrarActividad, { passive: true });
    }
    document.addEventListener("visibilitychange", verificarExpiracion);

    const intervaloId = window.setInterval(verificarExpiracion, 15_000);
    programarTimer();

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.clearInterval(intervaloId);
      for (const ev of eventos) {
        window.removeEventListener(ev, registrarActividad);
      }
      document.removeEventListener("visibilitychange", verificarExpiracion);
    };
  }, [timeoutMs, ejecutarCierrePorInactividad]);

  const irALogin = () => {
    setModalAbierto(false);
    router.replace("/login");
    router.refresh();
  };

  return (
    <Dialog
      open={modalAbierto}
      onClose={irALogin}
      title="Sesion cerrada por inactividad"
      description="Por seguridad, tu sesion se cerro automaticamente tras 5 minutos sin actividad."
      footer={
        <Button variant="brand" onClick={irALogin} className="w-full sm:w-auto">
          <LogIn className="h-4 w-4" aria-hidden="true" />
          <span>Volver a iniciar sesion</span>
        </Button>
      }
    >
      <div className="flex items-start gap-3 rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-sm text-[var(--status-warning-fg)]">
        <Clock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">Token de sesion expirado</p>
          <p className="text-xs">
            Inicia sesion nuevamente para continuar operando en el sistema.
          </p>
        </div>
      </div>
    </Dialog>
  );
}
