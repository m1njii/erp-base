-- ============================================================================
-- Control de aprobacion opcional (desactivado por defecto) para fichas
-- multimedia subidas desde Estudio Multimedia (/api/catalogo/sync)
-- ============================================================================

ALTER TABLE public.configuracion_operativa_empresa
  ADD COLUMN IF NOT EXISTS requerir_aprobacion_fichas_multimedia boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.fichas_multimedia_pendientes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
  codigo_sku varchar(20) NOT NULL,
  tipo_archivo varchar(30) NOT NULL CHECK (
    tipo_archivo IN ('foto', 'ficha_tecnica', 'ficha_tecnica_sin_logo')
  ),
  storage_path text NOT NULL,
  url_publica text NOT NULL,
  estado varchar(20) NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'APROBADO', 'RECHAZADO')
  ),
  notas varchar(300),
  motivo_rechazo varchar(300),
  creado_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE SET NULL,
  revisado_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  revisado_en timestamptz
);

CREATE INDEX IF NOT EXISTS idx_fichas_pendientes_estado_fecha
  ON public.fichas_multimedia_pendientes (estado, creado_en DESC);

ALTER TABLE public.fichas_multimedia_pendientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fichas_multimedia_pendientes FORCE ROW LEVEL SECURITY;

GRANT SELECT, UPDATE ON public.fichas_multimedia_pendientes TO authenticated;

DROP POLICY IF EXISTS rls_fichas_pendientes_admin ON public.fichas_multimedia_pendientes;
CREATE POLICY rls_fichas_pendientes_admin ON public.fichas_multimedia_pendientes
  FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
