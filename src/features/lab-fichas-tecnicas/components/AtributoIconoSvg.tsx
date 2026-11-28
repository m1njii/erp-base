"use client";

import {
  BatteryCharging,
  Factory,
  Gauge,
  Leaf,
  ShieldCheck,
  VolumeX,
  Wrench,
  Zap,
} from "lucide-react";
import type { AtributoIconoId } from "../types";

export function AtributoIconoSvg({
  id,
  className = "h-5 w-5",
}: {
  id: AtributoIconoId;
  className?: string;
}) {
  switch (id) {
    case "uso-industrial":
      return <Factory className={className} aria-hidden="true" />;
    case "alta-potencia":
      return <Zap className={className} aria-hidden="true" />;
    case "bajo-ruido":
      return <VolumeX className={className} aria-hidden="true" />;
    case "proteccion-ip54":
      return <ShieldCheck className={className} aria-hidden="true" />;
    case "seguridad-electrica":
      return <BatteryCharging className={className} aria-hidden="true" />;
    case "garantia-extendida":
      return <Wrench className={className} aria-hidden="true" />;
    case "alta-durabilidad":
      return <Gauge className={className} aria-hidden="true" />;
    case "ahorro-energia":
      return <Leaf className={className} aria-hidden="true" />;
  }
}
