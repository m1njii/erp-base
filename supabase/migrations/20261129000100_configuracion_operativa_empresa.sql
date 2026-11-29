-- ============================================================================
-- Migracion 20261129000100: Configuracion Operativa y Feature Flags por Empresa
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.configuracion_operativa_empresa (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL UNIQUE REFERENCES public.empresas(id) ON DELETE CASCADE,
  habilitar_borradores_ventas boolean NOT NULL DEFAULT false,
  habilitar_exportacion_fob boolean NOT NULL DEFAULT false,
  aprobaciones_requeridas_pedido smallint NOT NULL DEFAULT 1
    CHECK (aprobaciones_requeridas_pedido >= 1 AND aprobaciones_requeridas_pedido <= 10),
  usuarios_aprobacion_directa uuid[] NOT NULL DEFAULT '{}'::uuid[],
  caja_monto_minimo_pen numeric(12,2) NOT NULL DEFAULT 0.00
    CHECK (caja_monto_minimo_pen >= 0),
  caja_monto_maximo_pen numeric(12,2) NOT NULL DEFAULT 50000.00
    CHECK (caja_monto_maximo_pen >= caja_monto_minimo_pen),
  actualizado_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_configuracion_operativa_empresa_touch
  ON public.configuracion_operativa_empresa;

CREATE TRIGGER trg_configuracion_operativa_empresa_touch
  BEFORE UPDATE ON public.configuracion_operativa_empresa
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_touch_actualizado_en();

ALTER TABLE public.configuracion_operativa_empresa ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_config_operativa_select_interno
  ON public.configuracion_operativa_empresa;
CREATE POLICY p_config_operativa_select_interno
  ON public.configuracion_operativa_empresa
  FOR SELECT
  USING (public.fn_rol_actual() <> 'CLIENTE');

DROP POLICY IF EXISTS p_config_operativa_insert_admin
  ON public.configuracion_operativa_empresa;
CREATE POLICY p_config_operativa_insert_admin
  ON public.configuracion_operativa_empresa
  FOR INSERT
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');

DROP POLICY IF EXISTS p_config_operativa_update_admin
  ON public.configuracion_operativa_empresa;
CREATE POLICY p_config_operativa_update_admin
  ON public.configuracion_operativa_empresa
  FOR UPDATE
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');

DROP POLICY IF EXISTS p_config_operativa_delete_admin
  ON public.configuracion_operativa_empresa;
CREATE POLICY p_config_operativa_delete_admin
  ON public.configuracion_operativa_empresa
  FOR DELETE
  USING (public.fn_rol_actual() = 'ADMIN');

INSERT INTO public.configuracion_operativa_empresa (empresa_id)
SELECT id
FROM public.empresas
ON CONFLICT (empresa_id) DO NOTHING;
