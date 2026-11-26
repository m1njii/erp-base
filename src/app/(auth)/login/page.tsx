"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, KeyRound, ShieldCheck, UserRound } from "lucide-react";
import { iniciarSesionAction } from "@/features/auth/actions";
import {
  IniciarSesionSchema,
  type IniciarSesionInput,
} from "@/lib/validaciones/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface DemoCuenta {
  identificador: string;
  rolLabel: string;
  detalle: string;
}

const CUENTAS_DEMO: DemoCuenta[] = [
  {
    identificador: "CARMEN",
    rolLabel: "Admin",
    detalle: "Control total multitienda",
  },
  {
    identificador: "RODRIGO",
    rolLabel: "Vendedor",
    detalle: "Pedidos y cotizaciones",
  },
  {
    identificador: "MATEO",
    rolLabel: "Almacenero",
    detalle: "Zonas, kardex y despacho",
  },
  {
    identificador: "VALERIA",
    rolLabel: "Caja y Creditos",
    detalle: "Caja, T.C. y cobranzas",
  },
  {
    identificador: "ANDES",
    rolLabel: "Portal Cliente",
    detalle: "Autogestion B2B",
  },
];

const DEMO_PASSWORD_DEFECTO =
  process.env.NEXT_PUBLIC_DEMO_PASSWORD ?? "Ferremax2026!";

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [errorServidor, setErrorServidor] = useState<string | null>(null);
  const [demoSeleccionado, setDemoSeleccionado] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<IniciarSesionInput>({
    resolver: zodResolver(IniciarSesionSchema),
    defaultValues: {
      identificador: "",
      password: "",
    },
  });

  const rellenarCuentaDemo = (cuenta: DemoCuenta) => {
    setErrorServidor(null);
    setDemoSeleccionado(cuenta.identificador);
    setValue("identificador", cuenta.identificador, { shouldValidate: true });
    setValue("password", DEMO_PASSWORD_DEFECTO, { shouldValidate: true });
    setFocus("password");
  };

  const onSubmit = async (valores: IniciarSesionInput) => {
    setErrorServidor(null);
    const res = await iniciarSesionAction(valores);
    if (!res.ok) {
      setErrorServidor(res.error.mensajeUsuario);
      return;
    }

    queryClient.clear();
    router.replace(res.datos.redireccion);
    router.refresh();
  };

  return (
    <main className="min-h-[100dvh] flex flex-col justify-between bg-[var(--bg-canvas)]">
      {/* Franja superior corporativa */}
      <header className="w-full bg-[var(--brand-slate)] text-[var(--text-inverse)] border-b border-slate-800">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0d9488] font-tabular text-sm font-bold tracking-wider text-white">
              FMX
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight sm:text-base">
                FERREMAX INDUSTRIAL S.A.C.
              </p>
              <p className="text-xs text-teal-200">
                Sistema Integral Comercial, Logistico y Portal B2B
              </p>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-[#0d9488]/40 bg-[#0d9488]/15 px-2.5 py-1 text-xs font-medium text-teal-100">
            <ShieldCheck className="h-3.5 w-3.5 text-[#2dd4bf]" aria-hidden="true" />
            Acceso Seguro
          </span>
        </div>
      </header>

      {/* Contenido central */}
      <div className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <div className="grid w-full max-w-4xl gap-6 lg:grid-cols-12 lg:items-start">
          {/* Tarjeta principal de acceso */}
          <Card className="lg:col-span-7 overflow-hidden">
            <div className="h-1.5 w-full bg-[var(--brand-primary)]" />
            <CardHeader>
              <CardTitle className="text-xl">Acceso al Sistema</CardTitle>
              <CardDescription>
                Ingrese con su codigo de usuario (ejemplo: CARMEN) o correo
                corporativo.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleSubmit(onSubmit)}
                noValidate
                className="space-y-4"
              >
                {errorServidor ? (
                  <div
                    role="alert"
                    className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
                  >
                    {errorServidor}
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <label
                    htmlFor="identificador"
                    className="block text-sm font-semibold text-[var(--text-primary)]"
                  >
                    Usuario o Correo Electronico
                  </label>
                  <div className="relative">
                    <UserRound
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                    />
                    <Input
                      id="identificador"
                      type="text"
                      autoComplete="username"
                      placeholder="CARMEN o usuario@ferremax.pe"
                      hasError={Boolean(errors.identificador)}
                      className="pl-9"
                      {...register("identificador")}
                    />
                  </div>
                  {errors.identificador ? (
                    <p role="alert" className="text-xs font-medium text-[#b91c1c]">
                      {errors.identificador.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="password"
                    className="block text-sm font-semibold text-[var(--text-primary)]"
                  >
                    Contrasena
                  </label>
                  <div className="relative">
                    <KeyRound
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                    />
                    <Input
                      id="password"
                      type={mostrarPassword ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Ingrese su contrasena"
                      hasError={Boolean(errors.password)}
                      className="pl-9 pr-12"
                      {...register("password")}
                    />
                    <button
                      type="button"
                      onClick={() => setMostrarPassword((prev) => !prev)}
                      aria-label={
                        mostrarPassword
                          ? "Ocultar contrasena"
                          : "Mostrar contrasena"
                      }
                      className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-r-[var(--radius-control)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {mostrarPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {errors.password ? (
                    <p role="alert" className="text-xs font-medium text-[#b91c1c]">
                      {errors.password.message}
                    </p>
                  ) : null}
                </div>

                <Button
                  type="submit"
                  variant="brand"
                  size="lg"
                  loading={isSubmitting}
                  className="w-full"
                >
                  {isSubmitting ? "Verificando acceso..." : "INGRESAR"}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Panel lateral de cuentas de demostracion (1 clic) */}
          <Card className="lg:col-span-5 bg-[var(--bg-surface)]">
            <CardHeader>
              <CardTitle className="text-base">
                Accesos Rapidos de Demostracion
              </CardTitle>
              <CardDescription>
                Seleccione un perfil para autocompletar las credenciales de
                prueba por rol.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                {CUENTAS_DEMO.map((cuenta) => {
                  const activo = demoSeleccionado === cuenta.identificador;
                  return (
                    <button
                      key={cuenta.identificador}
                      type="button"
                      onClick={() => rellenarCuentaDemo(cuenta)}
                      className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-[var(--radius-control)] border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        activo
                          ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-control)] hover:bg-[var(--bg-muted)]"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-tabular text-sm font-bold text-[var(--text-primary)]">
                          {cuenta.identificador}
                        </p>
                        <p className="truncate text-xs text-[var(--text-secondary)]">
                          {cuenta.detalle}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--brand-primary)]">
                        {cuenta.rolLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
              {demoSeleccionado ? (
                <p className="rounded-md bg-[var(--bg-muted)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  Credenciales cargadas para{" "}
                  <strong className="font-tabular text-[var(--text-primary)]">
                    {demoSeleccionado}
                  </strong>
                  . Presione INGRESAR para continuar.
                </p>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Pie sobrio */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] py-3 text-center text-xs text-[var(--text-secondary)]">
        FERREMAX INDUSTRIAL S.A.C. | Plataforma ERP Multitienda
      </footer>
    </main>
  );
}
