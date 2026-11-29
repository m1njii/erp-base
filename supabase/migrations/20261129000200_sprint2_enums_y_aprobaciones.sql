-- ============================================================================
-- Migracion 20261129000200: Sprint 2 - Kardex en Separaciones, Feature Flags
-- en RPCs y Flujo de Aprobacion Multi-Usuario Configurable
-- ============================================================================

-- 1. Nuevos tipos de movimiento Kardex para separaciones y liberaciones
ALTER TYPE public.tipo_movimiento_kardex ADD VALUE IF NOT EXISTS 'SALIDA_SEPARACION';
ALTER TYPE public.tipo_movimiento_kardex ADD VALUE IF NOT EXISTS 'INGRESO_LIBERACION_SEPARACION';

-- 2. Tabla de aprobaciones individuales por pedido
CREATE TABLE IF NOT EXISTS public.pedido_aprobaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id uuid NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  usuario_nombre varchar(150) NOT NULL,
  rol_aprobador public.rol_sistema NOT NULL,
  es_aprobacion_directa boolean NOT NULL DEFAULT false,
  autorizo_excepcion boolean NOT NULL DEFAULT false,
  motivo varchar(250),
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_pedido_aprobacion_usuario UNIQUE (pedido_id, usuario_id)
);

CREATE INDEX IF NOT EXISTS ix_pedido_aprobaciones_pedido
  ON public.pedido_aprobaciones (pedido_id, creado_en ASC);

ALTER TABLE public.pedido_aprobaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_aprobaciones FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_pedido_aprobaciones_select_interno
  ON public.pedido_aprobaciones;
CREATE POLICY rls_pedido_aprobaciones_select_interno
  ON public.pedido_aprobaciones
  FOR SELECT
  USING (public.fn_rol_actual() <> 'CLIENTE');

GRANT SELECT ON public.pedido_aprobaciones TO authenticated;
