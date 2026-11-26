import { AlertTriangle, CheckCircle2, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export type EstadoSemaforoPrecio =
  | "OPTIMO"
  | "MINIMO"
  | "REQUIERE_AUTORIZACION";

const CONFIG_SEMAFORO: Record<
  EstadoSemaforoPrecio,
  {
    label: string;
    variant: "success" | "warning" | "danger";
    Icon: typeof CheckCircle2;
  }
> = {
  OPTIMO: {
    label: "Optimo",
    variant: "success",
    Icon: CheckCircle2,
  },
  MINIMO: {
    label: "Minimo",
    variant: "warning",
    Icon: AlertTriangle,
  },
  REQUIERE_AUTORIZACION: {
    label: "Requiere autorizacion",
    variant: "danger",
    Icon: ShieldAlert,
  },
};

export function SemaforoPrecioBadge({
  estado,
  className,
}: {
  estado: EstadoSemaforoPrecio;
  className?: string;
}) {
  const { label, variant, Icon } = CONFIG_SEMAFORO[estado];

  return (
    <Badge variant={variant} className={className}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </Badge>
  );
}
