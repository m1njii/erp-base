"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound } from "lucide-react";
import { cambiarMiPasswordAction } from "@/features/auth/actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface CambiarPasswordModalProps {
  open: boolean;
  onClose: () => void;
  usuarioLabel: string;
}

export function CambiarPasswordModal({
  open,
  onClose,
  usuarioLabel,
}: CambiarPasswordModalProps) {
  const [passwordActual, setPasswordActual] = useState("");
  const [nuevaPassword, setNuevaPassword] = useState("");
  const [confirmarPassword, setConfirmarPassword] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exitoMsg, setExitoMsg] = useState<string | null>(null);

  function cerrarYLimpiar() {
    setPasswordActual("");
    setNuevaPassword("");
    setConfirmarPassword("");
    setErrorMsg(null);
    setExitoMsg(null);
    onClose();
  }

  async function manejarSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    setExitoMsg(null);

    if (!passwordActual) {
      setErrorMsg("Ingresa tu contrasena actual.");
      return;
    }
    if (nuevaPassword.length < 8) {
      setErrorMsg("La nueva contrasena debe tener al menos 8 caracteres.");
      return;
    }
    if (nuevaPassword !== confirmarPassword) {
      setErrorMsg("La confirmacion no coincide con la nueva contrasena.");
      return;
    }

    setGuardando(true);
    try {
      const res = await cambiarMiPasswordAction({
        passwordActual,
        nuevaPassword,
        confirmarPassword,
      });

      if (!res.ok) {
        setErrorMsg(res.error.mensajeUsuario);
        return;
      }

      setExitoMsg("Contrasena actualizada correctamente.");
      setPasswordActual("");
      setNuevaPassword("");
      setConfirmarPassword("");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={cerrarYLimpiar}
      title="Cambiar mi contrasena"
      description={`Cuenta: ${usuarioLabel}`}
      className="max-w-md"
    >
      <form onSubmit={manejarSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="pwd-actual"
            className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
          >
            Contrasena actual
          </label>
          <Input
            id="pwd-actual"
            type="password"
            autoComplete="current-password"
            value={passwordActual}
            onChange={(e) => setPasswordActual(e.target.value)}
            placeholder="Ingresa tu clave actual"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="pwd-nueva"
            className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
          >
            Nueva contrasena (min. 8 caracteres)
          </label>
          <Input
            id="pwd-nueva"
            type="password"
            autoComplete="new-password"
            value={nuevaPassword}
            onChange={(e) => setNuevaPassword(e.target.value)}
            placeholder="Minimo 8 caracteres"
            minLength={8}
            required
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="pwd-confirmar"
            className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
          >
            Confirmar nueva contrasena
          </label>
          <Input
            id="pwd-confirmar"
            type="password"
            autoComplete="new-password"
            value={confirmarPassword}
            onChange={(e) => setConfirmarPassword(e.target.value)}
            placeholder="Repite la nueva contrasena"
            minLength={8}
            required
          />
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
          >
            {errorMsg}
          </div>
        ) : null}

        {exitoMsg ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-2 text-xs font-semibold text-[var(--status-success-fg)]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{exitoMsg}</span>
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            onClick={cerrarYLimpiar}
            className="min-h-11 sm:min-h-9"
          >
            Cerrar
          </Button>
          <Button
            type="submit"
            disabled={guardando}
            className="min-h-11 sm:min-h-9"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            <span>{guardando ? "Actualizando..." : "Guardar nueva clave"}</span>
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
