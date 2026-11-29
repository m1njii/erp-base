-- ============================================================================
-- Seed Realista - ERP Comercial Multitienda & Portal Cliente
-- Rubro: Ferretería Industrial y Maquinaria (FERREMAX INDUSTRIAL S.A.C.)
-- Requiere que los 5 usuarios demo ya existan en auth.users.
-- ============================================================================

DO $$
DECLARE
  v_uid_admin uuid;
  v_uid_vendedor uuid;
  v_uid_almacen uuid;
  v_uid_caja uuid;
  v_uid_andes uuid;

  v_empresa_id uuid;
  v_alm_ate uuid;
  v_alm_callao uuid;
  v_alm_olivos uuid;
  v_alm_ves uuid;
  v_alm_arequipa uuid;
  v_alm_trujillo uuid;
  v_alm_piura uuid;
  v_alm_huancayo uuid;
  v_alm_san_isidro uuid;
  v_alm_taller_merma uuid;
  v_todos_almacenes uuid[];

  v_z_ate_recep uuid;
  v_z_ate_a15 uuid;
  v_z_ate_a24 uuid;
  v_z_ate_a28 uuid;
  v_z_ate_f32 uuid;
  v_z_ate_d12 uuid;
  v_z_cal_recep uuid;
  v_z_cal_a15 uuid;
  v_z_cal_a24 uuid;
  v_z_olivos_recep uuid;
  v_z_ves_recep uuid;

  v_cat_maquinaria uuid;
  v_cat_herramientas uuid;
  v_cat_accesorios uuid;

  v_lista_contado uuid;
  v_lista_ferreterias uuid;
  v_lista_contratistas uuid;

  v_cli_andes uuid;
  v_cli_altiplano uuid;
  v_cli_constructor uuid;
  v_cli_varios uuid;

  v_ag_transandina uuid;
  v_ag_expreso_sur uuid;

  v_p1_rotomartillo uuid;
  v_p2_amoladora uuid;
  v_p3_taladro uuid;
  v_p4_soldadora uuid;
  v_p5_generador uuid;
  v_p6_compresora uuid;
  v_p7_motobomba uuid;
  v_p8_disco uuid;

  v_tc_hoy_id uuid;
  v_ped1_id uuid;
  v_ped1_item_id uuid;
  v_ped2_id uuid;
  v_ped2_item_id uuid;
  v_alm_rec record;
BEGIN
  -- 1. Obtener UUIDs de auth.users
  SELECT id INTO v_uid_admin    FROM auth.users WHERE email = 'carmen@ferremax.pe';
  SELECT id INTO v_uid_vendedor FROM auth.users WHERE email = 'rodrigo@ferremax.pe';
  SELECT id INTO v_uid_almacen  FROM auth.users WHERE email = 'mateo@ferremax.pe';
  SELECT id INTO v_uid_caja     FROM auth.users WHERE email = 'valeria@ferremax.pe';
  SELECT id INTO v_uid_andes    FROM auth.users WHERE email = 'andes@cliente.com';

  IF v_uid_admin IS NULL OR v_uid_vendedor IS NULL OR v_uid_almacen IS NULL OR v_uid_caja IS NULL OR v_uid_andes IS NULL THEN
    RAISE EXCEPTION 'Faltan usuarios en auth.users. Cree los 5 usuarios demo de Ferremax antes de ejecutar seed.sql';
  END IF;

  -- Evitar re-ejecución duplicada si ya existe la empresa '1'
  IF EXISTS (SELECT 1 FROM public.empresas WHERE codigo = '1') THEN
    RAISE NOTICE 'Seed Ferremax ya aplicado previamente.';
    RETURN;
  END IF;

  -- 2. Empresa
  INSERT INTO public.empresas (codigo, ruc, razon_social, nombre_comercial, direccion_fiscal, ubigeo)
  VALUES ('1', '20604589123', 'FERREMAX INDUSTRIAL S.A.C.', 'Ferremax Industrial', 'AV. NICOLAS AYLLON 3850, ATE, LIMA', '150103')
  RETURNING id INTO v_empresa_id;

  -- 3. Las 10 Sedes / Almacenes
  INSERT INTO public.locales_almacenes (empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo, es_venta_publico, visible_portal_cliente)
  VALUES (v_empresa_id, '01', '150103', 'ATE-CENTRAL', 'AV. NICOLAS AYLLON 3850 ATE - LIMA', '150103', true, true) RETURNING id INTO v_alm_ate;

  INSERT INTO public.locales_almacenes (empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo, es_venta_publico, visible_portal_cliente)
  VALUES (v_empresa_id, '02', '070101', 'CALLAO-PUERTO', 'AV. ARGENTINA 4250 CALLAO', '070101', true, true) RETURNING id INTO v_alm_callao;

  INSERT INTO public.locales_almacenes (empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo, es_venta_publico, visible_portal_cliente)
  VALUES (v_empresa_id, '03', '150117', 'LOS-OLIVOS', 'AV. ALFREDO MENDIOLA 3690 LOS OLIVOS - LIMA', '150117', true, true) RETURNING id INTO v_alm_olivos;

  INSERT INTO public.locales_almacenes (empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo, es_venta_publico, visible_portal_cliente)
  VALUES (v_empresa_id, '04', '150142', 'VES-SUR', 'PARQUE INDUSTRIAL VES MZ E LT 12 VILLA EL SALVADOR', '150142', true, true) RETURNING id INTO v_alm_ves;

  INSERT INTO public.locales_almacenes (empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo, es_venta_publico, visible_portal_cliente)
  VALUES (v_empresa_id, '05', '040101', 'AREQUIPA-SUR', 'VARIANTE DE UCHUMAYO KM 4.5 AREQUIPA', '040101', true, true) RETURNING id INTO v_alm_arequipa;

  INSERT INTO public.locales_almacenes (empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo, es_venta_publico, visible_portal_cliente)
  VALUES (v_empresa_id, '06', '130101', 'TRUJILLO-NORTE', 'AV. AMERICA SUR 2410 TRUJILLO', '130101', true, true) RETURNING id INTO v_alm_trujillo;

  INSERT INTO public.locales_almacenes (empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo, es_venta_publico, visible_portal_cliente)
  VALUES (v_empresa_id, '07', '200101', 'PIURA-NORTE', 'AV. SANCHEZ CERRO 1850 ZONA INDUSTRIAL PIURA', '200101', true, true) RETURNING id INTO v_alm_piura;

  INSERT INTO public.locales_almacenes (empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo, es_venta_publico, visible_portal_cliente)
  VALUES (v_empresa_id, '08', '120101', 'HUANCAYO-CENTRO', 'AV. FERROCARRIL 1420 HUANCAYO', '120101', true, true) RETURNING id INTO v_alm_huancayo;

  INSERT INTO public.locales_almacenes (empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo, es_venta_publico, visible_portal_cliente)
  VALUES (v_empresa_id, '09', '150131', 'SHOWROOM-SAN-ISIDRO', 'AV. REPUBLICA DE PANAMA 3580 SAN ISIDRO - LIMA', '150131', true, true) RETURNING id INTO v_alm_san_isidro;

  INSERT INTO public.locales_almacenes (empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo, es_venta_publico, visible_portal_cliente)
  VALUES (v_empresa_id, '10', '150103', 'TALLER-MERMA', 'AV. NICOLAS AYLLON 3850 ANEXO TALLER ATE', '150103', false, false) RETURNING id INTO v_alm_taller_merma;

  v_todos_almacenes := ARRAY[
    v_alm_ate, v_alm_callao, v_alm_olivos, v_alm_ves, v_alm_arequipa,
    v_alm_trujillo, v_alm_piura, v_alm_huancayo, v_alm_san_isidro, v_alm_taller_merma
  ];

  -- 4. Zonas por almacén (RECEP-01 por defecto en todos + racks A15, A24, A28, F32, D12 en ATE-CENTRAL y CALLAO-PUERTO)
  FOR v_alm_rec IN SELECT id FROM public.locales_almacenes WHERE empresa_id = v_empresa_id
  LOOP
    INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, es_zona_defecto)
    VALUES (v_alm_rec.id, 'RECEP-01', 'RECEP', '1', true);
  END LOOP;

  SELECT id INTO v_z_ate_recep    FROM public.zonas_almacen WHERE almacen_id = v_alm_ate    AND codigo_zona = 'RECEP-01';
  SELECT id INTO v_z_cal_recep    FROM public.zonas_almacen WHERE almacen_id = v_alm_callao AND codigo_zona = 'RECEP-01';
  SELECT id INTO v_z_olivos_recep FROM public.zonas_almacen WHERE almacen_id = v_alm_olivos AND codigo_zona = 'RECEP-01';
  SELECT id INTO v_z_ves_recep    FROM public.zonas_almacen WHERE almacen_id = v_alm_ves    AND codigo_zona = 'RECEP-01';

  INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, capacidad_max_unidades) VALUES (v_alm_ate, 'A15', 'A', '1', 150) RETURNING id INTO v_z_ate_a15;
  INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, capacidad_max_unidades) VALUES (v_alm_ate, 'A24', 'A', '2', 120) RETURNING id INTO v_z_ate_a24;
  INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, capacidad_max_unidades) VALUES (v_alm_ate, 'A28', 'A', '2', 100) RETURNING id INTO v_z_ate_a28;
  INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, capacidad_max_unidades) VALUES (v_alm_ate, 'F32', 'F', '3',  80) RETURNING id INTO v_z_ate_f32;
  INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, capacidad_max_unidades) VALUES (v_alm_ate, 'D12', 'D', '1',  90) RETURNING id INTO v_z_ate_d12;

  INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, capacidad_max_unidades) VALUES (v_alm_callao, 'A15', 'A', '1', 140) RETURNING id INTO v_z_cal_a15;
  INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, capacidad_max_unidades) VALUES (v_alm_callao, 'A24', 'A', '2', 110) RETURNING id INTO v_z_cal_a24;
  INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, capacidad_max_unidades) VALUES (v_alm_callao, 'A28', 'A', '2',  90);
  INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, capacidad_max_unidades) VALUES (v_alm_callao, 'F32', 'F', '3',  70);
  INSERT INTO public.zonas_almacen (almacen_id, codigo_zona, pasillo, nivel, capacidad_max_unidades) VALUES (v_alm_callao, 'D12', 'D', '1',  80);

  -- 5. Categorías y Listas de Precios
  INSERT INTO public.categorias (codigo, nombre, esquema_atributos, prefijo_correlativo)
  VALUES ('HERRAMIENTAS', 'HERRAMIENTAS ELECTRICAS E INDUSTRIALES', 'HERRAMIENTAS', '10') RETURNING id INTO v_cat_herramientas;

  INSERT INTO public.categorias (codigo, nombre, esquema_atributos, prefijo_correlativo)
  VALUES ('MAQUINARIA', 'MAQUINARIA INDUSTRIAL Y ENERGIA', 'MAQUINARIA', '20') RETURNING id INTO v_cat_maquinaria;

  INSERT INTO public.categorias (codigo, nombre, esquema_atributos, prefijo_correlativo)
  VALUES ('ACCESORIOS', 'DISCOS, BROCAS Y ACCESORIOS', 'ACCESORIOS', '30') RETURNING id INTO v_cat_accesorios;

  INSERT INTO public.listas_precios (codigo, nombre, moneda_base, incluye_igv, porcentaje_descuento_referencia, orden_visual)
  VALUES ('CONTADO', 'Público Contado', 'USD', true, 0.00, 1) RETURNING id INTO v_lista_contado;

  INSERT INTO public.listas_precios (codigo, nombre, moneda_base, incluye_igv, porcentaje_descuento_referencia, orden_visual)
  VALUES ('FERRETERIAS', 'Canal Ferretero', 'USD', true, 12.00, 2) RETURNING id INTO v_lista_ferreterias;

  INSERT INTO public.listas_precios (codigo, nombre, moneda_base, incluye_igv, porcentaje_descuento_referencia, orden_visual)
  VALUES ('CONTRATISTAS', 'Obras y Contratistas', 'USD', true, 20.00, 3) RETURNING id INTO v_lista_contratistas;

  -- 6. Clientes base
  INSERT INTO public.clientes (
    tipo_documento, numero_documento, razon_social, nombre_comercial, direccion_fiscal, ubigeo,
    email_facturacion, celular, lista_precio_id, condicion_habitual, dias_credito_autorizados,
    linea_credito_usd, deuda_actual_usd, es_moroso
  ) VALUES (
    'RUC', '20601122334', 'CONSTRUCTORA ANDES DEL PERU S.A.C.', 'CONSTRUCTORA ANDES',
    'AV. JAVIER PRADO ESTE 4650 SANTIAGO DE SURCO - LIMA', '150140',
    'compras@constructoraandes.pe', '987654321', v_lista_contratistas, 'CREDITO', 30,
    35000.00, 1850.00, false
  ) RETURNING id INTO v_cli_andes;

  INSERT INTO public.clientes (
    tipo_documento, numero_documento, razon_social, nombre_comercial, direccion_fiscal, ubigeo,
    email_facturacion, celular, lista_precio_id, condicion_habitual, dias_credito_autorizados,
    linea_credito_usd, deuda_actual_usd, es_moroso
  ) VALUES (
    'RUC', '20554433221', 'MINERA & SERVICIOS ALTIPLANO S.R.L.', 'SERVICIOS ALTIPLANO',
    'AV. EJERCITO 710 CAYMA - AREQUIPA', '040103',
    'tesoreria@altiplanoservicios.pe', '998877665', v_lista_contratistas, 'CREDITO', 15,
    15000.00, 16200.00, true
  ) RETURNING id INTO v_cli_altiplano;

  INSERT INTO public.clientes (
    tipo_documento, numero_documento, razon_social, nombre_comercial, direccion_fiscal, ubigeo,
    email_facturacion, celular, lista_precio_id, condicion_habitual, dias_credito_autorizados,
    linea_credito_usd, deuda_actual_usd, es_moroso
  ) VALUES (
    'RUC', '20607788991', 'FERRETERIA EL CONSTRUCTOR E.I.R.L.', 'EL CONSTRUCTOR',
    'AV. TUPAC AMARU 2140 INDEPENDENCIA - LIMA', '150112',
    'ventas@elconstructor.pe', '991234567', v_lista_ferreterias, 'CONTADO', 0,
    8000.00, 0.00, false
  ) RETURNING id INTO v_cli_constructor;

  INSERT INTO public.clientes (
    tipo_documento, numero_documento, razon_social, nombre_comercial, direccion_fiscal, ubigeo,
    lista_precio_id, condicion_habitual
  ) VALUES (
    'DNI', '00000000', 'CLIENTES VARIOS', 'MOSTRADOR CONTADO',
    'AV. NICOLAS AYLLON 3850 ATE - LIMA', '150103',
    v_lista_contado, 'CONTADO'
  ) RETURNING id INTO v_cli_varios;

  INSERT INTO public.direcciones_cliente (cliente_id, etiqueta, direccion_entrega, ubigeo, es_principal) VALUES
    (v_cli_andes, 'Obra Central Surco', 'AV. JAVIER PRADO ESTE 4650 SANTIAGO DE SURCO - LIMA', '150140', true),
    (v_cli_andes, 'Campamento Ate', 'CARRETERA CENTRAL KM 11.5 ATE - LIMA', '150103', false),
    (v_cli_constructor, 'Tienda Principal Independencia', 'AV. TUPAC AMARU 2140 INDEPENDENCIA - LIMA', '150112', true);

  INSERT INTO public.contactos_cliente (cliente_id, nombres_completos, dni, cargo, celular) VALUES
    (v_cli_andes, 'ING. RICARDO SALAZAR VEGA', '45678912', 'JEFE DE LOGISTICA Y EQUIPOS', '987654321'),
    (v_cli_constructor, 'LUIS FERNANDO PAREDES', '41234567', 'GERENTE COMERCIAL', '991234567');

  -- 7. Perfiles de los 5 usuarios (dispara trg_sync_perfiles_app_metadata hacia auth.users)
  INSERT INTO public.perfiles_usuario (
    id, codigo_empleado, username, email_login, nombres_completos, rol,
    empresa_defecto_id, almacen_defecto_id, almacenes_autorizados,
    pin_autorizacion_hash, fecha_nacimiento
  ) VALUES (
    v_uid_admin, '2001', 'CARMEN', 'carmen@ferremax.pe', 'CARMEN MENDOZA RIOS', 'ADMIN',
    v_empresa_id, v_alm_ate, v_todos_almacenes,
    extensions.crypt('1234', extensions.gen_salt('bf')), DATE '1989-06-18'
  );

  INSERT INTO public.perfiles_usuario (
    id, codigo_empleado, username, email_login, nombres_completos, rol,
    empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, fecha_nacimiento
  ) VALUES (
    v_uid_vendedor, '2002', 'RODRIGO', 'rodrigo@ferremax.pe', 'RODRIGO VARGAS LEON', 'VENDEDOR',
    v_empresa_id, v_alm_ate, ARRAY[v_alm_ate, v_alm_callao, v_alm_olivos, v_alm_ves],
    CURRENT_DATE - INTERVAL '31 years'
  );

  INSERT INTO public.perfiles_usuario (
    id, codigo_empleado, username, email_login, nombres_completos, rol,
    empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, fecha_nacimiento
  ) VALUES (
    v_uid_almacen, '2003', 'MATEO', 'mateo@ferremax.pe', 'MATEO HUAMAN QUISPE', 'ALMACENERO',
    v_empresa_id, v_alm_ate, ARRAY[v_alm_ate, v_alm_callao, v_alm_ves],
    DATE '1991-09-12'
  );

  INSERT INTO public.perfiles_usuario (
    id, codigo_empleado, username, email_login, nombres_completos, rol,
    empresa_defecto_id, almacen_defecto_id, almacenes_autorizados,
    pin_autorizacion_hash, fecha_nacimiento
  ) VALUES (
    v_uid_caja, '2004', 'VALERIA', 'valeria@ferremax.pe', 'VALERIA TORRES DIAZ', 'CAJA_CREDITOS',
    v_empresa_id, v_alm_ate, ARRAY[v_alm_ate, v_alm_callao, v_alm_san_isidro],
    extensions.crypt('1234', extensions.gen_salt('bf')), DATE '1993-04-25'
  );

  INSERT INTO public.perfiles_usuario (
    id, codigo_empleado, username, email_login, nombres_completos, rol,
    empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, cliente_id
  ) VALUES (
    v_uid_andes, NULL, 'ANDES', 'andes@cliente.com', 'CONSTRUCTORA ANDES DEL PERU S.A.C.', 'CLIENTE',
    v_empresa_id, NULL, '{}'::uuid[], v_cli_andes
  );

  UPDATE public.clientes
  SET vendedor_asignado_id = v_uid_vendedor
  WHERE id IN (v_cli_andes, v_cli_altiplano, v_cli_constructor);

  -- 8. Agencias, Choferes y Series (ATE-CENTRAL y CALLAO-PUERTO)
  INSERT INTO public.agencias_transporte (ruc, razon_social, direccion_agencia, ubigeo, telefono, registro_mtc)
  VALUES ('20512987654', 'TRANSANDINA CARGO S.A.C.', 'AV. NICOLAS AYLLON 2950 ATE', '150103', '01-5001234', 'MTC-150122')
  RETURNING id INTO v_ag_transandina;

  INSERT INTO public.agencias_transporte (ruc, razon_social, direccion_agencia, ubigeo, telefono, registro_mtc)
  VALUES ('20534567891', 'EXPRESO INDUSTRIAL SUR S.R.L.', 'AV. ARGENTINA 3180 CALLAO', '070101', '01-4321098', 'MTC-150988')
  RETURNING id INTO v_ag_expreso_sur;

  INSERT INTO public.choferes_vehiculos (dni_conductor, nombres_conductor, licencia_conducir, placa_tracto, marca_vehiculo, carga_util_kg) VALUES
    ('40987654', 'JUAN CARLOS QUISPE MAMANI', 'Q40987654', 'B4T-892', 'HINO GH', 8500.00),
    ('42112233', 'PEDRO LUIS RAMOS VERA', 'Q42112233', 'C9K-741', 'ISUZU NPR', 4500.00);

  INSERT INTO public.series_documentos (empresa_id, almacen_id, tipo_documento, serie, ultimo_correlativo, es_electronica) VALUES
    (v_empresa_id, v_alm_ate,    'FACTURA',          'F001', 12450, true),
    (v_empresa_id, v_alm_ate,    'BOLETA',           'B001',  3420, true),
    (v_empresa_id, v_alm_ate,    'GUIA_ELECTRONICA', 'T001',  8910, true),
    (v_empresa_id, v_alm_ate,    'GUIA_FISICA',      '001',   1540, false),
    (v_empresa_id, v_alm_ate,    'NOTA_CREDITO',     'FC01',    85, true),
    (v_empresa_id, v_alm_callao, 'FACTURA',          'F002',  4120, true),
    (v_empresa_id, v_alm_callao, 'BOLETA',           'B002',   980, true),
    (v_empresa_id, v_alm_callao, 'GUIA_ELECTRONICA', 'T002',  2310, true),
    (v_empresa_id, v_alm_callao, 'GUIA_FISICA',      '002',    410, false),
    (v_empresa_id, v_alm_callao, 'NOTA_CREDITO',     'NC01',    19, true);

  -- 9. Catálogo de 8 Productos Industriales Reales
  INSERT INTO public.productos (
    codigo, codigo_proveedor, codigo_sunat, categoria_id, descripcion, marca, modelo,
    medida_busqueda, aplicacion, peso_kg, cubicaje, voltaje_nominal, potencia_nominal, garantia_meses,
    especificaciones, url_foto, url_ficha_tecnica, urls_video
  ) VALUES (
    '10100101', '061126A0E0', '27112703', v_cat_herramientas,
    'ROTOMARTILLO SDS-MAX 1500W 12J BOSCH INDUSTRIAL',
    'BOSCH', 'GBH 8-45 DV', '1500W 12J SDS-MAX 220V', 'DEMOLICION Y PERFORACION CONCRETO', 8.900, 320.000, '220V', '1500W', 24,
    '{"potencia":"1500W","voltaje":"220V / 60Hz","energia_impacto":"12.5 J","rpm":"150 - 305 RPM","amperaje":"6.8 A","encastre":"SDS-MAX","peso_kg":8.9}'::jsonb,
    'https://images.unsplash.com/photo-1504148455328-c376907d081c?auto=format&fit=crop&w=800&q=80',
    '/docs/fichas/10100101-bosch-gbh845dv.pdf',
    '["https://www.youtube.com/watch?v=bosch_gbh845dv"]'::jsonb
  ) RETURNING id INTO v_p1_rotomartillo;

  INSERT INTO public.productos (
    codigo, codigo_proveedor, codigo_sunat, categoria_id, descripcion, marca, modelo,
    medida_busqueda, aplicacion, peso_kg, cubicaje, voltaje_nominal, potencia_nominal, garantia_meses,
    especificaciones, url_foto, url_ficha_tecnica
  ) VALUES (
    '10100102', 'DWE491-B2', '27112704', v_cat_herramientas,
    'AMOLADORA ANGULAR 9" 2400W DEWALT DWE491',
    'DEWALT', 'DWE491', '9 PULG 2400W 6500RPM 220V', 'CORTE Y DESBASTE METALURGICO', 5.200, 210.000, '220V', '2400W', 24,
    '{"potencia":"2400W","voltaje":"220V / 60Hz","diametro_disco":"9\" (230mm)","rpm":"6500 RPM","amperaje":"10.9 A","eje":"M14","peso_kg":5.2}'::jsonb,
    'https://images.unsplash.com/photo-1572981779307-38b8cabb2407?auto=format&fit=crop&w=800&q=80',
    '/docs/fichas/10100102-dewalt-dwe491.pdf'
  ) RETURNING id INTO v_p2_amoladora;

  INSERT INTO public.productos (
    codigo, codigo_proveedor, codigo_sunat, categoria_id, descripcion, marca, modelo,
    medida_busqueda, aplicacion, peso_kg, cubicaje, voltaje_nominal, potencia_nominal, garantia_meses,
    especificaciones, url_foto, url_ficha_tecnica
  ) VALUES (
    '10100103', 'DHP486Z-20V', '27112701', v_cat_herramientas,
    'TALADRO PERCUTOR INALAMBRICO 20V BRUSHLESS MAKITA',
    'MAKITA', 'DHP486Z', '20V BRUSHLESS 130NM 2100RPM', 'MONTAJE INDUSTRIAL Y ESTRUCTURAS', 2.700, 140.000, '20V DC', 'BRUSHLESS 130Nm', 24,
    '{"potencia":"130 Nm Torque","voltaje":"20V / 18V LXT","motor":"BRUSHLESS","rpm":"0 - 2100 RPM","mandril":"13mm Metalico","peso_kg":2.7}'::jsonb,
    'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=800&q=80',
    '/docs/fichas/10100103-makita-dhp486z.pdf'
  ) RETURNING id INTO v_p3_taladro;

  INSERT INTO public.productos (
    codigo, codigo_proveedor, codigo_sunat, categoria_id, descripcion, marca, modelo,
    medida_busqueda, aplicacion, peso_kg, cubicaje, voltaje_nominal, potencia_nominal, garantia_meses,
    especificaciones, url_foto, url_ficha_tecnica
  ) VALUES (
    '10100104', 'K3018-2-LIN', '23271400', v_cat_herramientas,
    'SOLDADORA INVERTER MIG/MMA 250A BIVOLT LINCOLN',
    'LINCOLN', 'POWER MIG 250', '250A MIG MMA TIG 220V/380V', 'CARPINTERIA METALICA Y ESTRUCTURAS', 14.500, 480.000, '220V / 380V', '250A', 24,
    '{"potencia":"8.8 kVA","voltaje":"220V / 380V Bivolt","amperaje":"250 A","ciclo_trabajo":"60% @ 250A","procesos":"MIG / MMA / TIG","peso_kg":14.5}'::jsonb,
    'https://images.unsplash.com/photo-1504328345606-18bbc8c9d7d1?auto=format&fit=crop&w=800&q=80',
    '/docs/fichas/10100104-lincoln-mig250.pdf'
  ) RETURNING id INTO v_p4_soldadora;

  INSERT INTO public.productos (
    codigo, codigo_proveedor, codigo_sunat, categoria_id, descripcion, marca, modelo,
    medida_busqueda, aplicacion, peso_kg, cubicaje, voltaje_nominal, potencia_nominal, garantia_meses,
    especificaciones, url_foto, url_ficha_tecnica
  ) VALUES (
    '20200201', 'EU5500IS-HND', '26111604', v_cat_maquinaria,
    'GENERADOR ELECTRICO INVERTER 5500W GASOLINA HONDA',
    'HONDA', 'EU5500iS', '5500W 5.5KW GASOLINA 220V', 'ENERGIA RESPALDO OBRA Y MINERIA', 98.000, 1450.000, '220V MONOFASICO', '5500W', 24,
    '{"potencia":"5500W / 5.5 kW","voltaje":"220V / 60Hz","amperaje":"25 A","motor":"HONDA GX390 4T","combustible":"GASOLINA","autonomia_h":10.5,"peso_kg":98}'::jsonb,
    'https://images.unsplash.com/photo-1581092335397-9583fe92d232?auto=format&fit=crop&w=800&q=80',
    '/docs/fichas/20200201-honda-eu5500is.pdf'
  ) RETURNING id INTO v_p5_generador;

  INSERT INTO public.productos (
    codigo, codigo_proveedor, codigo_sunat, categoria_id, descripcion, marca, modelo,
    medida_busqueda, aplicacion, peso_kg, cubicaje, voltaje_nominal, potencia_nominal, garantia_meses,
    especificaciones, url_foto, url_ficha_tecnica
  ) VALUES (
    '20200202', 'MSV15-100L-SCH', '40151601', v_cat_maquinaria,
    'COMPRESORA DE AIRE INDUSTRIAL 100L 3HP 220V SCHULZ',
    'SCHULZ', 'MSV 15/100', '100L 3HP 175PSI 220V', 'TALLER NEUMATICO Y PINTURA', 84.000, 1280.000, '220V', '3 HP (2.2kW)', 18,
    '{"potencia":"3 HP / 2.2 kW","voltaje":"220V / 60Hz","capacidad_tanque":"100 Litros","presion_max":"175 PSI / 12 Bar","caudal":"15 PCM (425 L/min)","rpm":"1400 RPM","peso_kg":84}'::jsonb,
    'https://images.unsplash.com/photo-1530124566582-a618bc2615dc?auto=format&fit=crop&w=800&q=80',
    '/docs/fichas/20200202-schulz-msv15100.pdf'
  ) RETURNING id INTO v_p6_compresora;

  INSERT INTO public.productos (
    codigo, codigo_proveedor, codigo_sunat, categoria_id, descripcion, marca, modelo,
    medida_busqueda, aplicacion, peso_kg, cubicaje, voltaje_nominal, potencia_nominal, garantia_meses,
    especificaciones, url_foto, url_ficha_tecnica
  ) VALUES (
    '20200203', 'YDP30TE-YAN', '40151510', v_cat_maquinaria,
    'MOTOBOMBA AUTOCEBANTE 3" 7HP DIESEL YANMAR',
    'YANMAR', 'YDP30TE', '3 PULG 7HP DIESEL 1000L/MIN', 'DRENAJE DE ZANJAS Y RIEGO PESADO', 56.500, 890.000, 'DIESEL ARRANQUE ELECTRICO', '7 HP', 24,
    '{"potencia":"7.0 HP","combustible":"DIESEL","succion_descarga":"3\" x 3\"","caudal_max":"1000 L/min","altura_max":"28 m","rpm":"3600 RPM","peso_kg":56.5}'::jsonb,
    'https://images.unsplash.com/photo-1565043589221-1a6fd9ae45c7?auto=format&fit=crop&w=800&q=80',
    '/docs/fichas/20200203-yanmar-ydp30te.pdf'
  ) RETURNING id INTO v_p7_motobomba;

  INSERT INTO public.productos (
    codigo, codigo_proveedor, codigo_sunat, categoria_id, descripcion, marca, modelo,
    medida_busqueda, aplicacion, peso_kg, cubicaje, voltaje_nominal, potencia_nominal, garantia_meses,
    especificaciones, url_foto, url_ficha_tecnica
  ) VALUES (
    '30300301', 'TY-34398021', '31191600', v_cat_accesorios,
    'DISCO DIAMANTADO SEGMENTADO 9" CONCRETO TYROLIT',
    'TYROLIT', 'PREMIUM 230MM', '9 PULG 230X22.2MM CONCRETO', 'CORTE CONCRETO ARMADO Y ASFALTO', 0.680, 18.000, 'N/A', 'MAX 6650 RPM', 6,
    '{"diametro":"230 mm (9\")","eje":"22.23 mm","rpm_max":"6650 RPM","altura_segmento":"12 mm","aplicacion":"Concreto Curado / Ladrillo","peso_kg":0.68}'::jsonb,
    'https://images.unsplash.com/photo-1513467535987-fd81bc7d62f8?auto=format&fit=crop&w=800&q=80',
    '/docs/fichas/30300301-tyrolit-9pulg.pdf'
  ) RETURNING id INTO v_p8_disco;

  -- 10. Matriz de Precios (CONTADO, FERRETERIAS, CONTRATISTAS)
  INSERT INTO public.precios_producto (empresa_id, producto_id, lista_precio_id, precio_usd_con_igv, precio_minimo_usd_con_igv, actualizado_por) VALUES
    -- 10100101 Rotomartillo Bosch
    (v_empresa_id, v_p1_rotomartillo, v_lista_contado,      540.0000,  505.0000, v_uid_admin),
    (v_empresa_id, v_p1_rotomartillo, v_lista_ferreterias,  485.0000,  460.0000, v_uid_admin),
    (v_empresa_id, v_p1_rotomartillo, v_lista_contratistas, 445.0000,  425.0000, v_uid_admin),
    -- 10100102 Amoladora DeWalt
    (v_empresa_id, v_p2_amoladora, v_lista_contado,      185.0000,  172.0000, v_uid_admin),
    (v_empresa_id, v_p2_amoladora, v_lista_ferreterias,  164.0000,  154.0000, v_uid_admin),
    (v_empresa_id, v_p2_amoladora, v_lista_contratistas, 148.0000,  140.0000, v_uid_admin),
    -- 10100103 Taladro Makita
    (v_empresa_id, v_p3_taladro, v_lista_contado,      265.0000,  248.0000, v_uid_admin),
    (v_empresa_id, v_p3_taladro, v_lista_ferreterias,  238.0000,  224.0000, v_uid_admin),
    (v_empresa_id, v_p3_taladro, v_lista_contratistas, 218.0000,  206.0000, v_uid_admin),
    -- 10100104 Soldadora Lincoln
    (v_empresa_id, v_p4_soldadora, v_lista_contado,      690.0000,  645.0000, v_uid_admin),
    (v_empresa_id, v_p4_soldadora, v_lista_ferreterias,  625.0000,  590.0000, v_uid_admin),
    (v_empresa_id, v_p4_soldadora, v_lista_contratistas, 575.0000,  548.0000, v_uid_admin),
    -- 20200201 Generador Honda
    (v_empresa_id, v_p5_generador, v_lista_contado,     1580.0000, 1480.0000, v_uid_admin),
    (v_empresa_id, v_p5_generador, v_lista_ferreterias, 1410.0000, 1340.0000, v_uid_admin),
    (v_empresa_id, v_p5_generador, v_lista_contratistas,1280.0000, 1220.0000, v_uid_admin),
    -- 20200202 Compresora Schulz
    (v_empresa_id, v_p6_compresora, v_lista_contado,      920.0000,  860.0000, v_uid_admin),
    (v_empresa_id, v_p6_compresora, v_lista_ferreterias,  825.0000,  780.0000, v_uid_admin),
    (v_empresa_id, v_p6_compresora, v_lista_contratistas, 760.0000,  720.0000, v_uid_admin),
    -- 20200203 Motobomba Yanmar
    (v_empresa_id, v_p7_motobomba, v_lista_contado,      840.0000,  785.0000, v_uid_admin),
    (v_empresa_id, v_p7_motobomba, v_lista_ferreterias,  755.0000,  710.0000, v_uid_admin),
    (v_empresa_id, v_p7_motobomba, v_lista_contratistas, 695.0000,  660.0000, v_uid_admin),
    -- 30300301 Disco Tyrolit
    (v_empresa_id, v_p8_disco, v_lista_contado,       48.0000,   44.0000, v_uid_admin),
    (v_empresa_id, v_p8_disco, v_lista_ferreterias,   42.0000,   39.0000, v_uid_admin),
    (v_empresa_id, v_p8_disco, v_lista_contratistas,  37.5000,   35.0000, v_uid_admin);

  -- 11. Tipo de Cambio Histórico + Hoy vigente (S/ 3.5200) + Apertura Caja ATE-CENTRAL
  INSERT INTO public.tipos_cambio_diario (empresa_id, almacen_id, fecha, tc_sunat_compra, tc_sunat_venta, tc_tienda_venta, autorizado_por, motivo_cambio, vigente) VALUES
    (v_empresa_id, NULL, CURRENT_DATE - INTERVAL '3 days', 3.5020, 3.5100, 3.5100, v_uid_admin, 'Cierre diario historico', false),
    (v_empresa_id, NULL, CURRENT_DATE - INTERVAL '2 days', 3.5080, 3.5150, 3.5150, v_uid_admin, 'Cierre diario historico', false),
    (v_empresa_id, NULL, CURRENT_DATE - INTERVAL '1 day',  3.5100, 3.5180, 3.5200, v_uid_caja,  'Cierre diario historico', false);

  INSERT INTO public.tipos_cambio_diario (empresa_id, almacen_id, fecha, tc_sunat_compra, tc_sunat_venta, tc_tienda_venta, autorizado_por, motivo_cambio, vigente)
  VALUES (v_empresa_id, v_alm_ate, CURRENT_DATE, 3.5120, 3.5200, 3.5200, v_uid_caja, 'Apertura de jornada ATE-CENTRAL', true)
  RETURNING id INTO v_tc_hoy_id;

  INSERT INTO public.aperturas_caja (almacen_id, fecha, cajero_id, tipo_cambio_id, monto_apertura_pen, estado, observaciones)
  VALUES (v_alm_ate, CURRENT_DATE, v_uid_caja, v_tc_hoy_id, 1200.00, 'ABIERTA', 'Caja inicial demo ATE-CENTRAL');

  -- 12. Stock Inicial por Almacén y Zonas (cuadre 100% SUM(stock_zona) = stock_almacen) + Kardex
  -- Producto 1: 10100101 Rotomartillo Bosch -> ATE-CENTRAL: 28 (A15: 18, F32: 6, RECEP-01: 4) | CALLAO-PUERTO: 12 (A15: 12)
  INSERT INTO public.stock_almacen (almacen_id, producto_id, stock_fisico, stock_reservado, costo_promedio_usd, costo_promedio_pen) VALUES
    (v_alm_ate,    v_p1_rotomartillo, 28, 0, 315.0000, 1108.8000),
    (v_alm_callao, v_p1_rotomartillo, 12, 0, 315.0000, 1108.8000);
  INSERT INTO public.stock_zona (almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada) VALUES
    (v_alm_ate,    v_z_ate_a15,   v_p1_rotomartillo, 18, 0),
    (v_alm_ate,    v_z_ate_f32,   v_p1_rotomartillo,  6, 0),
    (v_alm_ate,    v_z_ate_recep, v_p1_rotomartillo,  4, 0),
    (v_alm_callao, v_z_cal_a15,   v_p1_rotomartillo, 12, 0);
  INSERT INTO public.movimientos_kardex (empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento, documento_tipo, documento_numero, referencia_operacion_id, detalle_operacion, cantidad_entrada, cantidad_salida, saldo_cantidad, costo_unitario_usd, tc_sunat_aplicado, creado_por) VALUES
    (v_empresa_id, v_alm_ate,    v_z_ate_a15, v_p1_rotomartillo, 'INGRESO_IMPORTACION', 'DUA', '118-2026-0812', v_p1_rotomartillo, 'Ingreso inicial lote Bosch Industrial ATE',    28, 0, 28, 315.0000, 3.5200, v_uid_almacen),
    (v_empresa_id, v_alm_callao, v_z_cal_a15, v_p1_rotomartillo, 'INGRESO_TRASLADO',    'GRT', 'T001-00210',    v_p1_rotomartillo, 'Traslado inicial lote Bosch Industrial CALLAO', 12, 0, 12, 315.0000, 3.5200, v_uid_almacen);

  -- Producto 2: 10100102 Amoladora DeWalt -> ATE-CENTRAL: 40 (A28: 20 con 4 reservados por Pedido 1, A15: 20) | LOS-OLIVOS: 15 | VES-SUR: 10
  INSERT INTO public.stock_almacen (almacen_id, producto_id, stock_fisico, stock_reservado, costo_promedio_usd, costo_promedio_pen) VALUES
    (v_alm_ate,    v_p2_amoladora, 40, 4, 96.0000, 337.9200),
    (v_alm_olivos, v_p2_amoladora, 15, 0, 96.0000, 337.9200),
    (v_alm_ves,    v_p2_amoladora, 10, 0, 96.0000, 337.9200);
  INSERT INTO public.stock_zona (almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada) VALUES
    (v_alm_ate,    v_z_ate_a28,      v_p2_amoladora, 20, 4),
    (v_alm_ate,    v_z_ate_a15,      v_p2_amoladora, 20, 0),
    (v_alm_olivos, v_z_olivos_recep, v_p2_amoladora, 15, 0),
    (v_alm_ves,    v_z_ves_recep,    v_p2_amoladora, 10, 0);
  INSERT INTO public.movimientos_kardex (empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento, documento_tipo, documento_numero, referencia_operacion_id, detalle_operacion, cantidad_entrada, cantidad_salida, saldo_cantidad, costo_unitario_usd, tc_sunat_aplicado, creado_por) VALUES
    (v_empresa_id, v_alm_ate,    v_z_ate_a28,      v_p2_amoladora, 'INGRESO_IMPORTACION', 'DUA', '118-2026-0815', v_p2_amoladora, 'Stock inicial DeWalt DWE491 ATE',        40, 0, 40, 96.0000, 3.5200, v_uid_almacen),
    (v_empresa_id, v_alm_olivos, v_z_olivos_recep, v_p2_amoladora, 'INGRESO_TRASLADO',    'GRT', 'T001-00211',    v_p2_amoladora, 'Stock inicial DeWalt DWE491 LOS-OLIVOS', 15, 0, 15, 96.0000, 3.5200, v_uid_almacen),
    (v_empresa_id, v_alm_ves,    v_z_ves_recep,    v_p2_amoladora, 'INGRESO_TRASLADO',    'GRT', 'T001-00212',    v_p2_amoladora, 'Stock inicial DeWalt DWE491 VES-SUR',    10, 0, 10, 96.0000, 3.5200, v_uid_almacen);

  -- Productos 3..8
  INSERT INTO public.stock_almacen (almacen_id, producto_id, stock_fisico, stock_reservado, stock_transito_entrante, costo_promedio_usd, costo_promedio_pen) VALUES
    (v_alm_ate,    v_p3_taladro,    34, 0,  0, 148.0000,  520.9600),
    (v_alm_ate,    v_p4_soldadora,  14, 0,  0, 395.0000, 1390.4000),
    (v_alm_ate,    v_p5_generador,   9, 0, 12, 920.0000, 3238.4000),
    (v_alm_callao, v_p5_generador,   6, 0,  0, 920.0000, 3238.4000),
    (v_alm_ate,    v_p6_compresora, 11, 0, 10, 510.0000, 1795.2000),
    (v_alm_ate,    v_p7_motobomba,  12, 0,  0, 465.0000, 1636.8000),
    (v_alm_ate,    v_p8_disco,     140, 0,  0,  22.5000,   79.2000),
    (v_alm_callao, v_p8_disco,      60, 0,  0,  22.5000,   79.2000);

  INSERT INTO public.stock_zona (almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada) VALUES
    (v_alm_ate,    v_z_ate_a24,   v_p3_taladro,    34, 0),
    (v_alm_ate,    v_z_ate_d12,   v_p4_soldadora,  14, 0),
    (v_alm_ate,    v_z_ate_f32,   v_p5_generador,   9, 0),
    (v_alm_callao, v_z_cal_a24,   v_p5_generador,   6, 0),
    (v_alm_ate,    v_z_ate_f32,   v_p6_compresora, 11, 0),
    (v_alm_ate,    v_z_ate_d12,   v_p7_motobomba,  12, 0),
    (v_alm_ate,    v_z_ate_recep, v_p8_disco,     140, 0),
    (v_alm_callao, v_z_cal_recep, v_p8_disco,      60, 0);

  INSERT INTO public.movimientos_kardex (empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento, documento_tipo, documento_numero, referencia_operacion_id, detalle_operacion, cantidad_entrada, cantidad_salida, saldo_cantidad, costo_unitario_usd, tc_sunat_aplicado, creado_por) VALUES
    (v_empresa_id, v_alm_ate,    v_z_ate_a24,   v_p3_taladro,    'INGRESO_COMPRA',      'NI',  '001-0081',      v_p3_taladro,    'Stock inicial Makita DHP486Z',          34, 0,  34, 148.0000, 3.5200, v_uid_almacen),
    (v_empresa_id, v_alm_ate,    v_z_ate_d12,   v_p4_soldadora,  'INGRESO_COMPRA',      'NI',  '001-0082',      v_p4_soldadora,  'Stock inicial Lincoln Power MIG 250',   14, 0,  14, 395.0000, 3.5200, v_uid_almacen),
    (v_empresa_id, v_alm_ate,    v_z_ate_f32,   v_p5_generador,  'INGRESO_IMPORTACION', 'DUA', '118-2026-0820', v_p5_generador,  'Stock inicial Generadores Honda ATE',    9, 0,   9, 920.0000, 3.5200, v_uid_almacen),
    (v_empresa_id, v_alm_callao, v_z_cal_a24,   v_p5_generador,  'INGRESO_IMPORTACION', 'DUA', '118-2026-0820', v_p5_generador,  'Stock inicial Generadores Honda CALLAO', 6, 0,   6, 920.0000, 3.5200, v_uid_almacen),
    (v_empresa_id, v_alm_ate,    v_z_ate_f32,   v_p6_compresora, 'INGRESO_IMPORTACION', 'DUA', '118-2026-0825', v_p6_compresora, 'Stock inicial Compresoras Schulz 100L', 11, 0,  11, 510.0000, 3.5200, v_uid_almacen),
    (v_empresa_id, v_alm_ate,    v_z_ate_d12,   v_p7_motobomba,  'INGRESO_COMPRA',      'NI',  '001-0083',      v_p7_motobomba,  'Stock inicial Motobomba Yanmar 3"',     12, 0,  12, 465.0000, 3.5200, v_uid_almacen),
    (v_empresa_id, v_alm_ate,    v_z_ate_recep, v_p8_disco,      'INGRESO_COMPRA',      'NI',  '001-0084',      v_p8_disco,      'Stock inicial Discos Tyrolit 9" ATE',  140, 0, 140,  22.5000, 3.5200, v_uid_almacen),
    (v_empresa_id, v_alm_callao, v_z_cal_recep, v_p8_disco,      'INGRESO_TRASLADO',    'GRT', 'T001-00215',    v_p8_disco,      'Stock inicial Discos Tyrolit 9" CALLAO',60, 0,  60,  22.5000, 3.5200, v_uid_admin);

  -- 13. Importación en tránsito (VIAJANDO): Generadores Honda y Compresoras Schulz
  INSERT INTO public.importaciones_transito (
    empresa_id, codigo_carpeta, proveedor_exterior, numero_invoice_ci,
    almacen_destino_id, fecha_embarque, fecha_arribo_estimada, estado,
    certificado_homologacion_nro, certificado_tecnico_nro, items_viajando, costos_importacion_privado
  ) VALUES (
    v_empresa_id, 'IMP-2026-041', 'HONDA POWER EQUIPMENT & SCHULZ COMPRESSORES', 'CI-FMX-2026-4410',
    v_alm_ate, CURRENT_DATE - INTERVAL '16 days', CURRENT_DATE + INTERVAL '11 days', 'VIAJANDO',
    'HOM-IND-2026-7120', 'TEC-IND-8812',
    jsonb_build_array(
      jsonb_build_object('producto_id', v_p5_generador,  'codigo', '20200201', 'cantidad', 12, 'descripcion', 'GENERADOR ELECTRICO INVERTER 5500W GASOLINA HONDA'),
      jsonb_build_object('producto_id', v_p6_compresora, 'codigo', '20200202', 'cantidad', 10, 'descripcion', 'COMPRESORA DE AIRE INDUSTRIAL 100L 3HP 220V SCHULZ')
    ),
    '{"fob_total_usd":14200.00,"flete_maritimo_usd":1650.00,"seguro_usd":190.00,"ad_valorem_pct":6.0}'::jsonb
  );

  -- 14. Bitácora CRM
  INSERT INTO public.bitacora_clientes (cliente_id, vendedor_id, contacto_nombre, tipo_interaccion, resumen_gestion, proxima_accion_fecha) VALUES
    (v_cli_andes, v_uid_vendedor, 'ING. RICARDO SALAZAR VEGA', 'LLAMADA', 'Solicita cotizacion de 2 Generadores Honda 5500W y 4 Amoladoras DeWalt 9" para frente de obra en Surco.', CURRENT_DATE + INTERVAL '2 days'),
    (v_cli_altiplano, v_uid_vendedor, 'MARCO ANTONIO QUISPE', 'COBRANZA', 'Recordatorio de factura vencida antes de liberar despacho de soldadoras Lincoln a Arequipa.', CURRENT_DATE + INTERVAL '1 day');

  -- 15. Pedidos de Ejemplo (1 APROBADO con reserva exacta de 4 und en A28 + 1 PENDIENTE_APROBACION de Portal Cliente)
  -- Pedido 1: 4 * 148.0000 = 592.00 USD (Sub 501.69 + IGV 90.31) | 4 * 520.96 = 2083.84 PEN (Sub 1765.97 + IGV 317.87)
  -- Costo 4 * 96.0000 = 384.00 USD | Utilidad neta = 501.69 - 384.00 = 117.69 USD | 23.46%
  INSERT INTO public.pedidos (
    empresa_id, almacen_id, cliente_id, vendedor_id, creado_por, origen_canal,
    tipo, estado, condicion_venta, dias_vencimiento, modalidad_cobro_credito,
    lista_precio_id, moneda_facturacion, tc_tienda_aplicado, tc_sunat_aplicado,
    observaciones_despacho_pago, requiere_guia, punto_entrega_direccion, punto_entrega_ubigeo,
    receptor_nombre, receptor_dni, agencia_transporte_id, peso_total_kg,
    subtotal_usd, igv_usd, total_usd, subtotal_pen, igv_pen, total_pen,
    costo_total_usd, utilidad_neta_usd, porcentaje_utilidad,
    autorizado_pedido_por, expira_separacion_en
  ) VALUES (
    v_empresa_id, v_alm_ate, v_cli_andes, v_uid_vendedor, v_uid_vendedor, 'INTERNO',
    'PEDIDO', 'APROBADO', 'CONTADO', 0, 'CONFIANZA',
    v_lista_contratistas, 'USD', 3.5200, 3.5200,
    'DESPACHO INMEDIATO VIA TRANSANDINA CARGO SURCO', true, 'AV. JAVIER PRADO ESTE 4650 SANTIAGO DE SURCO - LIMA', '150140',
    'ING. RICARDO SALAZAR VEGA', '45678912', v_ag_transandina, 20.800,
    501.69, 90.31, 592.00, 1765.97, 317.87, 2083.84,
    384.00, 117.69, 23.46,
    v_uid_admin, now() + interval '48 hours'
  ) RETURNING id INTO v_ped1_id;

  INSERT INTO public.pedido_items (
    pedido_id, numero_linea, producto_id, cantidad,
    pu_usd_con_igv, total_linea_usd, pu_pen_con_igv, total_linea_pen,
    peso_unitario_kg, peso_linea_kg, costo_unitario_usd, costo_linea_usd, semaforo_precio
  ) VALUES (
    v_ped1_id, 1, v_p2_amoladora, 4,
    148.0000, 592.00, 520.96, 2083.84,
    5.200, 20.800, 96.0000, 384.00, 'OPTIMO'
  ) RETURNING id INTO v_ped1_item_id;

  INSERT INTO public.pedido_item_zonas (pedido_item_id, zona_id, cantidad_asignada)
  VALUES (v_ped1_item_id, v_z_ate_a28, 4);

  -- Pedido 2: Solicitud desde Portal Cliente (no reserva stock aún)
  -- 2 * 1280.0000 = 2560.00 USD (Sub 2169.49 + IGV 390.51) | 2 * 4505.60 = 9011.20 PEN (Sub 7636.61 + IGV 1374.59)
  -- Costo 2 * 920.0000 = 1840.00 USD | Utilidad neta = 2169.49 - 1840.00 = 329.49 USD | 15.19%
  INSERT INTO public.pedidos (
    empresa_id, almacen_id, cliente_id, vendedor_id, creado_por, origen_canal,
    tipo, estado, condicion_venta, dias_vencimiento, lista_precio_id, moneda_facturacion,
    tc_tienda_aplicado, tc_sunat_aplicado, orden_compra_cliente,
    requiere_guia, punto_entrega_direccion, punto_entrega_ubigeo, peso_total_kg,
    subtotal_usd, igv_usd, total_usd, subtotal_pen, igv_pen, total_pen,
    costo_total_usd, utilidad_neta_usd, porcentaje_utilidad
  ) VALUES (
    v_empresa_id, v_alm_ate, v_cli_andes, v_uid_vendedor, v_uid_andes, 'PORTAL_CLIENTE',
    'PEDIDO', 'PENDIENTE_APROBACION', 'CREDITO', 30, v_lista_contratistas, 'USD',
    3.5200, 3.5200, 'OC-ANDES-2026-108',
    true, 'AV. JAVIER PRADO ESTE 4650 SANTIAGO DE SURCO - LIMA', '150140', 196.000,
    2169.49, 390.51, 2560.00, 7636.61, 1374.59, 9011.20,
    1840.00, 329.49, 15.19
  ) RETURNING id INTO v_ped2_id;

  INSERT INTO public.pedido_items (
    pedido_id, numero_linea, producto_id, cantidad,
    pu_usd_con_igv, total_linea_usd, pu_pen_con_igv, total_linea_pen,
    peso_unitario_kg, peso_linea_kg, costo_unitario_usd, costo_linea_usd, semaforo_precio
  ) VALUES (
    v_ped2_id, 1, v_p5_generador, 2,
    1280.0000, 2560.00, 4505.60, 9011.20,
    98.000, 196.000, 920.0000, 1840.00, 'OPTIMO'
  ) RETURNING id INTO v_ped2_item_id;

END $$;
