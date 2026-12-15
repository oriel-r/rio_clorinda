# Río Clorinda

Aplicación web full-stack construida sobre **Cloudflare Workers**, **D1 (SQLite)**, **Hono**, **Drizzle ORM** y **React 19**.

> [!NOTE]
> El entorno de desarrollo local y toda la suite de tests funcionan completamente offline mediante Miniflare y D1 local. No necesitás cuenta de Cloudflare ni credenciales de producción para contribuir.

## Stack tecnológico

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, Zustand, Base UI / shadcn
- **Backend / Edge:** Cloudflare Workers, Hono, Zod (`@hono/zod-validator`)
- **Base de datos:** Cloudflare D1 + Drizzle ORM / Drizzle Kit
- **Testing y calidad:** Vitest (`worker` con `@cloudflare/vitest-plugin`, `react-app` con `jsdom`, `shared` con `node`), ESLint, TypeScript `tsc -b`
- **Gestor de paquetes:** `pnpm` (v12+)

## Requisitos previos

- **Node.js** 26+ (o versión compatible con el `tsconfig`/tooling del repo)
- **pnpm** (`corepack enable` o instalación oficial de `pnpm@12.29.0`)

## Inicio rápido (desarrollo local)

1. Instalá las dependencias:

   ```bash
   pnpm install
   ```

2. (Opcional) Si necesitás variables/secretos locales para el Worker, copiá el archivo de ejemplo:

   ```bash
   cp .dev.vars.example .dev.vars
   ```

3. Aplicá las migraciones de Drizzle en la base D1 local:

   ```bash
   pnpm db:migrate:local
   ```

4. Levantá el servidor de desarrollo (frontend + Worker local):

   ```bash
   pnpm dev
   ```

5. Antes de abrir un Pull Request, verificá que todo el pipeline local esté en verde:

   ```bash
   pnpm check
   ```

## Scripts disponibles

| Script | Descripción |
| --- | --- |
| `pnpm dev` | Inicia Vite con el plugin local de Cloudflare Workers |
| `pnpm build` | Compila TypeScript (`tsc -b`) y genera el bundle de cliente + Worker |
| `pnpm preview` | Ejecuta build y previsualiza el resultado localmente |
| `pnpm lint` | Ejecuta ESLint sobre todo el repositorio |
| `pnpm typecheck` | Ejecuta verificación de tipos (`tsc -b`) |
| `pnpm test` | Ejecuta todas las suites de Vitest (`worker`, `react-app`, `shared`) |
| `pnpm test:coverage` | Ejecuta Vitest con reporte de cobertura |
| `pnpm db:generate` | Genera nuevas migraciones SQL con `drizzle-kit` |
| `pnpm db:check` | Valida consistencia de esquema y migraciones Drizzle |
| `pnpm db:migrate:local` | Aplica migraciones sobre la D1 local de Miniflare |
| `pnpm db:studio` | Abre Drizzle Studio contra la base local más reciente |
| `pnpm cf-typegen` | Regenera `worker-configuration.d.ts` desde `wrangler.jsonc` |
| `pnpm check` | Verificación completa: `lint` + `db:check` + `test` + `build` + `wrangler deploy --dry-run` |

## Estructura del proyecto

```text
├── drizzle/                  # Migraciones SQL y snapshots de Drizzle ORM
├── src/
│   ├── react-app/            # SPA en React (rutas, stores, lib, componentes UI)
│   ├── shared/               # Contratos y esquemas Zod compartidos entre cliente y Worker
│   └── worker/               # API Hono en Cloudflare Workers
│       ├── core/             # DI, middlewares y setup de errores/router
│       ├── db/               # Registro centralizado de esquemas y relaciones
│       ├── modules/          # Módulos de dominio (rutas, servicio, repo, esquema, validación)
│       └── platform/         # Adaptadores para Cloudflare (D1, env, logger)
├── .dev.vars.example         # Plantilla de secretos locales (no se commitea .dev.vars)
├── wrangler.jsonc            # Configuración pública genérica (sin IDs reales de producción)
└── wrangler.prod.example.jsonc # Plantilla para configurar despliegues propios
```

## Despliegue a producción (self-hosting / CI)

El archivo `wrangler.jsonc` trackeado en el repositorio **no contiene IDs reales ni secretos**. Para desplegar una instancia propia en Cloudflare:

### Opción 1: GitHub Actions (recomendada)

El workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) verifica el proyecto completo (`pnpm check`) antes de tocar producción y despliega desde `main` usando el GitHub Environment `production`.

1. **Activar despliegue automático en tu repositorio (opt-in para no romper forks):**
   - En **Settings → Secrets and variables → Actions → Variables** del repositorio, creá la variable `ENABLE_PRODUCTION_DEPLOY` con valor `true` para habilitar el despliegue automático en cada push a `main` (también podés dispararlo manualmente vía `workflow_dispatch` sobre `main`).
2. **Configurar el Environment `production`** (**Settings → Environments → production**):
   - **Deployment branches and tags:** restringir a **Selected branches** → `main` (y opcionalmente activar **Required reviewers**).
   - **Secrets obligatorios:**
     - `CLOUDFLARE_API_TOKEN` — Account API Token con permisos mínimos sobre Workers Scripts y D1
     - `CLOUDFLARE_ACCOUNT_ID` — ID de tu cuenta de Cloudflare
     - `CLOUDFLARE_D1_DATABASE_ID` — UUID de tu base D1 en Cloudflare
   - **Variables opcionales del environment:**
     - `PRODUCTION_URL` — URL pública del entorno (habilita el smoke test post-deploy contra `/api/health` y enlaza la URL en el deployment de GitHub)
     - `CLOUDFLARE_WORKER_NAME` — Nombre personalizado del Worker
     - `CLOUDFLARE_D1_DATABASE_NAME` — Nombre personalizado de la base D1
     - `VITE_MAP_PMTILES_URL` — URL pública del archivo `clorinda.pmtiles` en R2 (inyectada durante `pnpm build`)
     - `VITE_MAP_GLYPHS_URL` — (Opcional) URL base de fuentes `.pbf` para el mapa
     - `VITE_MAP_SPRITE_BASE_URL` — (Opcional) URL base de sprites para el mapa

## Configuración del mapa (Protomaps PMTiles en Cloudflare R2)

La aplicación utiliza **MapLibre GL JS** + **Protomaps** (licencias BSD-3-Clause y datos OpenStreetMap bajo ODbL) leyendo un archivo `clorinda.pmtiles` recortado sobre Clorinda y su zona aledaña directamente desde un bucket público de Cloudflare R2.

1. Instalá [`go-pmtiles`](https://github.com/protomaps/go-pmtiles/releases) y generá el recorte regional (cambiá `YYYYMMDD` por un build diario válido de Protomaps):

   ```bash
   pnpm map:extract -- --date=YYYYMMDD
   ```

2. Creá un bucket en Cloudflare R2 y habilitale acceso público (Custom Domain o subdominio `r2.dev`).
3. Editá `scripts/r2-cors.json` con tu dominio de producción y aplicá la política CORS al bucket (permite `range` e `if-match` para HTTP Range requests):

   ```bash
   pnpm exec wrangler r2 bucket cors set <TU_BUCKET_R2> --file scripts/r2-cors.json
   ```

4. Subí el archivo generado a R2:

   ```bash
   pnpm exec wrangler r2 object put <TU_BUCKET_R2>/clorinda.pmtiles --file clorinda.pmtiles --content-type application/octet-stream --remote
   ```

5. Configurá la URL pública en `.env.local` para desarrollo local (usando `.env.example` como base) y en la variable `VITE_MAP_PMTILES_URL` del environment `production` en GitHub:

   ```bash
   cp .env.example .env.local
   ```

### Opción 2: Despliegue manual local

1. Copiá la plantilla de producción (este archivo está ignorado por Git):

   ```bash
   cp wrangler.prod.example.jsonc wrangler.prod.jsonc
   ```

2. Completá `database_id` (y ajustá `name` / `database_name` si corresponde) en `wrangler.prod.jsonc`.
3. Aplicá migraciones remotas y desplegá:

   ```bash
   pnpm db:migrate:remote
   pnpm deploy
   ```

## Instalación como aplicación (PWA)

La app es una Progressive Web App instalable desde el navegador (Android/Chrome, desktop e iOS Safari), sin pasar por tiendas:

- En la **primera apertura** se muestra un banner que recomienda la instalación; también se puede instalar desde **Ajustes → Instalar app**.
- En **Android/Chrome y desktop**, el botón dispara el diálogo nativo de instalación. En **iOS**, el banner y Ajustes indican los pasos manuales (*Compartir → Agregar a pantalla de inicio*); la app arranca en modo standalone, sin la chrome del navegador.
- `vite-plugin-pwa` (Workbox, modo `generateSW`) precachea el app shell y cachea en runtime solo los `GET /api/hydrometry/snapshot` y `GET /api/markers` (NetworkFirst, con fallback offline). Las mutaciones nunca se cachean.
- El **mapa no funciona offline**: las tiles PMTiles (R2) y los glyphs/sprites se siguen pidiendo a la red. Sin conexión se ven los últimos datos hidrométricos cacheados, pero el fondo del mapa queda vacío.
- Cuando hay una versión nueva, la app muestra un aviso para recargar; el service worker (`/sw.js`) se sirve sin caché HTTP para no quedar atrapado en versiones viejas (ver `public/_headers`).
- Los iconos PNG se generan desde `public/favicon.svg` con `pnpm pwa:icons` (script `scripts/generate-pwa-icons.mjs`).
- Si el host de producción está protegido con **Cloudflare Access**, hay que dejar pasar las rutas de infraestructura PWA o Chrome no puede instalar la app (descarga el HTML de login en vez del manifest/SW). El script `scripts/configure-pwa-access-bypass.ts` crea aplicaciones Access **Bypass** idempotentes para `/manifest.webmanifest`, `/sw.js`, `/workbox-*.js`, `/index.html`, `/favicon.svg`, `/icons/*` y `/assets/*`, y extiende la sesión de la app existente a 30 días. `GET /api/*` y la navegación raíz siguen protegidos. Requiere un token con permisos de Access (Apps & Policies Write) y Account Read:

  ```bash
  CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... pnpm access:pwa-bypass
  ```

## Contribuir

¡Las contribuciones son bienvenidas! Por favor revisá antes:

- [Guía de contribución](CONTRIBUTING.md)
- [Código de conducta](CODE_OF_CONDUCT.md)
- [Política de seguridad](SECURITY.md)

## Licencia

Distribuido bajo la licencia [MIT](LICENSE).
