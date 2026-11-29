-- ============================================================================
-- Migracion 20261129000400: Sprint 3 - CRUD de Zonificacion (zonas_almacen)
-- y evidencia fotografica en guias de remision (guias_remision)
-- ============================================================================

-- 1. Ampliar zonas_almacen con nombre descriptivo
ALTER TABLE public.zonas_almacen
  ADD COLUMN IF NOT EXISTS nombre varchar(100);

-- 2. Ampliar guias_remision con columnas de evidencia fotografica de despacho
ALTER TABLE public.guias_remision
  ADD COLUMN IF NOT EXISTS url_foto_guia text,
  ADD COLUMN IF NOT EXISTS url_foto_ticket text,
  ADD COLUMN IF NOT EXISTS evidencia_subida_en timestamptz,
  ADD COLUMN IF NOT EXISTS evidencia_subida_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE SET NULL;

-- 3. RPC transaccional para crear o editar zonas de almacen
CREATE OR REPLACE FUNCTION public.rpc_guardar_zona_almacen(
  p_zona_id uuid DEFAULT NULL,
  p_almacen_id uuid DEFAULT NULL,
  p_codigo_zona varchar DEFAULT NULL,
  p_nombre varchar DEFAULT NULL,
  p_pasillo varchar DEFAULT NULL,
  p_nivel varchar DEFAULT NULL,
  p_capacidad_max_unidades integer DEFAULT NULL,
  p_es_zona_defecto boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_almacen_id uuid;
  v_codigo varchar(20);
  v_nombre varchar(100);
  v_pasillo varchar(20);
  v_nivel varchar(20);
  v_es_defecto boolean := COALESCE(p_es_zona_defecto, false);
  v_zona_prev public.zonas_almacen%ROWTYPE;
  v_zona_out public.zonas_almacen%ROWTYPE;
  v_otra_defecto_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'ALMACENERO') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o ALMACENERO pueden gestionar zonas.' USING ERRCODE = 'P0001';
  END IF;

  v_codigo := UPPER(TRIM(COALESCE(p_codigo_zona, '')));
  IF LENGTH(v_codigo) < 1 OR LENGTH(v_codigo) > 20 THEN
    RAISE EXCEPTION '[VALIDACION] El codigo de zona debe tener entre 1 y 20 caracteres.' USING ERRCODE = 'P0001';
  END IF;

  v_nombre := NULLIF(LEFT(TRIM(COALESCE(p_nombre, '')), 100), '');
  v_pasillo := NULLIF(LEFT(TRIM(COALESCE(p_pasillo, '')), 20), '');
  v_nivel := NULLIF(LEFT(TRIM(COALESCE(p_nivel, '')), 20), '');

  IF p_capacidad_max_unidades IS NOT NULL AND p_capacidad_max_unidades < 0 THEN
    RAISE EXCEPTION '[VALIDACION] La capacidad maxima no puede ser negativa.' USING ERRCODE = 'P0001';
  END IF;

  IF p_zona_id IS NULL THEN
    IF p_almacen_id IS NULL THEN
      RAISE EXCEPTION '[VALIDACION] Debe indicar el almacen de la nueva zona.' USING ERRCODE = 'P0001';
    END IF;
    v_almacen_id := p_almacen_id;

    IF v_rol = 'ALMACENERO' AND NOT (v_almacen_id = ANY(public.fn_almacenes_autorizados())) THEN
      RAISE EXCEPTION '[NO_AUTORIZADO] No tiene autorizacion para crear zonas en este almacen.' USING ERRCODE = 'P0001';
    END IF;

    PERFORM 1 FROM public.locales_almacenes WHERE id = v_almacen_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION '[NO_ENCONTRADO] Almacen no encontrado.' USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.zonas_almacen
      WHERE almacen_id = v_almacen_id AND UPPER(codigo_zona) = v_codigo
    ) THEN
      RAISE EXCEPTION '[DATO_DUPLICADO] Ya existe una zona con el codigo % en este almacen.', v_codigo USING ERRCODE = 'P0001';
    END IF;

    IF v_es_defecto THEN
      UPDATE public.zonas_almacen
      SET es_zona_defecto = false
      WHERE almacen_id = v_almacen_id AND es_zona_defecto = true;
    END IF;

    INSERT INTO public.zonas_almacen (
      almacen_id, codigo_zona, nombre, pasillo, nivel, capacidad_max_unidades, es_zona_defecto, activo
    ) VALUES (
      v_almacen_id, v_codigo, v_nombre, v_pasillo, v_nivel, p_capacidad_max_unidades, v_es_defecto, true
    )
    RETURNING * INTO v_zona_out;

    INSERT INTO public.auditoria_eventos (
      usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
      entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
    ) VALUES (
      v_uid, v_rol, v_almacen_id, 'ALMACEN', 'CREAR_ZONA',
      'zonas_almacen', v_zona_out.id, 'Creacion de zona ' || v_codigo,
      NULL,
      jsonb_build_object(
        'codigo_zona', v_zona_out.codigo_zona,
        'nombre', v_zona_out.nombre,
        'pasillo', v_zona_out.pasillo,
        'nivel', v_zona_out.nivel,
        'capacidad_max_unidades', v_zona_out.capacidad_max_unidades,
        'es_zona_defecto', v_zona_out.es_zona_defecto
      )
    );
  ELSE
    SELECT * INTO v_zona_prev
    FROM public.zonas_almacen
    WHERE id = p_zona_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION '[NO_ENCONTRADO] Zona de almacen no encontrada.' USING ERRCODE = 'P0001';
    END IF;

    v_almacen_id := v_zona_prev.almacen_id;
    IF p_almacen_id IS NOT NULL AND p_almacen_id <> v_almacen_id THEN
      RAISE EXCEPTION '[REGLA_NEGOCIO] No se puede cambiar la sede de una zona existente.' USING ERRCODE = 'P0001';
    END IF;

    IF v_rol = 'ALMACENERO' AND NOT (v_almacen_id = ANY(public.fn_almacenes_autorizados())) THEN
      RAISE EXCEPTION '[NO_AUTORIZADO] No tiene autorizacion para editar zonas en este almacen.' USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.zonas_almacen
      WHERE almacen_id = v_almacen_id AND UPPER(codigo_zona) = v_codigo AND id <> p_zona_id
    ) THEN
      RAISE EXCEPTION '[DATO_DUPLICADO] Ya existe otra zona con el codigo % en este almacen.', v_codigo USING ERRCODE = 'P0001';
    END IF;

    IF v_es_defecto THEN
      IF NOT v_zona_prev.activo THEN
        RAISE EXCEPTION '[REGLA_NEGOCIO] Reactive la zona antes de marcarla como zona por defecto.' USING ERRCODE = 'P0001';
      END IF;
      UPDATE public.zonas_almacen
      SET es_zona_defecto = false
      WHERE almacen_id = v_almacen_id AND es_zona_defecto = true AND id <> p_zona_id;
    ELSIF v_zona_prev.es_zona_defecto THEN
      SELECT id INTO v_otra_defecto_id
      FROM public.zonas_almacen
      WHERE almacen_id = v_almacen_id AND es_zona_defecto = true AND id <> p_zona_id
      LIMIT 1;
      IF v_otra_defecto_id IS NULL THEN
        RAISE EXCEPTION '[REGLA_NEGOCIO] Debe existir una zona por defecto en la sede. Marca otra zona como defecto para reemplazarla.' USING ERRCODE = 'P0001';
      END IF;
    END IF;

    UPDATE public.zonas_almacen
    SET codigo_zona = v_codigo,
        nombre = v_nombre,
        pasillo = v_pasillo,
        nivel = v_nivel,
        capacidad_max_unidades = p_capacidad_max_unidades,
        es_zona_defecto = v_es_defecto
    WHERE id = p_zona_id
    RETURNING * INTO v_zona_out;

    INSERT INTO public.auditoria_eventos (
      usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
      entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
    ) VALUES (
      v_uid, v_rol, v_almacen_id, 'ALMACEN', 'EDITAR_ZONA',
      'zonas_almacen', v_zona_out.id, 'Edicion de zona ' || v_codigo,
      jsonb_build_object(
        'codigo_zona', v_zona_prev.codigo_zona,
        'nombre', v_zona_prev.nombre,
        'pasillo', v_zona_prev.pasillo,
        'nivel', v_zona_prev.nivel,
        'capacidad_max_unidades', v_zona_prev.capacidad_max_unidades,
        'es_zona_defecto', v_zona_prev.es_zona_defecto
      ),
      jsonb_build_object(
        'codigo_zona', v_zona_out.codigo_zona,
        'nombre', v_zona_out.nombre,
        'pasillo', v_zona_out.pasillo,
        'nivel', v_zona_out.nivel,
        'capacidad_max_unidades', v_zona_out.capacidad_max_unidades,
        'es_zona_defecto', v_zona_out.es_zona_defecto
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'id', v_zona_out.id,
    'almacen_id', v_zona_out.almacen_id,
    'codigo_zona', v_zona_out.codigo_zona,
    'nombre', v_zona_out.nombre,
    'pasillo', v_zona_out.pasillo,
    'nivel', v_zona_out.nivel,
    'capacidad_max_unidades', v_zona_out.capacidad_max_unidades,
    'es_zona_defecto', v_zona_out.es_zona_defecto,
    'activo', v_zona_out.activo
  );
END;
$$;

-- 4. RPC transaccional para desactivar o reactivar zonas sin romper stock_zona
CREATE OR REPLACE FUNCTION public.rpc_cambiar_estado_zona_almacen(
  p_zona_id uuid,
  p_activo boolean,
  p_motivo varchar DEFAULT 'Actualizacion de estado de zona'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_zona public.zonas_almacen%ROWTYPE;
  v_fisico integer := 0;
  v_reservado integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'ALMACENERO') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o ALMACENERO pueden cambiar estado de zonas.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_zona
  FROM public.zonas_almacen
  WHERE id = p_zona_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '[NO_ENCONTRADO] Zona de almacen no encontrada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol = 'ALMACENERO' AND NOT (v_zona.almacen_id = ANY(public.fn_almacenes_autorizados())) THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] No tiene autorizacion para modificar zonas en este almacen.' USING ERRCODE = 'P0001';
  END IF;

  IF NOT p_activo THEN
    IF v_zona.es_zona_defecto THEN
      RAISE EXCEPTION '[REGLA_NEGOCIO] No se puede desactivar la zona por defecto (%). Designa otra zona por defecto primero.', v_zona.codigo_zona USING ERRCODE = 'P0001';
    END IF;

    SELECT
      COALESCE(SUM(cantidad_fisica), 0)::integer,
      COALESCE(SUM(cantidad_reservada), 0)::integer
    INTO v_fisico, v_reservado
    FROM public.stock_zona
    WHERE zona_id = p_zona_id;

    IF v_fisico > 0 OR v_reservado > 0 THEN
      RAISE EXCEPTION '[STOCK_EN_ZONA] No se puede desactivar la zona % porque mantiene % unidades fisicas y % reservadas. Traslada el stock a otra zona primero.',
        v_zona.codigo_zona, v_fisico, v_reservado
      USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.zonas_almacen
  SET activo = p_activo
  WHERE id = p_zona_id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_zona.almacen_id, 'ALMACEN',
    CASE WHEN p_activo THEN 'REACTIVAR_ZONA' ELSE 'DESACTIVAR_ZONA' END,
    'zonas_almacen', p_zona_id,
    COALESCE(NULLIF(TRIM(p_motivo), ''), 'Cambio de estado de zona ' || v_zona.codigo_zona),
    jsonb_build_object('activo', v_zona.activo),
    jsonb_build_object('activo', p_activo)
  );

  RETURN jsonb_build_object(
    'id', p_zona_id,
    'activo', p_activo
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_guardar_zona_almacen(uuid, uuid, varchar, varchar, varchar, varchar, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_guardar_zona_almacen(uuid, uuid, varchar, varchar, varchar, varchar, integer, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_cambiar_estado_zona_almacen(uuid, boolean, varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_cambiar_estado_zona_almacen(uuid, boolean, varchar) TO authenticated;
