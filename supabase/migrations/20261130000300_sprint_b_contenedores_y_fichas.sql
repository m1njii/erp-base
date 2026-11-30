-- ============================================================================
-- Migracion 20261130000300: Sprint B (Bloque 1) - Control de Contenedores y
-- Ficha Tecnica Sin Logo en Productos
-- ============================================================================

-- 1. Agregar url_ficha_tecnica_sin_logo a productos
ALTER TABLE public.productos
  ADD COLUMN IF NOT EXISTS url_ficha_tecnica_sin_logo text;

-- 2. Tabla control_contenedores
CREATE TABLE IF NOT EXISTS public.control_contenedores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  almacen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  codigo_contenedor varchar(60) NOT NULL,
  url_foto_candado text,
  url_foto_voucher text,
  url_foto_apertura text,
  url_foto_descarga_completa text,
  hora_inicio timestamptz,
  hora_fin timestamptz,
  estado varchar(20) NOT NULL DEFAULT 'RECEPCION'
    CHECK (estado IN ('RECEPCION', 'EN_DESCARGA', 'COMPLETADO')),
  observaciones text,
  registrado_por uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  registrado_por_nombre varchar(150) NOT NULL,
  actualizado_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_control_contenedores_almacen_fecha
  ON public.control_contenedores (almacen_id, creado_en DESC);

CREATE INDEX IF NOT EXISTS idx_control_contenedores_codigo
  ON public.control_contenedores (codigo_contenedor);

ALTER TABLE public.control_contenedores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.control_contenedores FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_control_contenedores_admin ON public.control_contenedores;
CREATE POLICY rls_control_contenedores_admin
  ON public.control_contenedores
  FOR ALL
  TO authenticated
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');

DROP POLICY IF EXISTS rls_control_contenedores_almacenero_sel ON public.control_contenedores;
CREATE POLICY rls_control_contenedores_almacenero_sel
  ON public.control_contenedores
  FOR SELECT
  TO authenticated
  USING (
    public.fn_rol_actual() IN ('ALMACENERO', 'VENDEDOR', 'CAJA_CREDITOS')
    AND almacen_id = ANY(public.fn_almacenes_autorizados())
  );

DROP POLICY IF EXISTS rls_control_contenedores_almacenero_ins ON public.control_contenedores;
CREATE POLICY rls_control_contenedores_almacenero_ins
  ON public.control_contenedores
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.fn_rol_actual() = 'ALMACENERO'
    AND almacen_id = ANY(public.fn_almacenes_autorizados())
  );

DROP POLICY IF EXISTS rls_control_contenedores_almacenero_upd ON public.control_contenedores;
CREATE POLICY rls_control_contenedores_almacenero_upd
  ON public.control_contenedores
  FOR UPDATE
  TO authenticated
  USING (
    public.fn_rol_actual() = 'ALMACENERO'
    AND almacen_id = ANY(public.fn_almacenes_autorizados())
  )
  WITH CHECK (
    public.fn_rol_actual() = 'ALMACENERO'
    AND almacen_id = ANY(public.fn_almacenes_autorizados())
  );

GRANT SELECT, INSERT, UPDATE ON public.control_contenedores TO authenticated;

-- 3. Bucket privado para evidencias de contenedores
INSERT INTO storage.buckets (id, name, public)
VALUES ('contenedores-evidencias', 'contenedores-evidencias', false)
ON CONFLICT (id) DO NOTHING;
