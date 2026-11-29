# ERP Base Modular

Aplicacion web de gestion comercial, inventario multisede, creditos/cobranzas, importaciones y portal B2B para clientes, desarrollada con Next.js 15 (App Router), TypeScript, Tailwind CSS v4 y Supabase (PostgreSQL, Auth, Storage y RLS).

## Arquitectura y modulos principales

La plataforma separa el acceso en dos entornos aislados por rol de usuario:

- **Panel interno (`/(erp)`):** para personal administrativo, ventas, almacen y caja/creditos. Incluye navegacion lateral por modulos, cambio de sede operativa, tipo de cambio diario (Tienda y SUNAT) y cambio de contrasena propio desde la tarjeta de perfil.
- **Portal B2B de clientes (`/portal`):** acceso exclusivo para usuarios con rol `CLIENTE` con catalogo de precios asignados por lista, ficha multimedia, carrito de pedidos, seguimiento de ordenes y estado de cuenta en tiempo real.

Modulos implementados:

1. **Ventas, Caja y Stock Global (`/ventas`):**
   - Bandeja de pedidos y proformas (incluye indicador de solicitudes recibidas desde `/portal`).
   - Editor bimoneda (`USD`/`PEN`) con calculo de IGV, exportacion FOB opcional, stock visible por sede, asignacion automatica/manual por zonas, flujo de aprobacion multi-usuario configurable y generacion directa de **Borrador / Cotizacion en PDF sin persistir en base de datos**.
   - Facturacion (Facturas, Boletas, Notas de Credito, Guias) en formatos A4 y Ticket (`/api/documentos/[tipo]/[id]/pdf`), mas anulacion controlada de comprobantes (`/ventas/anular`).
   - Apertura de caja con topes minimo/maximo configurables y **Cierre / Arqueo de Caja** con resumen PDF (`/ventas/caja-inicial`, `/api/caja/cierre/pdf`).
   - Consulta de stock multisede y mercaderia en transito (`/ventas/stock-global`).
2. **Almacen e Inventario (`/almacen`):**
   - Catalogo de productos (`/almacen/productos`) con atributos genericos (`atributo_primario`, `atributo_secundario`, `atributo_terciario`), especificaciones JSONB parametrizables por categoria, descarga de plantilla `.xlsx` (`/api/excel/productos/plantilla`) y carga masiva Excel con previsualizacion (`/api/excel/productos/importar`).
   - CRUD completo de zonificacion fisica por sede manteniendo el invariante `SUM(stock_zona) = stock_almacen` (`/almacen/zonificacion`).
   - Despachos con modalidad de transporte (`01`/`02`) y evidencia fotografica segura en Supabase Storage (`/almacen/despachos`, `/api/almacen/despachos/evidencia`).
   - Kardex valorizado y trazable (incluyendo separaciones y liberaciones de stock) con exportacion Excel (`/almacen/kardex`, `/api/excel/kardex/exportar`), movimientos internos (`/almacen/movimientos`) y liberacion de reservas (`/almacen/herramientas`).
3. **Creditos, Cobranzas, Importaciones y CRM (`/creditos`, `/importaciones`, `/bitacora`):**
   - Evaluacion crediticia, historial de los ultimos 10 cambios de linea por cliente, registro transaccional de abonos y gestion de letras conectado en tiempo real con el portal del cliente.
   - Control de importaciones en transito por contenedor, carpeta SUNAT, homologaciones y color identificador.
   - Bitacora comercial y de cobranzas CRM.
4. **Reportes, Configuracion y Auditoria (`/reportes`, `/configuracion`, `/auditoria`):**
   - Reportes operativos con aislamiento por rol (almacen visualiza unicamente inventario), exclusion de borradores y desglose de adelantos/saldos en separaciones.
   - Panel de parametros operativos activables por empresa, CRUD completo de maestros (`Locales`, `Series SUNAT`, `Listas de Precios`, `Agencias de Transporte`, `Choferes/Vehiculos`) y gestion de usuarios vinculada a Supabase Auth (solo `ADMIN`).
   - Visor inmutable de auditoria (`/auditoria`, solo `ADMIN`) y proteccion contra fuerza bruta en `/login` mediante `auth_login_intentos`.

## Seguridad y base de datos

- **Middleware y sesion (`src/middleware.ts`, `src/server/security/sesion-actual.ts`):** validacion estricta de sesion, redireccion por rol y aislamiento de rutas ERP vs Portal.
- **RLS, vistas e invariantes (`supabase/migrations/`):** politicas por rol, ocultamiento de costos/margenes y datos privados de importacion fuera del rol `ADMIN`, y funciones PL/pgSQL ACID con bloqueo de filas para evitar sobreventa e inconsistencias de Kardex.
- **Credenciales:** nunca versionar claves privadas ni archivos `.env.local`. Usar exclusivamente variables de entorno en servidor/plataforma de despliegue.

## Configuracion local

Requisitos: Node.js 20+ y un proyecto en Supabase.

1. Crear el archivo de variables de entorno a partir de `.env.example`:

```bash
cp .env.example .env.local
```

Completar `.env.local` con las credenciales de tu proyecto Supabase:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

2. Aplicar en Supabase todas las migraciones SQL de `supabase/migrations/` en orden cronologico (`20261126000100` hasta `20261129000700`) y luego ejecutar `supabase/seed.sql` si deseas cargar datos iniciales de demostracion.
3. Instalar dependencias e iniciar el servidor local:

```bash
npm install
npm run dev
```

Disponible en `http://localhost:3000/login`.

Para verificar tipos, compilar y ejecutar en produccion:

```bash
npm run typecheck
npm run build
npm run start
```
