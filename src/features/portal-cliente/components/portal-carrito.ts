"use client";

import { useCallback, useEffect, useState } from "react";

export interface ItemCarritoPortal {
  productoId: string;
  codigo: string;
  descripcion: string;
  marca: string;
  modelo: string | null;
  medida: string | null;
  atributoPrimario: string | null;
  pesoKg: number;
  puUsdConIgv: number;
  puPenConIgv: number;
  cantidad: number;
  maxDisponible: number;
  urlFoto: string | null;
}

const EVENTO_CARRITO = "erp-portal-carrito-actualizado";

function obtenerClaveStorage(clienteId: string): string {
  return `erp_portal_carrito_v1_${clienteId}`;
}

export function leerCarritoPortal(clienteId: string): ItemCarritoPortal[] {
  if (typeof window === "undefined" || !clienteId) return [];
  try {
    const raw = window.localStorage.getItem(obtenerClaveStorage(clienteId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ItemCarritoPortal =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as ItemCarritoPortal).productoId === "string" &&
        typeof (item as ItemCarritoPortal).cantidad === "number" &&
        (item as ItemCarritoPortal).cantidad > 0
    );
  } catch {
    return [];
  }
}

function guardarCarritoPortal(
  clienteId: string,
  items: ItemCarritoPortal[]
): void {
  if (typeof window === "undefined" || !clienteId) return;
  try {
    window.localStorage.setItem(
      obtenerClaveStorage(clienteId),
      JSON.stringify(items)
    );
    window.dispatchEvent(
      new CustomEvent(EVENTO_CARRITO, { detail: { clienteId } })
    );
  } catch {
    // Ignorar error de cuota de almacenamiento sin romper flujo
  }
}

export function useCarritoPortal(clienteId: string) {
  const [items, setItems] = useState<ItemCarritoPortal[]>([]);
  const [hidratado, setHidratado] = useState(false);

  const recargar = useCallback(() => {
    setItems(leerCarritoPortal(clienteId));
    setHidratado(true);
  }, [clienteId]);

  useEffect(() => {
    recargar();

    const onCustom = (event: Event) => {
      const detail = (event as CustomEvent<{ clienteId?: string }>).detail;
      if (!detail?.clienteId || detail.clienteId === clienteId) {
        recargar();
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === obtenerClaveStorage(clienteId)) {
        recargar();
      }
    };

    window.addEventListener(EVENTO_CARRITO, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENTO_CARRITO, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, [clienteId, recargar]);

  const agregarItem = useCallback(
    (nuevo: Omit<ItemCarritoPortal, "cantidad">, cantidadSumar = 1) => {
      const qty = Math.max(1, Math.floor(cantidadSumar));
      const actual = leerCarritoPortal(clienteId);
      const existente = actual.find((i) => i.productoId === nuevo.productoId);
      let siguiente: ItemCarritoPortal[];

      if (existente) {
        const limite =
          nuevo.maxDisponible > 0 ? nuevo.maxDisponible : existente.maxDisponible;
        const nuevaCantidad =
          limite > 0
            ? Math.min(existente.cantidad + qty, limite)
            : existente.cantidad + qty;

        siguiente = actual.map((i) =>
          i.productoId === nuevo.productoId
            ? {
                ...nuevo,
                cantidad: nuevaCantidad,
              }
            : i
        );
      } else {
        const nuevaCantidad =
          nuevo.maxDisponible > 0
            ? Math.min(qty, nuevo.maxDisponible)
            : qty;
        siguiente = [...actual, { ...nuevo, cantidad: nuevaCantidad }];
      }

      guardarCarritoPortal(clienteId, siguiente);
      setItems(siguiente);
    },
    [clienteId]
  );

  const actualizarCantidad = useCallback(
    (productoId: string, cantidad: number) => {
      const actual = leerCarritoPortal(clienteId);
      if (cantidad <= 0) {
        const filtrado = actual.filter((i) => i.productoId !== productoId);
        guardarCarritoPortal(clienteId, filtrado);
        setItems(filtrado);
        return;
      }

      const siguiente = actual.map((i) => {
        if (i.productoId !== productoId) return i;
        const qty = Math.floor(cantidad);
        const acotada =
          i.maxDisponible > 0 ? Math.min(qty, i.maxDisponible) : qty;
        return { ...i, cantidad: Math.max(1, acotada) };
      });
      guardarCarritoPortal(clienteId, siguiente);
      setItems(siguiente);
    },
    [clienteId]
  );

  const eliminarItem = useCallback(
    (productoId: string) => {
      const siguiente = leerCarritoPortal(clienteId).filter(
        (i) => i.productoId !== productoId
      );
      guardarCarritoPortal(clienteId, siguiente);
      setItems(siguiente);
    },
    [clienteId]
  );

  const vaciarCarrito = useCallback(() => {
    guardarCarritoPortal(clienteId, []);
    setItems([]);
  }, [clienteId]);

  const totalUnidades = items.reduce((acc, item) => acc + item.cantidad, 0);

  return {
    items,
    hidratado,
    totalUnidades,
    agregarItem,
    actualizarCantidad,
    eliminarItem,
    vaciarCarrito,
  };
}
