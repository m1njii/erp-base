-- ============================================================================
-- Migracion 000700 (Sprint 6): Desacople completo hacia erp-base generico
-- 1. categorias.esquema_atributos: migra valores legacy ('LLANTA','ARO','ACCESORIO')
-- 2. productos: respalda aro/ancho/perfil en especificaciones JSONB y renombra
--    a atributo_primario, atributo_secundario, atributo_terciario (varchar 40)
-- 3. importaciones_transito: renombra certificado_produce_nro, certificado_e4_nro
--    y url_pdf_produce; reemplaza estado ADUANA_PRODUCE -> EN_ADUANA; actualiza
--    vista v_importaciones_comercial y RPC rpc_guardar_importacion preservando
--    100% de politicas RLS y blindaje por columna de costos/proveedores.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. CATEGORIAS: normalizar valores legacy en esquema_atributos
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.categorias'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%esquema_atributos%'
  LOOP
    EXECUTE format('ALTER TABLE public.categorias DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

UPDATE public.categorias
SET esquema_atributos = CASE UPPER(esquema_atributos)
  WHEN 'LLANTA' THEN 'GENERAL'
  WHEN 'ARO' THEN 'GENERAL'
  WHEN 'ACCESORIO' THEN 'ACCESORIOS'
  ELSE UPPER(esquema_atributos)
END
WHERE UPPER(esquema_atributos) IN ('LLANTA', 'ARO', 'ACCESORIO');

ALTER TABLE public.categorias
  ADD CONSTRAINT chk_categorias_esquema_atributos
  CHECK (
    esquema_atributos IN (
      'GENERAL',
      'EQUIPAMIENTO',
      'HERRAMIENTAS',
      'MAQUINARIA',
      'INSUMOS',
      'ACCESORIOS',
      'REPUESTOS'
    )
  );

-- ----------------------------------------------------------------------------
-- 2. PRODUCTOS: migrar aro/ancho/perfil a atributos genericos + JSONB
-- ----------------------------------------------------------------------------
UPDATE public.productos
SET especificaciones = COALESCE(especificaciones, '{}'::jsonb) ||
  jsonb_strip_nulls(
    jsonb_build_object(
      'atributo_primario', NULLIF(TRIM(COALESCE(aro, '')), ''),
      'atributo_secundario', NULLIF(TRIM(COALESCE(ancho, '')), ''),
      'atributo_terciario', NULLIF(TRIM(COALESCE(perfil, '')), '')
    )
  )
WHERE aro IS NOT NULL OR ancho IS NOT NULL OR perfil IS NOT NULL;

DROP INDEX IF EXISTS public.idx_productos_medidas_compuesto;

ALTER TABLE public.productos
  RENAME COLUMN aro TO atributo_primario;
ALTER TABLE public.productos
  RENAME COLUMN ancho TO atributo_secundario;
ALTER TABLE public.productos
  RENAME COLUMN perfil TO atributo_terciario;

ALTER TABLE public.productos
  ALTER COLUMN atributo_primario TYPE varchar(40),
  ALTER COLUMN atributo_secundario TYPE varchar(40),
  ALTER COLUMN atributo_terciario TYPE varchar(40);

CREATE INDEX IF NOT EXISTS idx_productos_atributos_compuesto
  ON public.productos (
    categoria_id,
    atributo_primario,
    atributo_secundario,
    atributo_terciario,
    marca
  )
  WHERE activo = true;

-- ----------------------------------------------------------------------------
-- 3. IMPORTACIONES: renombrar columnas y estado aduanero generico
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.v_importaciones_comercial;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.importaciones_transito'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%ADUANA_PRODUCE%'
        OR pg_get_constraintdef(oid) ILIKE '%estado%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.importaciones_transito DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

UPDATE public.importaciones_transito
SET estado = 'EN_ADUANA'
WHERE estado = 'ADUANA_PRODUCE';

ALTER TABLE public.importaciones_transito
  RENAME COLUMN certificado_produce_nro TO certificado_homologacion_nro;
ALTER TABLE public.importaciones_transito
  RENAME COLUMN certificado_e4_nro TO certificado_tecnico_nro;
ALTER TABLE public.importaciones_transito
  RENAME COLUMN url_pdf_produce TO url_pdf_homologacion;

ALTER TABLE public.importaciones_transito
  ADD CONSTRAINT chk_importaciones_estado
  CHECK (
    estado IN (
      'PROFORMA',
      'VIAJANDO',
      'EN_ADUANA',
      'INGRESADO_ALMACEN',
      'CANCELADO'
    )
  );

-- Preservar blindaje estricto de columnas privadas (proveedor_exterior, costos_importacion_privado)
REVOKE SELECT ON public.importaciones_transito FROM authenticated;
GRANT SELECT (
  id, empresa_id, codigo_carpeta, numero_invoice_ci, almacen_destino_id,
  fecha_embarque, fecha_arribo_estimada, estado, certificado_homologacion_nro,
  certificado_tecnico_nro, url_pdf_homologacion, items_viajando,
  marca, pais_origen, codigo_importacion, numero_contenedor,
  codigo_folder_sunat, color_contenedor, creado_en
) ON public.importaciones_transito TO authenticated;

CREATE OR REPLACE VIEW public.v_importaciones_comercial
WITH (security_invoker = true) AS
SELECT
  it.id,
  it.empresa_id,
  it.codigo_carpeta,
  it.almacen_destino_id,
  it.fecha_embarque,
  it.fecha_arribo_estimada,
  it.estado,
  it.certificado_homologacion_nro,
  it.certificado_tecnico_nro,
  it.url_pdf_homologacion,
  it.items_viajando,
  it.creado_en,
  it.marca,
  it.pais_origen,
  it.codigo_importacion,
  it.numero_contenedor,
  it.codigo_folder_sunat,
  it.color_contenedor
FROM public.importaciones_transito it;

GRANT SELECT ON public.v_importaciones_comercial TO authenticated;

DROP FUNCTION IF EXISTS public.rpc_guardar_importacion(
  uuid, uuid, varchar, uuid, varchar, date, date, varchar, varchar,
  varchar, varchar, varchar, varchar, varchar, varchar, varchar, varchar
);

CREATE OR REPLACE FUNCTION public.rpc_guardar_importacion(
  p_importacion_id uuid DEFAULT NULL,
  p_empresa_id uuid DEFAULT NULL,
  p_codigo_carpeta varchar DEFAULT NULL,
  p_almacen_destino_id uuid DEFAULT NULL,
  p_estado varchar DEFAULT 'VIAJANDO',
  p_fecha_embarque date DEFAULT NULL,
  p_fecha_arribo_estimada date DEFAULT NULL,
  p_marca varchar DEFAULT NULL,
  p_pais_origen varchar DEFAULT NULL,
  p_codigo_importacion varchar DEFAULT NULL,
  p_numero_contenedor varchar DEFAULT NULL,
  p_codigo_folder_sunat varchar DEFAULT NULL,
  p_color_contenedor varchar DEFAULT NULL,
  p_proveedor_exterior varchar DEFAULT NULL,
  p_numero_invoice_ci varchar DEFAULT NULL,
  p_certificado_homologacion_nro varchar DEFAULT NULL,
  p_certificado_tecnico_nro varchar DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_carpeta varchar(40);
  v_marca varchar(80);
  v_origen varchar(60);
  v_codigo_imp varchar(60);
  v_contenedor varchar(40);
  v_folder varchar(60);
  v_color varchar(40);
  v_estado varchar(30);
  v_prev public.importaciones_transito%ROWTYPE;
  v_out public.importaciones_transito%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'ALMACENERO') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o ALMACENERO pueden gestionar carpetas de importacion.' USING ERRCODE = 'P0001';
  END IF;

  v_carpeta := UPPER(TRIM(COALESCE(p_codigo_carpeta, '')));
  v_marca := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_marca, '')), 80)), '');
  v_origen := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_pais_origen, '')), 60)), '');
  v_codigo_imp := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_codigo_importacion, '')), 60)), '');
  v_contenedor := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_numero_contenedor, '')), 40)), '');
  v_folder := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_codigo_folder_sunat, '')), 60)), '');
  v_color := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_color_contenedor, '')), 40)), '');
  v_estado := UPPER(TRIM(COALESCE(p_estado, 'VIAJANDO')));

  IF LENGTH(v_carpeta) < 3 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El codigo de carpeta es obligatorio.' USING ERRCODE = 'P0001';
  END IF;
  IF v_marca IS NULL OR v_codigo_imp IS NULL OR v_contenedor IS NULL OR v_folder IS NULL OR v_color IS NULL THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Marca, codigo de importacion, numero de contenedor, codigo de folder SUNAT y color de contenedor son obligatorios.' USING ERRCODE = 'P0001';
  END IF;
  IF v_estado NOT IN ('PROFORMA', 'VIAJANDO', 'EN_ADUANA', 'INGRESADO_ALMACEN', 'CANCELADO') THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Estado de importacion invalido.' USING ERRCODE = 'P0001';
  END IF;
  IF p_fecha_arribo_estimada IS NULL THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] La fecha de arribo estimada es obligatoria.' USING ERRCODE = 'P0001';
  END IF;

  IF p_importacion_id IS NULL THEN
    IF p_empresa_id IS NULL OR p_almacen_destino_id IS NULL THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Indique empresa y almacen de destino.' USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (SELECT 1 FROM public.importaciones_transito WHERE codigo_carpeta = v_carpeta) THEN
      RAISE EXCEPTION '[DATO_DUPLICADO] Ya existe una carpeta con codigo %.', v_carpeta USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.importaciones_transito (
      empresa_id, codigo_carpeta, proveedor_exterior, numero_invoice_ci,
      almacen_destino_id, fecha_embarque, fecha_arribo_estimada, estado,
      certificado_homologacion_nro, certificado_tecnico_nro,
      marca, pais_origen, codigo_importacion, numero_contenedor,
      codigo_folder_sunat, color_contenedor
    ) VALUES (
      p_empresa_id, v_carpeta,
      COALESCE(NULLIF(TRIM(COALESCE(p_proveedor_exterior, '')), ''), 'PROVEEDOR ' || v_marca),
      NULLIF(TRIM(COALESCE(p_numero_invoice_ci, '')), ''),
      p_almacen_destino_id, p_fecha_embarque, p_fecha_arribo_estimada, v_estado,
      NULLIF(TRIM(COALESCE(p_certificado_homologacion_nro, '')), ''),
      NULLIF(TRIM(COALESCE(p_certificado_tecnico_nro, '')), ''),
      v_marca, v_origen, v_codigo_imp, v_contenedor, v_folder, v_color
    )
    RETURNING * INTO v_out;
  ELSE
    SELECT * INTO v_prev
    FROM public.importaciones_transito
    WHERE id = p_importacion_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION '[NO_ENCONTRADO] Importacion no encontrada.' USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (SELECT 1 FROM public.importaciones_transito WHERE codigo_carpeta = v_carpeta AND id <> p_importacion_id) THEN
      RAISE EXCEPTION '[DATO_DUPLICADO] Ya existe otra carpeta con codigo %.', v_carpeta USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.importaciones_transito
    SET codigo_carpeta = v_carpeta,
        almacen_destino_id = COALESCE(p_almacen_destino_id, almacen_destino_id),
        fecha_embarque = p_fecha_embarque,
        fecha_arribo_estimada = p_fecha_arribo_estimada,
        estado = v_estado,
        certificado_homologacion_nro = NULLIF(TRIM(COALESCE(p_certificado_homologacion_nro, '')), ''),
        certificado_tecnico_nro = NULLIF(TRIM(COALESCE(p_certificado_tecnico_nro, '')), ''),
        marca = v_marca,
        pais_origen = v_origen,
        codigo_importacion = v_codigo_imp,
        numero_contenedor = v_contenedor,
        codigo_folder_sunat = v_folder,
        color_contenedor = v_color,
        proveedor_exterior = CASE
          WHEN v_rol = 'ADMIN' AND NULLIF(TRIM(COALESCE(p_proveedor_exterior, '')), '') IS NOT NULL
            THEN TRIM(p_proveedor_exterior)
          ELSE proveedor_exterior
        END,
        numero_invoice_ci = CASE
          WHEN v_rol = 'ADMIN' THEN NULLIF(TRIM(COALESCE(p_numero_invoice_ci, '')), '')
          ELSE numero_invoice_ci
        END
    WHERE id = p_importacion_id
    RETURNING * INTO v_out;
  END IF;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_out.almacen_destino_id, 'IMPORTACIONES',
    CASE WHEN p_importacion_id IS NULL THEN 'CREAR_IMPORTACION' ELSE 'EDITAR_IMPORTACION' END,
    'importaciones_transito', v_out.id,
    'Carpeta ' || v_out.codigo_carpeta || ' / Contenedor ' || COALESCE(v_out.numero_contenedor, '-'),
    CASE WHEN p_importacion_id IS NOT NULL THEN jsonb_build_object(
      'estado', v_prev.estado,
      'marca', v_prev.marca,
      'codigo_importacion', v_prev.codigo_importacion,
      'numero_contenedor', v_prev.numero_contenedor,
      'codigo_folder_sunat', v_prev.codigo_folder_sunat,
      'color_contenedor', v_prev.color_contenedor
    ) ELSE NULL END,
    jsonb_build_object(
      'estado', v_out.estado,
      'marca', v_out.marca,
      'codigo_importacion', v_out.codigo_importacion,
      'numero_contenedor', v_out.numero_contenedor,
      'codigo_folder_sunat', v_out.codigo_folder_sunat,
      'color_contenedor', v_out.color_contenedor
    )
  );

  RETURN jsonb_build_object(
    'id', v_out.id,
    'codigo_carpeta', v_out.codigo_carpeta,
    'marca', v_out.marca,
    'codigo_importacion', v_out.codigo_importacion,
    'numero_contenedor', v_out.numero_contenedor,
    'codigo_folder_sunat', v_out.codigo_folder_sunat,
    'color_contenedor', v_out.color_contenedor
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_guardar_importacion(
  uuid, uuid, varchar, uuid, varchar, date, date, varchar, varchar,
  varchar, varchar, varchar, varchar, varchar, varchar, varchar, varchar
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_guardar_importacion(
  uuid, uuid, varchar, uuid, varchar, date, date, varchar, varchar,
  varchar, varchar, varchar, varchar, varchar, varchar, varchar, varchar
) TO authenticated;

COMMIT;
