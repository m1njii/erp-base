# ERP Ferremax Industrial

Aplicacion web de gestion comercial, inventario multisede, creditos y portal B2B para clientes, desarrollada con Next.js 15 (App Router), TypeScript, Tailwind CSS v4 y Supabase (PostgreSQL, Auth y RLS).

## Como funciona

La aplicacion se divide en dos zonas separadas por rol de usuario:

- Panel interno (`/(erp)`): acceso para personal de tienda, almacen, caja y administracion. Incluye barra lateral de modulos, selector de sede activa y control de tipo de cambio diario (Tienda y SUNAT).
- Portal de clientes (`/portal`): interfaz aislada para cuentas B2B (`CLIENTE`) con catalogo de precios asignados, carrito de proformas/pedidos, seguimiento de ordenes y estado de cuenta.

Los flujos principales cubren:

1. Ventas y facturacion (`/ventas`): bandeja de pedidos, editor bimoneda (USD/PEN) con calculo de IGV, separacion de mercaderia por zona de almacen, emision de comprobantes (factura, boleta, nota de credito) y generacion de vista imprimible A4/ticket (`/api/documentos/[tipo]/[id]/pdf`).
2. Almacen e inventario (`/almacen`): catalogo de productos con importacion/exportacion Excel (`/api/excel/*`), stock por sede y rack (`RECEP-01`, `D12`, `A15`, etc.), traslados entre almacenes, despachos con guias de remision, liberacion de reservas y kardex historico.
3. Caja, creditos y seguimiento (`/ventas/caja-inicial`, `/creditos`, `/bitacora`): apertura diaria de caja y fijacion de tasas de cambio, lineas de credito, control de morosidad y registro de gestiones CRM.
4. Administracion (`/configuracion`, `/importaciones`, `/reportes`): consulta de maestros (empresas, locales, series SUNAT, listas de precios, agencias y choferes), importaciones en transito, resumen operativo y CRUD de usuarios en la pestaña Usuarios (exclusiva para `ADMIN`, sincronizada con Supabase Auth y `perfiles_usuario`).

## Control de acceso y base de datos

El esquema en `supabase/migrations/` define las tablas operativas, vistas y funciones PL/pgSQL para movimientos de stock y facturacion. El acceso se controla en tres niveles:

- Middleware y sesion en servidor (`src/middleware.ts`, `src/server/security/sesion-actual.ts`): validan la sesion de Supabase Auth, bloquean el acceso de clientes B2B a rutas internas del ERP y restringen las rutas administrativas segun el rol.
- Politicas RLS y vistas SQL (`20261126000700_vistas_seguras_y_rls.sql`): ocultan campos de costo y margen a roles que no son `ADMIN` y filtran los registros del portal por `cliente_id`.
- Funciones transaccionales (`20261126000800_rpcs_transaccionales_acid.sql`): ejecutan reservas, liberaciones, traslados y facturacion con bloqueo de filas para evitar sobreventa entre pedidos concurrentes.

## Configuracion local

Requisitos: Node.js 20 o superior y un proyecto en Supabase.

1. Crear el archivo de variables de entorno tomando `.env.example` como base:

```bash
cp .env.example .env.local
```

Completar en `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=tu-anon-key
SUPABASE_SERVICE_ROLE_KEY=tu-service-role-key
```

La clave `SUPABASE_SERVICE_ROLE_KEY` solo se lee desde `src/server/db/supabase-admin.ts` en el servidor (inicio de sesion por nombre de usuario, gestion de usuarios desde administracion y registros de auditoria).

2. Aplicar en Supabase los archivos SQL dentro de `supabase/migrations/` en orden numerico y luego ejecutar `supabase/seed.sql` para cargar los datos iniciales y las cuentas de prueba.

3. Instalar dependencias y levantar el entorno de desarrollo:

```bash
npm install
npm run dev
```

La aplicacion queda disponible en `http://localhost:3000/login`.

Para compilar y correr en modo produccion:

```bash
npm run typecheck
npm run build
npm run start
```

Si se ejecuta directamente el build standalone (`node .next/standalone/server.js`), copiar antes `public` y `.next/static` dentro de `.next/standalone` y cargar `.env.local` (por ejemplo con `node --env-file=.env.local .next/standalone/server.js`).

## Usuarios de prueba

El seed inicial crea cinco usuarios con la clave `Ferremax2026!`:

| Usuario | Correo | Rol | Modulos principales |
| --- | --- | --- | --- |
| CARMEN | carmen@ferremax.pe | ADMIN | Acceso completo y administracion de usuarios |
| RODRIGO | rodrigo@ferremax.pe | VENDEDOR | Pedidos, stock global, clientes y bitacora |
| MATEO | mateo@ferremax.pe | ALMACENERO | Productos, zonas, kardex, despachos y traslados |
| VALERIA | valeria@ferremax.pe | CAJA_CREDITOS | Caja inicial, tipo de cambio, creditos y anulaciones |
| ANDES | andes@cliente.com | CLIENTE | Portal B2B de catalogo, pedidos y estado de cuenta |
